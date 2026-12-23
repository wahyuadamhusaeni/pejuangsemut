import { PROFILE_KEY, defaultProfile, grantReward, sanitizeProfile, sanitizeName, type Reward } from '../shared/progress.ts';
import type { NetProfile, PlayerProfile } from '../shared/types.ts';

type Listener = (p: PlayerProfile) => void;

let cache: PlayerProfile | null = null;
const listeners = new Set<Listener>();

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // penyimpanan tidak tersedia (mode privat) → profil tetap jalan di memori
  }
}

function persist(p: PlayerProfile): void {
  writeStorage(PROFILE_KEY, JSON.stringify(p));
}

function load(): PlayerProfile {
  const raw = readStorage(PROFILE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const clean = sanitizeProfile(parsed);
      persist(clean);
      return clean;
    } catch {
      // data korup → buat profil baru
    }
  }
  const fresh = defaultProfile();
  persist(fresh);
  return fresh;
}

export function getProfile(): PlayerProfile {
  if (!cache) cache = load();
  return cache;
}

function notify(): void {
  if (!cache) return;
  for (const fn of [...listeners]) {
    try {
      fn(cache);
    } catch (err) {
      console.error('profile listener error', err);
    }
  }
}

export function saveProfile(): void {
  if (cache) persist(cache);
}

/** Mutasi profil lalu simpan & beri tahu listener. */
export function updateProfile(mutator: (p: PlayerProfile) => void): PlayerProfile {
  const p = getProfile();
  mutator(p);
  saveProfile();
  notify();
  return p;
}

export function grantProfileReward(reward: Reward): { leveledUp: boolean; levelsGained: number; newLevel: number } {
  let res = { leveledUp: false, levelsGained: 0, newLevel: 1 };
  updateProfile((p) => {
    res = grantReward(p, reward);
  });
  return res;
}

export function setProfileName(name: string): string {
  const clean = sanitizeName(name);
  updateProfile((p) => {
    p.name = clean;
  });
  return clean;
}

export function resetProfile(): PlayerProfile {
  cache = defaultProfile();
  persist(cache);
  notify();
  return cache;
}

export function subscribeProfile(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function toNetProfile(p: PlayerProfile, guildTag?: string): NetProfile {
  return {
    playerId: p.id,
    name: p.name,
    level: p.level,
    guildTag: guildTag || undefined,
    loadout: p.loadout.length ? [...p.loadout] : ['meriam'],
    upgrades: { ...p.upgrades },
    cosmetic: { ...p.cosmetic },
  };
}

// ===== Meta online (rating & serikat) =====

export interface OnlineMeta {
  rating: number;
  guildId: string | null;
  guildTag: string | null;
  guildName: string | null;
}

const META_KEY = 'ps_online_v1';
let metaCache: OnlineMeta | null = null;

export function getOnlineMeta(): OnlineMeta {
  if (metaCache) return metaCache;
  const raw = readStorage(META_KEY);
  let meta: OnlineMeta = { rating: 1000, guildId: null, guildTag: null, guildName: null };
  if (raw) {
    try {
      const m = JSON.parse(raw) as Partial<OnlineMeta>;
      meta = {
        rating: typeof m.rating === 'number' && Number.isFinite(m.rating) ? Math.round(m.rating) : 1000,
        guildId: typeof m.guildId === 'string' ? m.guildId : null,
        guildTag: typeof m.guildTag === 'string' ? m.guildTag : null,
        guildName: typeof m.guildName === 'string' ? m.guildName : null,
      };
    } catch {
      // reset ke default
    }
  }
  metaCache = meta;
  return meta;
}

export function setOnlineMeta(patch: Partial<OnlineMeta>): OnlineMeta {
  const cur = { ...getOnlineMeta(), ...patch };
  metaCache = cur;
  writeStorage(META_KEY, JSON.stringify(cur));
  return cur;
}
