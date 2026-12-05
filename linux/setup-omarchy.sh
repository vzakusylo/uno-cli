#!/usr/bin/env bash
# Set up UNO bots as systemd --user services on Omarchy (Arch + Hyprland).
#
# Re-running this is safe: it reinstalls deps, rewrites the units and restarts.
set -euo pipefail

REPO="${REPO:-$HOME/uno-cli}"
UNITS="$HOME/.config/systemd/user"
ENVD="$HOME/.config/uno-bots"

# CONFIG=bots-strategy.conf picks another roster in this directory, or give an
# absolute path. Default: bots.conf beside this script.
config="${CONFIG:-bots.conf}"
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
  flags+=("$args")
  if [[ $args =~ (^|[[:space:]])--join([[:space:]]|$) ]]; then
    guests+=("$name")
  else
    hosts+=("$name")
  fi
done < "$config"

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
