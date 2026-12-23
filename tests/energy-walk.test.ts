import { describe, expect, it } from 'vitest';
import { GRID_H, GRID_W, WORLD_W } from '../shared/weapons.ts';
import { applyShot, createMatch, nextWind, passTurn, simulateShot } from '../shared/sim.ts';
import { ATTACK_MODES, ENERGY_BASE, getAttackMode, isAttackModeId, modeAngleOffsets } from '../shared/energy.ts';
import {
  WALK_MAX_STEPS_PER_MSG,
  WALK_MAX_X,
  WALK_MIN_SEP,
  WALK_RING_OUT_Y,
  WALK_STEP_ENERGY,
  WALK_STEP_PX,
  walkAnt,
} from '../shared/walk.ts';
import type { AntState, MatchState, Shot, ShotResult } from '../shared/types.ts';

const GROUND_ROW = 70;
const GROUND_Y = GROUND_ROW * 8; // 560

function flatGrid(topRow = GROUND_ROW, xFrom = 0, xTo = GRID_W): Uint8Array {
  const g = new Uint8Array(GRID_W * GRID_H);
  for (let x = xFrom; x < xTo; x++) {
    for (let y = topRow; y < GRID_H; y++) g[y * GRID_W + x] = 1;
  }
  return g;
}

function setSolid(g: Uint8Array, cx: number, cy: number): void {
  g[cy * GRID_W + cx] = 1;
}

function ant(x: number, y = GROUND_Y, overrides: Partial<AntState> = {}): AntState {
  return { hp: 100, maxHp: 100, x, y, alive: true, energy: ENERGY_BASE, maxEnergy: ENERGY_BASE, ...overrides };
}

const COSMETIC = { hat: 'none' as const, glasses: 'none' as const, scarf: 'none' as const, color: 'hitam' as const };
const PLAYER = { level: 1, upgrades: {}, cosmetic: COSMETIC };

function matchState(): MatchState {
  return createMatch(
    555,
    { ...PLAYER, id: 'a', name: 'A', loadout: ['meriam', 'roket'] },
    { ...PLAYER, id: 'b', name: 'B', loadout: ['meriam', 'roket'] },
  );
}

// ===== Tipe serangan =====

