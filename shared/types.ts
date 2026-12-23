// Tipe bersama untuk client, server, dan simulasi.

export type WeaponId = 'meriam' | 'pistol' | 'roket' | 'granat' | 'mortir' | 'hujan' | 'kutuk';
export type Difficulty = 'easy' | 'normal' | 'hard';

/** Tipe serangan yang dipilih sebelum menembak; setiap tipe memakai energi semut. */
export type AttackModeId =
  | 'normal'
  | 'pow10'
  | 'pow20'
  | 'pow30'
  | 'pow40'
  | 'pow50'
  | 'peluru1'
  | 'peluru2'
  | 'sebar3';

export type HatId = 'none' | 'jerami' | 'koboi' | 'daun' | 'ksatria' | 'properti' | 'mahkota';
export type GlassesId = 'none' | 'hitam' | 'tigaD' | 'bulat';
export type ScarfId = 'none' | 'merah' | 'biru' | 'hijau';
export type ColorId = 'hitam' | 'merah' | 'biru' | 'ungu' | 'hijau' | 'emas';

export interface CosmeticConfig {
  hat: HatId;
  glasses: GlassesId;
  scarf: ScarfId;
  color: ColorId;
}

export interface OwnedCosmetics {
  hats: HatId[];
  glasses: GlassesId[];
  scarves: ScarfId[];
  colors: ColorId[];
}

export interface PlayerStats {
  wins: number;
  losses: number;
  draws: number;
  shots: number;
  hits: number;
  pvpWins: number;
  pvpLosses: number;
  expeditionsCleared: string[];
}

export interface PlayerProfile {
  version: 1;
  id: string;
  name: string;
  level: number;
  exp: number;
  coins: number;
  ownedWeapons: WeaponId[];
  loadout: WeaponId[];
  upgrades: Partial<Record<WeaponId, number>>;
  ownedCosmetics: OwnedCosmetics;
  cosmetic: CosmeticConfig;
  stats: PlayerStats;
  settings: { sound: boolean };
  createdAt: number;
}

/** Profil ringkas yang dikirim ke server saat PvP. */
export interface NetProfile {
  playerId: string;
  name: string;
  level: number;
  guildTag?: string;
  loadout: WeaponId[];
  upgrades: Partial<Record<WeaponId, number>>;
  cosmetic: CosmeticConfig;
}

/** Informasi pemain di dalam match (dipakai client & server). */
export interface MatchPlayer {
  id: string;
  name: string;
  guildTag?: string;
  level: number;
  loadout: WeaponId[];
  upgrades: Partial<Record<WeaponId, number>>;
  cosmetic: CosmeticConfig;
  scale?: number;
}

export interface AntState {
  hp: number;
  maxHp: number;
  x: number;
  y: number; // posisi kaki (bawah) semut
  alive: boolean;
  /** Energi yang tersisa pada giliran ini; habis untuk jalan & tipe serangan. */
  energy: number;
  /** Energi maksimum (penuh di awal setiap giliran). */
  maxEnergy: number;
}

