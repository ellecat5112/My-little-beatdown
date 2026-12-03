# Online play and networking

Milestone 2 adds real online and LAN play on top of the rollback core from
Milestone 1. This page covers how it fits together, how to host it and what
the server trusts.

```
   Player A (fighter)            Lobby / signaling server            Player B (fighter)
 ┌───────────────────┐   WebSocket  ┌──────────────────────┐  WebSocket ┌───────────────────┐
 │ OnlineService     │◄────────────►│ LobbyServer          │◄──────────►│ OnlineService     │
 │  RollbackSession  │              │  BattleRoom per room │            │  RollbackSession  │
 └────────┬──────────┘              │  signaling relay     │            └─────────┬─────────┘
          │      WebRTC DataChannel │  result reconciler   │                      │
          └─────────────────────────┼──────────────────────┼──────────────────────┘
                (P2P, inputs only)  │  spectator fan-out   │
                                    └──────────┬───────────┘
                                               │ confirmed input stream
                                     ┌─────────▼─────────┐
                                     │ Spectators (0-6)  │
                                     │  SpectatorDriver  │
                                     └───────────────────┘
```

## Pieces

| File | Role |
| --- | --- |
| `shared/net-protocol.ts` | Wire protocol: JSON messages between clients and the server, limits, name sanitising, compatibility check |
| `server/lobbyServer.ts` | Authoritative lobby logic. It doesn't depend on any socket library, so it's unit-testable |
| `server/wsServer.ts` | HTTP + WebSocket listener (`ws` package) and `/health` endpoint |
| `server/main.ts` | Standalone server CLI |
| `src/engine/net/lobby.ts` | `BattleRoom`: Active Ring, Waiting Line, Stands and rotation rules. The server runs one per room |
| `src/engine/net/signalingClient.ts` | Client WebSocket: hello/welcome handshake, automatic ping replies |
| `src/engine/net/rtcLink.ts` | `RtcLink` (WebRTC DataChannel), `RelayTransport` (through the server) and `HybridTransport` |
| `src/engine/net/onlineService.ts` | Client-side state: rooms, room, chat, match setup and transports. Has no UI |
| `src/engine/net/compat.ts` | Content fingerprint: engine version, compiled characters/stages/matchups, sim add-ons |
| `src/engine/modes/onlineDrivers.ts` | `OnlineDriver` (rollback over a real link) and `SpectatorDriver` (delayed playback) |
| `src/game/scenes/online.ts`, `roomScene.ts` | Online menu, room browser, room settings, room lobby, match orchestration |

## A match from start to finish

1. **Room.** Players connect to a server. A player creates a room or joins one
   from the browser or with a 6-character code. The server checks the join
   against the room's compatibility fingerprint, so different content or sim
   add-ons are rejected. Players then choose a fighter, toggle between the
   waiting line and the stands, and ready up.
