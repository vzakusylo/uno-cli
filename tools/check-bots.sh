#!/usr/bin/env bash
set -u
export LC_ALL=C

MAX_LOAD_PER_CORE=${MAX_LOAD_PER_CORE:-2.0}
MAX_IDLE_MINUTES=${MAX_IDLE_MINUTES:-10}
MIN_FREE_MIB=${MIN_FREE_MIB:-1024}

fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

mode=once quiet=0 interval=0
while (( $# )); do
    case $1 in
        --once) mode=once ;;
        --loop)
            [[ ${2:-} =~ ^[1-9][0-9]*$ ]] || fail '--loop requires positive seconds'
            mode=loop interval=$2
            shift ;;
        --quiet) quiet=1 ;;
        *) fail "unknown argument: $1" ;;
    esac
    shift
done

hundredths() {
    [[ $1 =~ ^([0-9]{1,8})(\.([0-9]{1,2}))?$ ]] || return 1
    local fraction=${BASH_REMATCH[3]}00
    printf '%d' "$((10#${BASH_REMATCH[1]} * 100 + 10#${fraction:0:2}))"
}

load_limit=$(hundredths "$MAX_LOAD_PER_CORE") || fail 'invalid MAX_LOAD_PER_CORE'
[[ $MAX_IDLE_MINUTES =~ ^[1-9][0-9]{0,7}$ ]] || fail 'invalid MAX_IDLE_MINUTES'
[[ $MIN_FREE_MIB =~ ^[0-9]{1,8}$ ]] || fail 'invalid MIN_FREE_MIB'
idle_limit=$((MAX_IDLE_MINUTES * 60))
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P) || fail 'cannot resolve repository'
logs=${UNO_LOG_DIR:-$repo/logs}
state_dir=$(realpath -m -- "${XDG_RUNTIME_DIR:-/tmp}/uno-check-bots-$UID") || fail 'cannot resolve state directory'
case $state_dir/ in "$repo/"*) fail 'state directory must be outside the repository' ;; esac
(umask 077; mkdir -- "$state_dir") 2>/dev/null || :
[[ $(stat -c '%u:%a:%F' -- "$state_dir") == "$UID:700:directory" ]] ||
    fail "state directory must be private and owned by this user: $state_dir"
state=$state_dir/state
tmp=
trap 'if [[ -n $tmp ]]; then rm -f -- "$tmp"; fi' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

count_turns() {
    local line count=0 pattern='(^|[[:space:]])(played[[:space:]]|drew a card([[:space:]]|$))'
    while IFS= read -r line; do
        if [[ $line =~ $pattern ]]; then ((count+=1)); fi
    done < "$1" || return 1
    printf '%s\n' "$count"
}

problem() { printf 'ERROR: %s\n' "$*"; bad=1; }

