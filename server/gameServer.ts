import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { randomBytes, randomInt } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ANIM_GRACE_MS,
  BASE_HP,
  MAX_LOADOUT,
  RECONNECT_GRACE_MS,
  REMATCH_GRACE_MS,
  TURN_MS,
  WEAPONS,
  WIND_DEFAULT_MAX,
  clampAngle,
  clampPower,
  clampRefine,
  isWeaponId,
} from '../shared/weapons.ts';
import { sanitizeCosmetic } from '../shared/cosmetics.ts';
import { applyShot, createMatch, hasAmmoFor, nextWind, passTurn } from '../shared/sim.ts';
import { getAttackMode, isAttackModeId } from '../shared/energy.ts';
import { WALK_MAX_STEPS_PER_MSG, walkAnt } from '../shared/walk.ts';
import { PVP_REWARDS } from '../shared/progress.ts';
import type {
  BattleReward,
  ClientMsg,
  CosmeticConfig,
  MatchEndInfo,
  MatchPlayer,
  MatchSnapshot,
  MatchState,
  MatchWinner,
  NetPlayer,
  NetProfile,
  ServerMsg,
  Shot,
  ShotBroadcast,
  TurnInfo,
  WeaponId,
} from '../shared/types.ts';
import { Store, cleanName, isValidPlayerId } from './store.ts';

export interface GameServerOptions {
  port?: number;
  host?: string;
  dbPath?: string | null;
  staticDir?: string | null;
  turnMs?: number;
  graceMs?: number;
  reconnectGraceMs?: number;
  /** Lama room ditahan setelah match selesai agar kedua pemain bisa rematch. */
  rematchGraceMs?: number;
}

export interface GameServerHandle {
  server: http.Server;
  store: Store;
  port: number;
  close(): Promise<void>;
}

interface Room {
  code: string;
  players: Client[];
  match: MatchCtx | null;
  createdAt: number;
}

interface MatchCtx {
  id: string;
  room: Room;
  state: MatchState;
  clients: [Client, Client];
  graceUntil: number;
  deadlineAt: number;
  turnTimer: NodeJS.Timeout | null;
  /** Timer pembubaran room setelah match selesai (selama masa tunggu rematch). */
  rematchTimer: NodeJS.Timeout | null;
  turnToken: string;
  ended: boolean;
  result: MatchEndInfo | null;
  rematchVotes: [boolean, boolean];
  disconnectedAt: [number | null, number | null];
  graceTimers: [NodeJS.Timeout | null, NodeJS.Timeout | null];
  firstActive: 0 | 1;
}

interface Client {
  connId: number;
  ws: WebSocket;
  profile: NetProfile | null;
  rating: number;
  state: 'idle' | 'queued' | 'inRoom' | 'inMatch';
  room: Room | null;
  match: MatchCtx | null;
  alive: boolean;
  msgWindowStart: number;
  msgCount: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
};

