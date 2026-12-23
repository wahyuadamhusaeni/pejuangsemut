import { CELL, GRID_H, GRID_W, WORLD_H } from './weapons.ts';

/** PRNG deterministik mulberry32. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Campur dua angka menjadi seed 32-bit. */
export function mixSeed(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b + 0x7f4a7c15 + (h << 6) + (h >>> 2)), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const SPAWN_X: [number, number] = [184, 1096];

function solidCell(grid: Uint8Array, cx: number, cy: number): boolean {
  if (cx < 0 || cx >= GRID_W || cy < 0 || cy >= GRID_H) return false;
  return grid[cy * GRID_W + cx] === 1;
}

export function isGrassCell(grid: Uint8Array, cx: number, cy: number): boolean {
  return solidCell(grid, cx, cy) && !solidCell(grid, cx, cy - 1);
}

/** Bangkitkan grid terrain deterministik dari seed (1 = tanah padat). */
export function generateTerrain(seed: number): Uint8Array {
  const grid = new Uint8Array(GRID_W * GRID_H);
  const rng = mulberry32(seed >>> 0);
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const flatRow = 62; // y = 496 px

  for (let x = 0; x < GRID_W; x++) {
    const edgeDist = Math.min(x, GRID_W - 1 - x);
    const ef = smoothstep(30, 48, edgeDist);
    const n =
      0.55 * Math.sin(x * 0.075 + p1) +
      0.3 * Math.sin(x * 0.17 + p2) +
      0.15 * Math.sin(x * 0.31 + p3);
    const yg = Math.round(flatRow + n * 6.2 * ef);
    const top = Math.max(40, Math.min(GRID_H - 8, yg));
    for (let y = top; y < GRID_H; y++) grid[y * GRID_W + x] = 1;
  }

  // Dua platform daun melayang sebagai tempat berlindung / mendarat.
  const addPlatform = (x0: number, y0: number, w: number, h: number) => {
    for (let x = x0; x < x0 + w; x++) {
      for (let y = y0; y < y0 + h; y++) {
        if (x >= 0 && x < GRID_W && y >= 0 && y < GRID_H) grid[y * GRID_W + x] = 1;
      }
    }
  };
  const w1 = 11 + Math.floor(rng() * 3);
  const x1 = 44 + Math.floor(rng() * 5);
  const py1 = 38 + Math.floor(rng() * 4);
  addPlatform(x1, py1, w1, 2);
  const w2 = 11 + Math.floor(rng() * 3);
  const x2 = 96 + Math.floor(rng() * 7);
  const py2 = 34 + Math.floor(rng() * 5);
  addPlatform(x2, py2, w2, 2);

  return grid;
}

/** True jika titik dunia (x,y) berada di dalam sel padat. */
export function isSolidAt(grid: Uint8Array, x: number, y: number): boolean {
  return solidCell(grid, Math.floor(x / CELL), Math.floor(y / CELL));
}

/** Ketinggian permukaan tanah (y dunia) pertama dari atas pada kolom x; WORLD_H jika kosong. */
export function groundYAt(grid: Uint8Array, x: number): number {
  const cx = Math.max(0, Math.min(GRID_W - 1, Math.floor(x / CELL)));
  for (let cy = 0; cy < GRID_H; cy++) {
    if (grid[cy * GRID_W + cx] === 1) return cy * CELL;
  }
  return WORLD_H;
}

export function spawnPoints(grid: Uint8Array): [{ x: number; y: number }, { x: number; y: number }] {
  return [
    { x: SPAWN_X[0], y: groundYAt(grid, SPAWN_X[0]) },
    { x: SPAWN_X[1], y: groundYAt(grid, SPAWN_X[1]) },
  ];
}

/**
 * Hancurkan sel dalam radius (pusat di x,y dunia). Mutasi grid.
 * Mengembalikan jumlah sel yang dihapus.
 */
export function carveTerrain(grid: Uint8Array, x: number, y: number, radius: number): number {
  if (radius <= 0) return 0;
  const r2 = radius * radius;
  const cx0 = Math.max(0, Math.floor((x - radius) / CELL));
  const cx1 = Math.min(GRID_W - 1, Math.floor((x + radius) / CELL));
  const cy0 = Math.max(0, Math.floor((y - radius) / CELL));
  const cy1 = Math.min(GRID_H - 1, Math.floor((y + radius) / CELL));
  let removed = 0;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const idx = cy * GRID_W + cx;
      if (grid[idx] !== 1) continue;
      const px = (cx + 0.5) * CELL;
      const py = (cy + 0.5) * CELL;
      const dx = px - x;
      const dy = py - y;
      if (dx * dx + dy * dy <= r2) {
        grid[idx] = 0;
        removed++;
      }
    }
  }
  return removed;
}

/**
 * Cari permukaan pijakan di bawah kaki semut (x, y) dalam jarak maxDrop ke bawah.
 * Memeriksa 3 kolom (kiri, tengah, kanan). Mengembalikan y permukaan teratas atau null.
 */
export function findLandingY(grid: Uint8Array, x: number, y: number, maxDrop: number): number | null {
  let best: number | null = null;
  const startCy = Math.max(0, Math.floor((y - CELL - 0.01) / CELL));
  const endCy = Math.min(GRID_H - 1, Math.floor((y + maxDrop) / CELL));
  for (const dx of [-14, 0, 14]) {
    const cx = Math.floor((x + dx) / CELL);
    if (cx < 0 || cx >= GRID_W) continue;
    for (let cy = startCy; cy <= endCy; cy++) {
      if (grid[cy * GRID_W + cx] === 1) {
        const sy = cy * CELL;
        if (best === null || sy < best) best = sy;
        break;
      }
    }
  }
  return best;
}

/** Cek apakah badan semut (pusat x, y-26, radius ~20) menabrak terrain padat. */
export function bodyHitsTerrain(grid: Uint8Array, x: number, y: number): boolean {
  const cyBody = y - 26;
  if (isSolidAt(grid, x, cyBody)) return true;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    if (isSolidAt(grid, x + Math.cos(a) * 20, cyBody + Math.sin(a) * 18)) return true;
  }
  return false;
}

/** True jika kaki semut masih punya pijakan tepat di bawahnya. */
export function hasSupport(grid: Uint8Array, x: number, y: number): boolean {
  return findLandingY(grid, x, y, CELL + 2) !== null;
}