describe('attack modes (energi)', () => {
  it('tabel biaya energi sesuai game asli & id tidak dikenal jatuh ke normal', () => {
    const costs = Object.fromEntries(ATTACK_MODES.map((m) => [m.id, m.cost]));
    expect(costs).toEqual({
      normal: 0,
      pow10: 50,
      pow20: 55,
      pow30: 70,
      pow40: 80,
      pow50: 85,
      peluru1: 110,
      peluru2: 110,
      sebar3: 110,
    });
    expect(isAttackModeId('normal')).toBe(true);
    expect(isAttackModeId('nuklir')).toBe(false);
    expect(getAttackMode('nuklir').id).toBe('normal');
    expect(getAttackMode(undefined).id).toBe('normal');
    expect(modeAngleOffsets(getAttackMode('normal'))).toEqual([0]);
    expect(modeAngleOffsets(getAttackMode('peluru1'))).toEqual([-1.5, 1.5]);
    expect(modeAngleOffsets(getAttackMode('peluru2'))).toEqual([-2.5, 0, 2.5]);
    expect(modeAngleOffsets(getAttackMode('sebar3'))).toEqual([-9, 0, 9]);
  });

  it('mode peluru banyak menembakkan beberapa proyektil utama', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(1200)];
    for (const [mode, n] of [
      ['normal', 1],
      ['peluru1', 2],
      ['peluru2', 3],
      ['sebar3', 3],
    ] as const) {
      const res = simulateShot({
        grid,
        ants,
        wind: 0,
        shooter: 0,
        shot: { angle: 60, power: 55, weaponId: 'meriam', mode },
        damageMul: 1,
      });
      const main = res.traces.filter((t) => !t.child);
      expect(main, mode).toHaveLength(n);
      expect(res.explosions.length, mode).toBeGreaterThanOrEqual(n);
      // simulateShot murni: energi semut tidak diubah
      expect(res.ants[0].energy).toBe(ENERGY_BASE);
    }
  });

  it('mode kekuatan mengalikan damage sesuai persentase', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(600)];
    let base: { shot: Shot; res: ShotResult } | null = null;
    for (let angle = 10; angle <= 80 && !base; angle += 2) {
      for (let power = 10; power <= 100; power += 2) {
        const shot: Shot = { angle, power, weaponId: 'meriam' };
        const res = simulateShot({ grid, ants, wind: 0, shooter: 0, shot, damageMul: 1 });
        const hit = res.hpEvents.find((e) => e.target === 1 && e.delta > 0);
        if (hit) {
          base = { shot, res };
          break;
        }
      }
    }
    expect(base).not.toBeNull();
    const baseDmg = base!.res.hpEvents.find((e) => e.target === 1)!.delta;
    for (const [mode, mul] of [
      ['pow10', 1.1],
      ['pow20', 1.2],
      ['pow30', 1.3],
      ['pow40', 1.4],
      ['pow50', 1.5],
    ] as const) {
      const res = simulateShot({
        grid,
        ants,
        wind: 0,
        shooter: 0,
        shot: { ...base!.shot, mode },
        damageMul: 1,
      });
      const dmg = res.hpEvents.find((e) => e.target === 1)!.delta;
      expect(dmg, mode).toBeGreaterThan(baseDmg);
      expect(Math.abs(dmg - baseDmg * mul), mode).toBeLessThanOrEqual(1.5);
    }
  });

  it('applyShot mengurangi energi pemain sesuai mode, lalu mengisi penuh energi pemain berikutnya', () => {
    const m = matchState();
    const safe: Shot = { angle: 5, power: 100, weaponId: 'meriam' };
    expect(m.ants[0].energy).toBe(ENERGY_BASE);
    expect(m.ants[1].energy).toBe(ENERGY_BASE);

    // Normal: tanpa biaya; giliran pindah ke pemain 1.
    const r0 = applyShot(m, 0, safe);
    expect(r0.winner).toBeNull();
    expect(m.ants[0].energy).toBe(ENERGY_BASE);
    expect(m.ants[1].energy).toBe(ENERGY_BASE);
    expect(m.active).toBe(1);
    expect(m.turn).toBe(1);

    // Pemain 1 menembak +50% (biaya 85) → sisanya 155; pemain 0 (yang mungkin sudah jalan) diisi penuh.
    m.ants[0].energy = 42;
    const r1 = applyShot(m, 1, { ...safe, mode: 'pow50' });
    expect(r1.winner).toBeNull();
    expect(m.ants[1].energy).toBe(ENERGY_BASE - 85);
    expect(m.ants[0].energy).toBe(ENERGY_BASE);
    expect(m.active).toBe(0);

    // Pemain 0 menembak Peluru +1 (biaya 110) → 130; pemain 1 diisi ulang penuh.
    const r2 = applyShot(m, 0, { ...safe, mode: 'peluru1' });
    expect(r2.winner).toBeNull();
    expect(m.ants[0].energy).toBe(ENERGY_BASE - 110);
    expect(m.ants[1].energy).toBe(ENERGY_BASE);
    expect(m.active).toBe(1);

    // Pemain 1 menembak normal → energi tetap penuh; giliran kembali ke pemain 0 yang diisi penuh.
    const r3 = applyShot(m, 1, safe);
    expect(r3.winner).toBeNull();
    expect(m.ants[1].energy).toBe(ENERGY_BASE);
    expect(m.ants[0].energy).toBe(ENERGY_BASE);
    expect(m.active).toBe(0);
  });

  it('passTurn mengisi penuh energi semut yang menjadi aktif dan mengganti angin', () => {
    const m = matchState();
    m.ants[0].energy = 12;
    m.ants[1].energy = 99;
    passTurn(m);
    expect(m.turn).toBe(1);
    expect(m.active).toBe(1);
    expect(m.ants[1].energy).toBe(m.ants[1].maxEnergy);
    expect(m.ants[1].energy).toBe(ENERGY_BASE);
    expect(m.ants[0].energy).toBe(12); // semut yang dilewati tidak diisi
    expect(m.wind).toBe(nextWind(m.seed, 1, m.windMax));
    m.ants[1].energy = 5;
    passTurn(m);
    expect(m.active).toBe(0);
    expect(m.ants[0].energy).toBe(ENERGY_BASE);
    expect(m.ants[1].energy).toBe(5);
  });
});

