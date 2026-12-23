import type { AttackModeId } from './types.ts';

// ===== Energi semut =====
// Di game aslinya (Perjuangan Semut), setiap semut punya "energi" (dasar 240)
// yang habis untuk berjalan kiri/kanan dan untuk memilih tipe serangan.
// Energi penuh lagi di awal setiap giliran.

export const ENERGY_BASE = 240;

export interface AttackModeDef {
  id: AttackModeId;
  name: string;
  /** Label pendek untuk chip di HUD. */
  short: string;
  desc: string;
  emoji: string;
  /** Biaya energi (mengikuti tabel komunitas Perjuangan Semut 2012–2014). */
  cost: number;
  /** Pengali damage per proyektil. */
  damageMul: number;
  /** Jumlah proyektil utama yang ditembakkan bersamaan. */
  projectiles: number;
  /** Jarak sudut (derajat) antar proyektil yang bersebelahan. */
  spreadDeg: number;
}

export const ATTACK_MODES: AttackModeDef[] = [
  {
    id: 'normal',
    name: 'Tembakan Normal',
    short: 'Normal',
    desc: 'Tembakan standar tanpa biaya energi.',
    emoji: '🎯',
    cost: 0,
    damageMul: 1,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'pow10',
    name: 'Kekuatan +10%',
    short: '+10%',
    desc: 'Kekuatan serangan +10%.',
    emoji: '💪',
    cost: 50,
    damageMul: 1.1,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'pow20',
    name: 'Kekuatan +20%',
    short: '+20%',
    desc: 'Kekuatan serangan +20%.',
    emoji: '💪',
    cost: 55,
    damageMul: 1.2,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'pow30',
    name: 'Kekuatan +30%',
    short: '+30%',
    desc: 'Kekuatan serangan +30%.',
    emoji: '💪',
    cost: 70,
    damageMul: 1.3,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'pow40',
    name: 'Kekuatan +40%',
    short: '+40%',
    desc: 'Kekuatan serangan +40%.',
    emoji: '💪',
    cost: 80,
    damageMul: 1.4,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'pow50',
    name: 'Kekuatan +50%',
    short: '+50%',
    desc: 'Kekuatan serangan +50%.',
    emoji: '💪',
    cost: 85,
    damageMul: 1.5,
    projectiles: 1,
    spreadDeg: 0,
  },
  {
    id: 'peluru1',
    name: 'Peluru +1',
    short: 'Peluru +1',
    desc: 'Tembakan ditambah 1 peluru yang menyebar; tiap peluru 65% damage.',
    emoji: '✌️',
    cost: 110,
    damageMul: 0.65,
    projectiles: 2,
    spreadDeg: 3,
  },
  {
    id: 'peluru2',
    name: 'Peluru +2',
    short: 'Peluru +2',
    desc: 'Tembakan ditambah 2 peluru yang menyebar; tiap peluru 48% damage.',
    emoji: '🔱',
    cost: 110,
    damageMul: 0.48,
    projectiles: 3,
    spreadDeg: 2.5,
  },
  {
    id: 'sebar3',
    name: 'Sebar 3',
    short: 'Sebar 3',
    desc: 'Peluru menyebar lebar menjadi 3; kekuatan tiap peluru dibagi 3.',
    emoji: '🌟',
    cost: 110,
    damageMul: 1 / 3,
    projectiles: 3,
    spreadDeg: 9,
  },
];

const MODE_MAP = new Map<AttackModeId, AttackModeDef>(ATTACK_MODES.map((m) => [m.id, m]));

export function isAttackModeId(v: unknown): v is AttackModeId {
  return typeof v === 'string' && MODE_MAP.has(v as AttackModeId);
}

/** Ambil definisi tipe serangan; id tidak dikenal/tidak diisi dianggap 'normal'. */
export function getAttackMode(id: unknown): AttackModeDef {
  return (typeof id === 'string' ? MODE_MAP.get(id as AttackModeId) : undefined) ?? ATTACK_MODES[0]!;
}

/** Selisih sudut (derajat) tiap proyektil terhadap sudut bidikan. */
export function modeAngleOffsets(mode: AttackModeDef): number[] {
  const n = Math.max(1, mode.projectiles);
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    out.push((k - (n - 1) / 2) * mode.spreadDeg);
  }
  return out;
}
