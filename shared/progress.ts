import {
  COLORS,
  DEFAULT_COSMETIC,
  DEFAULT_OWNED_COSMETICS,
  GLASSES,
  HATS,
  SCARVES,
  sanitizeCosmetic,
} from './cosmetics.ts';
import { EXPEDITION_STAGES } from './expedition.ts';
import type { ColorId, Difficulty, GlassesId, HatId, OwnedCosmetics, PlayerProfile, ScarfId, WeaponId } from './types.ts';
import { DEFAULT_LOADOUT, MAX_LOADOUT, MAX_REFINE, STARTING_WEAPONS, clampRefine, isWeaponId } from './weapons.ts';

export const PROFILE_KEY = 'ps_profile_v1';
export const MAX_NAME_LEN = 16;

export interface Reward {
  coins: number;
  exp: number;
}

export const PVE_REWARDS: Record<Difficulty, { win: Reward; lose: Reward }> = {
  easy: { win: { coins: 60, exp: 80 }, lose: { coins: 15, exp: 30 } },
  normal: { win: { coins: 80, exp: 80 }, lose: { coins: 20, exp: 30 } },
  hard: { win: { coins: 110, exp: 80 }, lose: { coins: 25, exp: 30 } },
};

export const PVP_REWARDS: { win: Reward; lose: Reward; draw: Reward } = {
  win: { coins: 100, exp: 90 },
  lose: { coins: 40, exp: 35 },
  draw: { coins: 60, exp: 50 },
};

export function expToNext(level: number): number {
  return 100 + (Math.max(1, Math.floor(level)) - 1) * 60;
}

export function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // abaikan
  }
  return 'p-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
}

export function randomName(): string {
  const n = Math.floor(1000 + Math.random() * 9000);
  return 'Semut ' + n;
}

export function defaultProfile(name?: string): PlayerProfile {
  return {
    version: 1,
    id: randomId(),
    name: name || randomName(),
    level: 1,
    exp: 0,
    coins: 120,
    ownedWeapons: [...STARTING_WEAPONS, 'granat'],
    loadout: [...DEFAULT_LOADOUT],
    upgrades: {},
    ownedCosmetics: {
      hats: [...DEFAULT_OWNED_COSMETICS.hats],
      glasses: [...DEFAULT_OWNED_COSMETICS.glasses],
      scarves: [...DEFAULT_OWNED_COSMETICS.scarves],
      colors: [...DEFAULT_OWNED_COSMETICS.colors],
    },
    cosmetic: { ...DEFAULT_COSMETIC },
    stats: {
      wins: 0,
      losses: 0,
      draws: 0,
      shots: 0,
      hits: 0,
      pvpWins: 0,
      pvpLosses: 0,
      expeditionsCleared: [],
    },
    settings: { sound: true },
    createdAt: Date.now(),
  };
}

function intIn(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
  return Math.max(min, Math.min(max, n));
}

function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return randomName();
  const cleaned = raw.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME_LEN);
  return cleaned.length >= 1 ? cleaned : randomName();
}

