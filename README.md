# NovaConnect

The phone app for Nova. Pair it with a NovaCode session (`/remote start mobile`) or with
NovaDesk, follow the conversation live, send Nova messages and approve its tool calls from
your phone, on any Wi-Fi or mobile data network.

Built with Expo SDK 58 (React Native 0.88, Expo Router). Runs on Android, iOS and the web.

## Run it

```sh
npm install --legacy-peer-deps
npx expo start
```

Open the project in **Expo Go** on your phone (scan the QR code Expo prints), or make a
development build with `npx expo run:android` / `npx expo run:ios`. `npx expo start --web`
runs it in a browser.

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

- **Boot press:** the emblem is struck above the wordmark while the app states what it is
  really doing: pairing found, host answering, session opened.
- **Session:** the live conversation (Markdown with headings, lists, code and tool calls),
  a working / fault status line, a composer that keeps your draft if sending fails, pull to
  refresh, and long-press to copy a message. New entries strike in; history is drawn still.
- **Tasks (NovaDesk):** the task list with live chips, a new task, and Stop for a running task.
  A NovaCode host has one session and opens it directly.
- **Approvals:** when Nova asks before running a tool, the request appears above the
  composer with Approve and Reject.
- **Settings:** saved computers with live presence (online, offline, reconnecting), pairing
  another, removing one, appearance (System, Dark, Light), and what the connection is and is not.
- Polling pauses while the app is in the background; the relay connection reconnects with
  backoff and resumes.

## Design

The app follows `../DESIGN.md` (Phosphor), translated to the phone:

- **Palette:** phosphor's eight roles, in a dark plate and a light one (`src/lib/theme.tsx`).
  Red and the live dot are signals only.
- **Type:** Instrument Serif for titles and die headers, Geist Mono for everything else.
- **Shape:** radius 0; depth is rule weight (1px hairlines, 2px plate edges), never shadow.
- **Motion:** one verb, strike and settle (`src/lib/motion.ts`). Plates press slower than rows,
  rows slower than chips. Entrances are staggered, and nothing moves under reduced motion.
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
src/app/            screens: start (boot press), pair, tasks, task/[id], settings
src/components/     ui (Plate, DieHeader, Chip, Button, LiveDot), Bubble, Markdown, BootPress
src/lib/            api, relay, crypto, identity, pairing, session (saved computers), presence,
                    storage, theme, motion, usePoll, useHostError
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
npm test                       # crypto vectors and link parsing
cd relay && npm test           # relay rules; npm run dev + npm run test:live for the Worker
```

`expo lint` needs `eslint` and `eslint-config-expo`, installed as dev dependencies. Use
`--legacy-peer-deps` when installing: the template pins `react@19.3.0` while some web packages
ask for `19.3.1`.
