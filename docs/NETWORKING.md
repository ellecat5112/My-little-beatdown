# Online play and networking

Milestone 2 added real online and LAN play on top of the rollback core from
Milestone 1. Milestone 4 extended it to rings of 3–4 fighters (a full mesh of
peer links), mid-match reconnect and drops. This page covers how it fits
together, how to host it and what the server trusts.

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
| `server/downloads.ts` | optional private download page and update files under `/get/<key>/` (`--releases <dir>`, see RELEASING.md) |
| `server/main.ts` | Standalone server CLI |
| `src/engine/net/lobby.ts` | `BattleRoom`: Active Ring, Waiting Line, Stands and rotation rules. The server runs one per room |
| `src/engine/net/signalingClient.ts` | Client WebSocket: hello/welcome handshake, automatic ping replies |
| `src/engine/net/rtcLink.ts` | `RtcLink` (WebRTC DataChannel), `RelayTransport` (through the server) and `HybridTransport` |
| `src/engine/net/transport.ts` | `Transport` interface, `MeshTransport` (one link per peer, for 3–4 fighter rings) and simulated links for tests |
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
2. **Start.** When every Active Ring fighter is ready, the server picks the
   seed and the stage (a fixed stage, or random from the host's stage pool).
   It then sends `matchStart` to everyone in the room, with the ring's rules
   and teams. Fighters get slots 0–3, and everyone else gets slot −1
   (spectator).
3. **Link.** Every pair of fighters opens a WebRTC connection (one link for
   1v1, a full mesh of 3 or 6 links for rings of 3–4). The lower slot makes
   the offer, and the offer, answer and ICE candidates travel through the
   server (`signal` messages addressed with `to`, stamped with `from`).
   - The DataChannel is negotiated with `ordered: false` and
     `maxRetransmits: 0`. The rollback protocol re-sends unacknowledged inputs
     itself, so one lost packet never delays newer ones.
   - If P2P is not open after 5 s (strict NAT, no TURN), game packets go
     through the server instead (`relay`). This uses the same `Transport`
     interface.
   - `HybridTransport` receives on both paths and sends over P2P whenever it
     is open. The two peers therefore never disagree about which path to use.
4. **Go.** Each fighter reports `peerReady`. Once all have, the server sends
   `matchGo` and everyone starts simulating.
5. **Rollback.** The match runs the Milestone 1 `RollbackSession` with these
   additions:
   - **Time sync.** Every input packet carries the sender's frame and its
     estimate of how far ahead it runs. The side that runs ahead waits a few
     frames, spread out over time. This keeps rollbacks short and symmetric
     even when one player got `matchGo` earlier. In a mesh each fighter
     tracks every peer and syncs to the one it is furthest ahead of.
   - **Mesh.** Inputs go to each peer separately (`MeshTransport`), with a
     per-peer acknowledgement, so a lossy link to one player only costs
     re-sends on that link. A frame is confirmed when every live player's
     input for it has arrived.
   - **Checksums.** Every 30th confirmed frame is checksummed and exchanged.
     If the confirmed frame jumps several frames at once, every checkpoint
     crossed is still checked.
   - **Silence.** After 0.4 s without packets the screen names the silent
     player ("WAITING FOR …") while the session stalls by itself. A dropped
     server connection is handled by the reconnect grace period (below); a
     peer that is silent for 30 s although the server still sees it counts
     as disconnected.
6. **Spectators.** Each fighter uploads confirmed inputs in batches of 6
   frames. The server keeps the first copy that extends the log and fans the
   new frames out to spectators.
   - `SpectatorDriver` plays the stream back delayed by the room's spectator
     delay (default 1.5 s), so playback stays smooth.
   - Late joiners get the whole log and fast-forward through it.
   - Spectators never take part in the input exchange, so 8 players cost the
     fighters nothing.
   - Spectators record what they watch. A finished match is saved to
     `replays/` like a fighter's; a match that is cut short (forfeit,
     disconnect, leaving early) is saved as `…_partial.json`. Turn this off
     with *Save Spectated* in the online settings.
7. **End.** A fighter only finishes once the final frame is *confirmed*. A
   predicted K.O. can still roll back. Every fighter then reports the winning
   team and the final checksum.
   - The server applies the room's rotation rule when the reports agree.
   - If they disagree, the match is a desync: no contest, and nobody rotates.
   - After the match, the driver keeps servicing the link for 3 s, so the
     opponent can still confirm its last frames if packets were lost.
8. **Link stats.** Each fighter reports ping, average and maximum rollback and
   stalls. They are shown in the room as connection bars and on the footer
   line.

## Rings of 3–4 fighters

Room settings choose the ring size (2, 3 or 4) and, for 4 fighters, the rules:

| Rules | Fighters | How it plays |
| --- | --- | --- |
| Free-for-all | 3–4 | Everyone against everyone. A K.O.'d pony is out for the round; the last one standing takes it. |
| Teams | 4 | 2v2 on screen at once (slots 0+1 vs 2+3). A team wins the round when both opponents are out. |
| Tag | 4 | 2v2, one pony per team on screen. Interact + Special tags the partner in (3 s cooldown); the benched pony recovers part of its lost health. When the point pony is K.O.'d, the partner comes in automatically. |

The same rules are available offline under **Party Battle** with any mix of
humans (keyboard for P1/P2, gamepads for P3/P4) and CPUs. The rules live in
`MatchConfig.rules` / `teams` / `controls`, so replays and spectators get them
too.

## Reconnect and drops

- **Grace period.** When a fighter's server connection drops mid-match, the
  server marks the seat *away* (`peerAway`) and holds it for 20 s. The others
  see a countdown, and their sessions simply wait for the missing inputs.
- **Resume.** The client keeps a resume token (`welcome.resume`; in
  `localStorage` for 60 s, so a reloaded page or restarted app can use it
  too) and reconnects with `hello.resume`.
  - The server asks the other fighters which of the rejoiner's inputs they
    already hold beyond the confirmed log (`collect` / `known`), then sends
    the rejoiner `matchResume`: the log plus those inputs.
  - A process that was only disconnected re-links and carries on. A fresh
    process fast-forwards through the log and continues from there.
  - The others reset their link state for that peer and build a new WebRTC
    link; the relay covers the gap.
- **Drops.** If the grace period runs out (or a fighter leaves):
  - in a 1v1, the remaining fighter wins by disconnect;
  - in a bigger ring, the server collects the leaver's last inputs from the
    others and sends `peerDropped` with them. Every fighter applies the same
    inputs and then neutral input for the rest of the match, so all of them
    stay in sync. The leaver's pony stands idle. If only one team is left,
    it wins.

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
| `saveSpectatorReplays` | `true` | Save replays of matches watched as a spectator, partial ones too |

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
- rings of 3–4: signal routing, teams, the reconnect grace period, resume
  with the collected inputs, and drops
- end to end: a 3-fighter mesh where one fighter's connection drops and
  another restarts from scratch mid-match, finishing with matching checksums

`tests/rollback.test.ts` runs 3- and 4-peer meshes over simulated lossy links
(including tag rules) and checks every peer ends on the same world.

In a real browser, two Chromium pages connected over an actual WebRTC
DataChannel, played a match, reported matching results and rotated the room.
A third page spectated, including a late join that fast-forwarded through the
backlog.

## Limits

- Teams and tag need exactly 4 fighters. A 3-fighter ring is always FFA.
- A dropped fighter in a 3–4 ring stays on stage as an idle pony. It is not
  replaced by a CPU.
- There are no accounts or matchmaking queues yet. Rooms are found by browsing
  or by code.
