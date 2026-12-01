# NovaConnect relay: Nova from anywhere

NovaConnect reaches NovaCode and NovaDesk from any Wi-Fi or mobile data network, with no
VPN app, no port forwarding and nothing on the computer open to the internet. The computer
and the phone each keep one outbound, TLS-encrypted WebSocket to **your** relay, a small
Cloudflare Worker. The relay forwards end-to-end encrypted frames between them. It cannot
read them, and it stores no conversations.

```
phone ──wss──▶  NovaConnect relay  ◀──wss── computer (NovaCode / NovaDesk)
                (Cloudflare Worker,          no listening port; answers the
                 one Durable Object          phone's sealed JSON-RPC calls
                 per computer)
```

The local-network mode (`/remote start mobile --local`, or NovaDesk's "Phone on this
network only") still works for anyone who prefers it.

## Set it up (about five minutes, free)

You need a free Cloudflare account and Node.js 20 or later.

```sh
cd relay
npm install
npx wrangler login      # opens the browser once
npx wrangler deploy
```

`wrangler deploy` prints the relay's address, such as
`https://novaconnect-relay.<you>.workers.dev`. Then:

- **NovaCode:** `/remote start mobile --relay https://novaconnect-relay.<you>.workers.dev`.
  The address is saved, so later `/remote start mobile` is enough. The environment variable
  `NOVACONNECT_RELAY_URL` works too.
- **NovaDesk:** Settings → Connections → "Phone from anywhere". Enter the address and
  choose Connect.

Scan the QR code with NovaConnect (or with the phone's own camera: the
`novaconnect://pair` link opens the app). Both screens show the same six-digit code. Allow
the phone on the computer only if the codes match.

To use your own domain, add a route to `relay/wrangler.jsonc`, for example
`"routes": [{ "pattern": "relay.example.com", "custom_domain": true }]`.

### What it costs

Everything fits Cloudflare's free plan for personal use:

- Durable Objects with SQLite storage are on the free plan. A room stores one row per
  paired phone (an id, a token hash and a last-seen time) and one hash for the computer.
- WebSocket hibernation: idle sockets cost no duration. Keep-alive pings (`"ping"` →
  `"pong"`) are answered by the runtime without waking the object.
- One phone polling an open session about every two seconds is a few thousand billed
  requests a day. The free allowance is 100,000.
- The per-IP connection rate limit is a free binding.

## Commands

| Where | What |
|---|---|
| NovaCode | `/remote start mobile [--relay URL \| --local] [--new-code]`: connect and print a fresh pairing code |
| NovaCode | `/remote devices`: list paired phones, online or offline |
| NovaCode | `/remote revoke <name\|id\|all>`: cut a phone off |
| NovaCode | `/remote stop`: disconnect |
| NovaDesk | Settings → Connections → Phone from anywhere: connect, new code, paired phones, revoke |
| App | Settings → Computers: switch between saved computers, see who is online, remove one |

## Security

### Identities

- **Computer:** a room id (16 random bytes), a relay secret (32 random bytes) and an
  X25519 key pair. NovaCode keeps them in `~/.nova/novaconnect.json` (mode 0600 on
  Unix); NovaDesk keeps them in `novaconnect-relay.json` in its app data folder.
- **Phone:** a device id and an X25519 key pair, made once and kept in the iOS keychain or
  Android keystore (`expo-secure-store`), and per computer a 256-bit relay token.

### Pairing

The QR code carries `novaconnect://pair?v=1&r=<relay>&h=<room>&k=<computer key>&s=<secret>&n=<name>`.
The secret is 32 random bytes, valid for five minutes, and works once. Pairing goes like this:

1. The phone opens a pairing socket and sends its public key and a request sealed under
   `HKDF-SHA256(X25519(phone, computer), salt = secret)`. Inside the request are its name,
   its platform and its new relay token.
2. The computer opens the request. That proves the phone scanned the code: without the
   secret, nobody can make a request that opens, and a bad request does not spend the code.
3. The computer spends the code. Both sides derive the same six-digit code from the shared
   secret. The computer asks its owner (a dialog in NovaCode's TUI or a native NovaDesk
   dialog), showing the phone's name and the code.
4. On "allow", the computer gives the relay the **hash** of the phone's token. Its answer is
   sealed under the pairing key, which proves to the phone that it reached the computer
   that printed the code. A relay that tried to stand in for the computer cannot produce it.

### Sessions

- `key = HKDF-SHA256(ikm = X25519(phone, computer), salt = "novaconnect/v1|<room>|<device>", info = "session")`.
- Each frame is `base64url(nonce12 ‖ ChaCha20-Poly1305(key, nonce, envelope, aad = direction))`,
  where the direction is `d2h` or `h2d`. A frame cannot be reflected back to its sender.
- The envelope is `{ts, id, body}`. Receivers refuse envelopes more than five minutes old
  and ids they have already seen, so a replayed "send this message" runs nothing.
- The body is the same JSON-RPC the local mode serves: `initialize`, `list_tasks`,
  `read_task`, `send_message`, `respond_approval`, and on NovaDesk also `create_task` and
  `interrupt_task`.

The libraries are established and audited:

| Side | Libraries |
|---|---|
| App | `@noble/curves`, `@noble/ciphers`, `@noble/hashes`, with randomness from `expo-crypto` |
| NovaCode | `cryptography` |
| NovaDesk | RustCrypto: `x25519-dalek`, `chacha20poly1305`, `hkdf`, `sha2` |

All three check the same test vectors, so a change on one side that breaks another fails
its tests.

### The relay

- A computer proves it owns its room with its relay secret. The relay keeps only a
  SHA-256 hash of it. The first computer to connect claims a room; room ids are 128 random
  bits made on that computer.
- A phone authenticates with its token. The relay keeps only the hash, which it gets from
  the computer at pairing.
- Phones can only send to their own computer, and only the computer can allow or revoke
  phones.
- Limits: 256 KiB per frame, 20 frames a second per socket (bursts of 60), 10 phones per
  computer, 8 unauthenticated sockets per room, 10 seconds to say hello, three minutes for
  a pairing to be answered, and 30 new connections a minute per IP.
- The relay stores no conversation content. `relay/test/live.test.ts` sends a marker
  through the relay and then checks that it appears nowhere in the relay's storage.
- It sees ids, frame sizes and timing. TLS hides even those from the network.

### Revocation and presence

- **Revoke on the computer** (`/remote revoke`, or NovaDesk's Revoke). This deletes the
  phone's key there. The relay drops the token hash and closes the phone's socket (close
  code `4001`), and the app tells the user the computer no longer accepts this phone.
- **Remove a computer in the app.** The phone unpairs itself (`leave`), and the computer
  sees it disappear.
- **Offline revocation.** A phone the relay still lists but the computer has forgotten is
  revoked the next time the computer connects.
- **Presence.** The relay tells phones when their computer connects or disconnects, and
  tells the computer which phones are online. A call to an offline computer fails at once
  instead of timing out.
- **Reconnection.** Both sides reconnect with backoff: 1 s doubling to 30 s, with ±25 %
  jitter. Both ping every 25 seconds. The phone treats 10 seconds without a pong as a dead
  socket; computers treat 60 seconds of silence as one. A newer socket for the same identity
  replaces the older one (close code `4000`).

### Tool approvals

A turn started from the phone asks for approval on the phone instead of turning on
auto-approve. `read_task` lists the pending tool or plan decisions, and
`respond_approval {taskId, id, approve}` answers one.

- **NovaCode** routes the decision through the same single-use, five-minute approval broker
  as its chat bridges.
- **NovaDesk** answers through its permissions registry, which checks that the task is still
  waiting on that exact request.
- Questions that need typing stay on the computer.

### Threat model, briefly

- **Someone with the relay's address:** cannot connect as a computer or as a phone, and
  cannot read anything.
- **Someone who photographs the QR code:** has at most five minutes and one attempt. The
  computer's owner must still allow the phone after comparing the codes.
- **A malicious or compromised relay:** can drop or delay frames, and can see who talks
  when. It cannot read or forge content, and it cannot impersonate the computer during
  pairing.
- **A stolen phone:** revoke it on the computer. Its key is useless afterwards.

## Protocol (relay frames)

Every frame is a WebSocket text frame holding JSON, at
`wss://<relay>/v1/connect?host=<room>`. A `box` is opaque base64url. The first frame on a
socket says who it is:

| From | Frame | Meaning |
|---|---|---|
| computer | `{t:"hello", role:"host", secret}` | claim or open the room → `{t:"ready", devices:[{id, online, seen}]}` |
| phone | `{t:"hello", role:"device", device, token}` | → `{t:"ready", host: online?}` |
| phone | `{t:"pair", device, key, box}` | forwarded to the computer as `{t:"pair", from, key, box}` |
| computer | `{t:"allow", device, hash}` | register a phone's token hash |
| computer | `{t:"pair-result", to, box? , error?}` | the answer to a pairing socket, which then closes |
| phone | `{t:"msg", box}` | → computer `{t:"msg", from, box}` |
| computer | `{t:"msg", to, box}` | → phone `{t:"msg", box}` |
| computer | `{t:"revoke", device}` | forget a phone, close its socket (4001) |
| phone | `{t:"leave"}` | unpair itself |
| relay | `{t:"presence", host}` / `{t:"presence", devices}` | someone came or went |
| relay | `{t:"undeliverable"}`, `{t:"error", error}` | the other side is offline; a bad or rate-limited frame |
| either | `"ping"` → `"pong"` | keep-alive, answered without waking the relay |

## App protocol (inside the sealed envelopes)

The phone's calls are JSON-RPC `tools/call`s, the same over the relay and on the local
network.

### Both hosts

- `initialize` → `serverInfo.name` (`novacode-cli` or `nova-desktop`), and
  `capabilities.novaconnect` (2 for typed transcripts) and `capabilities.push`.
- `list_tasks` → tasks: NovaCode's sessions, or NovaDesk's tasks.
- `send_message {taskId, text}`.
- `respond_approval {taskId, id, approve}`.

### NovaCode

- `read_task {taskId, since}` → `{items, rev, more, state, approvals}`. Only what changed
  after revision `since`. Each item has `id`, `kind` and `rev`; a deleted item comes as
  `{id, deleted: true}`.
- `read_item {taskId, id}` → a tool's whole output.
- `read_image {id, offset}` → an image in base64 pieces.
- `upload {id?, data}` → photos and voice notes in pieces of 160,000 base64 characters or
  fewer.
- `send_message {images?, audio?}` → attaches the uploads.
- `list_commands` → the slash menu.

While phones are online, the host sends a sealed `{event: {changed: {taskId: rev}}}`,
batched every 250 ms, so the app reads only when something changed.

### NovaDesk

- `read_task {taskId, offset, detail: true}` → messages with ids, including thinking.
- `steer_task`, `queue_message`, `create_task {agent}`, `rename_task`, `pin_task`,
  `archive_task` and `interrupt_task`.

Every answer is clipped to fit one relay frame: tool output to 4,000 characters, with the
whole output available on request.

## Tests

| Where | Command | What |
|---|---|---|
| `relay/` | `npm test` | frame validation, roles, rate limiting, expiry |
| `relay/` | `npm run dev`, then `npm run test:live` | the real Worker in `workerd`: claims, refusals, revocation, presence, size limits, idle timeouts, and that nothing is stored |
| app | `npm test` | the shared crypto vectors, sealing and replay, link parsing |
| NovaCode | `pytest tests/test_novaconnect_relay.py` | vectors, pairing (secret, confirmation, single use, expiry), sealed calls, replay, revocation, phone approvals |
| NovaDesk | `cargo test --lib relay::` | vectors, sealing, addresses, identity |

## Credits

PandaCode's remote-access design (MIT licence, with an attribution requirement) was an
architectural reference: a Worker with one Durable Object per room, hibernating
WebSockets, and X25519 + HKDF + XChaCha20-Poly1305 between devices. No PandaCode code is
used here.
