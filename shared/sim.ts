import type {
  AntMove,
  AntState,
  CarveEvent,
  ExplosionEvent,
  HpEvent,
  MatchPlayer,
  MatchState,
  Shot,
  ShotResult,
  Trace,
  WeaponId,
} from './types.ts';
import type { SplitDef } from './weapons.ts';
import { ENERGY_BASE, getAttackMode, modeAngleOffsets } from './energy.ts';
import {
  BASE_HP,
  GRAVITY,
  POWER_TO_SPEED,
  WEAPONS,
  WIND_ACCEL,
  WIND_DEFAULT_MAX,
  WORLD_H,
  WORLD_W,
  blastFactor,
  clampAngle,
  clampPower,
  damageMultiplier,
} from './weapons.ts';
import {
  bodyHitsTerrain,
  carveTerrain,
  findLandingY,
  generateTerrain,
  isSolidAt,
  mixSeed,
  mulberry32,
  spawnPoints,
} from './terrain.ts';

export const SIM_DT = 1 / 120;
const MAX_FLIGHT_TIME = 12;
const MAX_SETTLE_TIME = 8;
const ANT_BODY_Y = 26;
const ANT_HIT_R = 26;
const PROJ_HIT_R = 6;
const KNOCK_BASE = 190;
const KNOCK_SCALE = 360;
const ANT_GRAVITY_MUL = 1.1;
const FALL_DMG_SPEED = 650;
const RING_OUT_Y = WORLD_H + 30;
const RING_OUT_X = 70;

export interface ShotInput {
  grid: Uint8Array;
  ants: [AntState, AntState];
  wind: number;
  shooter: 0 | 1;
  shot: Shot;
  /** Pengali damage (refine senjata × modifier boss). */
  damageMul: number;
}

interface Proj {
  id: number;
  owner: 0 | 1;
  weaponId: WeaponId;
  child: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  damage: number; // damage dasar sudah dikali damageMul
  radius: number;
  split: SplitDef | null;
  dead: boolean;
  trace: Trace;
}

/** Angin deterministik untuk giliran ke-turn (0-based). */
export function nextWind(seed: number, turn: number, windMax: number = WIND_DEFAULT_MAX): number {
  const rng = mulberry32(mixSeed(seed, turn * 7919 + 101));
  const v = Math.round((rng() * 2 - 1) * windMax);
  return Math.max(-windMax, Math.min(windMax, v));
}

/**
 * Simulasi satu tembakan: lintasan proyektil, ledakan, carve terrain, knockback & jatuh.
 * Fungsi murni: tidak memutasi input (grid & ants di-clone).
 */
