import type { WeaponId } from './types.ts';

// ===== Konstanta dunia =====
export const WORLD_W = 1280;
export const WORLD_H = 720;
export const CELL = 8;
export const GRID_W = WORLD_W / CELL; // 160
export const GRID_H = WORLD_H / CELL; // 90

export const BASE_HP = 100;
export const TURN_MS = 30000;
export const ANIM_GRACE_MS = 5000;
export const RECONNECT_GRACE_MS = 20000;
export const REMATCH_GRACE_MS = 60000;

export const MAX_REFINE = 10;
export const REFINE_DMG_BONUS = 0.04;

export const GRAVITY = 900; // px/s^2
export const WIND_ACCEL = 14; // px/s^2 per satuan angin
export const POWER_TO_SPEED = 13.5; // px/s per satuan power
export const WIND_DEFAULT_MAX = 10;

export const TURN_ANGLE_MIN = 0;
export const TURN_ANGLE_MAX = 90;
export const TURN_POWER_MIN = 0;
export const TURN_POWER_MAX = 100;

export type TrailKind = 'smoke' | 'flame' | 'sparkle' | 'honey' | 'wind';

export interface SplitDef {
  count: number;
  vxFactor: number;
  spreadVx: number;
  vy: number;
  damage: number;
  radius: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  desc: string;
  emoji: string;
  ammo: number; // -1 = tak terbatas
  damage: number; // 0 untuk proyektil induk yang memecah
  radius: number;
  speedMul: number;
  gravityMul: number;
  split?: SplitDef;
  trail: TrailKind;
  color: string;
  glow: string;
  /** Harga beli (0 = sudah dimiliki sejak awal). */
  price: number;
  /** Syarat level untuk membeli (0 = tanpa syarat level). */
  unlockLevel: number;
  /** Wajib menyelesaikan tahap ekspedisi ini untuk membuka (opsional). */
  expeditionUnlock?: string;
  /** Bisa dibeli di toko? (false = hanya dari ekspedisi) */
  buyable: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  meriam: {
    id: 'meriam',
    name: 'Meriam Kayu',
    desc: 'Meriam andalan semut. Amunisi tak terbatas, damage sedang, radius ledakan cukup.',
    emoji: '💥',
    ammo: -1,
    damage: 30,
    radius: 62,
    speedMul: 1,
    gravityMul: 1,
    trail: 'smoke',
    color: '#8a5a2b',
    glow: '#ffd166',
    price: 0,
    unlockLevel: 1,
    buyable: false,
  },
  pistol: {
    id: 'pistol',
    name: 'Pistol Angin',
    desc: 'Tembakan lurus super cepat dengan gravitasi kecil. Jagoan untuk tembakan tepat sasaran.',
    emoji: '🎯',
    ammo: 3,
    damage: 24,
    radius: 38,
    speedMul: 1.45,
    gravityMul: 0.38,
    trail: 'wind',
    color: '#5ec8f2',
    glow: '#d9f6ff',
    price: 260,
    unlockLevel: 2,
    buyable: true,
  },
  roket: {
    id: 'roket',
    name: 'Roket Cabai',
    desc: 'Meluncur cepat dan pedas! Damage langsung tinggi dengan radius ledakan sedang.',
    emoji: '🌶️',
    ammo: 3,
    damage: 46,
    radius: 52,
    speedMul: 1.15,
    gravityMul: 0.8,
    trail: 'flame',
    color: '#ff5a36',
    glow: '#ffd23f',
    price: 0,
    unlockLevel: 1,
    buyable: false,
  },
  granat: {
    id: 'granat',
    name: 'Granat Madu',
    desc: 'Lobelan berat berisi madu lengket. Radius ledakan besar, cocok untuk merusak kubu tanah.',
    emoji: '🍯',
    ammo: 2,
    damage: 42,
    radius: 88,
    speedMul: 0.95,
    gravityMul: 1.08,
    trail: 'honey',
    color: '#f2a81d',
    glow: '#ffe27a',
    price: 380,
    unlockLevel: 3,
    buyable: true,
  },
  mortir: {
    id: 'mortir',
    name: 'Mortir Gempur',
    desc: 'Meluncur tinggi lalu menghantam dengan ledakan raksasa. Mampu membuat kawah paling dalam.',
    emoji: '💣',
    ammo: 2,
    damage: 55,
    radius: 105,
    speedMul: 1,
    gravityMul: 1.15,
    trail: 'smoke',
    color: '#4b4f63',
    glow: '#ff9f43',
    price: 650,
    unlockLevel: 4,
    buyable: true,
  },
  hujan: {
    id: 'hujan',
    name: 'Hujan Peluru',
    desc: 'Di puncak lintasan, proyektil pecah menjadi tiga bom kecil yang menghujani area luas.',
    emoji: '🌧️',
    ammo: 1,
    damage: 0,
    radius: 46,
    speedMul: 1,
    gravityMul: 1,
    split: { count: 3, vxFactor: 0.3, spreadVx: 195, vy: 70, damage: 22, radius: 50 },
    trail: 'sparkle',
    color: '#8e6cf5',
    glow: '#d9ccff',
    price: 950,
    unlockLevel: 6,
    buyable: true,
  },
  kutuk: {
    id: 'kutuk',
    name: 'Kutuk Halilintar',
    desc: 'Ultimate legendaris! Bola petir raksasa yang menghancurkan segalanya dalam radius sangat luas.',
    emoji: '⚡',
    ammo: 1,
    damage: 75,
    radius: 120,
    speedMul: 1.05,
    gravityMul: 1.25,
    trail: 'sparkle',
    color: '#ffd93b',
    glow: '#fff7c2',
    price: 2500,
    unlockLevel: 0,
    expeditionUnlock: 'exp5',
    buyable: true,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['meriam', 'pistol', 'roket', 'granat', 'mortir', 'hujan', 'kutuk'];

export const DEFAULT_LOADOUT: WeaponId[] = ['meriam', 'roket', 'granat'];
export const MAX_LOADOUT = 3;
export const STARTING_WEAPONS: WeaponId[] = ['meriam', 'roket'];

/** Biaya refine dari level saat ini ke level+1 (indeks = level refine saat ini, 0..9). */
export const REFINE_COSTS = [40, 70, 110, 160, 220, 300, 400, 520, 680, 900];

export function clampRefine(level: number | undefined): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(MAX_REFINE, Math.floor(level as number)));
}

