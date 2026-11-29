# uno-cli

A command-line driver for [uno-special-edition.com](https://www.uno-special-edition.com/game).
It loads the real site in a Chromium window (Playwright), signs you in, and
gives you a prompt where you can host or join a table, read the board and play
cards — all from the terminal.

## Setup

```bash
npm install
npx playwright install chromium
```

## Run

```bash
node uno.js --user alice
```

Flags:

| flag | meaning |
| --- | --- |
| `--user <name>` | username to sign in with (required) |
| `--pass <pw>` | password, if the account has one (they are optional on the site) |
| `--headless` | no visible browser window |
| `--slow <ms>` | slow-motion between actions (default 40) |
| `--exec "a; b; c"` | run these commands and exit |
| `--keep` | with `--exec` or `--bot`, drop into the prompt afterwards |
| `--bot` | unattended: take a table and play the match out |
| `--join <host>` | with `--bot`: join that player's table (otherwise host one) |
| `--minutes <n>` | with `--bot`: give up after n minutes (default 15) |
| `--idle <sec>` | with `--bot`: give up after n seconds without a turn (default 150 — raise it when the opponent is a human) |
| `--hours <n>` | with `--bot`: marathon — play table after table for n hours, hosting or (with `--join`) rejoining that host |
| `--forever` | with `--hours`: keep retrying instead of stopping after repeated failures |
| `--color <name>` | colour to pick for wilds (default red) |
| `--mode/--format/--players` | table settings when hosting |

The browser profile is kept in `.profiles/<user>`, so the login survives
between runs.

## Commands

**Lobby**

```
rooms                     list open tables
create [mode] [fmt] [n]   host a table (default: Classic 1v1 2)
join <host|index|url>     open a table — you arrive as a spectator
seat                      take a seat
start                     start the game (host only, 2+ seated)
ready                     confirm readiness
leave                     exit the table
```

**Game**

```
state  (s)                the board: turn, pile, seats, your hand, recent log
hand                      your cards; ● playable, ○ not
play <i|name> [color]     play by index or name ("play red seven", "play 3")
draw                      draw from the deck
playnow [color] / keep    answer the "Auto-play this card?" prompt
color <red|blue|…>        pick a colour after a wild
uno                       call UNO!
auto [turns] [color]      bot mode: plays the first playable card each turn
playout [min] [color] [host]
                          bot plays the whole match to the end
watch [seconds]           stream the activity log until it's your turn
```

**Other**

```
chat <message>            send a chat message
shot [file.png]           screenshot
probe                     dump the CSS class names on screen (for extending this)
eval <js>                 run JS in the page
url · help · exit
```

## Unattended bot

For an always-on deployment, the Omarchy services supersede the Windows
per-bot `.cmd` launchers and `UnoBot-*.lnk` Startup shortcuts.

`--bot` plays a whole match without you — it hosts (or joins) a table, marks
itself ready, starts the game once a second player is seated, then plays every
turn until someone wins the match, and exits.

```bash
node uno.js --user alice --bot --minutes 10            # hosts and waits
node uno.js --user bob --bot --join alice --color blue # joins and plays
```

It plays the first legal card in hand (drawing when it has none) and handles:
the readiness prompt, wild colour choice, the "Auto-play this card?" prompt
after a draw, +2/+4 stacking (stacks when it holds a matching card, otherwise
takes the penalty), calling UNO, round transitions, and the end-of-match
screen. It gives up if the table goes quiet for a couple of minutes or the
time limit runs out. It is a *legal-move* bot, not a clever one.

Any dialog it does not recognise is printed once with its buttons rather than
clicked blindly; `UNO_DEBUG=1` additionally dumps that dialog's HTML, which is
how the stacking prompt was added.

## Two bots playing each other non-stop

One bot hosts, the other keeps rejoining it; both loop until the hours run
out. The retained Windows launchers `run-haaland.cmd` and `run-mbappe.cmd`
run this pair manually (start the host first); the Omarchy services supersede
them for unattended use:

```bash
node uno.js --user haaland --bot --hours 720 --forever --idle 600 --players 2
node uno.js --user mbappe  --bot --hours 720 --forever --idle 600 --join haaland
```

The guest fails harmlessly whenever the host is between tables, so `--forever`
keeps it retrying every 15s instead of giving up after five misses.

Two things make a month-long run survivable: a failed write to a redirected
stdout (full disk, closed pipe) is swallowed instead of killing the process
with an unhandled `ENOSPC`, and a "match" that ends within 20 seconds is
treated as an empty cycle — the loop backs off progressively rather than
spinning on a stale lobby entry. The launchers rotate their log past 20 MB.

## Eight bots on a Linux box (Omarchy)

`linux/setup-omarchy.sh` installs all eight bots as `systemd --user` services:

| bot | role |
| --- | --- |
| `neymar` | hosts a 1v1 table |
| `suarez` | keeps rejoining neymar |
| `kane` | hosts a 1v1 table |
| `salah` | keeps rejoining kane |
| `haaland` | hosts a 1v1 table |
| `mbappe` | keeps rejoining haaland |
| `ronaldo` | hosts a 4-player table and waits up to 30 minutes for humans |
| `messi` | hosts a 4-player table and waits up to 30 minutes for humans |

Edit `linux/bots.conf` to change the roster or flags. Use one `name|flags`
entry per line; blank lines and lines beginning with `#` are ignored. Preview
the flags and start order with Bash alone, without installing anything or
contacting systemd:

```bash
PLAN_ONLY=1 bash linux/setup-omarchy.sh
```

The site allows only one session per username, so the same bot cannot run on
Windows and Omarchy at the same time. Migrate in this order:

1. On Windows, preview the retirement in PowerShell, then rerun with
   `-Confirm` to stop `haaland`, `mbappe`, `ronaldo`, and `messi` and remove
   the current user's `UnoBot-*.lnk` Startup shortcuts. Logs, profiles, and
   `.cmd` launchers are left intact.

   ```powershell
   .\linux\teardown-windows.ps1
   .\linux\teardown-windows.ps1 -Confirm
   ```

2. Only after the Windows bots have stopped, run setup on Omarchy to sign
   those four in there:

   ```bash
   bash ~/uno-cli/linux/setup-omarchy.sh
   ```

`neymar`, `suarez`, `kane`, and `salah` have only ever run on Omarchy, so
rerunning setup is safe for those four at any time.

It installs the npm deps and Playwright's chromium, writes each bot's flags to
`~/.config/uno-bots/<name>.env`, installs the `uno-bot@.service` template,
enables linger so the bots survive logout, then starts hosts, waits 25 seconds,
and starts guests (entries with `--join`). Enabled services start at boot,
and `Restart=always` brings them back if they exit.

```bash
systemctl --user stop 'uno-bot@*'          # stop all bots
journalctl --user -u 'uno-bot@suarez' -f   # follow one
tail -f ~/uno-cli/logs/neymar.log          # what it sees at the table
```

The bots use Playwright's bundled headless Chromium. Each service retains its
`MemoryMax=1500M` limit and uses `CPUWeight=50` to yield CPU to other work
under contention.

## Two players from one machine

Each user gets its own browser profile, so run two terminals:

```bash
node uno.js --user alice --exec "create; watch 60; start; auto 20" 
```

```bash
node uno.js --user bob --exec "join alice; seat; auto 20"
```

`auto` waits for its turn, so the guest can start before the host presses
start. A table disappears when its host's browser closes, so keep the process
alive (`--keep`, or a long `watch`) while another player joins.

## How it talks to the site

The site is an Angular app with good accessibility labelling, which is what the
CLI keys off — no private API, no scraping of hashed class names:

| thing | handle |
| --- | --- |
| hand card | `button.game-card-button`, `aria-label="Play red seven"`, class `game-card-playable` when legal |
| draw pile | `button.game-draw-button` |
| discard top | `.last-card-button img` → `/images/cards/small/<color>/<value>.png` |
| your turn | `.game-hand-panel-your-turn` |
| seats | `.player-seat` → `.player-seat-name-text`, `.player-seat-card-count` |
| activity log | `.game-activity-entry` |
| UNO call | `button[aria-label*="Call UNO"]` |
| draw auto-play prompt | `ngb-modal-window` → "Keep in hand" / "Play card" |
| stacking prompt | `app-select-stacking-card` → `button.game-stacking-option`, then "Confirm stack" (disabled until one is picked) or "Decline and draw" |
| round / match result | `.game-round-feedback` and the activity log ("Game ended! Players that won the game: …") |
| lobby tables | `[class*="home-room-entry"]` |

Angular's `ng-tns-*` / `_ngcontent-*` attributes change on every build, so
nothing depends on them. If the site is restyled, `probe` prints the class
names on the current screen to help you re-point a selector.

## Notes

- Joining a table first makes you a **spectator**; `seat` is the separate step
  that puts you in the game.
- The lobby list does not always refresh over the socket, so `rooms` and `join`
  reload the page (and `join` retries for a few seconds).
- The wild colour picker is handled generically (`color <name>`); if a future
  build renames those buttons, `probe` plus `eval` will show the new markup.