pass() {
    local bad=0 healthy=0 total=0 now units unit name active restarts log meta inode mtime
    local turns last note issue load cores scaled disk free scores=- score_since=0 score_delta=-
    local key a b c d e
    local -A prior_turns=() prior_mtime=() prior_inode=() prior_progress=() prior_restarts=()
    if [[ -f $state ]]; then
        while read -r key a b c d e; do
            if [[ $key =~ ^[a-zA-Z0-9_.@\\-]+$ && $a =~ ^[0-9]+$ && $b =~ ^[0-9]+$ ]]; then
                if [[ $key == @scores ]]; then
                    prior_turns[$key]=$a prior_progress[$key]=$b
                elif [[ $c =~ ^[0-9]+:[0-9]+$ && $d =~ ^[0-9]+$ && $e =~ ^[0-9]+$ ]]; then
                    prior_turns[$key]=$a prior_mtime[$key]=$b prior_inode[$key]=$c
                    prior_progress[$key]=$d prior_restarts[$key]=$e
                fi
            fi
        done < "$state" || problem 'cannot read previous state'
    fi
    now=$(date +%s) || { problem 'cannot read current time'; return 1; }
    tmp=$(mktemp -- "$state_dir/.state.XXXXXXXX") || { problem 'cannot create state file'; return 1; }
    if units=$(systemctl --user list-units 'uno-bot@*' --all --plain --no-legend --no-pager); then
        while read -r unit _; do
            [[ $unit =~ ^uno-bot@([a-zA-Z0-9_.\\-]+)\.service$ ]] || continue
            name=${BASH_REMATCH[1]}
            ((total+=1))
            issue= note='first pass' turns=- mtime=- last=$now
            if ! active=$(systemctl --user is-active "$unit") || [[ $active != active ]]; then
                issue="unit ${active:-status unavailable}; "
            fi
            if ! restarts=$(systemctl --user show "$unit" -p NRestarts --value) ||
               [[ ! $restarts =~ ^[0-9]+$ ]]; then
                restarts=-
                issue+='restart count unavailable; '
            elif [[ -n ${prior_restarts[$name]+x} ]] && (( restarts > prior_restarts[$name] )); then
                issue+="restarts +$((restarts - prior_restarts[$name])); "
            fi
            log=$logs/$name.log
            if [[ -f $log ]] && meta=$(stat -Lc '%d:%i %Y' -- "$log" 2>/dev/null) &&
               turns=$(count_turns "$log"); then
                read -r inode mtime <<< "$meta"
                if [[ -n ${prior_turns[$name]+x} ]]; then
                    last=${prior_progress[$name]}
                    if [[ $inode != "${prior_inode[$name]}" ]] ||
                       (( turns < prior_turns[$name] || mtime < prior_mtime[$name] )); then
                        note='log replaced/truncated'
                    elif (( turns > prior_turns[$name] )); then
                        note="+$((turns - prior_turns[$name])) turns"
                        last=$now
                    else
                        note="no turns for $(((now - last) / 60))m"
                    fi
                    if (( now - last >= idle_limit )); then issue+='stalled; '; fi
                fi
                if (( now - mtime >= idle_limit )); then issue+='log stale; '; fi
                if [[ $restarts =~ ^[0-9]+$ ]]; then
                    printf '%s %s %s %s %s %s\n' "$name" "$turns" "$mtime" "$inode" "$last" "$restarts" >> "$tmp" ||
                        problem 'cannot record bot state'
                fi
            else
                issue+='log unavailable; '
            fi
            if [[ -n $issue ]]; then
                bad=1
            else
                ((healthy+=1))
                if (( quiet )); then continue; fi
            fi
            printf '%-18s %-12s restarts=%-5s turns=%-8s %s\n' "$name" "${active:-unknown}" \
                "${restarts:--}" "$turns" "${issue}${note}"
        done <<< "$units"
        if (( total == 0 )); then problem 'no bot units found'; fi
    else
        problem 'could not list bot units'
    fi

    if [[ -f $logs/scores.jsonl ]] && scores=$(wc -l < "$logs/scores.jsonl"); then
        score_since=$now
        if [[ -n ${prior_turns[@scores]+x} ]]; then
            score_delta=$((scores - prior_turns[@scores]))
            if (( score_delta <= 0 )); then score_since=${prior_progress[@scores]}; fi
            if (( now - score_since >= idle_limit )); then problem 'scores not growing'; fi
        fi
        printf '@scores %s %s\n' "$((scores))" "$score_since" >> "$tmp" || problem 'cannot record score state'
    else
        scores=-
        problem 'scores unavailable'
    fi
    if read -r load _ < /proc/loadavg && cores=$(nproc) && scaled=$(hundredths "$load"); then
        if (( scaled > load_limit * cores )); then problem 'load per core above threshold'; fi
    else
        problem 'load or CPU count unavailable'
    fi
    if disk=$(df -B1 --output=avail -- "$HOME"); then
        free=${disk##*$'\n'}
        if [[ $free =~ ^[[:space:]]*([0-9]+)$ ]]; then
            free=$((10#${BASH_REMATCH[1]} / 1048576))
            if (( free < 10#$MIN_FREE_MIB )); then problem 'free disk below threshold'; fi
        else
            free=-
            problem 'cannot parse free disk'
        fi
    else
        problem 'free disk unavailable'
    fi
    if ! mv -fT -- "$tmp" "$state"; then
        problem 'cannot save state'
        rm -f -- "$tmp"
    fi
    tmp=
    printf 'SUMMARY %s bots=%d/%d scores=%s delta=%s load=%s/%s cores free=%s MiB\n' \
        "$([[ $bad == 0 ]] && printf OK || printf FAILED)" "$healthy" "$total" \
        "$scores" "$score_delta" "${load:--}" "${cores:--}" "${free:--}"
    return "$bad"
}

if [[ $mode == once ]]; then
    pass
    exit $?
fi
while :; do
    printf '\n[%s]\n' "$(date -Is)"
    pass || :
    sleep "$interval" || exit 1
done