export interface Shot {
  angle: number; // 0..90 derajat
  power: number; // 0..100
  weaponId: WeaponId;
  /** Tipe serangan (default 'normal'). */
  mode?: AttackModeId;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface Trace {
  id: number;
  owner: 0 | 1;
  weaponId: WeaponId;
  child: boolean;
  points: Vec2[];
  startT: number;
  endT: number;
  exploded: boolean;
}

export interface ExplosionEvent {
  t: number;
  x: number;
  y: number;
  radius: number;
  weaponId: WeaponId;
  owner: 0 | 1;
  child: boolean;
}

export interface HpEvent {
  t: number;
  target: 0 | 1;
  source: 0 | 1;
  delta: number;
  hpAfter: number;
  ko: boolean;
  ringOut: boolean;
}

export interface CarveEvent {
  t: number;
  x: number;
  y: number;
  radius: number;
}

export interface AntMove {
  player: 0 | 1;
  frames: { t: number; x: number; y: number }[];
  fell: boolean;
}

export interface ShotResult {
  traces: Trace[];
  explosions: ExplosionEvent[];
  hpEvents: HpEvent[];
  antMoves: AntMove[];
  carves: CarveEvent[];
  duration: number;
  finalGrid: Uint8Array;
  ants: [AntState, AntState];
  winner: 0 | 1 | 'draw' | null;
  damageDealt: [number, number]; // total damage yang diterima tiap ant
}

export type MatchWinner = 0 | 1 | 'draw';

export interface MatchState {
  seed: number;
  windMax: number;
  grid: Uint8Array;
  ants: [AntState, AntState];
  ammo: [Record<string, number>, Record<string, number>];
  players: [MatchPlayer, MatchPlayer];
  active: 0 | 1;
  turn: number; // jumlah tembakan yang sudah dilakukan
  wind: number;
  winner: MatchWinner | null;
}

// ===== Pesan WebSocket =====

export type ClientMsg =
  | { type: 'queue'; profile: NetProfile }
  | { type: 'cancelQueue' }
  | { type: 'createRoom'; profile: NetProfile }
  | { type: 'joinRoom'; code: string; profile: NetProfile }
  | { type: 'leaveRoom' }
  | { type: 'move'; dir: -1 | 1; steps: number }
  | { type: 'shoot'; angle: number; power: number; weaponId: WeaponId; mode?: AttackModeId }
  | { type: 'rematch' }
  | { type: 'resume'; matchId: string; playerId: string }
  | { type: 'ping'; t: number };

export interface NetPlayer {
  id: string;
  name: string;
  level: number;
  guildTag?: string;
  rating: number;
  cosmetic: CosmeticConfig;
  scale: number;
}

export interface TurnInfo {
  active: 0 | 1;
  wind: number;
  turn: number;
  remainingMs: number;
  graceMs: number;
}

export interface MatchEndInfo {
  winner: MatchWinner;
  reason: 'ko' | 'forfeit' | 'timeout' | 'draw';
  ratings: [number, number];
  delta: [number, number];
  rewards: [BattleReward, BattleReward];
  guildPoints?: [number, number];
}

export interface ShotBroadcast {
  shooter: 0 | 1;
  shot: Shot;
  wind: number;
  refine: number;
  extraDamageMul: number;
  /** Hasil simulasi tanpa finalGrid (grid client diperbarui lewat carves). */
  result: Omit<ShotResult, 'finalGrid'>;
  nextTurn: TurnInfo | null;
  matchEnd: MatchEndInfo | null;
}

export type ServerMsg =
  | { type: 'hello'; playerId: string; rating: number; guildId: string | null; guildTag: string | null }
  | { type: 'queued'; position: number }
  | { type: 'roomCreated'; code: string }
  | { type: 'roomJoined'; code: string; players: NetPlayer[] }
  | { type: 'roomLeft' }
  | { type: 'roomClosed'; reason: string }
  | { type: 'matchStart'; matchId: string; seed: number; windMax: number; you: 0 | 1; players: [NetPlayer, NetPlayer]; loadouts: [NetPlayerLoadout, NetPlayerLoadout]; hp: [number, number]; turn: TurnInfo; rematch?: boolean }
  | { type: 'turnStart'; matchId: string; turn: TurnInfo }
  | { type: 'antMoved'; matchId: string; player: 0 | 1; dir: -1 | 1; steps: number; ant: AntState }
  | { type: 'shotResolved'; matchId: string; data: ShotBroadcast }
  | { type: 'turnPassed'; matchId: string; turn: TurnInfo; skipped: 0 | 1; ants: [AntState, AntState] }
  | { type: 'matchEnd'; matchId: string; data: MatchEndInfo }
  | { type: 'opponentLeft'; matchId: string; graceMs: number }
  | { type: 'opponentBack'; matchId: string }
  | { type: 'rematchWaiting' }
  | { type: 'rematchDeclined' }
  | { type: 'stateSync'; matchId: string; snapshot: MatchSnapshot }
  | { type: 'pong'; t: number }
  | { type: 'errorMsg'; code: string; message: string };

export interface NetPlayerLoadout {
  loadout: WeaponId[];
  upgrades: Partial<Record<WeaponId, number>>;
  ammo: Record<string, number>;
}

export interface MatchSnapshot {
  matchId: string;
  you: 0 | 1;
  grid: number[];
  ants: [AntState, AntState];
  ammo: [Record<string, number>, Record<string, number>];
  turn: TurnInfo;
  winner: MatchWinner | null;
}

export interface BattleReward {
  coins: number;
  exp: number;
  ratingDelta: number;
  ratingAfter: number;
}