export function createGameServer(opts: GameServerOptions = {}): Promise<GameServerHandle> {
  const turnMs = opts.turnMs ?? TURN_MS;
  const graceMs = opts.graceMs ?? ANIM_GRACE_MS;
  const reconnectGraceMs = opts.reconnectGraceMs ?? RECONNECT_GRACE_MS;
  const rematchGraceMs = opts.rematchGraceMs ?? REMATCH_GRACE_MS;
  const store = new Store(opts.dbPath ?? null);
  const staticDir = opts.staticDir ? path.resolve(opts.staticDir) : null;

  const rooms = new Map<string, Room>();
  const matches = new Map<string, MatchCtx>();
  const queue: Client[] = [];
  const allClients = new Set<Client>();
  let connSeq = 0;

  const now = () => Date.now();

  // ===== Util =====
  function send(client: Client | null | undefined, msg: ServerMsg): void {
    if (!client || !client.alive) return;
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(JSON.stringify(msg));
      } catch {
        // abaikan
      }
    }
  }

  function sendError(client: Client, code: string, message: string): void {
    send(client, { type: 'errorMsg', code, message });
  }

  function sendHello(client: Client): void {
    const profile = client.profile;
    if (!profile) return;
    const p = store.getPlayer(profile.playerId);
    const g = store.getGuildOfPlayer(profile.playerId);
    send(client, {
      type: 'hello',
      playerId: profile.playerId,
      rating: p?.rating ?? 1000,
      guildId: g?.id ?? null,
      guildTag: g?.tag ?? null,
    });
  }

  function broadcast(ctx: MatchCtx, msg: ServerMsg): void {
    send(ctx.clients[0], msg);
    send(ctx.clients[1], msg);
  }

  function randomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 5; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    return 'R' + randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  }

  function newMatchId(): string {
    return 'm_' + randomBytes(6).toString('hex');
  }

  // ===== Validasi profil =====
  function parseProfile(raw: unknown): { ok: true; profile: NetProfile } | { ok: false; message: string } {
    if (!raw || typeof raw !== 'object') return { ok: false, message: 'Profil tidak valid.' };
    const r = raw as Record<string, unknown>;
    if (!isValidPlayerId(r.playerId)) return { ok: false, message: 'ID pemain tidak valid.' };
    const name = cleanName(r.name);
    if (!name) return { ok: false, message: 'Nama pemain tidak valid.' };

    const rawLoadout = Array.isArray(r.loadout) ? r.loadout : [];
    const loadout: WeaponId[] = [];
    for (const w of rawLoadout) {
      if (isWeaponId(w) && !loadout.includes(w)) loadout.push(w);
    }
    if (loadout.length < 1 || loadout.length > MAX_LOADOUT) {
      return { ok: false, message: `Loadout harus berisi 1–${MAX_LOADOUT} senjata.` };
    }

    const upgrades: Partial<Record<WeaponId, number>> = {};
    if (r.upgrades && typeof r.upgrades === 'object') {
      for (const [k, v] of Object.entries(r.upgrades as Record<string, unknown>)) {
        if (isWeaponId(k)) upgrades[k] = clampRefine(v as number);
      }
    }
    const level = Math.max(1, Math.min(99, Math.floor(Number(r.level) || 1)));
    const cosmetic: CosmeticConfig = sanitizeCosmetic(r.cosmetic);

    const player = store.upsertPlayer(r.playerId, name);
    return {
      ok: true,
      profile: {
        playerId: r.playerId,
        name: player.name,
        level,
        loadout,
        upgrades,
        cosmetic,
      },
    };
  }

  function toMatchPlayer(profile: NetProfile): MatchPlayer {
    const guild = store.getGuildOfPlayer(profile.playerId);
    return {
      id: profile.playerId,
      name: profile.name,
      guildTag: guild?.tag,
      level: profile.level,
      loadout: [...profile.loadout],
      upgrades: { ...profile.upgrades },
      cosmetic: { ...profile.cosmetic },
      scale: 1,
    };
  }

  function toNetPlayer(profile: NetProfile): NetPlayer {
    const guild = store.getGuildOfPlayer(profile.playerId);
    const p = store.getPlayer(profile.playerId);
    return {
      id: profile.playerId,
      name: profile.name,
      level: profile.level,
      guildTag: guild?.tag,
      rating: p?.rating ?? 1000,
      cosmetic: { ...profile.cosmetic },
      scale: 1,
    };
  }

  // ===== Turn & match =====
  function turnInfo(ctx: MatchCtx): TurnInfo {
    const t = now();
    return {
      active: ctx.state.active,
      wind: ctx.state.wind,
      turn: ctx.state.turn,
      remainingMs: Math.max(0, ctx.deadlineAt - t),
      graceMs: Math.max(0, ctx.graceUntil - t),
    };
  }

  function tokenOf(ctx: MatchCtx): string {
    return `${ctx.state.turn}:${ctx.state.active}:${ctx.deadlineAt}`;
  }

  function clearTurnTimer(ctx: MatchCtx): void {
    if (ctx.turnTimer) {
      clearTimeout(ctx.turnTimer);
      ctx.turnTimer = null;
    }
  }

  function scheduleTurnTimer(ctx: MatchCtx): void {
    clearTurnTimer(ctx);
    ctx.turnToken = tokenOf(ctx);
    const token = ctx.turnToken;
    const delay = Math.max(0, ctx.deadlineAt - now());
    ctx.turnTimer = setTimeout(() => {
      ctx.turnTimer = null;
      if (ctx.ended) return;
      if (ctx.turnToken !== token) return;
      // Waktu habis: lewati giliran (energi semut yang baru aktif diisi penuh).
      const skipped = ctx.state.active;
      passTurn(ctx.state);
      ctx.graceUntil = now();
      ctx.deadlineAt = ctx.graceUntil + turnMs;
      scheduleTurnTimer(ctx);
      broadcast(ctx, {
        type: 'turnPassed',
        matchId: ctx.id,
        turn: turnInfo(ctx),
        skipped,
        ants: [{ ...ctx.state.ants[0] }, { ...ctx.state.ants[1] }],
      });
    }, delay);
  }

  function clearGraceTimers(ctx: MatchCtx): void {
    for (const i of [0, 1] as const) {
      if (ctx.graceTimers[i]) {
        clearTimeout(ctx.graceTimers[i]!);
        ctx.graceTimers[i] = null;
      }
    }
  }

  function clearRematchTimer(ctx: MatchCtx): void {
    if (ctx.rematchTimer) {
      clearTimeout(ctx.rematchTimer);
      ctx.rematchTimer = null;
    }
  }

  /** Setelah match selesai, room ditahan sebentar untuk rematch lalu dibubarkan otomatis. */
  function scheduleRematchTimer(ctx: MatchCtx): void {
    clearRematchTimer(ctx);
    ctx.rematchTimer = setTimeout(() => {
      ctx.rematchTimer = null;
      const room = ctx.room;
      if (room.match !== ctx) return;
      const clients = [...ctx.clients];
      dissolveRoom(room);
      for (const c of clients) {
        send(c, { type: 'roomClosed', reason: 'Waktu tunggu rematch habis.' });
      }
    }, rematchGraceMs);
  }

  function dissolveRoom(room: Room): void {
    const ctx = room.match;
    if (ctx) {
      ctx.ended = true;
      clearTurnTimer(ctx);
      clearGraceTimers(ctx);
      clearRematchTimer(ctx);
      matches.delete(ctx.id);
    }
    for (const c of room.players) {
      if (c.room === room) c.room = null;
      if (c.match === ctx) c.match = null;
      if (c.state === 'inRoom' || c.state === 'inMatch') c.state = 'idle';
    }
    room.players = [];
    rooms.delete(room.code);
  }

  function rewardFor(winner: MatchWinner, idx: 0 | 1, delta: number, ratingAfter: number): BattleReward {
    const r = winner === 'draw' ? PVP_REWARDS.draw : winner === idx ? PVP_REWARDS.win : PVP_REWARDS.lose;
    return { coins: r.coins, exp: r.exp, ratingDelta: delta, ratingAfter };
  }

  function finalizeMatch(ctx: MatchCtx, winner: MatchWinner, reason: 'ko' | 'forfeit'): MatchEndInfo {
    ctx.ended = true;
    clearTurnTimer(ctx);
    clearGraceTimers(ctx);
    const idA = ctx.clients[0].profile!.playerId;
    const idB = ctx.clients[1].profile!.playerId;
    const res = store.applyMatchResult(idA, idB, winner);
    const info: MatchEndInfo = {
      winner,
      reason,
      ratings: res.ratings,
      delta: res.delta,
      rewards: [
        rewardFor(winner, 0, res.delta[0], res.ratings[0]),
        rewardFor(winner, 1, res.delta[1], res.ratings[1]),
      ],
      guildPoints: res.guildPoints,
    };
    ctx.result = info;
    scheduleRematchTimer(ctx);
    return info;
  }

  function startMatch(room: Room, a: Client, b: Client, o: { rematch: boolean; firstActive: 0 | 1 }): void {
    const prev = room.match;
    if (prev) {
      clearTurnTimer(prev);
      clearGraceTimers(prev);
      clearRematchTimer(prev);
      prev.ended = true;
      matches.delete(prev.id);
    }
    const seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
    const pa = a.profile!;
    const pb = b.profile!;
    const state = createMatch(seed, toMatchPlayer(pa), toMatchPlayer(pb), {
      hp: [BASE_HP, BASE_HP],
      windMax: WIND_DEFAULT_MAX,
    });
    state.active = o.firstActive;
    state.wind = nextWind(seed, 0, WIND_DEFAULT_MAX);
    const t0 = now();
    const ctx: MatchCtx = {
      id: newMatchId(),
      room,
      state,
      clients: [a, b],
      graceUntil: t0,
      deadlineAt: t0 + turnMs,
      turnTimer: null,
      rematchTimer: null,
      turnToken: '',
      ended: false,
      result: null,
      rematchVotes: [false, false],
      disconnectedAt: [null, null],
      graceTimers: [null, null],
      firstActive: o.firstActive,
    };
    room.match = ctx;
    room.players = [a, b];
    matches.set(ctx.id, ctx);
    for (const [idx, c] of [a, b].entries()) {
      c.state = 'inMatch';
      c.room = room;
      c.match = ctx;
      c.rating = store.getPlayer(c.profile!.playerId)?.rating ?? 1000;
      void idx;
    }
    scheduleTurnTimer(ctx);
    const turn = turnInfo(ctx);
    const players: [NetPlayer, NetPlayer] = [toNetPlayer(pa), toNetPlayer(pb)];
    const loadouts = [
      { loadout: [...state.players[0].loadout], upgrades: { ...state.players[0].upgrades }, ammo: { ...state.ammo[0] } },
      { loadout: [...state.players[1].loadout], upgrades: { ...state.players[1].upgrades }, ammo: { ...state.ammo[1] } },
    ] as const;
    const base = {
      type: 'matchStart' as const,
      matchId: ctx.id,
      seed,
      windMax: WIND_DEFAULT_MAX,
      players,
      loadouts: [loadouts[0], loadouts[1]] as [
        { loadout: WeaponId[]; upgrades: Partial<Record<WeaponId, number>>; ammo: Record<string, number> },
        { loadout: WeaponId[]; upgrades: Partial<Record<WeaponId, number>>; ammo: Record<string, number> },
      ],
      hp: [state.ants[0].maxHp, state.ants[1].maxHp] as [number, number],
      turn,
      rematch: o.rematch,
    };
    send(a, { ...base, you: 0 });
    send(b, { ...base, you: 1 });
  }

  function makeRoom(players: Client[], code?: string): Room {
    const room: Room = { code: code ?? randomCode(), players, match: null, createdAt: now() };
    rooms.set(room.code, room);
    return room;
  }

  // ===== Matchmaking =====
  function removeFromQueue(client: Client): void {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i] === client) queue.splice(i, 1);
    }
  }

  function pruneQueue(): void {
    for (let i = queue.length - 1; i >= 0; i--) {
      const c = queue[i]!;
      if (!c.alive || c.state !== 'queued') queue.splice(i, 1);
    }
  }

  function notifyQueuePositions(): void {
    pruneQueue();
    queue.forEach((c, i) => send(c, { type: 'queued', position: i + 1 }));
  }

  function tryPairQueue(): void {
    pruneQueue();
    let paired = true;
    while (paired) {
      paired = false;
      for (let i = 0; i < queue.length && !paired; i++) {
        for (let j = i + 1; j < queue.length; j++) {
          const a = queue[i]!;
          const b = queue[j]!;
          if (a.profile!.playerId === b.profile!.playerId) continue;
          queue.splice(j, 1);
          queue.splice(i, 1);
          const room = makeRoom([a, b]);
          for (const c of [a, b]) {
            c.state = 'inRoom';
            c.room = room;
          }
          startMatch(room, a, b, { rematch: false, firstActive: 0 });
          paired = true;
          break;
        }
      }
    }
    notifyQueuePositions();
  }

  // ===== Handler pesan =====
  function leaveRoom(client: Client, notifySelf = true): void {
    removeFromQueue(client);
    if (client.state === 'queued') {
      client.state = 'idle';
      if (notifySelf) send(client, { type: 'roomLeft' });
      notifyQueuePositions();
      return;
    }
    const room = client.room;
    if (!room) {
      client.state = 'idle';
      if (notifySelf) send(client, { type: 'roomLeft' });
      return;
    }
    const ctx = room.match;
    if (ctx && !ctx.ended) {
      // Menyerah / keluar saat match berjalan → forfeit.
      const idx = ctx.clients[0] === client ? 0 : 1;
      const winner = (1 - idx) as 0 | 1;
      const info = finalizeMatch(ctx, winner, 'forfeit');
      const opp = ctx.clients[winner];
      send(opp, { type: 'matchEnd', matchId: ctx.id, data: info });
      const peers = [...ctx.clients];
      dissolveRoom(room);
      for (const c of peers) {
        if (c === client) {
          if (notifySelf) send(c, { type: 'roomLeft' });
        } else {
          send(c, { type: 'roomLeft' });
        }
      }
      return;
    }
    // Match sudah selesai / masih di lobby → bubarkan room untuk semua.
    const peers = new Set<Client>([...room.players, ...(ctx ? ctx.clients : [])]);
    const oppWasWaiting = ctx ? ctx.rematchVotes.some((v, i) => v && ctx.clients[i] !== client) : false;
    dissolveRoom(room);
    for (const c of peers) {
      if (c === client) {
        if (notifySelf) send(c, { type: 'roomLeft' });
      } else if (ctx && ctx.ended && ctx.result) {
        send(c, { type: oppWasWaiting ? 'rematchDeclined' : 'roomClosed', reason: 'Lawan meninggalkan room.' } as ServerMsg);
      } else {
        send(c, { type: 'roomClosed', reason: 'Lawan meninggalkan room.' });
      }
    }
  }

  function handleQueue(client: Client, msg: Extract<ClientMsg, { type: 'queue' }>): void {
    if (client.match && !client.match.ended) {
      sendError(client, 'IN_MATCH', 'Selesaikan pertandinganmu dulu sebelum mencari lawan baru.');
      return;
    }
    const parsed = parseProfile(msg.profile);
    if (!parsed.ok) {
      sendError(client, 'BAD_PROFILE', parsed.message);
      return;
    }
    if (client.room || client.state !== 'idle') leaveRoom(client, false);
    client.profile = parsed.profile;
    sendHello(client);
    client.state = 'queued';
    removeFromQueue(client);
    queue.push(client);
    notifyQueuePositions();
    tryPairQueue();
  }

  function handleCreateRoom(client: Client, msg: Extract<ClientMsg, { type: 'createRoom' }>): void {
    if (client.match && !client.match.ended) {
      sendError(client, 'IN_MATCH', 'Selesaikan pertandinganmu dulu.');
      return;
    }
    const parsed = parseProfile(msg.profile);
    if (!parsed.ok) {
      sendError(client, 'BAD_PROFILE', parsed.message);
      return;
    }
    if (client.room || client.state !== 'idle') leaveRoom(client, false);
    client.profile = parsed.profile;
    sendHello(client);
    const room = makeRoom([client]);
    client.room = room;
    client.state = 'inRoom';
    send(client, { type: 'roomCreated', code: room.code });
  }

  function handleJoinRoom(client: Client, msg: Extract<ClientMsg, { type: 'joinRoom' }>): void {
    if (client.match && !client.match.ended) {
      sendError(client, 'IN_MATCH', 'Selesaikan pertandinganmu dulu.');
      return;
    }
    const parsed = parseProfile(msg.profile);
    if (!parsed.ok) {
      sendError(client, 'BAD_PROFILE', parsed.message);
      return;
    }
    const code = String(msg.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,6}$/.test(code)) {
      sendError(client, 'BAD_CODE', 'Kode room harus 5 huruf/angka.');
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      sendError(client, 'ROOM_NOT_FOUND', `Room ${code} tidak ditemukan. Periksa lagi kodenya.`);
      return;
    }
    if (room.players.length >= 2 || room.match) {
      sendError(client, 'ROOM_FULL', 'Room sudah penuh.');
      return;
    }
    if (room.players[0]?.profile?.playerId === parsed.profile.playerId) {
      sendError(client, 'SAME_PLAYER', 'Kamu tidak bisa bergabung ke room milikmu sendiri.');
      return;
    }
    if (client.room || client.state !== 'idle') leaveRoom(client, false);
    client.profile = parsed.profile;
    const host = room.players[0]!;
    room.players.push(client);
    client.room = room;
    client.state = 'inRoom';
    send(host, { type: 'roomJoined', code: room.code, players: [toNetPlayer(host.profile!), toNetPlayer(client.profile!)] });
    send(client, { type: 'roomJoined', code: room.code, players: [toNetPlayer(host.profile!), toNetPlayer(client.profile!)] });
    startMatch(room, host, client, { rematch: false, firstActive: 0 });
  }

  function handleMove(client: Client, msg: Extract<ClientMsg, { type: 'move' }>): void {
    const ctx = client.match;
    if (!ctx || ctx.ended) {
      sendError(client, 'NO_MATCH', 'Tidak sedang dalam pertandingan.');
      return;
    }
    const idx = ctx.clients[0] === client ? 0 : ctx.clients[1] === client ? 1 : -1;
    if (idx < 0) {
      sendError(client, 'NO_MATCH', 'Tidak sedang dalam pertandingan.');
      return;
    }
    const state = ctx.state;
    if (state.winner !== null) return;
    if (state.active !== idx) {
      sendError(client, 'NOT_YOUR_TURN', 'Bukan giliranmu.');
      return;
    }
    const dir = msg.dir === -1 || msg.dir === 1 ? msg.dir : 0;
    const stepsRaw = Number(msg.steps);
    if (dir === 0 || !Number.isFinite(stepsRaw) || stepsRaw < 1) {
      sendError(client, 'BAD_MOVE', 'Perintah jalan tidak valid.');
      return;
    }
    const steps = Math.max(1, Math.min(WALK_MAX_STEPS_PER_MSG, Math.floor(stepsRaw)));
    const res = walkAnt(state.grid, state.ants, idx as 0 | 1, dir, steps);
    // Selalu balas dengan state kanonik (walau 0 langkah) agar klien bisa rekonsiliasi.
    broadcast(ctx, {
      type: 'antMoved',
      matchId: ctx.id,
      player: idx as 0 | 1,
      dir,
      steps: res.moved,
      ant: { ...state.ants[idx] },
    });
    if (res.ringOut && state.winner === null) {
      // Semut berjalan ke jurang → ring-out, lawan menang.
      const a0 = state.ants[0].alive;
      const a1 = state.ants[1].alive;
      const winner: MatchWinner = !a0 && !a1 ? 'draw' : !a0 ? 1 : 0;
      state.winner = winner;
      clearTurnTimer(ctx);
      const info = finalizeMatch(ctx, winner, 'ko');
      broadcast(ctx, { type: 'matchEnd', matchId: ctx.id, data: info });
    }
  }

  function handleShoot(client: Client, msg: Extract<ClientMsg, { type: 'shoot' }>): void {
    const ctx = client.match;
    if (!ctx || ctx.ended) {
      sendError(client, 'NO_MATCH', 'Tidak sedang dalam pertandingan.');
      return;
    }
    const idx = ctx.clients[0] === client ? 0 : ctx.clients[1] === client ? 1 : -1;
    if (idx < 0) {
      sendError(client, 'NO_MATCH', 'Tidak sedang dalam pertandingan.');
      return;
    }
    const state = ctx.state;
    if (state.winner !== null) return;
    if (state.active !== idx) {
      sendError(client, 'NOT_YOUR_TURN', 'Bukan giliranmu.');
      return;
    }
    const weaponId = msg.weaponId;
    if (!isWeaponId(weaponId) || !(weaponId in state.ammo[idx]) || !hasAmmoFor(state.ammo[idx], weaponId)) {
      sendError(client, 'NO_AMMO', 'Senjata tidak tersedia atau amunisi habis.');
      return;
    }
    const modeRaw = msg.mode ?? 'normal';
    if (!isAttackModeId(modeRaw)) {
      sendError(client, 'BAD_MODE', 'Tipe serangan tidak dikenal.');
      return;
    }
    const mode = getAttackMode(modeRaw);
    if (state.ants[idx].energy < mode.cost) {
      sendError(client, 'NO_ENERGY', 'Energi tidak cukup untuk tipe serangan itu.');
      return;
    }
    const shot: Shot = {
      angle: Math.round(clampAngle(Number(msg.angle))),
      power: Math.round(clampPower(Number(msg.power))),
      weaponId,
      mode: mode.id,
    };
    const windUsed = state.wind;
    const refine = state.players[idx].upgrades[weaponId] ?? 0;
    clearTurnTimer(ctx);
    const result = applyShot(state, idx, shot);
    const { finalGrid: _finalGrid, ...wire } = result;
    let nextTurn: TurnInfo | null = null;
    let matchEnd: MatchEndInfo | null = null;
    if (state.winner !== null) {
      matchEnd = finalizeMatch(ctx, state.winner, 'ko');
    } else {
      ctx.graceUntil = now() + graceMs;
      ctx.deadlineAt = ctx.graceUntil + turnMs;
      scheduleTurnTimer(ctx);
      nextTurn = turnInfo(ctx);
    }
    const data: ShotBroadcast = {
      shooter: idx as 0 | 1,
      shot,
      wind: windUsed,
      refine,
      extraDamageMul: 1,
      result: wire,
      nextTurn,
      matchEnd,
    };
    broadcast(ctx, { type: 'shotResolved', matchId: ctx.id, data });
  }

  function handleRematch(client: Client): void {
    const ctx = client.match;
    if (!ctx || !ctx.ended) {
      sendError(client, 'NO_MATCH', 'Tidak ada pertandingan untuk diulang.');
      return;
    }
    let idx: 0 | 1;
    if (ctx.clients[0] === client) idx = 0;
    else if (ctx.clients[1] === client) idx = 1;
    else {
      sendError(client, 'NO_MATCH', 'Kamu bukan bagian dari pertandingan ini.');
      return;
    }
    const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
    const other = ctx.clients[otherIdx];
    if (!other || !other.alive || ctx.disconnectedAt[otherIdx] !== null || other.state !== 'inMatch') {
      send(client, { type: 'rematchDeclined' });
      return;
    }
    ctx.rematchVotes[idx] = true;
    send(client, { type: 'rematchWaiting' });
    if (ctx.rematchVotes[0] && ctx.rematchVotes[1]) {
      const a = ctx.clients[0];
      const b = ctx.clients[1];
      if (!a.alive || !b.alive) return;
      ctx.rematchVotes = [false, false];
      const room = ctx.room;
      // Bergantian siapa yang jalan duluan di rematch.
      const nextFirst = (1 - ctx.firstActive) as 0 | 1;
      // Pastikan urutan room.players mengikuti clients
      room.players = [a, b];
      startMatch(room, a, b, { rematch: true, firstActive: nextFirst });
    }
  }

  function handleResume(client: Client, msg: Extract<ClientMsg, { type: 'resume' }>): void {
    const matchId = String(msg.matchId ?? '');
    const playerId = String(msg.playerId ?? '');
    const ctx = matches.get(matchId);
    if (!ctx || ctx.ended) {
      sendError(client, 'MATCH_NOT_FOUND', 'Pertandingan sudah berakhir atau tidak ditemukan.');
      return;
    }
    let idx = -1;
    for (const i of [0, 1] as const) {
      if (ctx.clients[i]?.profile?.playerId === playerId) idx = i;
    }
    if (idx < 0) {
      sendError(client, 'MATCH_NOT_FOUND', 'Kamu bukan bagian dari pertandingan ini.');
      return;
    }
    if (client.match && !client.match.ended) {
      sendError(client, 'ALREADY_IN_MATCH', 'Koneksi ini sedang berada dalam pertandingan lain.');
      return;
    }
    const slot = idx as 0 | 1;
    const old = ctx.clients[slot];
    // Klien lama (jika masih hidup) dilepas dari match agar tidak dobel.
    if (old && old !== client) {
      old.match = null;
      old.room = null;
      if (old.state === 'inMatch') old.state = 'idle';
    }
    if (ctx.graceTimers[slot]) {
      clearTimeout(ctx.graceTimers[slot]!);
      ctx.graceTimers[slot] = null;
    }
    ctx.disconnectedAt[slot] = null;
    ctx.clients[slot] = client;
    client.profile = old?.profile ?? client.profile;
    client.state = 'inMatch';
    client.room = ctx.room;
    client.match = ctx;
    ctx.room.players = [ctx.clients[0], ctx.clients[1]];
    const other = ctx.clients[(1 - slot) as 0 | 1];
    const snapshot: MatchSnapshot = {
      matchId: ctx.id,
      you: slot,
      grid: Array.from(ctx.state.grid),
      ants: [{ ...ctx.state.ants[0] }, { ...ctx.state.ants[1] }],
      ammo: [{ ...ctx.state.ammo[0] }, { ...ctx.state.ammo[1] }],
      turn: turnInfo(ctx),
      winner: ctx.state.winner,
    };
    sendHello(client);
    send(client, { type: 'stateSync', matchId: ctx.id, snapshot });
    send(other, { type: 'opponentBack', matchId: ctx.id });
  }

  function handleMessage(client: Client, raw: string): void {
    // Rate limit sederhana: maks 60 pesan / detik.
    const t = now();
    if (t - client.msgWindowStart > 1000) {
      client.msgWindowStart = t;
      client.msgCount = 0;
    }
    client.msgCount += 1;
    if (client.msgCount > 60) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      sendError(client, 'BAD_MESSAGE', 'Format pesan tidak valid.');
      return;
    }
    if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') {
      sendError(client, 'BAD_MESSAGE', 'Format pesan tidak valid.');
      return;
    }
    const msg = parsed as ClientMsg;
    switch (msg.type) {
      case 'ping':
        send(client, { type: 'pong', t: Number((msg as { t?: unknown }).t) || 0 });
        break;
      case 'queue':
        handleQueue(client, msg);
        break;
      case 'cancelQueue':
      case 'leaveRoom':
        leaveRoom(client, true);
        break;
      case 'createRoom':
        handleCreateRoom(client, msg);
        break;
      case 'joinRoom':
        handleJoinRoom(client, msg);
        break;
      case 'move':
        handleMove(client, msg);
        break;
      case 'shoot':
        handleShoot(client, msg);
        break;
      case 'rematch':
        handleRematch(client);
        break;
      case 'resume':
        handleResume(client, msg);
        break;
      default:
        sendError(client, 'UNKNOWN_TYPE', 'Jenis pesan tidak dikenal.');
    }
  }

  function handleClose(client: Client): void {
    client.alive = false;
    allClients.delete(client);
    removeFromQueue(client);
    notifyQueuePositions();
    const room = client.room;
    if (!room) {
      if (client.state === 'queued') client.state = 'idle';
      return;
    }
    const ctx = room.match;
    const t = now();
    if (ctx && !ctx.ended) {
      const idx = ctx.clients[0] === client ? 0 : ctx.clients[1] === client ? 1 : -1;
      if (idx < 0) return;
      const slot = idx as 0 | 1;
      // Bisa jadi klien ini sudah digantikan oleh koneksi resume; abaikan jika bukan klien aktif.
      if (ctx.clients[slot] !== client) return;
      ctx.disconnectedAt[slot] = t;
      const opp = ctx.clients[(1 - slot) as 0 | 1];
      send(opp, { type: 'opponentLeft', matchId: ctx.id, graceMs: reconnectGraceMs });
      if (ctx.graceTimers[slot]) clearTimeout(ctx.graceTimers[slot]!);
      ctx.graceTimers[slot] = setTimeout(() => {
        ctx.graceTimers[slot] = null;
        if (ctx.ended) return;
        if (ctx.clients[slot] !== client || ctx.disconnectedAt[slot] === null) return;
        const winner = (1 - slot) as 0 | 1;
        const info = finalizeMatch(ctx, winner, 'forfeit');
        send(ctx.clients[winner], { type: 'matchEnd', matchId: ctx.id, data: info });
        // Biarkan room tetap ada agar pemenang bisa membaca hasil & keluar dengan rapi.
      }, reconnectGraceMs);
      return;
    }
    // Match sudah selesai atau masih di lobby → bubarkan room & beri tahu lawan.
    const peers = new Set<Client>([...room.players, ...(ctx ? ctx.clients : [])]);
    const waitingRematch = ctx ? ctx.rematchVotes.some((v, i) => v && ctx.clients[i] !== client) : false;
    dissolveRoom(room);
    for (const c of peers) {
      if (c === client || !c.alive) continue;
      if (ctx && ctx.ended && ctx.result) {
        send(c, waitingRematch ? { type: 'rematchDeclined' } : { type: 'roomClosed', reason: 'Lawan meninggalkan room.' });
      } else {
        send(c, { type: 'roomClosed', reason: 'Lawan meninggalkan room.' });
      }
    }
  }

  // ===== HTTP =====
  function json(res: http.ServerResponse, status: number, body: unknown): void {
    const data = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(data),
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  }

  function readBody(req: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 16 * 1024) {
          reject(new Error('too_large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
        } catch {
          reject(new Error('bad_json'));
        }
      });
      req.on('error', () => reject(new Error('req_error')));
    });
  }

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const method = req.method ?? 'GET';
    const p = url.pathname;
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      });
      res.end();
      return;
    }
    try {
      if (method === 'GET' && p === '/api/health') {
        json(res, 200, { ok: true, time: now(), rooms: rooms.size, online: allClients.size });
        return;
      }
      if (method === 'GET' && p === '/api/leaderboard') {
        json(res, 200, store.leaderboard());
        return;
      }
      if (method === 'GET' && p === '/api/guilds') {
        json(res, 200, { guilds: store.listGuilds() });
        return;
      }
      if (method === 'POST' && p === '/api/players/sync') {
        const body = (await readBody(req)) as Record<string, unknown>;
        if (!isValidPlayerId(body.playerId) || !cleanName(body.name)) {
          json(res, 400, { error: 'BAD_PLAYER', message: 'Data pemain tidak valid.' });
          return;
        }
        store.upsertPlayer(body.playerId, body.name as string);
        json(res, 200, { player: store.playerView(body.playerId) });
        return;
      }
      if (method === 'POST' && p === '/api/guilds') {
        const body = (await readBody(req)) as Record<string, unknown>;
        if (!isValidPlayerId(body.playerId)) {
          json(res, 400, { error: 'BAD_PLAYER', message: 'ID pemain tidak valid.' });
          return;
        }
        if (!store.getPlayer(body.playerId)) store.upsertPlayer(body.playerId, 'Semut');
        const r = store.createGuild(body.playerId, String(body.name ?? ''), String(body.tag ?? ''), String(body.tagline ?? ''));
        if (!r.ok) {
          json(res, 400, { error: r.code, message: r.message });
          return;
        }
        json(res, 200, { ok: true, guild: store.getGuildDetail(r.guild.id), player: store.playerView(body.playerId) });
        return;
      }
      const mGuild = /^\/api\/guilds\/([A-Za-z0-9_]+)(?:\/(join|leave))?$/.exec(p);
      if (mGuild) {
        const guildId = mGuild[1]!;
        const action = mGuild[2];
        if (method === 'GET' && !action) {
          const g = store.getGuildDetail(guildId);
          if (!g) {
            json(res, 404, { error: 'NO_GUILD', message: 'Serikat tidak ditemukan.' });
            return;
          }
          json(res, 200, { guild: g });
          return;
        }
        if (method === 'POST' && (action === 'join' || action === 'leave')) {
          const body = (await readBody(req)) as Record<string, unknown>;
          if (!isValidPlayerId(body.playerId)) {
            json(res, 400, { error: 'BAD_PLAYER', message: 'ID pemain tidak valid.' });
            return;
          }
          if (!store.getPlayer(body.playerId)) store.upsertPlayer(body.playerId, 'Semut');
          if (action === 'join') {
            const r = store.joinGuild(body.playerId, guildId);
            if (!r.ok) {
              json(res, 400, { error: r.code, message: r.message });
              return;
            }
            json(res, 200, { ok: true, guild: store.getGuildDetail(guildId), player: store.playerView(body.playerId) });
            return;
          }
          const r = store.leaveGuild(body.playerId);
          if (!r.ok) {
            json(res, 400, { error: r.code, message: r.message });
            return;
          }
          json(res, 200, { ok: true, player: store.playerView(body.playerId) });
          return;
        }
        json(res, 405, { error: 'METHOD', message: 'Metode tidak didukung.' });
        return;
      }
      json(res, 404, { error: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' });
    } catch (err) {
      const code = (err as Error).message;
      if (code === 'too_large' || code === 'bad_json') {
        json(res, 400, { error: 'BAD_BODY', message: 'Body permintaan tidak valid.' });
      } else {
        console.error('[api] error:', err);
        json(res, 500, { error: 'SERVER', message: 'Terjadi kesalahan server.' });
      }
    }
  }

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
    if (!staticDir) {
      json(res, 404, { error: 'NOT_FOUND', message: 'Halaman tidak ditemukan.' });
      return;
    }
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      rel = '/';
    }
    if (rel === '/' || rel === '') rel = '/index.html';
    const safeRel = path.normalize(rel).replace(/^([/\\])+/, '');
    let filePath = path.resolve(staticDir, safeRel);
    if (!filePath.startsWith(staticDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback untuk path tanpa ekstensi
      if (!path.extname(safeRel)) {
        filePath = path.join(staticDir, 'index.html');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] ?? 'application/octet-stream';
    const data = fs.readFileSync(filePath);
    const headers: Record<string, string | number> = { 'Content-Type': type, 'Content-Length': data.length };
    if (ext === '.html') headers['Cache-Control'] = 'no-cache';
    else if (filePath.includes(`${path.sep}assets${path.sep}`)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    res.writeHead(200, headers);
    res.end(data);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      void handleApi(req, res, url);
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
      return;
    }
    res.writeHead(405);
    res.end('Method Not Allowed');
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', (ws) => {
    const client: Client = {
      connId: ++connSeq,
      ws,
      profile: null,
      rating: 1000,
      state: 'idle',
      room: null,
      match: null,
      alive: true,
      msgWindowStart: 0,
      msgCount: 0,
    };
    allClients.add(client);
    ws.on('message', (data) => {
      try {
        handleMessage(client, data.toString());
      } catch (err) {
        console.error('[ws] error saat memproses pesan:', err);
        sendError(client, 'SERVER', 'Terjadi kesalahan server.');
      }
    });
    ws.on('close', () => handleClose(client));
    ws.on('error', () => {
      // 'close' akan menyusul
    });
  });

  // Bersihkan room/match lama secara berkala (mencegah kebocoran memori).
  const cleanupInterval = setInterval(() => {
    const t = now();
    for (const room of [...rooms.values()]) {
      const ctx = room.match;
      const idleFor = t - room.createdAt;
      if (!ctx && room.players.length < 2 && idleFor > 30 * 60 * 1000) {
        for (const c of room.players) {
          c.room = null;
          if (c.state === 'inRoom') c.state = 'idle';
        }
        rooms.delete(room.code);
      } else if (ctx?.ended && idleFor > 60 * 60 * 1000) {
        dissolveRoom(room);
      }
    }
  }, 5 * 60 * 1000);
  cleanupInterval.unref?.();

  function close(): Promise<void> {
    clearInterval(cleanupInterval);
    for (const ctx of matches.values()) {
      clearTurnTimer(ctx);
      clearGraceTimers(ctx);
      clearRematchTimer(ctx);
    }
    for (const room of rooms.values()) {
      if (room.match) clearRematchTimer(room.match);
    }
    for (const c of allClients) {
      try {
        c.ws.terminate();
      } catch {
        // abaikan
      }
    }
    allClients.clear();
    return new Promise((resolve) => {
      wss.close(() => {
        server.close(() => resolve());
        // Pastikan koneksi keep-alive tidak menggantung.
        server.closeAllConnections?.();
      });
    });
  }

  const host = opts.host ?? '0.0.0.0';
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 8787, host, () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, store, port: addr.port, close });
    });
  });
}