/** Pengali damage dari refine (1.0 di refine 0, 1.4 di refine +10). */
export function damageMultiplier(refine: number | undefined): number {
  return 1 + REFINE_DMG_BONUS * clampRefine(refine);
}

/** Damage dasar efektif setelah refine (dibulatkan). */
export function weaponDamage(id: WeaponId, refine: number | undefined): number {
  const def = WEAPONS[id];
  const base = def.split ? def.split.damage : def.damage;
  return Math.round(base * damageMultiplier(refine));
}

/** Faktor damage berdasarkan jarak dari pusat ledakan (falloff linier 1 -> 0.35). */
export function blastFactor(dist: number, radius: number): number {
  if (radius <= 0) return 1;
  const f = 1 - 0.65 * (Math.max(0, dist) / radius);
  return Math.max(0.35, Math.min(1, f));
}

export function refineCost(currentLevel: number): number | null {
  if (currentLevel < 0 || currentLevel >= MAX_REFINE) return null;
  return REFINE_COSTS[currentLevel];
}

/** Damage dasar (sebelum refine) yang ditampilkan di UI. */
export function weaponBaseDamage(id: WeaponId): number {
  const def = WEAPONS[id];
  return def.split ? def.split.damage : def.damage;
}

export function isWeaponId(v: unknown): v is WeaponId {
  return typeof v === 'string' && (WEAPON_ORDER as string[]).includes(v);
}

export function clampAngle(a: number): number {
  if (!Number.isFinite(a)) return 45;
  return Math.max(TURN_ANGLE_MIN, Math.min(TURN_ANGLE_MAX, a));
}

export function clampPower(p: number): number {
  if (!Number.isFinite(p)) return 50;
  return Math.max(TURN_POWER_MIN, Math.min(TURN_POWER_MAX, p));
}
