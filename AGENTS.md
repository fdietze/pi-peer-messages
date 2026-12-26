# pi-peer-messages contributor map

Keep this file, `README.md`, and `DESIGN.md` true to the code whenever architecture, interfaces, paths, or commands change.

## Setup and verification

```bash
nix develop
npm ci
npm run ci
```

`npm run ci` checks workflows, types, lint, and every `*.test.ts`. The iroh tests run on loopback with the minimal preset; they need no network. CI publishes successful main pushes; see `docs/publishing.md`.

## Architecture

`extensions/peer-messages/index.ts` is the imperative shell: per session it derives the key, binds the endpoint lazily (single-flight), writes the reachability marker, registers `send_peer_message`, `/peer-address`, `/peer-address-copy` and the message renderer, and closes on `session_shutdown`. State lives in the extension closure, never on `globalThis`, because pi-actor-subagents children share the process.

- `session-secret-key.ts`: HKDF(master key, session id + creation timestamp) → 32-byte key (pure)
- `master-key.ts`: race-free load-or-create of `<agentDir>/pi-peer-messages/master.key`
- `reachability-marker.ts`: which sessions listen on start (pure)
- `wire-protocol.ts`: ALPN, limits, deadline, request/reply codec (pure)
- `peer-endpoint.ts`: iroh I/O: bind, accept loop, per-connection receive, send
- `send-outcome.ts`: `delivered` / `not-delivered` / `unknown`
- `send-to-peers.ts`: parse addresses, send one text to many peers in parallel, one result line per peer
- `peer-message.ts`, `peer-message-renderer.ts`: session custom message and its TUI rendering
- `terminal-safe.ts`: strips control characters from peer-controlled text before it is drawn (pure)

## Compatibility contracts

ALPN `pi-peer-message/0`, the request/reply JSON, the HKDF info string, the master key path, custom message type `peer-message`, marker entry type `peer-address`, tool `send_peer_message`, commands `/peer-address` and `/peer-address-copy`. Changing any of them changes addresses or breaks peers; version deliberately.