/** Validasi & bersihkan profil dari localStorage / input tak terpercaya. */
export function sanitizeProfile(raw: unknown): PlayerProfile {
  const base = defaultProfile();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;

  const id =
    typeof r.id === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(r.id) ? r.id : base.id;
  const name = sanitizeName(r.name);

  let level = intIn(r.level, 1, 99, 1);
  let exp = intIn(r.exp, 0, 1_000_000, 0);
  // Normalisasi EXP yang melebihi ambang level.
  let guard = 0;
  while (exp >= expToNext(level) && level < 99 && guard++ < 200) {
    exp -= expToNext(level);
    level += 1;
  }
  if (level >= 99) exp = Math.min(exp, expToNext(99) - 1);

  const coins = intIn(r.coins, 0, 9_999_999, 0);

  const ownedRaw = Array.isArray(r.ownedWeapons) ? r.ownedWeapons : [];
  const ownedWeapons = uniq<WeaponId>([
    ...STARTING_WEAPONS,
    'granat',
    ...ownedRaw.filter(isWeaponId),
  ]);

  const loadoutRaw = Array.isArray(r.loadout) ? r.loadout : [];
  let loadout = uniq<WeaponId>(loadoutRaw.filter(isWeaponId)).filter((w) => ownedWeapons.includes(w));
  if (loadout.length === 0) loadout = DEFAULT_LOADOUT.filter((w) => ownedWeapons.includes(w));
  loadout = loadout.slice(0, MAX_LOADOUT);

  const upgrades: Partial<Record<WeaponId, number>> = {};
  if (r.upgrades && typeof r.upgrades === 'object') {
    for (const [k, v] of Object.entries(r.upgrades as Record<string, unknown>)) {
      if (isWeaponId(k)) upgrades[k] = clampRefine(v as number);
    }
  }

  const ocRaw = (r.ownedCosmetics && typeof r.ownedCosmetics === 'object' ? r.ownedCosmetics : {}) as Record<string, unknown>;
  const hats = new Set<HatId>(HATS.map((h) => h.id));
  const glasses = new Set<GlassesId>(GLASSES.map((g) => g.id));
  const scarves = new Set<ScarfId>(SCARVES.map((s) => s.id));
  const colors = new Set<ColorId>(COLORS.map((c) => c.id));
  const ownedCosmetics: OwnedCosmetics = {
    hats: uniq<HatId>(['none', ...((Array.isArray(ocRaw.hats) ? ocRaw.hats : []) as HatId[]).filter((h) => hats.has(h))]),
    glasses: uniq<GlassesId>(['none', ...((Array.isArray(ocRaw.glasses) ? ocRaw.glasses : []) as GlassesId[]).filter((g) => glasses.has(g))]),
    scarves: uniq<ScarfId>(['none', ...((Array.isArray(ocRaw.scarves) ? ocRaw.scarves : []) as ScarfId[]).filter((s) => scarves.has(s))]),
    colors: uniq<ColorId>(['hitam', ...((Array.isArray(ocRaw.colors) ? ocRaw.colors : []) as ColorId[]).filter((c) => colors.has(c))]),
  };

  const cos = sanitizeCosmetic(r.cosmetic);
  const cosmetic = {
    hat: ownedCosmetics.hats.includes(cos.hat) ? cos.hat : 'none',
    glasses: ownedCosmetics.glasses.includes(cos.glasses) ? cos.glasses : 'none',
    scarf: ownedCosmetics.scarves.includes(cos.scarf) ? cos.scarf : 'none',
    color: ownedCosmetics.colors.includes(cos.color) ? cos.color : 'hitam',
  } as const;

  const stRaw = (r.stats && typeof r.stats === 'object' ? r.stats : {}) as Record<string, unknown>;
  const stageIds = new Set(EXPEDITION_STAGES.map((s) => s.id));
  const clearedRaw = Array.isArray(stRaw.expeditionsCleared) ? stRaw.expeditionsCleared : [];
  const stats = {
    wins: intIn(stRaw.wins, 0, 9_999_999, 0),
    losses: intIn(stRaw.losses, 0, 9_999_999, 0),
    draws: intIn(stRaw.draws, 0, 9_999_999, 0),
    shots: intIn(stRaw.shots, 0, 9_999_999, 0),
    hits: intIn(stRaw.hits, 0, 9_999_999, 0),
    pvpWins: intIn(stRaw.pvpWins, 0, 9_999_999, 0),
    pvpLosses: intIn(stRaw.pvpLosses, 0, 9_999_999, 0),
    expeditionsCleared: uniq(clearedRaw.filter((x): x is string => typeof x === 'string' && stageIds.has(x))),
  };

  const setRaw = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>;
  const settings = { sound: typeof setRaw.sound === 'boolean' ? setRaw.sound : true };
  const createdAt = typeof r.createdAt === 'number' && r.createdAt > 0 ? Math.floor(r.createdAt) : Date.now();

  return {
    version: 1,
    id,
    name,
    level,
    exp,
    coins,
    ownedWeapons,
    loadout,
    upgrades,
    ownedCosmetics,
    cosmetic: { ...cosmetic },
    stats,
    settings,
    createdAt,
  };
}

export interface ExpResult {
  leveledUp: boolean;
  levelsGained: number;
  newLevel: number;
}

/** Tambah EXP ke profil (mutasi) dan proses naik level. */
export function addExp(profile: PlayerProfile, amount: number): ExpResult {
  const startLevel = profile.level;
  profile.exp += Math.max(0, Math.floor(amount));
  let guard = 0;
  while (profile.level < 99 && profile.exp >= expToNext(profile.level) && guard++ < 500) {
    profile.exp -= expToNext(profile.level);
    profile.level += 1;
  }
  if (profile.level >= 99) profile.exp = Math.min(profile.exp, expToNext(99) - 1);
  return {
    leveledUp: profile.level > startLevel,
    levelsGained: profile.level - startLevel,
    newLevel: profile.level,
  };
}

/** Tambah koin & EXP sekaligus (mutasi). */
export function grantReward(profile: PlayerProfile, reward: Reward): ExpResult {
  profile.coins = Math.min(9_999_999, profile.coins + Math.max(0, Math.floor(reward.coins)));
  return addExp(profile, reward.exp);
}

export function ownWeapon(profile: PlayerProfile, id: WeaponId): boolean {
  return profile.ownedWeapons.includes(id);
}

export function weaponRefine(profile: PlayerProfile, id: WeaponId): number {
  return clampRefine(profile.upgrades[id]);
}

export function setRefine(profile: PlayerProfile, id: WeaponId, level: number): void {
  profile.upgrades[id] = Math.max(0, Math.min(MAX_REFINE, Math.floor(level)));
}
