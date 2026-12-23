import type { AntState } from './types.ts';
import { CELL, GRAVITY, GRID_H, GRID_W, WORLD_H, WORLD_W } from './weapons.ts';
import { bodyHitsTerrain } from './terrain.ts';

// ===== Jalan kaki & energi =====
// Semut bisa berjalan kiri/kanan selama gilirannya dengan menahan tombol.
// Setiap langkah (8 px = 1 sel terrain) memakan 3 energi; energi penuh 240
// cukup untuk 80 langkah (640 px). Terrain yang lebih tinggi > 16 px menahan
// langkah; jurang tanpa pijakan membuat semut jatuh (ring-out).

export const WALK_STEP_PX = 8;
export const WALK_STEP_ENERGY = 3;
/** Kecepatan jalan dalam px/detik (18 langkah/detik). */
export const WALK_SPEED = 144;
/** Tinggi maksimum yang bisa dinaiki per langkah (2 sel). */
export const WALK_STEP_UP = 16;
/** Turun lebih dari ini dianggap jatuh (untuk animasi). */
export const WALK_SNAP_DOWN = 24;
/** Jarak horizontal minimum dengan lawan. */
export const WALK_MIN_SEP = 52;
export const WALK_MIN_X = 16;
export const WALK_MAX_X = WORLD_W - 16;
/** Batas langkah per pesan `move` (server meng-clamp). */
export const WALK_MAX_STEPS_PER_MSG = 20;
export const WALK_RING_OUT_Y = WORLD_H + 40;

const WALK_FALL_DMG_SPEED = 650;
const WALK_MAX_FALL_DMG = 12;
const WALK_GRAVITY_MUL = 1.1;

export type WalkBlock = 'energy' | 'wall' | 'edge' | 'enemy' | 'dead';

export interface WalkStepResult {
  ok: boolean;
  block: WalkBlock | null;
  dx: number;
  dy: number;
  ringOut: boolean;
  fell: boolean;
  damaged: number;
}

export interface WalkBatchResult {
  requested: number;
  moved: number;
  dx: number;
  dy: number;
  fell: boolean;
  ringOut: boolean;
  damaged: number;
  /** Alasan langkah berhenti (null bila semua langkah berhasil). */
  block: WalkBlock | null;
  ant: AntState;
}

/** Permukaan padat pertama pada kolom x, mulai dari ketinggian fromY ke bawah. */
function surfaceBelow(grid: Uint8Array, x: number, fromY: number): number | null {
  const cx = Math.floor(x / CELL);
  if (cx < 0 || cx >= GRID_W) return null;
  const startCy = Math.max(0, Math.min(GRID_H - 1, Math.floor(fromY / CELL)));
  for (let cy = startCy; cy < GRID_H; cy++) {
    if (grid[cy * GRID_W + cx] === 1) return cy * CELL;
  }
  return null;
}

/**
 * Coba satu langkah (8 px) ke kiri/kanan. Memutasi `ants[idx]` bila berhasil.
 * Determinstik: dipakai client (prediksi lokal) dan server (otoritatif).
 */
export function stepWalk(grid: Uint8Array, ants: [AntState, AntState], idx: 0 | 1, dir: -1 | 1): WalkStepResult {
  const ant = ants[idx]!;
  const enemy = ants[(1 - idx) as 0 | 1]!;
  const fail = (block: WalkBlock): WalkStepResult => ({ ok: false, block, dx: 0, dy: 0, ringOut: false, fell: false, damaged: 0 });

  if (!ant.alive) return fail('dead');
  if (ant.energy < WALK_STEP_ENERGY) return fail('energy');

  const nx = ant.x + dir * WALK_STEP_PX;
  if (nx < WALK_MIN_X || nx > WALK_MAX_X) return fail('edge');
  if (enemy.alive && Math.abs(nx - enemy.x) < WALK_MIN_SEP) return fail('enemy');

  const surf = surfaceBelow(grid, nx, ant.y - WALK_STEP_UP);
  const energyAfter = Math.max(0, ant.energy - WALK_STEP_ENERGY);

  if (surf === null) {
    // Tidak ada pijakan di kolom tujuan → jatuh keluar arena.
    const oldY = ant.y;
    ant.x = nx;
    ant.y = WALK_RING_OUT_Y;
    ant.energy = energyAfter;
    ant.hp = 0;
    ant.alive = false;
    return {
      ok: true,
      block: null,
      dx: dir * WALK_STEP_PX,
      dy: WALK_RING_OUT_Y - oldY,
      ringOut: true,
      fell: true,
      damaged: 0,
    };
  }

  // Tangga lebih tinggi dari 16 px (atau langit-langit rendah) menahan semut.
  if (bodyHitsTerrain(grid, nx, surf)) return fail('wall');

  const oldY = ant.y;
  const dy = surf - oldY;
  const drop = Math.max(0, dy);
  const fell = drop > WALK_SNAP_DOWN;
  let damaged = 0;
  if (drop > 0) {
    const impact = Math.sqrt(2 * GRAVITY * WALK_GRAVITY_MUL * drop);
    if (impact > WALK_FALL_DMG_SPEED && ant.hp > 0) {
      const dmg = Math.min(WALK_MAX_FALL_DMG, Math.round((impact - WALK_FALL_DMG_SPEED) * 0.03));
      if (dmg >= 1) {
        damaged = dmg;
        ant.hp = Math.max(0, ant.hp - dmg);
        if (ant.hp <= 0) ant.alive = false;
      }
    }
  }

  ant.x = nx;
  ant.y = surf;
  ant.energy = energyAfter;
  return { ok: true, block: null, dx: dir * WALK_STEP_PX, dy, ringOut: false, fell, damaged };
}

/** Jalankan hingga `steps` langkah berurutan; berhenti saat terhalang/habis energi. */
export function walkAnt(
  grid: Uint8Array,
  ants: [AntState, AntState],
  idx: 0 | 1,
  dir: -1 | 1,
  steps: number,
): WalkBatchResult {
  const requested = Math.max(0, Math.min(WALK_MAX_STEPS_PER_MSG, Math.floor(Number.isFinite(steps) ? steps : 0)));
  const startX = ants[idx]!.x;
  const startY = ants[idx]!.y;
  let moved = 0;
  let fell = false;
  let ringOut = false;
  let damaged = 0;
  let block: WalkBlock | null = null;

  for (let i = 0; i < requested; i++) {
    const r = stepWalk(grid, ants, idx, dir);
    if (!r.ok) {
      block = r.block;
      break;
    }
    moved += 1;
    fell = fell || r.fell;
    ringOut = ringOut || r.ringOut;
    damaged += r.damaged;
    if (r.ringOut) break;
  }

  const ant = ants[idx]!;
  return { requested, moved, dx: ant.x - startX, dy: ant.y - startY, fell, ringOut, damaged, block, ant };
}
