import type { CosmeticConfig, Difficulty, HatId, WeaponId } from './types.ts';

export interface ExpeditionStage {
  id: string;
  no: number;
  name: string;
  bossName: string;
  tagline: string;
  desc: string;
  emoji: string;
  hp: number;
  difficulty: Difficulty;
  windMax: number;
  bossDamageMul: number;
  bossScale: number;
  bossLoadout: WeaponId[];
  bossCosmetic: CosmeticConfig;
  seed: number;
  rewardCoins: number;
  rewardExp: number;
  rewardHat?: HatId;
  rewardWeapon?: WeaponId;
}

export const EXPEDITION_STAGES: ExpeditionStage[] = [
  {
    id: 'exp1',
    no: 1,
    name: 'Lorong Daun',
    bossName: 'Bang Pekerja',
    tagline: 'Pemanasan santai',
    desc: 'Semut pekerja yang lelah pulang mencari makan. Ajak dia duel ringan dulu sebelum masuk lebih dalam.',
    emoji: '🍃',
    hp: 80,
    difficulty: 'easy',
    windMax: 6,
    bossDamageMul: 1,
    bossScale: 1,
    bossLoadout: ['meriam'],
    bossCosmetic: { hat: 'jerami', glasses: 'none', scarf: 'none', color: 'hitam' },
    seed: 9101,
    rewardCoins: 150,
    rewardExp: 60,
  },
  {
    id: 'exp2',
    no: 2,
    name: 'Bukit Kerikil',
    bossName: 'Kapten Tentara',
    tagline: 'Si penjaga pos',
    desc: 'Semut tentara bertopang dagu di bukit kerikil. Roket cabainya bukan main pedasnya!',
    emoji: '🪖',
    hp: 115,
    difficulty: 'normal',
    windMax: 9,
    bossDamageMul: 1,
    bossScale: 1.05,
    bossLoadout: ['meriam', 'roket'],
    bossCosmetic: { hat: 'ksatria', glasses: 'none', scarf: 'merah', color: 'merah' },
    seed: 9202,
    rewardCoins: 200,
    rewardExp: 80,
  },
  {
    id: 'exp3',
    no: 3,
    name: 'Gua Akar',
    bossName: 'Kumbang Badak',
    tagline: 'Badan besar, ledakan besar',
    desc: 'Kumbang badak bercula tajam menghuni gua akar. Hati-hati dengan hantaman mortirnya!',
    emoji: '🪲',
    hp: 150,
    difficulty: 'normal',
    windMax: 10,
    bossDamageMul: 1.05,
    bossScale: 1.3,
    bossLoadout: ['meriam', 'granat', 'roket'],
    bossCosmetic: { hat: 'ksatria', glasses: 'hitam', scarf: 'none', color: 'ungu' },
    seed: 9303,
    rewardCoins: 250,
    rewardExp: 100,
    rewardHat: 'daun',
  },
  {
    id: 'exp4',
    no: 4,
    name: 'Sarang Tawon',
    bossName: 'Ratu Tawon',
    tagline: 'Cepat dan menyengat',
    desc: 'Ratu tawon melesat dengan pistol anginnya. Jangan biarkan dia menembak duluan terlalu sering!',
    emoji: '🐝',
    hp: 185,
    difficulty: 'normal',
    windMax: 11,
    bossDamageMul: 1.08,
    bossScale: 1.15,
    bossLoadout: ['meriam', 'pistol', 'roket'],
    bossCosmetic: { hat: 'properti', glasses: 'tigaD', scarf: 'merah', color: 'emas' },
    seed: 9404,
    rewardCoins: 350,
    rewardExp: 130,
    rewardHat: 'ksatria',
  },
  {
    id: 'exp5',
    no: 5,
    name: 'Singgasana Raja Rayap',
    bossName: 'Raja Rayap',
    tagline: 'Bos terakhir ekspedisi',
    desc: 'Penguasa sarang rayap dengan mahkota emasnya. Kalahkan dia untuk merebut Kutuk Halilintar!',
    emoji: '👑',
    hp: 220,
    difficulty: 'hard',
    windMax: 12,
    bossDamageMul: 1,
    bossScale: 1.35,
    bossLoadout: ['meriam', 'granat', 'mortir'],
    bossCosmetic: { hat: 'mahkota', glasses: 'hitam', scarf: 'merah', color: 'emas' },
    seed: 9505,
    rewardCoins: 450,
    rewardExp: 180,
    rewardHat: 'mahkota',
    rewardWeapon: 'kutuk',
  },
];

export function getStage(id: string): ExpeditionStage | undefined {
  return EXPEDITION_STAGES.find((s) => s.id === id);
}

export const EXPEDITION_REPEAT_COINS = 40;
export const EXPEDITION_REPEAT_EXP = 20;
export const EXPEDITION_FIRST_EXP_BONUS = 40;
