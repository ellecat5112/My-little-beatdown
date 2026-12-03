/**
 * Standalone lobby / signaling server.
 *
 *   npm run server                       (builds, then listens on 0.0.0.0:7380)
 *   npm run server:dev -- --port 9000    (runs from source)
 *   node dist-electron/server/main.js --port 7380 --host 0.0.0.0 --name "My Server"
 *
 * Environment variables MLB_PORT, MLB_HOST and MLB_SERVER_NAME work too.
 * Put it behind a TLS proxy (wss://) when hosting on the internet.
 */
import { DEFAULT_SERVER_PORT } from '../shared/net-protocol';
import { startLobbyServer } from './wsServer';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const port = Number(arg('port') ?? process.env.MLB_PORT ?? DEFAULT_SERVER_PORT);
  const host = arg('host') ?? process.env.MLB_HOST ?? '0.0.0.0';
  const name = arg('name') ?? process.env.MLB_SERVER_NAME ?? 'Beatdown Server';
  const server = await startLobbyServer({ port, host, name, log: (m) => console.log(m) });
  console.log(`My Little Beatdown lobby server "${server.lobby.name}" listening on ${host}:${server.port}`);
  for (const url of server.lanUrls()) console.log(`  players can connect to ${url}`);
  const stop = () => {
    console.log('shutting down...');
    void server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