export function simulateShot(input: ShotInput): ShotResult {
  const grid = input.grid.slice();
  const ants: [AntState, AntState] = [
    { ...input.ants[0], energy: input.ants[0].energy ?? ENERGY_BASE, maxEnergy: input.ants[0].maxEnergy ?? ENERGY_BASE },
    { ...input.ants[1], energy: input.ants[1].energy ?? ENERGY_BASE, maxEnergy: input.ants[1].maxEnergy ?? ENERGY_BASE },
  ];
  const shooter = input.shooter;
  const facing = shooter === 0 ? 1 : -1;
  const mode = getAttackMode(input.shot.mode);
  const shot: Shot = {
    angle: clampAngle(input.shot.angle),
    power: clampPower(input.shot.power),
    weaponId: input.shot.weaponId,
    mode: mode.id,
  };
  const def = WEAPONS[shot.weaponId] ?? WEAPONS.meriam;
  const damageMul = Math.max(0, input.damageMul);
  // Pengali damage total: refine/boss (input) × tipe serangan (mode).
  const dmgScale = damageMul * mode.damageMul;
  const windAccel = input.wind * WIND_ACCEL;

  const traces: Trace[] = [];
  const explosions: ExplosionEvent[] = [];
  const hpEvents: HpEvent[] = [];
  const carves: CarveEvent[] = [];
  const damageDealt: [number, number] = [0, 0];
  const fell: [boolean, boolean] = [false, false];

  // ===== 1. Lintasan proyektil =====
  const self = ants[shooter];
  let mx = self.x + facing * 38;
  let my = self.y - 42;
  for (let i = 0; i < 8 && isSolidAt(grid, mx, my); i++) {
    mx = self.x + facing * (24 + i * 6);
    my = self.y - 46 - i * 8;
  }
  const speed = shot.power * POWER_TO_SPEED * def.speedMul;

  const projs: Proj[] = [];
  let traceId = 0;

  const makeTrace = (
    owner: 0 | 1,
    weaponId: WeaponId,
    child: boolean,
    x: number,
    y: number,
    startT: number,
  ): Trace => {
    const tr: Trace = {
      id: traceId++,
      owner,
      weaponId,
      child,
      points: [{ x, y }],
      startT,
      endT: 0,
      exploded: false,
    };
    traces.push(tr);
    return tr;
  };

  // Satu proyektil utama untuk tiap proyektil pada tipe serangan (biasanya 1).
  for (const offDeg of modeAngleOffsets(mode)) {
    const rad = (clampAngle(shot.angle + offDeg) * Math.PI) / 180;
    const tr = makeTrace(shooter, def.id, false, mx, my, 0);
    projs.push({
      id: tr.id,
      owner: shooter,
      weaponId: def.id,
      child: false,
      x: mx,
      y: my,
      vx: Math.cos(rad) * speed * facing,
      vy: -Math.sin(rad) * speed,
      gravity: GRAVITY * def.gravityMul,
      damage: (def.split ? def.split.damage : def.damage) * dmgScale,
      radius: def.split ? def.split.radius : def.radius,
      split: def.split ?? null,
      dead: false,
      trace: tr,
    });
  }

  let t = 0;

  interface Vel {
    vx: number;
    vy: number;
    active: boolean;
  }
  const vel: [Vel, Vel] = [
    { vx: 0, vy: 0, active: false },
    { vx: 0, vy: 0, active: false },
  ];

  const explode = (p: Proj, ex: number, ey: number, at: number) => {
    p.dead = true;
    p.trace.endT = at;
    p.trace.exploded = true;
    const R = p.radius;
    const carveR = R * 0.95;
    carveTerrain(grid, ex, ey, carveR);
    carves.push({ t: at, x: ex, y: ey, radius: carveR });
    explosions.push({ t: at, x: ex, y: ey, radius: R, weaponId: p.weaponId, owner: p.owner, child: p.child });

    for (let a = 0; a < 2; a++) {
      const ant = ants[a]!;
      if (!ant.alive) continue;
      const cx = ant.x;
      const cy = ant.y - ANT_BODY_Y;
      let dx = cx - ex;
      let dy = cy - ey;
      const dist = Math.hypot(dx, dy);
      if (dist > R + 12) continue;
      const factor = blastFactor(Math.max(0, dist - 6), R);
      const dmg = Math.max(1, Math.round(p.damage * factor));
      const hpAfter = Math.max(0, ant.hp - dmg);
      const ko = hpAfter <= 0;
      ant.hp = hpAfter;
      if (ko) ant.alive = false;
      damageDealt[a] += dmg;
      hpEvents.push({ t: at, target: a as 0 | 1, source: p.owner, delta: dmg, hpAfter, ko, ringOut: false });
      // Knockback
      if (dist < 0.001) {
        dx = 0;
        dy = -1;
      } else {
        dx /= dist;
        dy /= dist;
      }
      const knock = KNOCK_BASE + KNOCK_SCALE * factor;
      vel[a].vx += dx * knock * 1.15;
      vel[a].vy += dy * knock - 170;
      vel[a].active = true;
    }
  };

  // Loop penerbangan proyektil (proyektil cluster bisa menambah proyektil baru).
  let flightSafety = 0;
  while (projs.some((p) => !p.dead) && t < MAX_FLIGHT_TIME && flightSafety++ < 100000) {
    t += SIM_DT;
    const count = projs.length;
    for (let i = 0; i < count; i++) {
      const p = projs[i];
      if (p.dead) continue;
      p.vx += windAccel * SIM_DT;
      p.vy += p.gravity * SIM_DT;
      const prevX = p.x;
      const prevY = p.y;
      p.x += p.vx * SIM_DT;
      p.y += p.vy * SIM_DT;

      // Keluar arena?
      if (p.x < -300 || p.x > WORLD_W + 300 || p.y > WORLD_H + 160 || p.y < -1000) {
        p.dead = true;
        p.trace.endT = t;
        continue;
      }

      // Pecah di puncak lintasan (hanya proyektil induk dengan split).
      if (p.split && !p.child && p.vy >= 0) {
        p.trace.points.push({ x: p.x, y: p.y });
        p.dead = true;
        p.trace.endT = t;
        const sp = p.split;
        for (let k = 0; k < sp.count; k++) {
          const off = k - (sp.count - 1) / 2;
          const cvx = p.vx * sp.vxFactor + off * sp.spreadVx;
          const cvy = Math.max(p.vy, 0) + sp.vy;
          const cTrace = makeTrace(p.owner, p.weaponId, true, p.x, p.y, t);
          projs.push({
            id: cTrace.id,
            owner: p.owner,
            weaponId: p.weaponId,
            child: true,
            x: p.x,
            y: p.y,
            vx: cvx,
            vy: cvy,
            gravity: p.gravity,
            damage: sp.damage * dmgScale,
            radius: sp.radius,
            split: null,
            dead: false,
            trace: cTrace,
          });
        }
        continue;
      }

      // Tabrak semut?
      let hit = false;
      for (let a = 0; a < 2; a++) {
        const ant = ants[a]!;
        if (!ant.alive) continue;
        const cx = ant.x;
        const cy = ant.y - ANT_BODY_Y;
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d <= ANT_HIT_R + PROJ_HIT_R) {
          p.trace.points.push({ x: p.x, y: p.y });
          explode(p, p.x, p.y, t);
          hit = true;
          break;
        }
      }
      if (hit) continue;

      // Tabrak terrain?
      if (isSolidAt(grid, p.x, p.y)) {
        // Ledakkan sedikit di belakang titik tumbukan agar tidak terkubur.
        p.trace.points.push({ x: p.x, y: p.y });
        explode(p, prevX, prevY, t);
        continue;
      }

      p.trace.points.push({ x: p.x, y: p.y });
    }
  }
  // Sisa proyektil yang melewati batas waktu dianggap hilang.
  for (const p of projs) {
    if (!p.dead) {
      p.dead = true;
      p.trace.endT = t;
    }
  }

  // ===== 2. Fisika semut (knockback, jatuh, ring-out) =====
  const settleStart = t;
  const frames: [{ t: number; x: number; y: number }[], { t: number; x: number; y: number }[]] = [[], []];
  const settled: [boolean, boolean] = [false, false];
  const started: [boolean, boolean] = [false, false];

  for (let a = 0; a < 2; a++) {
    const ant = ants[a]!;
    if (!vel[a]!.active) {
      // Tanpa knockback: cek apakah masih ada pijakan (terrain bisa tergerus ledakan).
      const support = findLandingY(grid, ant.x, ant.y, 8);
      if (support === null) {
        vel[a].active = true;
        vel[a].vy = 0;
      } else {
        settled[a] = true;
        if (Math.abs(support - ant.y) > 0.5) ant.y = support;
      }
    }
  }

  let settleSafety = 0;
  while ((!settled[0] || !settled[1]) && t - settleStart < MAX_SETTLE_TIME && settleSafety++ < 100000) {
    t += SIM_DT;
    for (let a = 0; a < 2; a++) {
      if (settled[a]) continue;
      const ant = ants[a]!;
      if (!started[a]) {
        started[a] = true;
        frames[a].push({ t: settleStart, x: ant.x, y: ant.y });
      }
      vel[a].vy += GRAVITY * ANT_GRAVITY_MUL * SIM_DT;

      // Gerak horizontal (berhenti jika menabrak terrain).
      if (vel[a].vx !== 0) {
        const nx = ant.x + vel[a].vx * SIM_DT;
        if (nx > -RING_OUT_X + 5 && nx < WORLD_W + RING_OUT_X - 5 && bodyHitsTerrain(grid, nx, ant.y)) {
          vel[a].vx = 0;
        } else {
          ant.x = nx;
          // Gesekan udara kecil saat melayang.
          vel[a].vx *= 1 - 0.25 * SIM_DT;
          if (Math.abs(vel[a].vx) < 4) vel[a].vx = 0;
        }
      }

      // Gerak vertikal.
      if (vel[a].vy >= 0) {
        const ny = ant.y + vel[a].vy * SIM_DT;
        const maxDrop = Math.max(8 + 2, ny - ant.y + 2);
        const landY = findLandingY(grid, ant.x, ant.y, maxDrop);
        if (landY !== null && landY >= ant.y - 2 && landY <= ny + 2) {
          const impact = vel[a].vy;
          ant.y = landY;
          vel[a].vy = 0;
          vel[a].vx *= 0.3;
          if (impact > FALL_DMG_SPEED && ant.alive) {
            const fallDmg = Math.min(12, Math.round((impact - FALL_DMG_SPEED) * 0.03));
            if (fallDmg >= 1) {
              const hpAfter = Math.max(0, ant.hp - fallDmg);
              const ko = hpAfter <= 0;
              ant.hp = hpAfter;
              if (ko) ant.alive = false;
              damageDealt[a] += fallDmg;
              hpEvents.push({
                t,
                target: a as 0 | 1,
                source: a as 0 | 1,
                delta: fallDmg,
                hpAfter,
                ko,
                ringOut: false,
              });
            }
          }
          // Ant yang mendarat dianggap selesai (kecuali meluncur pelan).
          settled[a] = true;
          frames[a].push({ t, x: ant.x, y: ant.y });
          continue;
        } else {
          ant.y = ny;
        }
      } else {
        const ny = ant.y + vel[a].vy * SIM_DT;
        if (bodyHitsTerrain(grid, ant.x, ny)) {
          vel[a].vy = 0;
        } else {
          ant.y = ny;
        }
      }

      // Ring-out?
      if (ant.x < -RING_OUT_X || ant.x > WORLD_W + RING_OUT_X || ant.y > RING_OUT_Y) {
        fell[a] = true;
        if (ant.alive) {
          ant.alive = false;
          ant.hp = 0;
          hpEvents.push({ t, target: a as 0 | 1, source: shooter, delta: 0, hpAfter: 0, ko: true, ringOut: true });
        }
        settled[a] = true;
        frames[a].push({ t, x: ant.x, y: ant.y });
        continue;
      }

      frames[a].push({ t, x: ant.x, y: ant.y });
    }
  }

  // Sisa semut yang belum selesai karena batas waktu.
  for (let a = 0; a < 2; a++) {
    if (!settled[a]) {
      const ant = ants[a]!;
      if (ant.y > WORLD_H || ant.x < 0 || ant.x > WORLD_W) {
        fell[a] = true;
        if (ant.alive) {
          ant.alive = false;
          ant.hp = 0;
          hpEvents.push({ t, target: a as 0 | 1, source: shooter, delta: 0, hpAfter: 0, ko: true, ringOut: true });
        }
      }
      frames[a].push({ t, x: ant.x, y: ant.y });
    }
  }

  const antMoves: AntMove[] = [];
  for (let a = 0; a < 2; a++) {
    if (frames[a]!.length > 1) {
      antMoves.push({ player: a as 0 | 1, frames: frames[a]!, fell: fell[a]! });
    }
  }

  // ===== 3. Pemenang =====
  const a0 = ants[0].alive;
  const a1 = ants[1].alive;
  const winner = !a0 && !a1 ? 'draw' : !a1 ? 0 : !a0 ? 1 : null;

  return {
    traces,
    explosions,
    hpEvents,
    antMoves,
    carves,
    duration: t,
    finalGrid: grid,
    ants,
    winner,
    damageDealt,
  };
}

