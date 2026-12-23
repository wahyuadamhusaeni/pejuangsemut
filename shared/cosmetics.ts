import type { ColorId, CosmeticConfig, GlassesId, HatId, OwnedCosmetics, ScarfId } from './types.ts';

export interface CosmeticDef<T extends string> {
  id: T;
  name: string;
  desc: string;
  price: number;
  emoji: string;
}

export const HATS: CosmeticDef<HatId>[] = [
  { id: 'none', name: 'Tanpa Topi', desc: 'Tampil polos dan percaya diri.', price: 0, emoji: '🚫' },
  { id: 'jerami', name: 'Topi Jerami', desc: 'Hangat, teduh, dan cocok buat petualangan di taman.', price: 100, emoji: '👒' },
  { id: 'koboi', name: 'Topi Koboi', desc: 'Penembak jitu sejati di padang rumput.', price: 180, emoji: '🤠' },
  { id: 'daun', name: 'Topi Daun', desc: 'Daun segar sebagai pelindung kepala.', price: 150, emoji: '🍃' },
  { id: 'properti', name: 'Topi Properti', desc: 'Topi kokoh untuk semut pekerja keras.', price: 280, emoji: '⛑️' },
  { id: 'ksatria', name: 'Helm Ksatria', desc: 'Baja tebal, nyali makin tebal.', price: 350, emoji: '🪖' },
  { id: 'mahkota', name: 'Mahkota Emas', desc: 'Hanya untuk semut paling berkelas.', price: 600, emoji: '👑' },
];

export const GLASSES: CosmeticDef<GlassesId>[] = [
  { id: 'none', name: 'Tanpa Kacamata', desc: 'Mata besar polos.', price: 0, emoji: '🚫' },
  { id: 'hitam', name: 'Kacamata Hitam', desc: 'Keren dan misterius.', price: 120, emoji: '🕶️' },
  { id: 'tigaD', name: 'Kacamata 3D', desc: 'Bikin ledakan terlihat lebih nyata.', price: 160, emoji: '🥽' },
  { id: 'bulat', name: 'Kacamata Bulat', desc: 'Gaya ilmuwan cerdik.', price: 100, emoji: '👓' },
];

export const SCARVES: CosmeticDef<ScarfId>[] = [
  { id: 'none', name: 'Tanpa Syal', desc: 'Leher bebas.', price: 0, emoji: '🚫' },
  { id: 'merah', name: 'Syal Merah', desc: 'Semangat membara!', price: 100, emoji: '🧣' },
  { id: 'biru', name: 'Syal Biru', desc: 'Tenang dan sejuk.', price: 100, emoji: '🧣' },
  { id: 'hijau', name: 'Syal Hijau', desc: 'Menyatu dengan alam.', price: 100, emoji: '🧣' },
];

export const COLORS: CosmeticDef<ColorId>[] = [
  { id: 'hitam', name: 'Semut Hitam', desc: 'Warna asli semut pejuang.', price: 0, emoji: '🐜' },
  { id: 'merah', name: 'Semut Merah', desc: 'Garang dan pemberani.', price: 150, emoji: '🔴' },
  { id: 'biru', name: 'Semut Biru', desc: 'Tenang namun mematikan.', price: 150, emoji: '🔵' },
  { id: 'hijau', name: 'Semut Hijau', desc: 'Ahli kamuflase di dedaunan.', price: 150, emoji: '🟢' },
  { id: 'ungu', name: 'Semut Ungu', desc: 'Misterius dan elegan.', price: 200, emoji: '🟣' },
  { id: 'emas', name: 'Semut Emas', desc: 'Kilau sang juara!', price: 450, emoji: '🟡' },
];

export const DEFAULT_COSMETIC: CosmeticConfig = { hat: 'none', glasses: 'none', scarf: 'none', color: 'hitam' };
export const DEFAULT_OWNED_COSMETICS: OwnedCosmetics = {
  hats: ['none'],
  glasses: ['none'],
  scarves: ['none'],
  colors: ['hitam'],
};

/** Palet warna badan semut: [terang, utama, gelap] */
export const ANT_PALETTES: Record<ColorId, [string, string, string]> = {
  hitam: ['#8a5a44', '#5b3426', '#3a1f16'],
  merah: ['#ff7a5c', '#d63a2e', '#8f1f1c'],
  biru: ['#74b9ff', '#2f80ed', '#1b4a94'],
  hijau: ['#8fe388', '#3fa34d', '#236b31'],
  ungu: ['#c39bff', '#8e5bd6', '#55308c'],
  emas: ['#ffe680', '#f2b705', '#a87400'],
};

export const SCARF_COLORS: Record<ScarfId, string> = {
  none: 'transparent',
  merah: '#e63946',
  biru: '#3a86ff',
  hijau: '#2a9d8f',
};

export const COSMETIC_PRICE: Record<string, number> = Object.fromEntries(
  [
    ...HATS.map((h) => ['hat:' + h.id, h.price]),
    ...GLASSES.map((g) => ['glasses:' + g.id, g.price]),
    ...SCARVES.map((s) => ['scarf:' + s.id, s.price]),
    ...COLORS.map((c) => ['color:' + c.id, c.price]),
  ],
);

const hatIds = new Set(HATS.map((h) => h.id));
const glassesIds = new Set(GLASSES.map((g) => g.id));
const scarfIds = new Set(SCARVES.map((s) => s.id));
const colorIds = new Set(COLORS.map((c) => c.id));

export function isHatId(v: unknown): v is HatId {
  return typeof v === 'string' && hatIds.has(v as HatId);
}
export function isGlassesId(v: unknown): v is GlassesId {
  return typeof v === 'string' && glassesIds.has(v as GlassesId);
}
export function isScarfId(v: unknown): v is ScarfId {
  return typeof v === 'string' && scarfIds.has(v as ScarfId);
}
export function isColorId(v: unknown): v is ColorId {
  return typeof v === 'string' && colorIds.has(v as ColorId);
}

export function sanitizeCosmetic(raw: unknown): CosmeticConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    hat: isHatId(r.hat) ? r.hat : 'none',
    glasses: isGlassesId(r.glasses) ? r.glasses : 'none',
    scarf: isScarfId(r.scarf) ? r.scarf : 'none',
    color: isColorId(r.color) ? r.color : 'hitam',
  };
}
