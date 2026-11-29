#!/usr/bin/env bash
# Set up four UNO bots as systemd --user services on Omarchy (Arch + Hyprland).
#
# Two pairs, each pair playing itself: one bot hosts a 1v1 table, its partner
# keeps rejoining that table, and both loop for 720h (30 days).
#
#   neymar (host) <-> suarez (guest)
#   kane   (host) <-> salah  (guest)
#
# Re-running this is safe: it reinstalls deps, rewrites the units and restarts.
set -euo pipefail

REPO="${REPO:-$HOME/uno-cli}"
UNITS="$HOME/.config/systemd/user"
ENVD="$HOME/.config/uno-bots"

# name:flags — the host opens a 2-player table, the guest rejoins that host.
PAIRS=(
  "neymar:--format 1v1 --players 2 --color red   --idle 600"
  "suarez:--join neymar                --color blue  --idle 600"
  "kane:--format 1v1 --players 2 --color green --idle 600"
  "salah:--join kane                   --color yellow --idle 600"
)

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
for entry in "${PAIRS[@]}"; do
  name="${entry%%:*}"
  args="${entry#*:}"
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
for name in neymar kane; do
  systemctl --user reenable "uno-bot@$name" >/dev/null
  systemctl --user restart "uno-bot@$name"
  echo "  started $name"
done
sleep 25
for name in suarez salah; do
  systemctl --user reenable "uno-bot@$name" >/dev/null
  systemctl --user restart "uno-bot@$name"
  echo "  started $name"
done

step "status"
systemctl --user --no-pager --plain list-units 'uno-bot@*' || true
cat <<'EOF'

Done. Useful commands:

  systemctl --user status 'uno-bot@neymar'      one bot's state
  journalctl --user -u 'uno-bot@suarez' -f      its systemd log
  tail -f ~/uno-cli/logs/neymar.log             what it sees at the table
  systemctl --user stop 'uno-bot@*'             stop all four
  systemctl --user disable 'uno-bot@*'          don't start them at boot

EOF