2. **Start.** When both Active Ring fighters are ready, the server picks the
   seed and the stage (a fixed stage, or random from the host's stage pool).
   It then sends `matchStart` to everyone in the room. Fighters get slot 0 or
   1, and everyone else gets slot −1 (spectator).
3. **Link.** The two fighters open a WebRTC connection. Slot 0 makes the offer,
   and the offer, answer and ICE candidates travel through the server
   (`signal` messages).
   - The DataChannel is negotiated with `ordered: false` and
     `maxRetransmits: 0`. The rollback protocol re-sends unacknowledged inputs
     itself, so one lost packet never delays newer ones.
   - If P2P is not open after 5 s (strict NAT, no TURN), game packets go
     through the server instead (`relay`). This uses the same `Transport`
     interface.
   - `HybridTransport` receives on both paths and sends over P2P whenever it
     is open. The two peers therefore never disagree about which path to use.
4. **Go.** Each fighter reports `peerReady`. Once both have, the server sends
   `matchGo` and both start simulating.
5. **Rollback.** The match runs the Milestone 1 `RollbackSession` with these
   additions:
   - **Time sync.** Every input packet carries the sender's frame and its
     estimate of how far ahead it runs. The side that runs ahead waits a few
     frames, spread out over time. This keeps rollbacks short and symmetric
     even when one player got `matchGo` earlier.
   - **Checksums.** Every 30th confirmed frame is checksummed and exchanged.
     If the confirmed frame jumps several frames at once, every checkpoint
     crossed is still checked.
   - **Silence.** After 0.4 s without packets the screen shows
     "WAITING FOR …", while the session stalls by itself. After 10 s the
     opponent counts as disconnected.
6. **Spectators.** Each fighter uploads confirmed inputs in batches of 6
   frames. The server keeps the first copy that extends the log and fans the
   new frames out to spectators.
   - `SpectatorDriver` plays the stream back delayed by the room's spectator
     delay (default 1.5 s), so playback stays smooth.
   - Late joiners get the whole log and fast-forward through it.
   - Spectators never take part in the input exchange, so 8 players cost the
     fighters nothing.
7. **End.** A fighter only finishes once the final frame is *confirmed*. A
   predicted K.O. can still roll back. Both fighters then report the winner
   and the final checksum.
   - The server applies the room's rotation rule when the reports agree.
   - If they disagree, the match is a desync: no contest, and nobody rotates.
   - After the match, the driver keeps servicing the link for 3 s, so the
     opponent can still confirm its last frames if packets were lost.
8. **Link stats.** Each fighter reports ping, average and maximum rollback and
   stalls. They are shown in the room as connection bars and on the footer
   line.

## What the server trusts

The server never simulates. It routes packets and checks what the two
deterministic peers report.

| Situation | Outcome |
| --- | --- |
| Both report a K.O. with the same winner and the same final checksum | Result applied, rotation runs |
| The reports differ, or either reports `desync` | No contest. Nobody rotates and fighters ready up again |
| A fighter forfeits | The **other** fighter wins. Any winner the forfeiting fighter claims is ignored |
| A fighter leaves or loses its socket mid-match | The opponent wins (`disconnect`) |
| One fighter claims "opponent went silent" | Accepted after 8 s only if the accused player has also gone quiet towards the server. Otherwise no contest |
| Only one report arrives | Accepted after 8 s |
| The fighters never connect | Cancelled after 15 s |

Other limits:

- Names and chat are limited to printable ASCII, 16 and 80 characters.
- Chat is rate-limited to 5 messages per 5 s.
- Messages are capped at 64 KB.
- A server holds at most 64 rooms and 256 clients by default.
- Room passwords are never sent back to clients.

Online wins pay currency like local matches. If the opponent quits in the
first 20 s, the win pays nothing.

## Hosting

**On a LAN, from the desktop app:** go to Main Menu → ONLINE → *Host LAN
Server*. It starts the same server inside the app, on port 7380 by default,
and connects to it. Friends then enter the address it shows, for example
`192.168.1.20`, as their *Server*. The OS firewall may ask for permission the
first time.

**Standalone, on a LAN or the internet:**

```bash
npm run server                                   # build + listen on 0.0.0.0:7380
npm run server:dev -- --port 9000 --name "Friday Night"
node dist-electron/server/main.js --host 0.0.0.0 --port 7380 --name "My Server"
curl http://localhost:7380/health                # {"ok":true,"rooms":..,"clients":..}
```

On the internet, put the server behind a TLS reverse proxy so clients can use
`wss://your.host`. A browser build served over https can only open `wss://`.
The server itself is a single Node process. It keeps no state on disk and
needs no database.

**NAT traversal:**

- The default ICE server is a public STUN server.
- For players behind symmetric NAT, add a TURN server under *ICE Servers* as
  `turn:host:3478|user|password`, or keep *Relay Fallback* on. The relay works
  everywhere but adds the server's round trip.
- On a LAN, P2P connects directly with no STUN or TURN.

## Settings (`settings.json → online`)

| Key | Default | Meaning |
| --- | --- | --- |
| `playerName` | `Player` | Name shown in rooms |
| `serverUrl` | `localhost:7380` | `host[:port]` or a `ws://` / `wss://` URL |
| `iceServers` | `["stun:stun.l.google.com:19302"]` | STUN/TURN entries |
| `relayFallback` | `true` | Tunnel through the server if P2P fails |
| `lanPort` | `7380` | Port used by *Host LAN Server* |
| `netHud` | `true` | Ping and rollback readout in online matches |

Input delay (Settings → Controls, 0–4 frames) is honoured online. Each player
can choose their own.

## Testing

`tests/online.test.ts` covers the following:

- server rules: rooms, rotation, desync, forfeit, disconnect, timeouts,
  spectator fan-out, compatibility, passwords, host hand-over, chat limits
- packet validation and the hybrid transport
- time sync, with a peer that started 0.5 s early
- a full end-to-end match over a real WebSocket server: two fighters on the
  relay transport and a spectator, with the spectator's final world checksum
  matching the fighters'

In a real browser, two Chromium pages connected over an actual WebRTC
DataChannel, played a match, reported matching results and rotated the room.
A third page spectated, including a late join that fast-forwarded through the
backlog.

## Limits in this milestone

- Rings are 1v1. The room model supports rings of 3–4, but those need a
  multi-peer rollback mesh, which is planned for Milestone 4.
- There is no reconnect in the middle of a match. A dropped fighter forfeits
  after 10 s.
- Spectators can't save the replay of a match they watched. Fighters' replays
  save automatically.
- There are no accounts or matchmaking queues yet. Rooms are found by browsing
  or by code.