// ===== Jalan kaki =====

describe('jalan kaki (walkAnt)', () => {
  it('melangkah di tanah datar: posisi bergeser 8 px per langkah & energi berkurang 3 per langkah', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(200), ant(1000)];
    const res = walkAnt(grid, ants, 0, 1, 5);
    expect(res.moved).toBe(5);
    expect(res.block).toBeNull();
    expect(res.ringOut).toBe(false);
    expect(ants[0].x).toBe(200 + 5 * WALK_STEP_PX);
    expect(ants[0].y).toBe(GROUND_Y);
    expect(ants[0].energy).toBe(ENERGY_BASE - 5 * WALK_STEP_ENERGY);
    expect(res.ant).toBe(ants[0]);
    // jalan ke kiri
    const left = walkAnt(grid, ants, 0, -1, 3);
    expect(left.moved).toBe(3);
    expect(ants[0].x).toBe(200 + 2 * WALK_STEP_PX);
    expect(ants[0].energy).toBe(ENERGY_BASE - 8 * WALK_STEP_ENERGY);
  });

  it('energi habis menghentikan langkah (block energy)', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(200, GROUND_Y, { energy: 6 }), ant(1000)];
    const res = walkAnt(grid, ants, 0, 1, 10);
    expect(res.moved).toBe(2);
    expect(res.block).toBe('energy');
    expect(ants[0].energy).toBe(0);
    expect(ants[0].x).toBe(216);
    // sisa 2 energi (< 3) juga tidak cukup untuk satu langkah
    const once = walkAnt(grid, ants, 0, 1, 1);
    expect(once.moved).toBe(0);
    expect(once.block).toBe('energy');
  });

  it('dinding lebih tinggi dari 16 px menahan langkah; tangga 8 px bisa dinaiki', () => {
    // Dinding 3 sel (24 px) di kolom cx=30 (x 240..247)
    const wallGrid = flatGrid();
    for (const cy of [67, 68, 69]) setSolid(wallGrid, 30, cy);
    const ants: [AntState, AntState] = [ant(232), ant(1000)];
    const res = walkAnt(wallGrid, ants, 0, 1, 4);
    expect(res.moved).toBe(0);
    expect(res.block).toBe('wall');
    expect(ants[0].x).toBe(232);
    expect(ants[0].y).toBe(GROUND_Y);
    expect(ants[0].energy).toBe(ENERGY_BASE);

    // Tangga 1 sel (8 px) di kolom cx=30 bisa dinaiki
    const stepGrid = flatGrid();
    setSolid(stepGrid, 30, 69);
    const ants2: [AntState, AntState] = [ant(232), ant(1000)];
    const res2 = walkAnt(stepGrid, ants2, 0, 1, 2);
    expect(res2.moved).toBe(2);
    expect(res2.block).toBeNull();
    // setelah 1 langkah: naik 8 px di atas tangga; langkah ke-2 turun kembali ke tanah datar
    const ants3: [AntState, AntState] = [ant(232), ant(1000)];
    const up = walkAnt(stepGrid, ants3, 0, 1, 1);
    expect(up.moved).toBe(1);
    expect(ants3[0].x).toBe(240);
    expect(ants3[0].y).toBe(GROUND_Y - 8);
    expect(ants2[0].y).toBe(GROUND_Y);
    expect(ants2[0].x).toBe(248);
  });

  it('tidak bisa melewati lawan (jarak minimum 52 px)', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(430), ant(500)];
    const res = walkAnt(grid, ants, 0, 1, 10);
    // 430 → 438 → 446 (jarak 54) → 454 (jarak 46 < 52 ditolak)
    expect(res.moved).toBe(2);
    expect(res.block).toBe('enemy');
    expect(ants[0].x).toBe(446);
    expect(ant(500).x - ants[0].x).toBe(WALK_MIN_SEP + 2);
  });

  it('berhenti di ujung arena (block edge)', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(WALK_MAX_X - 8), ant(1000)];
    const res = walkAnt(grid, ants, 0, 1, 5);
    expect(res.moved).toBe(1);
    expect(res.block).toBe('edge');
    expect(ants[0].x).toBe(WALK_MAX_X);
    expect(WALK_MAX_X).toBe(WORLD_W - 16);
  });

  it('semut mati tidak bisa berjalan', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(200, GROUND_Y, { alive: false, hp: 0 }), ant(1000)];
    const res = walkAnt(grid, ants, 0, 1, 3);
    expect(res.moved).toBe(0);
    expect(res.block).toBe('dead');
  });

  it('jumlah langkah per panggilan dibatasi WALK_MAX_STEPS_PER_MSG', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(200), ant(1230)];
    const res = walkAnt(grid, ants, 0, 1, 999);
    expect(res.requested).toBe(WALK_MAX_STEPS_PER_MSG);
    expect(res.moved).toBe(WALK_MAX_STEPS_PER_MSG);
    expect(ants[0].x).toBe(200 + WALK_MAX_STEPS_PER_MSG * WALK_STEP_PX);
    expect(ants[0].energy).toBe(ENERGY_BASE - WALK_MAX_STEPS_PER_MSG * WALK_STEP_ENERGY);
  });

  it('melangkah ke jurang tanpa pijakan → jatuh ring-out (HP 0, mati)', () => {
    const grid = flatGrid(GROUND_ROW, 0, 100); // tanah hanya x < 800
    const ants: [AntState, AntState] = [ant(792), ant(200)];
    const res = walkAnt(grid, ants, 0, 1, 5);
    expect(res.moved).toBe(1);
    expect(res.ringOut).toBe(true);
    expect(res.block).toBeNull();
    expect(ants[0].x).toBe(800);
    expect(ants[0].y).toBe(WALK_RING_OUT_Y);
    expect(ants[0].alive).toBe(false);
    expect(ants[0].hp).toBe(0);
    expect(ants[0].energy).toBe(ENERGY_BASE - WALK_STEP_ENERGY);
  });

  it('jatuh dari tebing tinggi mengurangi HP (fall damage)', () => {
    const grid = flatGrid();
    // Pilar di kolom cx=29 (x 232..239) dari baris 10 sampai tanah
    for (let cy = 10; cy < GROUND_ROW; cy++) setSolid(grid, 29, cy);
    const topY = 10 * 8; // 80
    const ants: [AntState, AntState] = [ant(232, topY), ant(1000)];
    const res = walkAnt(grid, ants, 0, 1, 1);
    expect(res.moved).toBe(1);
    expect(res.fell).toBe(true);
    expect(res.damaged).toBeGreaterThan(0);
    expect(res.damaged).toBeLessThanOrEqual(12);
    expect(ants[0].x).toBe(240);
    expect(ants[0].y).toBe(GROUND_Y);
    expect(ants[0].hp).toBe(100 - res.damaged);
    expect(ants[0].alive).toBe(true);
  });
});
