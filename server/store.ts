import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { sanitizeName } from '../shared/progress.ts';
import type { MatchWinner } from '../shared/types.ts';

export interface DbPlayer {
  id: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  guildId: string | null;
  updatedAt: number;
}

export interface DbGuild {
  id: string;
  name: string;
  tag: string;
  tagline: string;
  points: number;
  leaderId: string;
  createdAt: number;
}

interface Db {
  players: Record<string, DbPlayer>;
  guilds: Record<string, DbGuild>;
}

export interface GuildMemberView {
  id: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  role: 'leader' | 'member';
}

export interface GuildDetail {
  id: string;
  name: string;
  tag: string;
  tagline: string;
  points: number;
  leaderId: string;
  members: GuildMemberView[];
}

export interface GuildSummary {
  id: string;
  name: string;
  tag: string;
  tagline: string;
  points: number;
  members: number;
  maxMembers: number;
}

export interface PlayerView {
  id: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  guildId: string | null;
  guildTag: string | null;
  guildName: string | null;
}

export interface MatchRatingResult {
  ratings: [number, number];
  delta: [number, number];
  guildPoints: [number, number];
}

export const MAX_GUILD_MEMBERS = 20;
export const ELO_K = 32;

const ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

export function isValidPlayerId(v: unknown): v is string {
  return typeof v === 'string' && ID_RE.test(v);
}

export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const cleaned = v.replace(/[\u0000-\u001f<>]/g, '').trim();
  if (cleaned.length < 1) return null;
  return cleaned.slice(0, 16);
}

export class Store {
  private readonly filePath: string | null;
  private db: Db = { players: {}, guilds: {} };

  constructor(filePath: string | null) {
    this.filePath = filePath;
    this.load();
  }

