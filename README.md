# NovaConnect

The phone app for Nova. Pair it with a NovaCode session (`/remote start mobile`) or with
NovaDesk, follow the conversation live, send Nova messages and approve its tool calls from
your phone, on any Wi-Fi or mobile data network.

<p>
  <img src="docs/screenshots/code-working.png" width="200" alt="A NovaCode turn: plan, reasoning, a running tool and a subagent">
  <img src="docs/screenshots/code-approval.png" width="200" alt="A tool approval on the phone, with Approve and Reject">
  <img src="docs/screenshots/code-diff.png" width="200" alt="An edit shown as a coloured diff, and the reply">
  <img src="docs/screenshots/desk-tasks.png" width="200" alt="NovaDesk's task drawer">
</p>

Built with Expo SDK 58 (React Native 0.88, Expo Router). Runs on Android, iOS and the web.

## Install on Android

1. On your phone, open the latest release:
   [github.com/Babitdor/NovaConnect/releases/latest](https://github.com/Babitdor/NovaConnect/releases/latest).
2. Download `NovaConnect-<version>.apk` and open it. Android asks once to allow installs
   from your browser or file manager; allow it, then tap **Install**.
3. Open **NovaConnect** (the Nova coin on your home screen) and pair it (below).

The APK is built by Expo's build service from this repository (`eas build --profile
preview`, see `eas.json`). An update is the same steps with the newer APK; your paired
computers stay.

**iPhone:** there is no App Store build yet. Use Expo Go (below) or build it yourself with
`npx expo run:ios`.

## Run it from source

```sh
npm install --legacy-peer-deps
npx expo start
```

Open the project in **Expo Go** on your phone (scan the QR code Expo prints), or make a
development build with `npx expo run:android` / `npx expo run:ios`. `npx expo start --web`
runs it in a browser. In Expo Go the phone shows Expo Go's icon; the Nova coin icon comes
with an installed build.

## Pair from anywhere

1. Deploy your relay once (free, about five minutes): see [docs/relay.md](docs/relay.md).
2. In NovaCode, run `/remote start mobile --relay https://<your-relay>`. In NovaDesk, open
   Settings → Connections → Phone from anywhere. Either one shows a QR code.
3. In NovaConnect, tap **Scan the QR code** (or open the code with the phone's camera).
4. Both screens show the same six-digit code. Allow the phone on the computer.

The phone then works on any network, with no VPN and nothing open on the computer.
Messages are end-to-end encrypted (X25519, HKDF-SHA256, ChaCha20-Poly1305), and the relay
stores no conversations. Pair several computers; Settings → Computers switches between
them and shows which are online. `/remote revoke` (or NovaDesk's Revoke) cuts a phone off.

**Local network only:** `/remote start mobile --local`, or NovaDesk's "Phone on this network
only", prints an `http://…/#token=…` code for a phone on the same Wi-Fi.

Pairings and the phone's identity are kept in the keychain / keystore
(`expo-secure-store`; the browser's local storage on the web).

## What it does

Two tabs in the header, one per kind of computer:

**NovaCode.** Everything the Telegram bridge offers, drawn natively:

- **Sessions.** The main session and every `/session new` tab, as chips. Each has its own
  conversation, like a Telegram topic. A dot marks a session with news since you last looked,
  and a red badge one waiting for an approval (the phone also buzzes).
- **Activity.** A strip over the conversation says what runs besides the reply: subagents,
  the plan's progress, running tools and background tasks. Tap it for the sheet: every
  subagent, the plan, and the computer's background tasks (Ctrl+B, or started by Nova) with
  their live output, Stop and Restart.
- **The live conversation.**
  - Streaming replies (Markdown with headings, lists, code and coloured diffs).
  - Collapsible thinking.
  - Tool calls with their input, output (the full output on request) and edits as diffs.
  - Layouts NovaDesk's agents compose (OpenUI): charts, tables, cards, forms and choice
    buttons in one reply. Charts draw as bars.
  - The plan as a todo card, subagents with live progress, and Team mode's messages
    between agents.
  - Images Nova shows or reads, which open full screen.
- **Questions and approvals.**
  - A question from Nova shows its options as buttons.
  - A tool or plan approval has Approve and Reject, so a phone turn never needs
    auto-approve.
- **The composer.**
  - Type `/` for every slash command and skill NovaCode offers, or open ⌘ ALL to search them.
  - Shortcuts for `/goal`, `/btw`, `/redirect`, `/compact` and `/model`.
  - Attach photos (camera or library) and record voice notes. Voice notes are
    transcribed on the computer with the `voice` extra. The phone records at the
    16 kHz mono speech models read, and the computer loads its model the moment
    the microphone opens, so the words are ready when you stop. A short note goes
    with the message itself, with no separate upload first. On a computer with an
    NVIDIA graphics card, add the `voice-gpu` extra and Whisper runs on the card:
    a sentence in well under a second instead of many seconds on the CPU.
  - While Nova works, a message steers it and Stop ends the turn.
- **Updates.** Over the relay, the computer tells the phone when something changed, so
  updates arrive at once with no busy polling.

**NovaDesk.**

- **A task sidebar.** A slide-in drawer (☰) with search, then Working, Pinned and Tasks.
- **Tasks.** Create a task with an agent picker. Long-press a task to rename, pin or
  archive it.
- **The same rich conversation,** with the harness's thinking and tools, and its tool and
  plan approvals.
- **While a turn runs,** choose Steer (into the running turn) or Queue (after it), or
  Stop it.
- **Live dictation.** The microphone streams to NovaDesk while you talk, and NovaDesk
  turns each phrase into words as you pause. When you stop, only the last phrase is
  left, so the words show up almost at once, however long you spoke. Calls with a bot
  hear you the same way.
- **A bot's files.** The Files tab lists what a bot saved, with its type and when.
  - Images fit the screen and open full screen.
  - Markdown reads formatted, CSV and TSV draw as a grid, JSON is laid out, and code shows
    with line numbers and a wrap switch.
  - Sound plays in a small player.
  - Video, PDFs, office documents and archives open in an app on the phone that can show
    them, and any file can be shared.

**Usage.** A ring at the top right of the NovaCode and NovaDesk headers shows how full the
open session's context window is (or the fullest plan limit). Tap it for every plan: the
5-hour and weekly limits with when they reset, and the last week's tokens and cost; the
refresh button reads them again. It needs a NovaCode or NovaDesk that reads usage; an older
one says to update. Each session's own context needs NovaCode 1.2.166.

**Everywhere.**

- **Saved computers.** Several per tab, with live presence (online, offline,
  reconnecting) and a switcher.
- **Sheets you can throw.** Every sheet and drawer drags from anywhere, stretches when
  pulled past open, ticks when letting go would close it, and keeps the finger's speed.
  A full-screen image swipes away up or down.
- **Motion where you touch.** A sent message grows out of the send button and a reply
  unfurls where the working dots were. Approve or Reject folds the card to its verdict.
  Tool rows unfold and pop their icon when they finish, tabs slide the way you go, the
  mode highlight slides between choices, and the computer chip shakes when it drops.
  Pairing sweeps the viewfinder and blooms green when it works. Reduce motion (yours or
  the phone's) keeps all of it still.
- **Settings.** Pairing, removing a computer, the theme (System, Phosphor, Daylight, Neon,
  Amber, Midnight, Synth, Paper), keeping the screen on while Nova works, and what the
  connection is and is not.
- **The boot press.** It states what is really happening, then opens the tabs.
- **Connection.** Polling pauses in the background, and the relay connection reconnects
  with backoff and resumes. Back in front after a while, the app asks the relay whether
  the connection still lives before using it, replaces a dead one at once, and reads
  whatever changed while it was away.
- **Stay connected in the background** (Android, on by default in Settings, This phone).
  A foreground service (`modules/nova-link`) keeps the app and its relay connection alive
  while you are in another app, with a quiet notification, so the chat keeps up and is
  current when you return. Its ticks send the keep-alive that Android's paused timers
  cannot. Swiping the app away from Recents ends it.

## Screenshots

| | | | |
|---|---|---|---|
| ![Pairing: the six-digit code to compare](docs/screenshots/pair.png) | ![A working turn](docs/screenshots/code-working.png) | ![A phone approval](docs/screenshots/code-approval.png) | ![A diff and the reply](docs/screenshots/code-diff.png) |
| Pairing: compare the code | NovaCode, working | Approve from the phone | Edits as diffs |
| ![Slash commands](docs/screenshots/code-slash.png) | ![NovaDesk chat](docs/screenshots/desk-chat.png) | ![NovaDesk tasks](docs/screenshots/desk-tasks.png) | ![Light mode](docs/screenshots/desk-light.png) |
| `/` lists every command | NovaDesk chat | The task drawer | Light mode |

Taken from the web build against scripted NovaCode and NovaDesk hosts, through a real
relay.

## Design

The app follows `../DESIGN.md` (Phosphor), translated to the phone:

- **Palette:** phosphor's eight roles, in a dark plate and a light one (`src/lib/theme.tsx`).
  Red and the live dot are signals only.
- **Type:** Instrument Serif for titles and die headers, Geist Mono for everything else.
- **Shape:** radius 0; depth is rule weight (1px hairlines, 2px plate edges), never shadow.
- **Motion:** Material 3 Expressive springs (`src/lib/motionTokens.ts`, used through
  `src/lib/motion.ts`). Spatial springs move things and may rebound a little; effects springs
  fade and recolour and never overshoot. All of it runs on the native driver, and nothing moves
  under reduced motion. New chat messages only fade in, so a sent message never slides or bounces.
- **Furniture:** die headers (cyan mono number over a serif title), punched assay chips, and the
  cyan-cornered mount around the QR scanner.
- **Touch:** 44px targets everywhere; text is never smaller than 11px.

## How it talks to the host

NovaCode and NovaDesk serve the same JSON-RPC subset (`initialize`, `list_tasks`,
`read_task`, `send_message`, `respond_approval`, and on NovaDesk also `create_task` and
`interrupt_task`), over either transport:

- **Relay** (`src/lib/relay.ts`, `src/lib/crypto.ts`): calls sealed end to end and forwarded
  by your NovaConnect relay. Protocol and security model: [docs/relay.md](docs/relay.md).
- **Local** (`src/lib/api.ts`): `POST /mcp` on your network with the pairing code as a
  bearer token, in plain HTTP. Use it on networks you trust.

## Layout

```
src/app/            screens: start (boot press), home (the two tabs), pair, settings
src/components/     ui (Plate, DieHeader, Chip, Button, LiveDot), Markdown, BootPress
src/components/chat/  Conversation, ItemRow (every item kind), Composer, ImageView
src/components/panes/ CodePane (sessions), DeskPane (task drawer, new task), shared
src/lib/            api, items (the transcript model), useConversation, relay, crypto, identity,
                    pairing, session (saved computers), presence, storage, theme, motion,
                    usePoll, useHostError
relay/              the NovaConnect relay: a Cloudflare Worker with a Durable Object per computer
docs/relay.md       setup, protocol and security model
tests/              crypto vectors shared with NovaCode and NovaDesk, link parsing
assets/             icon, adaptive icon, splash and emblem, made from the Nova coin
```

## Checks

```sh
npx tsc --noEmit
npx expo lint
npx expo-doctor
npm test                       # crypto vectors, link parsing, the transcript model
cd relay && npm test           # relay rules; npm run dev + npm run test:live for the Worker
```

`expo lint` needs `eslint` and `eslint-config-expo`, installed as dev dependencies. Use
`--legacy-peer-deps` when installing: the template pins `react@19.3.0` while some web packages
ask for `19.3.1`.
