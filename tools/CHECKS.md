# UNO bot health checks

Run `~/uno-cli/tools/check-bots.sh` on the Linux bot host as the account
that owns the user services. It reads the services and logs without changing
either. From Windows, `watch-bots.ps1` runs the same check over SSH and lists
local Node processes running `uno.js`, with `--user`, PID and process uptime.
It reports an error if none are visible, but cannot tell which individual
Windows bot should be running or whether it is making progress.

| Check | What counts as a problem |
| --- | --- |
| Unit state | A listed `uno-bot@*.service` is not active, or no units are found. |
| Restarts | `NRestarts` increased since the last pass. An existing nonzero count alone is not a failure. |
| Turns | No new `played`/`drew a card` lines for `MAX_IDLE_MINUTES` (10 by default). A replaced or truncated log is not itself evidence of progress. |
| Log freshness | A log is missing, unreadable, or at least `MAX_IDLE_MINUTES` old. |
| Scores | `scores.jsonl` is unavailable or its line count has not grown for `MAX_IDLE_MINUTES`. |
| Load | The Linux one-minute load average divided by CPU count exceeds `MAX_LOAD_PER_CORE` (2.0). |
| Disk | Available space on `$HOME` is below `MIN_FREE_MIB` (1024). |

The first observation says `first pass` for a bot and establishes a baseline;
it can still flag an already stale log. State is stored in
`${XDG_RUNTIME_DIR:-/tmp}/uno-check-bots-<uid>/state`, outside the checkout.
Use the same runtime directory for successive checks and avoid running two
monitors sharing one state file at the same time. Logs default to `logs/` in
the checkout; `UNO_LOG_DIR` can point to another directory.

**Once** (exit 0 if healthy, 1 if any check fails):

```bash
~/uno-cli/tools/check-bots.sh --once
MAX_LOAD_PER_CORE=3.0 MAX_IDLE_MINUTES=15 MIN_FREE_MIB=2048 ~/uno-cli/tools/check-bots.sh
```

```powershell
.\tools\watch-bots.ps1 -RemoteHost omarchy
```

**Loop** (timestamped passes; failures do not stop the loop; Ctrl+C to stop):

```bash
~/uno-cli/tools/check-bots.sh --loop 60
```

```powershell
.\tools\watch-bots.ps1 -Loop 60 -Quiet
```

**Cron** (run as the bot account; point cron at its existing systemd user
manager by replacing `1000` with that account's UID):

```cron
*/5 * * * * XDG_RUNTIME_DIR=/run/user/1000 "$HOME/uno-cli/tools/check-bots.sh" --once --quiet
```

`--quiet` (Windows: `-Quiet`) hides healthy bot rows, not summaries.
Cron still receives summary output on healthy runs.

Healthy pass:

```text
messi              active       restarts=0     turns=315      +8 turns
ronaldo            active       restarts=1     turns=290      +5 turns
SUMMARY OK bots=2/2 scores=42 delta=2 load=0.86/2 cores free=18240 MiB
```

Stalled bot (active, and still writing other log messages):

```text
messi              active       restarts=0     turns=315      stalled; no turns for 12m
ronaldo            active       restarts=1     turns=297      +7 turns
SUMMARY FAILED bots=1/2 scores=43 delta=1 load=0.91/2 cores free=18240 MiB
```