// ===== Manajemen state match =====

export interface CreateMatchOptions {
  hp?: [number, number];
  windMax?: number;
}

export function ammoForLoadout(loadout: WeaponId[]): Record<string, number> {
  const ammo: Record<string, number> = {};
  for (const w of loadout) {
    if (WEAPONS[w]) ammo[w] = WEAPONS[w].ammo;
  }
  return ammo;
}

export function createMatch(
  seed: number,
  p1: MatchPlayer,
  p2: MatchPlayer,
  opts: CreateMatchOptions = {},
): MatchState {
  const grid = generateTerrain(seed);
  const spawns = spawnPoints(grid);
  const hp: [number, number] = opts.hp ?? [BASE_HP, BASE_HP];
  const windMax = opts.windMax ?? WIND_DEFAULT_MAX;
  const makeAnt = (i: 0 | 1): AntState => ({
    hp: hp[i],
    maxHp: hp[i],
    x: spawns[i].x,
    y: spawns[i].y,
    alive: hp[i] > 0,
    energy: ENERGY_BASE,
    maxEnergy: ENERGY_BASE,
  });
  return {
    seed: seed >>> 0,
    windMax,
    grid,
    ants: [makeAnt(0), makeAnt(1)],
    ammo: [ammoForLoadout(p1.loadout), ammoForLoadout(p2.loadout)],
    players: [p1, p2],
    active: 0,
    turn: 0,
    wind: nextWind(seed, 0, windMax),
    winner: null,
  };
}

