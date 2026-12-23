import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './gameServer.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 8787;
const host = process.env.HOST || '0.0.0.0';
const dbPath = process.env.DB_PATH ?? path.join(root, 'server', 'data', 'db.json');
const staticDir = path.join(root, 'dist');

const handle = await createGameServer({ port, host, dbPath, staticDir });
const shownHost = host === '0.0.0.0' ? 'localhost' : host;

console.log(`🐜 Pejuang Semut server siap!`);
console.log(`   ➜ Buka     : http://${shownHost}:${handle.port}`);
console.log(`   ➜ WebSocket: ws://${shownHost}:${handle.port}/ws`);
console.log(`   ➜ Database : ${dbPath}`);
console.log(`   ➜ Statis   : ${staticDir}`);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.log(`\n[server] ${signal} diterima, mematikan server...`);
  try {
    await handle.close();
  } catch {
    // abaikan
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
