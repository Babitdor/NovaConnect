# NovaConnect

The phone app for Nova. Pair it with a NovaCode session (`/remote start mobile`) or with
NovaDesk, read the conversation live and send Nova messages from your phone.

Built with Expo SDK 58 (React Native 0.88, Expo Router).

## Run it

```sh
npm install
npx expo start
```

Open the project in **Expo Go** on your phone (scan the QR code Expo prints), or build a
development build with `npx expo run:android` / `npx expo run:ios`.

## Pair with NovaCode

1. In NovaCode, run `/remote start mobile`. It prints a QR code and a pairing link.
2. In NovaConnect, tap **Scan the QR code** and point the camera at it, or paste the link.
3. The phone must be on the same Wi-Fi as the computer.

The pairing code is kept in the phone's keychain / keystore (`expo-secure-store`) and
survives restarts. `/remote start mobile --new-code` revokes every paired phone.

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
src/app/            Expo Router screens: start, pair, tasks (NovaDesk), task/[id]
src/components/     Bubble (one transcript entry), Markdown (code fences, inline code)
src/lib/            api (JSON-RPC client), pairing (link parsing), session (secure
                    storage), usePoll (polling that pauses in the background), theme
```

## Checks

```sh
npx tsc --noEmit
npx expo lint
npx expo-doctor
```
