# NovaConnect

The phone app for Nova. Pair it with a NovaCode session (`/remote start mobile`) or with
NovaDesk, follow the conversation live and send Nova messages from your phone.

Built with Expo SDK 58 (React Native 0.88, Expo Router). Runs on Android, iOS and the web.

## Run it

```sh
npm install --legacy-peer-deps
npx expo start
```

Open the project in **Expo Go** on your phone (scan the QR code Expo prints), or make a
development build with `npx expo run:android` / `npx expo run:ios`. `npx expo start --web`
runs it in a browser.

## Pair with NovaCode

1. In NovaCode, run `/remote start mobile`. It prints a QR code and a pairing link.
2. In NovaConnect, tap **Scan the QR code** and point the camera at it, or paste the link.
3. The phone must be on the same Wi-Fi as the computer.

The pairing code is kept in the phone's keychain / keystore (`expo-secure-store`; the
browser's local storage on the web) and survives restarts.
`/remote start mobile --new-code` revokes every paired phone.

## What it does

- **Boot press:** the emblem is struck above the wordmark while the app states what it is
  really doing: pairing found, host answering, session opened.
- **Session:** the live conversation (Markdown with headings, lists, code and tool calls),
  a working / fault status line, a composer that keeps your draft if sending fails, pull to
  refresh, and long-press to copy a message. New entries strike in; history is drawn still.
- **Tasks (NovaDesk):** the task list with live chips, a new task, and Stop for a running task.
  A NovaCode host has one session and opens it directly.
- **Settings:** the host, whether it is reachable (checked every 5 s), pairing with another host,
  unpairing, appearance (System, Dark, Light), and what the connection is and is not.
- Polling pauses while the app is in the background.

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

NovaCode's bridge and NovaDesk serve the same JSON-RPC subset at `POST /mcp`
(`initialize`, `list_tasks`, `read_task`, `send_message`, and on NovaDesk also
`create_task` and `interrupt_task`). Every call carries the pairing code as a bearer
token. The client is `src/lib/api.ts`.

The connection is plain HTTP on your local network. Use it on networks you trust: anyone
who can watch the traffic can read the pairing code. While a phone is connected, NovaCode
auto-approves Nova's tool calls, as it does for its other remote bridges.

## Layout

```
src/app/            screens: start (boot press), pair, tasks, task/[id], settings
src/components/     ui (Plate, DieHeader, Chip, Button, LiveDot), Bubble, Markdown, BootPress
src/lib/            api, pairing, session, storage, theme, motion, usePoll, useHostError
assets/             icon, adaptive icon, splash and emblem, made from the Nova coin
```

## Checks

```sh
npx tsc --noEmit
npx expo lint
npx expo-doctor
```

`expo lint` needs `eslint` and `eslint-config-expo`, installed as dev dependencies. Use
`--legacy-peer-deps` when installing: the template pins `react@19.3.0` while some web packages
ask for `19.3.1`.
