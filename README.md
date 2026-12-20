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
| `--strategy <name>` | play one of the twelve strategies; defaults to the bot's own username when that names one, `none` turns it off |
| `--strategies` | print the strategy table and exit |
| `--chat` | talk in the table chat (off by default) |
| `--delay <ms>` | how often the bot reads the board (default 900). Every poll is a DOM scrape, so this is the dial that matters when many bots share a machine |
| `--llm <url>` | write chat lines with an ollama server, e.g. `http://127.0.0.1:11434` |
| `--llm-model <id>` | model for `--llm` (default `qwen3-vl:4b-instruct`) |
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

## The twelve strategy bots

[strategies.js](strategies.js) carries the strategies from Axelrod's
prisoner's-dilemma tournaments, mapped onto UNO:

- **defect** = play an attack card (+2, +4, skip, reverse)
- **cooperate** = play a plain number card or a bare wild, or draw

so "the opponent defected" means somebody played an attack card. Each bot sees
only that one bit of history, as in the original tournaments.

The usernames are codenames — nothing in the name says outright what it does,
though each is a tell once you know the strategy:

| codename | strategy | the tell |
| --- | --- | --- |
| `twicebit` | Tit for Two Tats | bitten twice before it bites back |
| `coinflip` | Random | the name is the whole strategy |
| `elephant` | Friedman (grim trigger) | an elephant never forgets |
| `slyecho` | Joss | a mirror with a sly streak |
| `roundfifty` | Graaskamp | the number is the round it turns on you |
| `withheld` | Name Withheld | seventy-seven lines of nobody-knows-what |
| `echoback` | Tit for Tat | it only gives back what it got |
| `firstpoke` | Tester | it opens with a poke to see what you do |
| `sunshine` | Always Cooperate | relentlessly pleasant |
| `nightfall` | Always Defect | nothing good happens after dark |
| `fastburn` | Harrington | burns bright, burns out |
| `kindecho` | Generous Tit for Tat | a mirror that forgives one in ten |

```bash
node uno.js --strategies                   # print the table above
node uno.js --user nightfall --bot --chat  # plays Always Defect, name says so
node uno.js --user alice --bot --strategy kindecho   # or pick one explicitly
```

A bot plays the strategy its own username names, with no flag needed. The
posture it chose each turn is printed beside the hand count, so a log shows a
strategy turning:

```
top green skip · 2 cards in hand · mild
nightfall played skip turn. echoback was skipped
top red skip · 3 cards in hand · attack       <- Tit for Tat retaliating
✓ said: rude! (fair, but rude)
```

`echo` would have been the obvious codename for Tit for Tat, but that name is
taken on the site — `node tools/check-names.mjs` checks a list of names against
the real login screen before you build a roster on them.

`linux/bots-strategy.conf` is a twelve-bot roster for `setup-omarchy.sh`: six
self-playing pairs, each a matchup worth watching (the mirror against the
brute, forgiveness against a sneak, the grim trigger against a coin flip).

## Table chat

With `--chat` a bot talks at the table — [chat.js](chat.js). Two rules are
built in:

- **It says it is a bot.** The opening line discloses it, so nobody at the
  table is talking to something they take for a person.
- **It states no facts.** A bot has no idea what happened today, so it asks
  open questions about games instead of inventing news at strangers.

Volume is capped at one line per 45 seconds and six per match, which keeps it
from reading as spam. It greets the table, reacts when it takes a penalty or
lands one, drops in small talk every seventh turn, and says gg at the end.

`--llm http://127.0.0.1:11434` writes those lines with a local ollama model
instead of the canned ones, falling back to canned on any error. ollama binds
localhost only, so this is for bots running *on* the machine with ollama — on
omarchy, not for a Windows bot reaching across the network.

The 12-bot roster uses canned chat: even a 135M model took 30–60 seconds or
timed out on the loaded two-core box, against a 5-second reply budget.

After three consecutive failures or timeouts, chat uses canned lines for
10 minutes before retrying the model. A successful reply resets the breaker.

## Scores and the private scoreboard

Every finished match appends a line to `logs/scores.jsonl`: bot, strategy,
result, turns, opponents and the chat it produced. A match that ends without a
winner (time limit, table closed) is recorded too, so nothing said is lost.
[scores.js](scores.js) reads it back and tallies win rates.

```bash
node tools/build-score-page.mjs     # -> reports/scoreboard.html
```

The page asks for a password before it shows anything. That hides the contents
from a glance and nothing more: it is a static file, so whoever can open it can
read its source and the data inside. What keeps it private is not sharing it.

## Sending a summary to omarchy

```powershell
.\tools\summarize-to-omarchy.ps1
```

Builds a digest of the scores and recent table chat, scps it to
`~/uno-cli/reports/` on omarchy, and has the small local model there write the
prose summary. The model runs over SSH rather than being called from Windows,
because ollama listens on localhost only — nothing on the box needs changing.

Pass `-Local` to write the digest under `logs\` without SSH, SCP, or a model.

## Tests

Run `npm test` for strategy, score, and chat tests, including the LLM circuit
breaker. The suite needs no network or browser.

Other npm scripts: `npm run strategies` lists the strategies, `npm run scores`
builds the private scoreboard, and `npm run names` checks bot names.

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

## Bots on a Linux box (Omarchy)

### Choose a roster

`linux/setup-omarchy.sh` installs the selected roster as `systemd --user`
services. `bots-2.conf` (the default) runs Echoback and Nightfall; set
`CONFIG=bots.conf` for eight bots or `CONFIG=bots-strategy.conf` for twelve.
The default is two because twelve bots spawned 84 Chromium processes on
the two-core box.

Re-running setup stops and disables bots outside the selected roster and
removes their per-bot environment files. Set `KEEP_EXTRA=1` to leave them alone.

The eight-bot `bots.conf` roster contains:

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

Edit the selected roster file to change the roster or flags. Use one `name|flags`
entry per line; blank lines and lines beginning with `#` are ignored. Preview
the flags, start order, and any retirements without installing anything or
changing systemd state:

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
   CONFIG=bots.conf bash ~/uno-cli/linux/setup-omarchy.sh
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
