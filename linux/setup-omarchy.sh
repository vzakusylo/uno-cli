#!/usr/bin/env bash
# Set up UNO bots as systemd --user services on Omarchy (Arch + Hyprland).
#
# Re-running reinstalls deps, restarts roster bots and retires extra bots.
set -euo pipefail

REPO="${REPO:-$HOME/uno-cli}"
UNITS="$HOME/.config/systemd/user"
ENVD="$HOME/.config/uno-bots"

# CONFIG=bots-strategy.conf picks another roster in this directory, or give an
# absolute path. Default: bots-2.conf beside this script.
config="${CONFIG:-bots-2.conf}"
if [[ $config != /* ]]; then
  dir="${BASH_SOURCE[0]%/*}"
  [[ ${BASH_SOURCE[0]} == */* ]] || dir=.
  config="$dir/$config"
fi
[[ -f $config ]] || { echo "no roster at $config" >&2; exit 1; }
bots=()
flags=()
hosts=()
guests=()
declare -A roster=()
while IFS= read -r line || [[ -n $line ]]; do
  line="${line%$'\r'}"
  [[ $line =~ ^[[:space:]]*(#|$) ]] && continue
  name="${line%%|*}"
  args="${line#*|}"
  if [[ $line != *'|'* || ! $name =~ ^[a-zA-Z0-9_-]+$ ]]; then
    printf 'Invalid bot entry in %s: %s\n' "$config" "$line" >&2
    exit 1
  fi
  bots+=("$name")
  roster[$name]=1
  flags+=("$args")
  if [[ $args =~ (^|[[:space:]])--join([[:space:]]|$) ]]; then
    guests+=("$name")
  else
    hosts+=("$name")
  fi
done < "$config"
((${#bots[@]})) || { echo "empty roster at $config" >&2; exit 1; }

retire_extra() {
  [[ ${KEEP_EXTRA:-0} != 1 ]] || return 0
  local loaded= unit name link
  local unit_pattern='^uno-bot@([a-zA-Z0-9_-]+)\.service$'
  local -A seen=()
  if ! loaded=$(systemctl --user list-units 'uno-bot@*' --all --plain --no-legend --no-pager); then
    printf 'Could not list loaded bot units.\n' >&2
    [[ ${PLAN_ONLY:-0} == 1 ]] || return 1
  fi
  {
    printf '%s\n' "$loaded"
    for link in "$UNITS"/default.target.wants/uno-bot@*.service; do
      if [[ -L $link && ${link##*/} =~ $unit_pattern ]]; then
        printf '%s\n' "${link##*/}"
      fi
    done
  } | while read -r unit _; do
    [[ $unit =~ $unit_pattern ]] || continue
    name=${BASH_REMATCH[1]}
    [[ ! ${roster[$name]+x} && ! ${seen[$name]+x} ]] || continue
    seen[$name]=1
    if [[ ${PLAN_ONLY:-0} == 1 ]]; then
      printf '  Would retire %s\n' "$name"
    else
      systemctl --user disable --now "$unit"
      rm -f -- "$ENVD/$name.env"
      printf '  Retired %s\n' "$name"
    fi
  done
}

start_delay=25
if [[ ${PLAN_ONLY:-0} == 1 ]]; then
  printf 'Bots:\n'
  for i in "${!bots[@]}"; do
    printf '  %s  %s\n' "${bots[i]}" "${flags[i]}"
  done
  printf 'Start order:\n'
  if ((${#hosts[@]})); then printf '  %s\n' "${hosts[@]}"; fi
  if ((${#guests[@]})); then
    printf '  (wait %s seconds)\n' "$start_delay"
    printf '  %s\n' "${guests[@]}"
  fi
  retire_extra
  exit 0
fi

step() { printf '\n\033[36m==>\033[0m %s\n' "$1"; }

step "checking the basics"
command -v node >/dev/null || { echo "node is missing: sudo pacman -S --needed nodejs npm"; exit 1; }
command -v systemctl >/dev/null || { echo "this script needs systemd"; exit 1; }
echo "node $(node -v), npm $(npm -v 2>/dev/null || echo '?')"
[ -f "$REPO/uno.js" ] || { echo "no uno.js in $REPO — copy the project there first (or set REPO=)"; exit 1; }

step "installing node dependencies"
cd "$REPO"
npm install --no-fund --no-audit

step "installing Playwright's chromium"
# --with-deps is Debian-only; on Arch the desktop already carries the libs.
npx --yes playwright install chromium

step "writing per-bot flags to $ENVD"
mkdir -p "$ENVD" "$REPO/logs"
for i in "${!bots[@]}"; do
  name="${bots[i]}"
  args="${flags[i]}"
  printf 'BOT_ARGS=%s\n' "$args" > "$ENVD/$name.env"
  echo "  $name  $args"
done

step "installing the systemd user unit"
mkdir -p "$UNITS"
install -m 644 "$REPO/linux/uno-bot@.service" "$UNITS/uno-bot@.service"
systemctl --user daemon-reload

step "enabling linger (bots keep running when you log out)"
# Needs a password unless the account already lingers; harmless if it fails.
loginctl enable-linger "$USER" || echo "  could not enable linger — bots will stop at logout"

step "starting the bots (hosts first, so the guests find a table)"
start_bots() {
  local name
  for name in "$@"; do
    systemctl --user reenable "uno-bot@$name" >/dev/null
    systemctl --user restart "uno-bot@$name"
    echo "  started $name"
  done
}
start_bots "${hosts[@]}"
if ((${#guests[@]})); then
  sleep "$start_delay"
  start_bots "${guests[@]}"
fi

retire_extra

step "status"
systemctl --user --no-pager --plain list-units 'uno-bot@*' || true
cat <<'EOF'

Done. Useful commands:

  systemctl --user status 'uno-bot@neymar'      one bot's state
  journalctl --user -u 'uno-bot@suarez' -f      its systemd log
  tail -f ~/uno-cli/logs/neymar.log             what it sees at the table
  systemctl --user stop 'uno-bot@*'             stop all bots
  systemctl --user disable 'uno-bot@*'          don't start them at boot

EOF