  private load(): void {
    if (!this.filePath) return;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<Db>;
        const players: Record<string, DbPlayer> = {};
        for (const [id, p] of Object.entries(raw.players ?? {})) {
          if (!p || typeof p !== 'object' || !isValidPlayerId(id)) continue;
          players[id] = {
            id,
            name: cleanName((p as DbPlayer).name) ?? 'Semut',
            rating: Number.isFinite((p as DbPlayer).rating) ? Math.round((p as DbPlayer).rating) : 1000,
            wins: Math.max(0, Math.floor((p as DbPlayer).wins ?? 0)),
            losses: Math.max(0, Math.floor((p as DbPlayer).losses ?? 0)),
            guildId: typeof (p as DbPlayer).guildId === 'string' ? (p as DbPlayer).guildId : null,
            updatedAt: Number((p as DbPlayer).updatedAt) || Date.now(),
          };
        }
        const guilds: Record<string, DbGuild> = {};
        for (const [id, g] of Object.entries(raw.guilds ?? {})) {
          if (!g || typeof g !== 'object') continue;
          const gg = g as DbGuild;
          if (typeof gg.name !== 'string' || typeof gg.tag !== 'string') continue;
          guilds[id] = {
            id,
            name: gg.name.slice(0, 24),
            tag: gg.tag.slice(0, 5).toUpperCase(),
            tagline: typeof gg.tagline === 'string' ? gg.tagline.slice(0, 60) : '',
            points: Math.max(0, Math.floor(gg.points ?? 0)),
            leaderId: typeof gg.leaderId === 'string' ? gg.leaderId : '',
            createdAt: Number(gg.createdAt) || Date.now(),
          };
        }
        // Bersihkan referensi guild yang hilang
        for (const p of Object.values(players)) {
          if (p.guildId && !guilds[p.guildId]) p.guildId = null;
        }
        this.db = { players, guilds };
      }
    } catch (err) {
      console.error('[store] gagal membaca db, mulai dari kosong:', (err as Error).message);
      this.db = { players: {}, guilds: {} };
    }
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = this.filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[store] gagal menyimpan db:', (err as Error).message);
    }
  }

  // ===== Pemain =====
  upsertPlayer(id: string, rawName: string): DbPlayer {
    const name = cleanName(rawName) ?? sanitizeName(rawName);
    let p = this.db.players[id];
    if (!p) {
      p = { id, name, rating: 1000, wins: 0, losses: 0, guildId: null, updatedAt: Date.now() };
      this.db.players[id] = p;
      this.save();
    } else if (p.name !== name) {
      p.name = name;
      p.updatedAt = Date.now();
      this.save();
    }
    return p;
  }

  getPlayer(id: string): DbPlayer | undefined {
    return this.db.players[id];
  }

  getGuildOfPlayer(id: string): DbGuild | null {
    const p = this.db.players[id];
    if (!p?.guildId) return null;
    return this.db.guilds[p.guildId] ?? null;
  }

  playerView(id: string): PlayerView | null {
    const p = this.db.players[id];
    if (!p) return null;
    const g = p.guildId ? this.db.guilds[p.guildId] : null;
    return {
      id: p.id,
      name: p.name,
      rating: p.rating,
      wins: p.wins,
      losses: p.losses,
      guildId: g?.id ?? null,
      guildTag: g?.tag ?? null,
      guildName: g?.name ?? null,
    };
  }

  /** Terapkan hasil match PvP: ELO rating, statistik, poin serikat. */
  applyMatchResult(idA: string, idB: string, winner: MatchWinner): MatchRatingResult {
    const a = this.db.players[idA] ?? this.upsertPlayer(idA, 'Semut A');
    const b = this.db.players[idB] ?? this.upsertPlayer(idB, 'Semut B');
    const expA = 1 / (1 + Math.pow(10, (b.rating - a.rating) / 400));
    const scoreA = winner === 'draw' ? 0.5 : winner === 0 ? 1 : 0;
    const rawDelta = ELO_K * (scoreA - expA);
    const deltaA = Math.round(rawDelta);
    const deltaB = Math.round(-rawDelta);
    a.rating = Math.max(100, a.rating + deltaA);
    b.rating = Math.max(100, b.rating + deltaB);
    if (winner === 0) {
      a.wins += 1;
      b.losses += 1;
    } else if (winner === 1) {
      b.wins += 1;
      a.losses += 1;
    }
    const gp: [number, number] = [0, 0];
    const adjustGuild = (p: DbPlayer, idx: 0 | 1) => {
      if (!p.guildId) return;
      const g = this.db.guilds[p.guildId];
      if (!g) return;
      if (winner === idx) g.points += 10;
      else if (winner === 'draw') {
        // tidak ada perubahan
      } else g.points = Math.max(0, g.points - 5);
      gp[idx] = g.points;
    };
    adjustGuild(a, 0);
    adjustGuild(b, 1);
    a.updatedAt = Date.now();
    b.updatedAt = Date.now();
    this.save();
    return { ratings: [a.rating, b.rating], delta: [deltaA, deltaB], guildPoints: gp };
  }

  // ===== Serikat =====
  createGuild(playerId: string, rawName: string, rawTag: string, rawTagline: string): { ok: true; guild: DbGuild } | { ok: false; code: string; message: string } {
    const p = this.db.players[playerId] ?? this.upsertPlayer(playerId, 'Semut');
    if (p.guildId && this.db.guilds[p.guildId]) {
      return { ok: false, code: 'ALREADY_IN_GUILD', message: 'Kamu sudah tergabung dalam serikat. Keluar dulu sebelum membuat yang baru.' };
    }
    const name = String(rawName ?? '').replace(/[\u0000-\u001f<>]/g, '').trim();
    if (name.length < 3 || name.length > 24) {
      return { ok: false, code: 'BAD_NAME', message: 'Nama serikat harus 3–24 karakter.' };
    }
    const tag = String(rawTag ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,5}$/.test(tag)) {
      return { ok: false, code: 'BAD_TAG', message: 'Tag serikat harus 2–5 huruf/angka (contoh: SMT, ANT01).' };
    }
    const tagline = String(rawTagline ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
    if (Object.values(this.db.guilds).some((g) => g.tag === tag)) {
      return { ok: false, code: 'TAG_TAKEN', message: `Tag [${tag}] sudah dipakai serikat lain.` };
    }
    if (Object.values(this.db.guilds).some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, code: 'NAME_TAKEN', message: 'Nama serikat sudah dipakai. Pilih nama lain.' };
    }
    const guild: DbGuild = {
      id: 'g_' + randomBytes(5).toString('hex'),
      name,
      tag,
      tagline,
      points: 0,
      leaderId: playerId,
      createdAt: Date.now(),
    };
    this.db.guilds[guild.id] = guild;
    p.guildId = guild.id;
    this.save();
    return { ok: true, guild };
  }

  joinGuild(playerId: string, guildId: string): { ok: true; guild: DbGuild } | { ok: false; code: string; message: string } {
    const p = this.db.players[playerId] ?? this.upsertPlayer(playerId, 'Semut');
    if (p.guildId && this.db.guilds[p.guildId]) {
      return { ok: false, code: 'ALREADY_IN_GUILD', message: 'Kamu sudah tergabung dalam serikat.' };
    }
    const g = this.db.guilds[guildId];
    if (!g) return { ok: false, code: 'NO_GUILD', message: 'Serikat tidak ditemukan.' };
    const count = Object.values(this.db.players).filter((x) => x.guildId === guildId).length;
    if (count >= MAX_GUILD_MEMBERS) {
      return { ok: false, code: 'GUILD_FULL', message: `Serikat sudah penuh (${MAX_GUILD_MEMBERS} anggota).` };
    }
    p.guildId = guildId;
    this.save();
    return { ok: true, guild: g };
  }

  leaveGuild(playerId: string): { ok: true; guildId: string | null } | { ok: false; code: string; message: string } {
    const p = this.db.players[playerId];
    if (!p?.guildId) return { ok: false, code: 'NOT_IN_GUILD', message: 'Kamu tidak sedang berada di serikat mana pun.' };
    const g = this.db.guilds[p.guildId];
    const guildId = p.guildId;
    p.guildId = null;
    if (g) {
      const remaining = Object.values(this.db.players).filter((x) => x.guildId === g.id);
      if (remaining.length === 0) {
        delete this.db.guilds[g.id];
      } else if (g.leaderId === playerId) {
        // Pindahkan kepemimpinan ke anggota dengan rating tertinggi.
        remaining.sort((x, y) => y.rating - x.rating);
        g.leaderId = remaining[0]!.id;
      }
    }
    this.save();
    return { ok: true, guildId };
  }

  getGuildDetail(guildId: string): GuildDetail | null {
    const g = this.db.guilds[guildId];
    if (!g) return null;
    const members: GuildMemberView[] = Object.values(this.db.players)
      .filter((p) => p.guildId === guildId)
      .map((p): GuildMemberView => ({
        id: p.id,
        name: p.name,
        rating: p.rating,
        wins: p.wins,
        losses: p.losses,
        role: p.id === g.leaderId ? 'leader' : 'member',
      }))
      .sort((a, b) => (a.role === b.role ? b.rating - a.rating : a.role === 'leader' ? -1 : 1));
    return { id: g.id, name: g.name, tag: g.tag, tagline: g.tagline, points: g.points, leaderId: g.leaderId, members };
  }

  listGuilds(): GuildSummary[] {
    const counts = new Map<string, number>();
    for (const p of Object.values(this.db.players)) {
      if (p.guildId) counts.set(p.guildId, (counts.get(p.guildId) ?? 0) + 1);
    }
    return Object.values(this.db.guilds)
      .map((g) => ({
        id: g.id,
        name: g.name,
        tag: g.tag,
        tagline: g.tagline,
        points: g.points,
        members: counts.get(g.id) ?? 0,
        maxMembers: MAX_GUILD_MEMBERS,
      }))
      .sort((a, b) => b.points - a.points || b.members - a.members || a.name.localeCompare(b.name));
  }

  leaderboard(): { players: (PlayerView & { rank: number })[]; guilds: (GuildSummary & { rank: number })[] } {
    const players = Object.values(this.db.players)
      .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
      .slice(0, 50)
      .map((p, i) => ({ ...this.playerView(p.id)!, rank: i + 1 }));
    const guilds = this.listGuilds()
      .slice(0, 20)
      .map((g, i) => ({ ...g, rank: i + 1 }));
    return { players, guilds };
  }
}
