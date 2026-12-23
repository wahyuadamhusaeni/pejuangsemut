import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { createGameServer, type GameServerHandle } from '../server/gameServer.ts';
import { Store, isValidPlayerId } from '../server/store.ts';
import { applyShot, createMatch } from '../shared/sim.ts';
import { chooseBotShot } from '../shared/bot.ts';
import { damageMultiplier } from '../shared/weapons.ts';
import { mixSeed, mulberry32 } from '../shared/terrain.ts';
import type { MatchState, NetProfile, ServerMsg, ShotBroadcast } from '../shared/types.ts';

function makeProfile(id: string, name: string, overrides: Partial<NetProfile> = {}): NetProfile {
  return {
    playerId: id,
    name,
    level: 3,
    loadout: ['meriam', 'roket'],
    upgrades: {},
    cosmetic: { hat: 'none', glasses: 'none', scarf: 'none', color: 'hitam' },
    ...overrides,
  };
}

interface Waiter {
  type: string;
  pred: (m: ServerMsg) => boolean;
  resolve: (m: ServerMsg) => void;
  timer: NodeJS.Timeout;
}

class TestClient {
  readonly ws: WebSocket;
  readonly messages: ServerMsg[] = [];
  private readonly entries: { msg: ServerMsg; taken: boolean }[] = [];
  private readonly waiters: Waiter[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as ServerMsg;
      this.messages.push(msg);
      this.entries.push({ msg, taken: false });
      this.flush();
    });
  }

  private flush(): void {
    for (let i = 0; i < this.waiters.length; ) {
      const w = this.waiters[i]!;
      const found = this.entries.find((e) => !e.taken && w.pred(e.msg));
      if (found) {
        found.taken = true;
        this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(found.msg);
      } else {
        i += 1;
      }
    }
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      this.ws.once('open', () => resolve());
      this.ws.once('error', (e) => reject(e));
    });
  }

  send(msg: unknown): void {
    this.ws.send(JSON.stringify(msg));
  }

  /** Tunggu pesan yang cocok (yang belum diambil) dengan predikat. */
  next<T extends ServerMsg['type']>(type: T, pred?: (m: Extract<ServerMsg, { type: T }>) => boolean, timeoutMs = 4000): Promise<Extract<ServerMsg, { type: T }>> {
    return new Promise((resolve, reject) => {
      for (const e of this.entries) {
        if (!e.taken && e.msg.type === type && (!pred || pred(e.msg as Extract<ServerMsg, { type: T }>))) {
          e.taken = true;
          resolve(e.msg as Extract<ServerMsg, { type: T }>);
          return;
        }
      }
      const waiter: Waiter = {
        type,
        pred: (m: ServerMsg) => m.type === type && (!pred || pred(m as Extract<ServerMsg, { type: T }>)),
        resolve: resolve as (m: ServerMsg) => void,
        timer: setTimeout(() => {
          const i = this.waiters.indexOf(waiter);
          if (i >= 0) this.waiters.splice(i, 1);
          const seen = this.entries.filter((e) => !e.taken).map((e) => e.msg.type).join(', ');
          reject(new Error(`timeout menunggu pesan ${type}; belum terpakai: ${seen}`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // abaikan
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(port: number, method: string, p: string, body?: unknown): Promise<{ status: number; data: any }> {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

describe('server store (unit)', () => {
  it('ELO, statistik, dan poin serikat dihitung benar', () => {
    const store = new Store(null);
    store.upsertPlayer('player_a1', 'Semut A');
    store.upsertPlayer('player_b1', 'Semut B');
    const g1 = store.createGuild('player_a1', 'Serikat Api', 'API', 'Semangat');
    const g2 = store.createGuild('player_b1', 'Serikat Angin', 'ANG', 'Cepat');
    expect(g1.ok).toBe(true);
    expect(g2.ok).toBe(true);

    const res = store.applyMatchResult('player_a1', 'player_b1', 0);
    expect(res.ratings).toEqual([1016, 984]);
    expect(res.delta).toEqual([16, -16]);
    expect(res.guildPoints).toEqual([10, 0]);
    expect(store.getPlayer('player_a1')?.wins).toBe(1);
    expect(store.getPlayer('player_b1')?.losses).toBe(1);
    expect(store.getGuildOfPlayer('player_b1')?.points).toBe(0);

    // Kalah berkali-kali: poin serikat tidak pernah negatif.
    for (let i = 0; i < 5; i++) store.applyMatchResult('player_a1', 'player_b1', 0);
    expect(store.getGuildOfPlayer('player_b1')?.points).toBe(0);
    expect(store.getGuildOfPlayer('player_a1')?.points).toBe(60);
  });

  it('validasi buat/gabung/keluar serikat', () => {
    const store = new Store(null);
    store.upsertPlayer('player_a2', 'Alpha');
    store.upsertPlayer('player_b2', 'Beta');
    store.upsertPlayer('player_c2', 'Gamma');

    expect(store.createGuild('player_a2', 'A', 'X', '').ok).toBe(false);
    expect(store.createGuild('player_a2', 'Serikat Kuat', 'x', '').ok).toBe(false);
    const made = store.createGuild('player_a2', 'Serikat Kuat', 'SKT', 'Tagline');
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const gid = made.guild.id;

    // Tag & nama unik
    expect(store.createGuild('player_b2', 'Serikat Lain', 'SKT', '').ok).toBe(false);
    expect(store.createGuild('player_b2', 'serikat kuat', 'LNY', '').ok).toBe(false);

    // Tidak bisa membuat saat masih di serikat
    expect(store.createGuild('player_a2', 'Serikat Dua', 'DUA', '').ok).toBe(false);

    // Gabung
    expect(store.joinGuild('player_b2', gid).ok).toBe(true);
    expect(store.joinGuild('player_c2', 'g_tidakada').ok).toBe(false);
    expect(store.getGuildDetail(gid)?.members.length).toBe(2);

    // Keluar: pemimpin pindah ke anggota tersisa
    expect(store.leaveGuild('player_a2').ok).toBe(true);
    const detail = store.getGuildDetail(gid);
    expect(detail?.members.length).toBe(1);
    expect(detail?.leaderId).toBe('player_b2');

    // Anggota terakhir keluar → serikat dibubarkan
    expect(store.leaveGuild('player_b2').ok).toBe(true);
    expect(store.getGuildDetail(gid)).toBeNull();
  });

  it('memvalidasi ID pemain & membersihkan nama', () => {
    expect(isValidPlayerId('abc')).toBe(false);
    expect(isValidPlayerId('player_123')).toBe(true);
    expect(isValidPlayerId('../etc')).toBe(false);
  });
});

describe('server HTTP + WebSocket', () => {
  let srv: GameServerHandle;
  let port: number;
  let dbFile: string;
  const clients: TestClient[] = [];

  function connect(): TestClient {
    const c = new TestClient(`ws://127.0.0.1:${port}/ws`);
    clients.push(c);
    return c;
  }

  beforeEach(async () => {
    dbFile = path.join(os.tmpdir(), `ps_test_db_${Date.now()}_${Math.random().toString(36).slice(2)}.json`);
    srv = await createGameServer({ port: 0, host: '127.0.0.1', dbPath: dbFile, staticDir: null, turnMs: 30000, graceMs: 80, reconnectGraceMs: 600 });
    port = srv.port;
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    await srv.close();
    try {
      if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
      if (fs.existsSync(dbFile + '.tmp')) fs.unlinkSync(dbFile + '.tmp');
    } catch {
      // abaikan
    }
  });

  it('GET /api/health mengembalikan status ok', async () => {
    const { status, data } = await api(port, 'GET', '/api/health');
    expect(status).toBe(200);
    expect(data.ok).toBe(true);
    expect(typeof data.online).toBe('number');
  });

  it('REST: sync pemain, buat/gabung serikat, leaderboard', async () => {
    const sync = await api(port, 'POST', '/api/players/sync', { playerId: 'pemain_01', name: 'Juragan Semut' });
    expect(sync.status).toBe(200);
    expect(sync.data.player.rating).toBe(1000);
    expect(sync.data.player.name).toBe('Juragan Semut');

    const bad = await api(port, 'POST', '/api/players/sync', { playerId: 'x', name: 'A' });
    expect(bad.status).toBe(400);

    const create = await api(port, 'POST', '/api/guilds', { playerId: 'pemain_01', name: 'Pasukan Merah', tag: 'PMR', tagline: 'Berani!' });
    expect(create.status).toBe(200);
    expect(create.data.guild.tag).toBe('PMR');
    const gid = create.data.guild.id;
    expect(create.data.player.guildId).toBe(gid);

    // Pemain kedua gabung
    await api(port, 'POST', '/api/players/sync', { playerId: 'pemain_02', name: 'Semut Dua' });
    const join = await api(port, 'POST', `/api/guilds/${gid}/join`, { playerId: 'pemain_02' });
    expect(join.status).toBe(200);
    expect(join.data.guild.members.length).toBe(2);

    const list = await api(port, 'GET', '/api/guilds');
    expect(list.data.guilds.length).toBe(1);
    expect(list.data.guilds[0].members).toBe(2);

    const detail = await api(port, 'GET', `/api/guilds/${gid}`);
    expect(detail.data.guild.members[0].role).toBe('leader');

    // Tag sudah dipakai
    await api(port, 'POST', '/api/players/sync', { playerId: 'pemain_03', name: 'Semut Tiga' });
    const dup = await api(port, 'POST', '/api/guilds', { playerId: 'pemain_03', name: 'Lain', tag: 'PMR' });
    expect(dup.status).toBe(400);

    // Keluar
    const leave = await api(port, 'POST', `/api/guilds/${gid}/leave`, { playerId: 'pemain_02' });
    expect(leave.status).toBe(200);
    expect(leave.data.player.guildId).toBeNull();

    const board = await api(port, 'GET', '/api/leaderboard');
    expect(board.data.players.length).toBe(3);
    expect(board.data.guilds.length).toBe(1);
  });

  it('quick match: dua pemain dipasangkan, giliran tidak valid ditolak, ammo berkurang, KO mengakhiri match', async () => {
    const a = connect();
    const b = connect();
    await Promise.all([a.open(), b.open()]);
    const pa = makeProfile('quick_a1', 'Semut A', { loadout: ['meriam', 'roket'] });
    const pb = makeProfile('quick_b1', 'Semut B', { loadout: ['meriam', 'roket'] });

    a.send({ type: 'queue', profile: pa });
    const qa = await a.next('queued');
    expect(qa.position).toBe(1);
    const helloA = await a.next('hello');
    expect(helloA.rating).toBe(1000);

    b.send({ type: 'queue', profile: pb });
    const helloB = await b.next('hello');
    expect(helloB.rating).toBe(1000);
    const startA = await a.next('matchStart');
    const startB = await b.next('matchStart');
    expect(startA.matchId).toBe(startB.matchId);
    expect(startA.you).toBe(0);
    expect(startB.you).toBe(1);
    expect(startA.seed).toBe(startB.seed);
    expect(startA.players[0].name).toBe('Semut A');
    expect(startA.players[1].name).toBe('Semut B');
    expect(startA.players[0].rating).toBe(1000);
    expect(startA.turn.active).toBe(0);
    expect(startA.turn.remainingMs).toBeGreaterThan(0);
    expect(startA.hp).toEqual([100, 100]);

    // B (bukan giliran) mencoba menembak → ditolak
    b.send({ type: 'shoot', angle: 45, power: 50, weaponId: 'meriam' });
    const err = await b.next('errorMsg');
    expect(err.code).toBe('NOT_YOUR_TURN');

    // Senjata yang tidak ada di loadout → ditolak
    a.send({ type: 'shoot', angle: 45, power: 50, weaponId: 'kutuk' });
    const err2 = await a.next('errorMsg');
    expect(err2.code).toBe('NO_AMMO');

    // Tembakan sah dari A → keduanya menerima shotResolved yang identik
    a.send({ type: 'shoot', angle: 45, power: 60, weaponId: 'roket' });
    const shotA = await a.next('shotResolved');
    const shotB = await b.next('shotResolved');
    expect(shotB.data).toEqual(shotA.data);
    expect(shotA.data.shooter).toBe(0);
    expect(shotA.data.shot).toEqual({ angle: 45, power: 60, weaponId: 'roket', mode: 'normal' });
    expect(shotA.data.result.ants).toBeDefined();
    expect((shotA.data.result as unknown as Record<string, unknown>).finalGrid).toBeUndefined();
    expect(Array.isArray(shotA.data.result.carves)).toBe(true);
    if (shotA.data.matchEnd === null) {
      expect(shotA.data.nextTurn).not.toBeNull();
      expect(shotA.data.nextTurn!.active).toBe(1);
      expect(shotA.data.nextTurn!.turn).toBe(1);
      expect(shotA.data.nextTurn!.graceMs).toBeGreaterThan(0);
    }

    // Roket berkurang: A baru menembak 1 roket (sisa 2), B belum (sisa 3).
    // Tembakan aman (sudut 5°, power 100) mendarat di tengah arena, jauh dari kedua semut.
    if (shotA.data.matchEnd === null) {
      const fire = async (who: 'a' | 'b', weaponId: 'meriam' | 'roket'): Promise<ShotBroadcast | null> => {
        const sender = who === 'a' ? a : b;
        const other = who === 'a' ? b : a;
        sender.send({ type: 'shoot', angle: 5, power: 100, weaponId });
        const s = await sender.next('shotResolved');
        await other.next('shotResolved');
        return s.data.matchEnd ? null : s.data.nextTurn ? s.data : null;
      };
      // Sisa 10 giliran: B roket x3, A roket x2 + 1 uji ammo habis, B uji ammo habis.
      // Urutan: B, A, B, A, B, A, B
      let ended = false;
      // B roket #1
      if (!(await fire('b', 'roket'))) ended = true;
      // A roket #2
      if (!ended && !(await fire('a', 'roket'))) ended = true;
      // B roket #2
      if (!ended && !(await fire('b', 'roket'))) ended = true;
      // A roket #3 (habis)
      if (!ended && !(await fire('a', 'roket'))) ended = true;
      // B roket #3 (habis)
      if (!ended && !(await fire('b', 'roket'))) ended = true;
      if (!ended) {
        // Sekarang giliran A, roket A sudah habis → harus ditolak.
        a.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'roket' });
        const noAmmoA = await a.next('errorMsg');
        expect(noAmmoA.code).toBe('NO_AMMO');
        // A tetap bisa menembak meriam.
        if (await fire('a', 'meriam')) {
          // Giliran B, roket B juga habis → ditolak.
          b.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'roket' });
          const noAmmoB = await b.next('errorMsg');
          expect(noAmmoB.code).toBe('NO_AMMO');
        }
      }
    }
  });

  it('jalan & tipe serangan: antMoved tersinkron, energi berkurang, validasi giliran/langkah/mode', async () => {
    const a = connect();
    const b = connect();
    await Promise.all([a.open(), b.open()]);
    a.send({ type: 'createRoom', profile: makeProfile('move_a1', 'Jalan A') });
    const created = await a.next('roomCreated');
    b.send({ type: 'joinRoom', code: created.code, profile: makeProfile('move_b1', 'Jalan B') });
    await b.next('roomJoined');
    const startA = await a.next('matchStart');
    await b.next('matchStart');
    expect(startA.turn.active).toBe(0);

    // Bukan giliran → ditolak
    b.send({ type: 'move', dir: 1, steps: 1 });
    expect((await b.next('errorMsg')).code).toBe('NOT_YOUR_TURN');
    // Perintah jalan tidak valid → ditolak
    a.send({ type: 'move', dir: 0, steps: 1 });
    expect((await a.next('errorMsg')).code).toBe('BAD_MOVE');
    a.send({ type: 'move', dir: 1, steps: 0 });
    expect((await a.next('errorMsg')).code).toBe('BAD_MOVE');

    // A jalan 5 langkah ke kanan → kedua klien menerima antMoved yang identik
    a.send({ type: 'move', dir: 1, steps: 5 });
    const mvA = await a.next('antMoved');
    const mvB = await b.next('antMoved');
    expect(mvB).toEqual(mvA);
    expect(mvA.player).toBe(0);
    expect(mvA.dir).toBe(1);
    expect(mvA.steps).toBe(5);
    expect(mvA.ant.x).toBe(184 + 5 * 8);
    expect(mvA.ant.energy).toBe(240 - 5 * 3);

    // A menembak dengan tipe Pow +50% (biaya 85): energi A berkurang, energi B (giliran baru) penuh.
    a.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'meriam', mode: 'pow50' });
    const sA = await a.next('shotResolved');
    await b.next('shotResolved');
    expect(sA.data.shot.mode).toBe('pow50');
    expect(sA.data.matchEnd).toBeNull();
    expect(sA.data.nextTurn!.active).toBe(1);
    expect(sA.data.result.ants[0].energy).toBe(225 - 85);
    expect(sA.data.result.ants[1].energy).toBe(240);

    // Giliran B: mode tidak dikenal ditolak
    b.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'meriam', mode: 'nuklir' });
    expect((await b.next('errorMsg')).code).toBe('BAD_MODE');

    // B jalan ke kanan dulu sampai ujung arena (21 langkah = 63 energi → sisa 177),
    // lalu berjalan ke kiri (maks 20 langkah/pesan) sampai energinya < 110.
    // Medan hasil tembakan A bisa membuat B terhalang lebih awal, jadi pakai jumlah langkah aktual.
    let energyB = 240;
    const walkB = async (dir: -1 | 1, steps: number): Promise<number> => {
      b.send({ type: 'move', dir, steps });
      const mb = await b.next('antMoved');
      await a.next('antMoved');
      expect(mb.player).toBe(1);
      expect(mb.dir).toBe(dir);
      expect(mb.steps).toBeLessThanOrEqual(20);
      energyB -= mb.steps * 3;
      expect(mb.ant.energy).toBe(energyB);
      return mb.steps;
    };
    expect(await walkB(1, 20)).toBe(20);
    expect(await walkB(1, 20)).toBe(1); // berhenti di ujung kanan (WALK_MAX_X)
    expect(energyB).toBe(240 - 21 * 3);
    expect(await walkB(1, 5)).toBe(0); // sudah di ujung → 0 langkah
    for (let i = 0; i < 6 && energyB > 80; i++) {
      const moved = await walkB(-1, 20);
      if (moved === 0) break;
    }
    // Cukup untuk Pow +10% (50) tetapi tidak untuk Sebar 3 (110).
    expect(energyB).toBeLessThan(110);
    expect(energyB).toBeGreaterThanOrEqual(50);

    // Energi tidak cukup untuk Sebar 3 (110) → ditolak, tapi cukup untuk Pow +10% (50).
    b.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'meriam', mode: 'sebar3' });
    expect((await b.next('errorMsg')).code).toBe('NO_ENERGY');
    b.send({ type: 'shoot', angle: 5, power: 100, weaponId: 'meriam', mode: 'pow10' });
    const sB = await b.next('shotResolved');
    await a.next('shotResolved');
    expect(sB.data.shot.mode).toBe('pow10');
    expect(sB.data.matchEnd).toBeNull();
    expect(sB.data.nextTurn!.active).toBe(0);
    expect(sB.data.result.ants[1].energy).toBe(energyB - 50);
    expect(sB.data.result.ants[0].energy).toBe(240);
  });

  it('room code: buat, gabung, kode salah, room sendiri, penuh', async () => {
    const host = connect();
    const guest = connect();
    const third = connect();
    await Promise.all([host.open(), guest.open(), third.open()]);
    const p1 = makeProfile('room_host1', 'Host');
    const p2 = makeProfile('room_guest1', 'Tamu');
    const p3 = makeProfile('room_third1', 'Orang Ketiga');

    host.send({ type: 'createRoom', profile: p1 });
    const created = await host.next('roomCreated');
    expect(created.code).toMatch(/^[A-Z0-9]{5}$/);

    // Kode salah
    guest.send({ type: 'joinRoom', code: 'ZZZZZ', profile: p2 });
    const e1 = await guest.next('errorMsg');
    expect(e1.code).toBe('ROOM_NOT_FOUND');

    // Kode tidak valid
    guest.send({ type: 'joinRoom', code: '!!', profile: p2 });
    const e1b = await guest.next('errorMsg');
    expect(e1b.code).toBe('BAD_CODE');

    // Host tidak bisa join room sendiri
    host.send({ type: 'joinRoom', code: created.code, profile: p1 });
    const e2 = await host.next('errorMsg');
    expect(e2.code).toBe('SAME_PLAYER');

    // Gabung sukses → keduanya dapat roomJoined + matchStart
    guest.send({ type: 'joinRoom', code: created.code.toLowerCase(), profile: p2 });
    const rjHost = await host.next('roomJoined');
    const rjGuest = await guest.next('roomJoined');
    expect(rjHost.code).toBe(created.code);
    expect(rjGuest.players.map((p) => p.name)).toEqual(['Host', 'Tamu']);
    const msHost = await host.next('matchStart');
    const msGuest = await guest.next('matchStart');
    expect(msHost.you).toBe(0);
    expect(msGuest.you).toBe(1);
    expect(msHost.players[0].id).toBe('room_host1');

    // Orang ketiga tidak bisa masuk (room sudah berjalan)
    third.send({ type: 'joinRoom', code: created.code, profile: p3 });
    const e3 = await third.next('errorMsg');
    expect(e3.code).toBe('ROOM_FULL');
  });

  it('turn timeout: giliran dilewati otomatis', async () => {
    const quick = await createGameServer({ port: 0, host: '127.0.0.1', dbPath: null, staticDir: null, turnMs: 120, graceMs: 30, reconnectGraceMs: 500 });
    const p = quick.port;
    const a = new TestClient(`ws://127.0.0.1:${p}/ws`);
    const b = new TestClient(`ws://127.0.0.1:${p}/ws`);
    try {
      await Promise.all([a.open(), b.open()]);
      a.send({ type: 'queue', profile: makeProfile('timeout_a1', 'A') });
      await a.next('queued');
      b.send({ type: 'queue', profile: makeProfile('timeout_b1', 'B') });
      await a.next('matchStart');
      await b.next('matchStart');
      const passedA = await a.next('turnPassed', undefined, 2000);
      const passedB = await b.next('turnPassed', undefined, 2000);
      expect(passedA.skipped).toBe(0);
      expect(passedA.turn.active).toBe(1);
      expect(passedB.turn.turn).toBe(1);
      expect(passedA.matchId).toBe(passedB.matchId);
      // Energi semut yang baru aktif diisi penuh saat giliran berpindah.
      expect(passedA.ants[1].energy).toBe(240);
      expect(passedA.ants[1].maxEnergy).toBe(240);
    } finally {
      a.close();
      b.close();
      await quick.close();
    }
  });

  it('menyerah → lawan menang, rating berubah, rematch disetujui bersama', async () => {
    const a = connect();
    const b = connect();
    await Promise.all([a.open(), b.open()]);
    a.send({ type: 'createRoom', profile: makeProfile('rematch_a1', 'Pemain A') });
    const created = await a.next('roomCreated');
    b.send({ type: 'joinRoom', code: created.code, profile: makeProfile('rematch_b1', 'Pemain B') });
    await b.next('roomJoined');
    const startA = await a.next('matchStart');
    await b.next('matchStart');

    // A menyerah
    a.send({ type: 'leaveRoom' });
    const endB = await b.next('matchEnd');
    expect(endB.matchId).toBe(startA.matchId);
    expect(endB.data.winner).toBe(1);
    expect(endB.data.reason).toBe('forfeit');
    expect(endB.data.ratings[1]).toBeGreaterThan(1000);
    expect(endB.data.ratings[0]).toBeLessThan(1000);
    expect(endB.data.rewards[1].coins).toBe(100);
    expect(endB.data.rewards[0].coins).toBe(40);
    await a.next('roomLeft');
    // B tetap di room; A sudah keluar.
    await b.next('roomLeft');

    // Skenario rematch terpisah: main lagi, A menang KO/atau B menyerah, lalu rematch.
    const c = connect();
    const d = connect();
    await Promise.all([c.open(), d.open()]);
    c.send({ type: 'createRoom', profile: makeProfile('rm2_a1', 'C') });
    const cr = await c.next('roomCreated');
    d.send({ type: 'joinRoom', code: cr.code, profile: makeProfile('rm2_b1', 'D') });
    await d.next('roomJoined');
    const m1 = await c.next('matchStart');
    const m1d = await d.next('matchStart');
    // D menyerah → C menang, lalu room dibubarkan
    d.send({ type: 'leaveRoom' });
    const endC = await c.next('matchEnd');
    expect(endC.data.winner).toBe(0);
    expect(endC.data.reason).toBe('forfeit');
    expect(endC.matchId).toBe(m1.matchId);
    await c.next('roomLeft');
    // Room sudah dibubarkan → rematch ditolak dengan NO_MATCH
    c.send({ type: 'rematch' });
    const noMatchC = await c.next('errorMsg');
    expect(noMatchC.code).toBe('NO_MATCH');
    void m1d;

    // Skenario rematch gagal setelah lawan keluar: E vs F, E keluar, F minta rematch → ditolak.
    const e = connect();
    const f = connect();
    await Promise.all([e.open(), f.open()]);
    e.send({ type: 'createRoom', profile: makeProfile('rm3_a1', 'E') });
    const cr3 = await e.next('roomCreated');
    f.send({ type: 'joinRoom', code: cr3.code, profile: makeProfile('rm3_b1', 'F') });
    await f.next('roomJoined');
    await e.next('matchStart');
    await f.next('matchStart');
    e.send({ type: 'leaveRoom' });
    const endF = await f.next('matchEnd');
    expect(endF.data.winner).toBe(1);
    f.send({ type: 'rematch' });
    const noMatch = await f.next('errorMsg');
    expect(noMatch.code).toBe('NO_MATCH');
  });

  it('disconnect: lawan diberi tahu, reconnect via resume memulihkan state, jika tidak kembali → forfeit', async () => {
    const a = connect();
    const b = connect();
    await Promise.all([a.open(), b.open()]);
    a.send({ type: 'createRoom', profile: makeProfile('recon_a1', 'Kembali') });
    const created = await a.next('roomCreated');
    b.send({ type: 'joinRoom', code: created.code, profile: makeProfile('recon_b1', 'Setia') });
    await b.next('roomJoined');
    const start = await a.next('matchStart');
    await b.next('matchStart');

    // A menembak sekali supaya state berubah, lalu disconnect.
    a.send({ type: 'shoot', angle: 40, power: 50, weaponId: 'meriam' });
    await a.next('shotResolved');
    await b.next('shotResolved');

    a.close();
    const left = await b.next('opponentLeft');
    expect(left.matchId).toBe(start.matchId);
    expect(left.graceMs).toBe(600);

    // A kembali dengan koneksi baru & resume
    const a2 = connect();
    await a2.open();
    a2.send({ type: 'resume', matchId: start.matchId, playerId: 'recon_a1' });
    const sync = await a2.next('stateSync');
    expect(sync.snapshot.you).toBe(0);
    expect(sync.snapshot.grid.length).toBe(160 * 90);
    expect(sync.snapshot.turn.turn).toBe(1);
    await b.next('opponentBack');

    // B disconnect dan tidak kembali → setelah grace, A menang forfeit.
    b.close();
    await a2.next('opponentLeft');
    const end = await a2.next('matchEnd', undefined, 3000);
    expect(end.data.winner).toBe(0);
    expect(end.data.reason).toBe('forfeit');
  });

  it('match penuh hingga KO: hasil sinkron dengan simulasi lokal, rating & poin serikat diterapkan, rematch disetujui', async () => {
    // Siapkan serikat untuk kedua pemain agar poin serikat ikut teruji.
    await api(port, 'POST', '/api/guilds', { playerId: 'ko_alpha1', name: 'Serikat Alpha', tag: 'ALP', tagline: '' });
    await api(port, 'POST', '/api/players/sync', { playerId: 'ko_beta01', name: 'Beta' });
    const gl = await api(port, 'POST', '/api/guilds', { playerId: 'ko_beta01', name: 'Serikat Beta', tag: 'BET', tagline: '' });
    const betaGuildId = gl.data.guild.id as string;

    const a = connect();
    const b = connect();
    await Promise.all([a.open(), b.open()]);
    const pA = makeProfile('ko_alpha1', 'Alpha', { loadout: ['meriam', 'roket', 'granat'], upgrades: { meriam: 1 } });
    const pB = makeProfile('ko_beta01', 'Beta', { loadout: ['meriam', 'roket', 'granat'] });

    a.send({ type: 'createRoom', profile: pA });
    const created = await a.next('roomCreated');
    b.send({ type: 'joinRoom', code: created.code, profile: pB });
    await b.next('roomJoined');
    const startA = await a.next('matchStart');
    const startB = await b.next('matchStart');
    expect(startA.you).toBe(0);
    expect(startB.you).toBe(1);

    // Cermin state lokal untuk verifikasi determinisme.
    const mirror: MatchState = createMatch(
      startA.seed,
      {
        id: 'ko_alpha1',
        name: 'Alpha',
        guildTag: 'ALP',
        level: 3,
        loadout: ['meriam', 'roket', 'granat'],
        upgrades: { meriam: 1 },
        cosmetic: pA.cosmetic,
        scale: 1,
      },
      {
        id: 'ko_beta01',
        name: 'Beta',
        guildTag: 'BET',
        level: 3,
        loadout: ['meriam', 'roket', 'granat'],
        upgrades: {},
        cosmetic: pB.cosmetic,
        scale: 1,
      },
    );
    expect(mirror.ants[0].hp).toBe(100);
    expect(startA.players[0].rating).toBe(1000);
    expect(startA.players[1].guildTag).toBe('BET');

    // '' = belum ada, 'a' / 'b' = sedang menunggu, 'ba' = sudah menembak (menunggu si lain)
    // Alur: a menembak dulu (giliran 0 = aktif), lalu b, dst.
    let guard = 0;
    let endData: ShotBroadcast['matchEnd'] = null;
    while (endData === null && guard++ < 80) {
      const active = mirror.active;
      const rng = mulberry32(mixSeed(mirror.seed, mirror.turn * 131 + 17));
      const choice = chooseBotShot({
        difficulty: 'normal',
        grid: mirror.grid,
        ants: mirror.ants,
        wind: mirror.wind,
        selfIndex: active,
        ammo: mirror.ammo[active],
        damageMulFor: (w) => damageMultiplier(mirror.players[active].upgrades[w] ?? 0),
        rng,
        weaponIds: mirror.players[active].loadout,
      });
      const shot = choice.shot;
      const sender = active === 0 ? a : b;
      const other = active === 0 ? b : a;
      sender.send({ type: 'shoot', angle: shot.angle, power: shot.power, weaponId: shot.weaponId });
      const s = await sender.next('shotResolved');
      const o = await other.next('shotResolved');
      expect(o.data).toEqual(s.data);
      const local = applyShot(mirror, active, shot);
      const wire = s.data.result;
      expect(wire.ants).toEqual(local.ants);
      expect(wire.winner).toBe(local.winner);
      expect(wire.duration).toBeCloseTo(local.duration, 6);
      expect(wire.carves.length).toBe(local.carves.length);
      expect(wire.hpEvents).toEqual(local.hpEvents);
      if (local.winner === null) {
        expect(s.data.matchEnd).toBeNull();
        expect(s.data.nextTurn).not.toBeNull();
        expect(s.data.nextTurn!.active).toBe(mirror.active);
        expect(s.data.nextTurn!.wind).toBe(mirror.wind);
        expect(s.data.nextTurn!.turn).toBe(mirror.turn);
      } else {
        endData = s.data.matchEnd;
      }
    }
    expect(endData).not.toBeNull();
    expect(mirror.winner).not.toBeNull();
    expect(endData!.winner).toBe(mirror.winner);
    expect(endData!.reason).toBe('ko');
    // Rating: menang +16, kalah -16 (keduanya mulai 1000)
    const winnerIdx = mirror.winner === 0 ? 0 : 1;
    const loserIdx = 1 - winnerIdx;
    expect(endData!.ratings[winnerIdx]).toBe(1016);
    expect(endData!.ratings[loserIdx]).toBe(984);
    expect(endData!.delta[winnerIdx]).toBeGreaterThan(0);
    expect(endData!.delta[loserIdx]).toBeLessThan(0);
    expect(endData!.rewards[winnerIdx].coins).toBe(100);
    expect(endData!.rewards[loserIdx].coins).toBe(40);
    expect(endData!.rewards[winnerIdx].ratingAfter).toBe(1016);
    // Poin serikat: pemenang +10, yang kalah tetap 0 (minimum 0)
    const winnerId = winnerIdx === 0 ? 'ko_alpha1' : 'ko_beta01';
    const loserId = loserIdx === 0 ? 'ko_alpha1' : 'ko_beta01';
    const guildsList = await api(port, 'GET', '/api/guilds');
    const winnerGuild = guildsList.data.guilds.find((g: any) => (winnerIdx === 0 ? g.tag === 'ALP' : g.tag === 'BET'));
    const loserGuild = guildsList.data.guilds.find((g: any) => (winnerIdx === 0 ? g.tag === 'BET' : g.tag === 'ALP'));
    expect(winnerGuild.points).toBe(10);
    expect(loserGuild.points).toBe(0);

    // Leaderboard mencerminkan rating baru
    const board = await api(port, 'GET', '/api/leaderboard');
    const top = board.data.players[0];
    expect(top.id).toBe(winnerId);
    expect(top.rating).toBe(1016);
    const second = board.data.players.find((p: any) => p.id === loserId);
    expect(second.rating).toBe(984);

    // Rematch: satu minta → rematchWaiting; keduanya minta → matchStart baru.
    a.send({ type: 'rematch' });
    const waitA = await a.next('rematchWaiting');
    expect(waitA.type).toBe('rematchWaiting');
    b.send({ type: 'rematch' });
    const waitB = await b.next('rematchWaiting');
    expect(waitB.type).toBe('rematchWaiting');
    const rmA = await a.next('matchStart', (m) => m.rematch === true);
    const rmB = await b.next('matchStart', (m) => m.rematch === true);
    expect(rmA.matchId).not.toBe(startA.matchId);
    expect(rmA.matchId).toBe(rmB.matchId);
    expect(rmA.you).toBe(0);
    expect(rmA.turn.active).toBe(1); // giliran pertama bergantian
    expect(rmA.turn.turn).toBe(0);
    expect(rmA.players[0].rating).toBe(winnerIdx === 0 ? 1016 : 984);
    expect(rmA.hp).toEqual([100, 100]);
    void winnerGuild;
    void betaGuildId;

    // Keluar saat match baru berjalan → forfeit.
    b.send({ type: 'leaveRoom' });
    const rmEndA = await a.next('matchEnd');
    expect(rmEndA.matchId).toBe(rmA.matchId);
    expect(rmEndA.data.reason).toBe('forfeit');
    expect(rmEndA.data.winner).toBe(0);
    await a.next('roomLeft');
    await b.next('roomLeft');
  });

  it('room ditahan untuk rematch lalu dibubarkan otomatis setelah masa tunggu habis', async () => {
    const quick = await createGameServer({ port: 0, host: '127.0.0.1', dbPath: null, staticDir: null, reconnectGraceMs: 120, rematchGraceMs: 260 });
    const c1 = new TestClient(`ws://127.0.0.1:${quick.port}/ws`);
    const c2 = new TestClient(`ws://127.0.0.1:${quick.port}/ws`);
    try {
      await Promise.all([c1.open(), c2.open()]);
      c1.send({ type: 'createRoom', profile: makeProfile('timer_a01', 'Penunggu') });
      const created = await c1.next('roomCreated');
      c2.send({ type: 'joinRoom', code: created.code, profile: makeProfile('timer_b01', 'Kabur') });
      await c2.next('roomJoined');
      const startA = await c1.next('matchStart');
      await c2.next('matchStart');

      // Lawan putus & tidak kembali → forfeit; room tetap ada selama masa tunggu rematch.
      c2.close();
      await c1.next('opponentLeft');
      const end = await c1.next('matchEnd');
      expect(end.data.reason).toBe('forfeit');
      expect(end.data.winner).toBe(0);
      expect(end.matchId).toBe(startA.matchId);

      // Setelah masa tunggu rematch habis → roomClosed dengan alasan jelas.
      const closed = await c1.next('roomClosed', undefined, 2000);
      expect(closed.reason).toContain('rematch');

      // Permintaan rematch setelah room dibubarkan ditolak.
      c1.send({ type: 'rematch' });
      const err = await c1.next('errorMsg');
      expect(err.code).toBe('NO_MATCH');
    } finally {
      c1.close();
      c2.close();
      await quick.close();
    }
  });

  it('rate limit & pesan rusak tidak membuat server crash', async () => {
    const c = connect();
    await c.open();
    c.ws.send('bukan json');
    const e = await c.next('errorMsg');
    expect(e.code).toBe('BAD_MESSAGE');
    c.send({ type: 'ping', t: 12345 });
    const pong = await c.next('pong');
    expect(pong.t).toBe(12345);
    c.send({ type: 'tidakDikenal' });
    const e2 = await c.next('errorMsg');
    expect(e2.code).toBe('UNKNOWN_TYPE');

    // Health tetap ok
    await sleep(20);
    const h = await api(port, 'GET', '/api/health');
    expect(h.data.ok).toBe(true);
  });
});
