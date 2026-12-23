import { describe, expect, it } from 'vitest';
import { GRID_H, GRID_W } from '../shared/weapons.ts';
import { applyShot, createMatch, getAmmo, hasAmmoFor, simulateShot } from '../shared/sim.ts';
import { mulberry32 } from '../shared/terrain.ts';
import { chooseBotShot } from '../shared/bot.ts';
import type { AntState, Shot, ShotResult, WeaponId } from '../shared/types.ts';

function flatGrid(topRow = 70, xFrom = 0, xTo = GRID_W): Uint8Array {
  const g = new Uint8Array(GRID_W * GRID_H);
  for (let x = xFrom; x < xTo; x++) {
    for (let y = topRow; y < GRID_H; y++) g[y * GRID_W + x] = 1;
  }
  return g;
}

const GROUND_Y = 70 * 8; // 560

function ant(x: number, y = GROUND_Y, hp = 100): AntState {
  return { hp, maxHp: hp, x, y, alive: true, energy: 240, maxEnergy: 240 };
}

function solidCount(g: Uint8Array): number {
  let n = 0;
  for (const c of g) n += c;
  return n;
}

function searchShot(
  pred: (r: ShotResult) => boolean,
  base: {
    grid: Uint8Array;
    ants: [AntState, AntState];
    wind?: number;
    shooter?: 0 | 1;
    weaponId: WeaponId;
    damageMul?: number;
  },
  angleMin = 10,
  angleMax = 80,
  angleStep = 2,
  powerMin = 5,
  powerMax = 100,
  powerStep = 2,
): { shot: Shot; res: ShotResult } | null {
  for (let angle = angleMin; angle <= angleMax; angle += angleStep) {
    for (let power = powerMin; power <= powerMax; power += powerStep) {
      const shot: Shot = { angle, power, weaponId: base.weaponId };
      const res = simulateShot({
        grid: base.grid,
        ants: base.ants,
        wind: base.wind ?? 0,
        shooter: base.shooter ?? 0,
        shot,
        damageMul: base.damageMul ?? 1,
      });
      if (pred(res)) return { shot, res };
    }
  }
  return null;
}