export function getAmmo(ammo: Record<string, number>, id: WeaponId): number {
  const v = ammo[id];
  return typeof v === 'number' ? v : 0;
}

/** Cek apakah pemain boleh memakai senjata ini (ada di loadout & masih ada ammo). */
export function hasAmmoFor(ammo: Record<string, number>, id: WeaponId): boolean {
  if (!(id in ammo)) return false;
  const left = ammo[id];
  return left === -1 || left > 0;
}

/** Isi ulang energi semut yang sedang aktif (awal giliran). */
export function refillEnergy(state: MatchState): void {
  const ant = state.ants[state.active];
  if (ant && ant.alive) ant.energy = ant.maxEnergy;
}

/** Majukan giliran: ganti pemain aktif, angin baru, energi semut aktif penuh kembali. */
export function passTurn(state: MatchState): void {
  state.turn += 1;
  state.active = (1 - state.active) as 0 | 1;
  state.wind = nextWind(state.seed, state.turn, state.windMax);
  refillEnergy(state);
}

/**
 * Terapkan tembakan ke MatchState (mutasi) dan kembalikan hasil simulasi.
 * Pemanggil (server/local battle) wajib memvalidasi giliran, ammo, dan energi
 * untuk tipe serangan terlebih dahulu.
 */
export function applyShot(state: MatchState, shooter: 0 | 1, shot: Shot, extraDamageMul = 1): ShotResult {
  const weaponId = shot.weaponId;
  const mode = getAttackMode(shot.mode);
  const refine = state.players[shooter].upgrades[weaponId] ?? 0;
  const damageMul = damageMultiplier(refine) * Math.max(0, extraDamageMul);

  const result = simulateShot({
    grid: state.grid,
    ants: state.ants,
    wind: state.wind,
    shooter,
    shot: { angle: clampAngle(shot.angle), power: clampPower(shot.power), weaponId, mode: mode.id },
    damageMul,
  });

  state.grid = result.finalGrid;
  state.ants = result.ants;
  const left = state.ammo[shooter][weaponId];
  if (typeof left === 'number' && left > 0) {
    state.ammo[shooter][weaponId] = left - 1;
  }
  // Energi untuk tipe serangan; hasil (result.ants) adalah objek yang sama.
  state.ants[shooter].energy = Math.max(0, state.ants[shooter].energy - mode.cost);
  state.turn += 1;
  if (result.winner !== null) {
    state.winner = result.winner;
  } else {
    state.active = (1 - state.active) as 0 | 1;
    state.wind = nextWind(state.seed, state.turn, state.windMax);
    refillEnergy(state);
  }
  return result;
}

/** Ringkasan ringan untuk klien/animation: cek apakah tembakan mengenai lawan. */
export function shotHitEnemy(result: ShotResult, shooter: 0 | 1): boolean {
  const enemy = (1 - shooter) as 0 | 1;
  return result.hpEvents.some((e) => e.target === enemy && (e.delta > 0 || e.ringOut));
}