describe('simulateShot', () => {
  it('tembakan langsung mengurangi HP lawan tanpa memutasi input', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(600)];
    const solidBefore = solidCount(grid);
    const hit = searchShot((r) => r.hpEvents.some((e) => e.target === 1 && e.delta > 0), {
      grid,
      ants,
      weaponId: 'meriam',
    });
    expect(hit).not.toBeNull();
    const { res } = hit!;
    const ev = res.hpEvents.find((e) => e.target === 1)!;
    expect(ev.delta).toBeGreaterThan(10);
    expect(res.ants[1].hp).toBe(100 - ev.delta);
    expect(res.ants[0].hp).toBe(100);
    expect(res.winner).toBeNull();
    expect(res.damageDealt[1]).toBeGreaterThan(0);
    expect(res.traces[0]!.points.length).toBeGreaterThan(5);
    expect(res.traces[0]!.exploded).toBe(true);
    expect(res.explosions.length).toBeGreaterThan(0);
    // input tidak berubah
    expect(ants[1].hp).toBe(100);
    expect(solidCount(grid)).toBe(solidBefore);
    expect(res.finalGrid).not.toBe(grid);
  });

  it('ledakan menghancurkan terrain (carve) & tidak menyentuh lawan yang jauh', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(1180)];
    const before = solidCount(grid);
    const res = simulateShot({
      grid,
      ants,
      wind: 0,
      shooter: 0,
      shot: { angle: 45, power: 62, weaponId: 'meriam' },
      damageMul: 1,
    });
    expect(res.explosions).toHaveLength(1);
    expect(res.carves).toHaveLength(1);
    expect(solidCount(res.finalGrid)).toBeLessThan(before);
    expect(res.ants[1].hp).toBe(100);
    expect(res.ants[0].hp).toBe(100);
    expect(res.winner).toBeNull();
    // bekas carve: titik pusat ledakan kini kosong
    const ex = res.explosions[0]!;
    const cx = Math.floor(ex.x / 8);
    const cy = Math.floor((ex.y + 20) / 8);
    if (cy >= 0 && cy < GRID_H && cx >= 0 && cx < GRID_W) {
      expect(res.finalGrid[cy * GRID_W + cx]).toBe(0);
    }
  });

  it('Hujan Peluru pecah menjadi 3 bom di puncak lintasan', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(1200)];
    const res = simulateShot({
      grid,
      ants,
      wind: 0,
      shooter: 0,
      shot: { angle: 60, power: 60, weaponId: 'hujan' },
      damageMul: 1,
    });
    const children = res.traces.filter((t) => t.child);
    expect(children).toHaveLength(3);
    expect(res.traces[0]!.exploded).toBe(false); // induk pecah, tidak meledak
    expect(res.explosions).toHaveLength(3);
    expect(res.explosions.every((e) => e.child)).toBe(true);
    // ketiga bom mendarat di titik berbeda
    const xs = res.explosions.map((e) => Math.round(e.x));
    expect(new Set(xs).size).toBe(3);
    // damage tiap bom 22 (langsung kena badan) → total ≤ 66
    for (const t of children) expect(t.points.length).toBeGreaterThan(5);
  });

  it('tembakan ke tanah dekat diri sendiri memberi self-damage & knockback', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(1100)];
    const found = searchShot(
      (r) => r.hpEvents.some((e) => e.target === 0 && e.delta > 0),
      { grid, ants, weaponId: 'meriam' },
      0,
      10,
      1,
      1,
      20,
      1,
    );
    expect(found).not.toBeNull();
    const { res } = found!;
    expect(res.ants[0].hp).toBeLessThan(100);
    expect(res.antMoves.some((m) => m.player === 0)).toBe(true);
  });

  it('knockback dapat mendorong semut keluar tebing (ring-out)', () => {
    const grid = flatGrid(70, 0, 100); // tanah hanya x < 800
    const ants: [AntState, AntState] = [ant(184), ant(784)];
    const found = searchShot(
      (r) => r.hpEvents.some((e) => e.target === 1 && e.ringOut),
      { grid, ants, weaponId: 'roket' },
      10,
      80,
      1,
      10,
      100,
      2,
    );
    expect(found).not.toBeNull();
    const { res } = found!;
    expect(res.ants[1].alive).toBe(false);
    expect(res.ants[1].hp).toBe(0);
    expect(res.winner).toBe(0);
    const ringEv = res.hpEvents.find((e) => e.ringOut && e.target === 1)!;
    expect(ringEv.ko).toBe(true);
    expect(res.antMoves.some((m) => m.player === 1 && m.fell)).toBe(true);
  });

  it('satu ledakan dapat menghabisi kedua semut (seri)', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184, GROUND_Y, 4), ant(250, GROUND_Y, 4)];
    const found = searchShot(
      (r) => r.winner === 'draw',
      { grid, ants, weaponId: 'meriam' },
      0,
      40,
      1,
      2,
      40,
      1,
    );
    expect(found).not.toBeNull();
    expect(found!.res.ants[0].alive).toBe(false);
    expect(found!.res.ants[1].alive).toBe(false);
  });

  it('angin memengaruhi lintasan secara horizontal', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(1240)];
    const mk = (wind: number) =>
      simulateShot({ grid, ants, wind, shooter: 0, shot: { angle: 55, power: 55, weaponId: 'meriam' }, damageMul: 1 });
    const left = mk(-10);
    const right = mk(10);
    const endX = (r: ShotResult) => r.traces[0]!.points[r.traces[0]!.points.length - 1]!.x;
    expect(endX(right)).toBeGreaterThan(endX(left) + 100);
  });

  it('damageMul (refine) menaikkan damage', () => {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(600)];
    const hit = searchShot((r) => r.hpEvents.some((e) => e.target === 1 && e.delta > 0), {
      grid,
      ants,
      weaponId: 'meriam',
    })!;
    const strong = simulateShot({ grid, ants, wind: 0, shooter: 0, shot: hit.shot, damageMul: 1.4 });
    const baseDmg = hit.res.hpEvents.find((e) => e.target === 1)!.delta;
    const strongDmg = strong.hpEvents.find((e) => e.target === 1)!.delta;
    expect(strongDmg).toBe(Math.round(baseDmg * 1.4));
  });

  it('applyShot mengakhiri match saat lawan KO', () => {
    const p = { level: 1, upgrades: {}, cosmetic: { hat: 'none' as const, glasses: 'none' as const, scarf: 'none' as const, color: 'hitam' as const } };
    const m = createMatch(
      555,
      { ...p, id: 'a', name: 'A', loadout: ['meriam', 'roket'] },
      { ...p, id: 'b', name: 'B', loadout: ['meriam'] },
    );
    m.ants[1].hp = 1;
    // Cari tembakan yang mengenai lawan pada terrain seed 555.
    let foundShot: Shot | null = null;
    for (let angle = 15; angle <= 80 && !foundShot; angle += 1) {
      for (let power = 20; power <= 100; power += 2) {
        const probe = simulateShot({
          grid: m.grid,
          ants: m.ants,
          wind: m.wind,
          shooter: 0,
          shot: { angle, power, weaponId: 'meriam' },
          damageMul: 1,
        });
        if (probe.winner === 0) {
          foundShot = { angle, power, weaponId: 'meriam' };
          break;
        }
      }
    }
    expect(foundShot).not.toBeNull();
    const beforeWind = m.wind;
    const res = applyShot(m, 0, foundShot!);
    expect(res.winner).toBe(0);
    expect(m.winner).toBe(0);
    expect(m.turn).toBe(1);
    expect(m.active).toBe(0); // tidak ganti giliran setelah match selesai
    expect(m.wind).toBe(beforeWind);
    expect(getAmmo(m.ammo[0], 'meriam')).toBe(-1);
    expect(hasAmmoFor(m.ammo[0], 'roket')).toBe(true);
  });
});

describe('chooseBotShot', () => {
  const cosmetic = { hat: 'none' as const, glasses: 'none' as const, scarf: 'none' as const, color: 'hitam' as const };
  const ammo = { meriam: -1, roket: 3, granat: 2 };

  function run(difficulty: 'easy' | 'normal' | 'hard', seed: number) {
    const grid = flatGrid();
    const ants: [AntState, AntState] = [ant(184), ant(840)];
    const choice = chooseBotShot({
      difficulty,
      grid,
      ants,
      wind: 3,
      selfIndex: 1,
      ammo,
      damageMulFor: () => 1,
      rng: mulberry32(seed),
    });
    const res = simulateShot({
      grid,
      ants,
      wind: 3,
      shooter: 1,
      shot: choice.shot,
      damageMul: 1,
    });
    const dmg = res.hpEvents.filter((e) => e.target === 0).reduce((s, e) => s + e.delta, 0);
    return { choice, res, dmg };
  }

  it('menghasilkan tembakan valid & memakai senjata yang tersedia', () => {
    const { choice } = run('normal', 1);
    expect(Number.isInteger(choice.shot.angle)).toBe(true);
    expect(Number.isInteger(choice.shot.power)).toBe(true);
    expect(choice.shot.angle).toBeGreaterThanOrEqual(0);
    expect(choice.shot.angle).toBeLessThanOrEqual(90);
    expect(choice.shot.power).toBeGreaterThanOrEqual(0);
    expect(choice.shot.power).toBeLessThanOrEqual(100);
    expect(['meriam', 'roket', 'granat']).toContain(choice.shot.weaponId);

    // ammo habis → tidak dipilih
    const only: Record<string, number> = { meriam: -1, roket: 0, granat: 0 };
    const c2 = chooseBotShot({
      difficulty: 'hard',
      grid: flatGrid(),
      ants: [ant(184), ant(840)],
      wind: 0,
      selfIndex: 1,
      ammo: only,
      damageMulFor: () => 1,
      rng: mulberry32(3),
    });
    expect(c2.shot.weaponId).toBe('meriam');
  });

  it('bot sulit lebih akurat daripada bot mudah', () => {
    const seeds = [11, 22, 33, 44];
    const avg = (d: 'easy' | 'hard') => seeds.reduce((s, seed) => s + run(d, seed).dmg, 0) / seeds.length;
    const easy = avg('easy');
    const hard = avg('hard');
    expect(hard).toBeGreaterThan(easy + 5);
    expect(hard).toBeGreaterThan(8);
  });

  it('deterministik terhadap rng yang sama', () => {
    const a = run('normal', 99);
    const b = run('normal', 99);
    expect(a.choice.shot).toEqual(b.choice.shot);
  });
});
