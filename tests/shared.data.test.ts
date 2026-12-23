import { describe, expect, it } from 'vitest';
import {
  BASE_HP,
  GRID_H,
  GRID_W,
  REFINE_COSTS,
  STARTING_WEAPONS,
  WEAPONS,
  WEAPON_ORDER,
  blastFactor,
  damageMultiplier,
  refineCost,
  weaponDamage,
} from '../shared/weapons.ts';
import {
  carveTerrain,
  findLandingY,
  generateTerrain,
  groundYAt,
  hasSupport,
  isGrassCell,
  isSolidAt,
  mulberry32,
  nextWind,
  spawnPoints,
} from '../shared/index.ts';
import { applyShot, createMatch } from '../shared/sim.ts';
import {
  addExp,
  defaultProfile,
  expToNext,
  grantReward,
  sanitizeProfile,
} from '../shared/progress.ts';
import { EXPEDITION_STAGES, getStage } from '../shared/expedition.ts';
import { sanitizeCosmetic } from '../shared/cosmetics.ts';

function solidCount(grid: Uint8Array): number {
  let n = 0;
  for (const c of grid) n += c;
  return n;
}

describe('data & terrain', () => {
  it('definisi senjata lengkap & konsisten', () => {
    expect(WEAPON_ORDER).toHaveLength(7);
    for (const id of WEAPON_ORDER) {
      const w = WEAPONS[id];
      expect(w.id).toBe(id);
      expect(w.name.length).toBeGreaterThan(2);
      expect(w.ammo === -1 || w.ammo > 0).toBe(true);
      if (id !== 'hujan') expect(w.damage).toBeGreaterThan(0);
      expect(w.radius).toBeGreaterThan(20);
    }
    expect(WEAPONS.meriam.ammo).toBe(-1);
    expect(WEAPONS.kutuk.expeditionUnlock).toBe('exp5');
    expect(STARTING_WEAPONS).toContain('meriam');
    expect(WORLD_DIMS_OK()).toBe(true);
  });

  it('damage refine & biaya refine', () => {
    expect(damageMultiplier(0)).toBeCloseTo(1);
    expect(damageMultiplier(10)).toBeCloseTo(1.4);
    expect(damageMultiplier(99)).toBeCloseTo(1.4);
    expect(damageMultiplier(-5)).toBeCloseTo(1);
    expect(weaponDamage('meriam', 0)).toBe(30);
    expect(weaponDamage('meriam', 10)).toBe(42);
    expect(weaponDamage('kutuk', 10)).toBe(105);
    expect(weaponDamage('hujan', 0)).toBe(22);
    expect(refineCost(0)).toBe(REFINE_COSTS[0]);
    expect(refineCost(9)).toBe(REFINE_COSTS[9]);
    expect(refineCost(10)).toBeNull();
    expect(REFINE_COSTS).toHaveLength(10);
    expect(REFINE_COSTS.every((c, i) => i === 0 || c > REFINE_COSTS[i - 1]!)).toBe(true);
  });

  it('blast factor falloff linier 1 -> 0.35', () => {
    expect(blastFactor(0, 100)).toBeCloseTo(1);
    expect(blastFactor(50, 100)).toBeCloseTo(0.675);
    expect(blastFactor(100, 100)).toBeCloseTo(0.35);
    expect(blastFactor(500, 100)).toBeCloseTo(0.35);
  });

  it('terrain deterministik & menghasilkan tanah di kedua sisi', () => {
    const a = generateTerrain(12345);
    const b = generateTerrain(12345);
    const c = generateTerrain(54321);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(solidCount(a)).toBeGreaterThan(GRID_W * (GRID_H - 70));

    const sp = spawnPoints(a);
    for (const p of sp) {
      expect(p.y).toBeLessThan(600);
      expect(isSolidAt(a, p.x, p.y + 4)).toBe(true);
      expect(isSolidAt(a, p.x, p.y - 4)).toBe(false);
      // area spawn datar
      expect(groundYAt(a, p.x - 30)).toBe(p.y);
      expect(groundYAt(a, p.x + 30)).toBe(p.y);
    }
    // ada platform melayang (tanah di atas ketinggian ground, di tengah)
    expect(groundYAt(a, 50 * 8)).toBeLessThan(400);
  });

  it('carve menghapus sel & membuat semut kehilangan pijakan', () => {
    const grid = generateTerrain(777);
    const sp = spawnPoints(grid);
    const before = solidCount(grid);
    const removed = carveTerrain(grid, sp[0].x, sp[0].y + 8, 48);
    expect(removed).toBeGreaterThan(10);
    expect(solidCount(grid)).toBe(before - removed);
    expect(hasSupport(grid, sp[0].x, sp[0].y)).toBe(false);
    // sisi lain tidak terpengaruh
    expect(hasSupport(grid, sp[1].x, sp[1].y)).toBe(true);
  });

  it('findLandingY menemukan permukaan tanah', () => {
    const grid = generateTerrain(777);
    const sp = spawnPoints(grid);
    expect(findLandingY(grid, sp[0].x, sp[0].y, 10)).toBe(sp[0].y);
    expect(findLandingY(grid, sp[0].x, 100, 600)).toBe(sp[0].y);
    expect(findLandingY(grid, sp[0].x + 400, 0, 10)).toBeNull();
  });

  it('isGrassCell menandai permukaan atas', () => {
    const grid = generateTerrain(42);
    const sp = spawnPoints(grid);
    const cx = Math.floor(sp[0].x / 8);
    const cy = Math.floor(sp[0].y / 8);
    expect(isGrassCell(grid, cx, cy)).toBe(true);
    expect(isGrassCell(grid, cx, cy + 2)).toBe(false);
  });

  it('nextWind deterministik & dalam rentang', () => {
    for (let turn = 0; turn < 30; turn++) {
      const w = nextWind(999, turn, 10);
      expect(w).toBe(nextWind(999, turn, 10));
      expect(w).toBeGreaterThanOrEqual(-10);
      expect(w).toBeLessThanOrEqual(10);
      expect(Number.isInteger(w)).toBe(true);
      const w2 = nextWind(999, turn, 5);
      expect(Math.abs(w2)).toBeLessThanOrEqual(5);
    }
    const values = new Set<number>();
    for (let i = 0; i < 20; i++) values.add(nextWind(5, i, 10));
    expect(values.size).toBeGreaterThan(2);
  });
});

function WORLD_DIMS_OK(): boolean {
  return GRID_W === 160 && GRID_H === 90 && BASE_HP === 100;
}

describe('profil & progresi', () => {
  it('defaultProfile valid & sanitize idempoten', () => {
    const p = defaultProfile('Budi');
    expect(p.name).toBe('Budi');
    expect(p.level).toBe(1);
    expect(p.coins).toBeGreaterThan(0);
    expect(p.ownedWeapons).toEqual(expect.arrayContaining(['meriam', 'roket', 'granat']));
    expect(p.loadout.length).toBeLessThanOrEqual(3);
    expect(sanitizeProfile(p)).toEqual(p);
  });

  it('sanitizeProfile membersihkan data korup', () => {
    const dirty = {
      id: 'x',
      name: '<script>alert(1)</script>nama yang sangat panjang sekali melebihi batas',
      level: -5,
      exp: 1e9,
      coins: -50,
      ownedWeapons: ['meriam', 'senjataPalsu', 'kutuk', 123, 'kutuk'],
      loadout: ['hujan', 'kutuk', 'meriam', 'roket', 'granat', 'pistol'],
      upgrades: { meriam: 99, pistol: -3, palsu: 5 },
      ownedCosmetics: { hats: ['mahkota', 'topiPalsu', 'none'], glasses: 'bukan-array', scarves: ['merah'], colors: ['emas', 'ungu'] },
      cosmetic: { hat: 'topiPalsu', glasses: 'hitam', scarf: 'biru', color: 'hijau' },
      stats: { wins: -2, losses: 'x', expeditionsCleared: ['exp1', 'exp9', 5] },
      settings: { sound: 'yes' },
    };
    const p = sanitizeProfile(dirty);
    expect(p.id).not.toBe('x');
    expect(p.name.length).toBeLessThanOrEqual(16);
    expect(p.name).not.toContain('<');
    expect(p.level).toBeGreaterThanOrEqual(1);
    expect(p.exp).toBeLessThan(expToNext(p.level));
    expect(p.coins).toBe(0);
    expect(p.ownedWeapons).toEqual(expect.arrayContaining(['meriam', 'roket', 'kutuk']));
    expect(p.ownedWeapons).not.toContain('senjataPalsu');
    expect(p.loadout).toEqual(['kutuk', 'meriam', 'roket']);
    expect(p.upgrades.meriam).toBe(10);
    expect(p.upgrades.pistol).toBe(0);
    expect((p.upgrades as Record<string, unknown>).palsu).toBeUndefined();
    expect(p.ownedCosmetics.hats).toEqual(expect.arrayContaining(['mahkota', 'none']));
    expect(p.ownedCosmetics.glasses).toEqual(['none']);
    expect(p.cosmetic.hat).toBe('none'); // topiPalsu tidak dipakai
    expect(p.cosmetic.glasses).toBe('none'); // tidak dimiliki → fallback none
    expect(p.cosmetic.color).toBe('hitam');
    expect(p.stats.wins).toBe(0);
    expect(p.stats.losses).toBe(0);
    expect(p.stats.expeditionsCleared).toEqual(['exp1']);
    expect(p.settings.sound).toBe(true);
    expect(sanitizeProfile(p)).toEqual(p);
    expect(sanitizeProfile(null).level).toBe(1);
    expect(sanitizeProfile('rusak').coins).toBe(120);
  });

  it('cosmetic yang tidak dimiliki fallback ke default', () => {
    const p = sanitizeProfile({ cosmetic: { hat: 'mahkota', glasses: 'hitam', scarf: 'merah', color: 'emas' } });
    expect(p.cosmetic).toEqual({ hat: 'none', glasses: 'none', scarf: 'none', color: 'hitam' });
    expect(sanitizeCosmetic({ hat: 5, color: 'ungu' })).toEqual({ hat: 'none', glasses: 'none', scarf: 'none', color: 'ungu' });
  });

  it('addExp & grantReward memproses kenaikan level', () => {
    const p = defaultProfile();
    const r = addExp(p, 250);
    expect(r.leveledUp).toBe(true);
    expect(p.level).toBe(2);
    expect(p.exp).toBe(150); // 250 - 100
    expect(expToNext(2)).toBe(160);
    const coinsBefore = p.coins;
    const r2 = grantReward(p, { coins: 80, exp: 20 });
    expect(p.coins).toBe(coinsBefore + 80);
    expect(p.level).toBe(3);
    expect(p.exp).toBe(10);
    expect(r2.levelsGained).toBe(1);
    // Batas level 99
    p.level = 99;
    p.exp = expToNext(99) - 5;
    const r3 = addExp(p, 100000);
    expect(p.level).toBe(99);
    expect(r3.leveledUp).toBe(false);
    expect(p.exp).toBeLessThan(expToNext(99));
  });

  it('ekspedisi punya 5 tahap valid & berurutan', () => {
    expect(EXPEDITION_STAGES).toHaveLength(5);
    EXPEDITION_STAGES.forEach((s, i) => {
      expect(s.no).toBe(i + 1);
      expect(s.hp).toBeGreaterThan(i === 0 ? 60 : EXPEDITION_STAGES[i - 1]!.hp);
      expect(s.bossLoadout.length).toBeGreaterThan(0);
      for (const w of s.bossLoadout) expect(WEAPONS[w]).toBeDefined();
      expect(getStage(s.id)).toBe(s);
    });
    expect(getStage('exp5')!.rewardWeapon).toBe('kutuk');
  });

  it('mulberry32 deterministik', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 10; i++) expect(a()).toBe(b());
  });
});

describe('createMatch & applyShot', () => {
  it('state awal benar dan tembakan bergantian', () => {
    const seed = 2024;
    const p1 = { id: 'a', name: 'A', level: 1, loadout: ['meriam' as const, 'roket' as const], upgrades: {}, cosmetic: { hat: 'none' as const, glasses: 'none' as const, scarf: 'none' as const, color: 'hitam' as const } };
    const p2 = { ...p1, id: 'b', name: 'B' };
    const m = createMatch(seed, p1, p2);
    expect(m.active).toBe(0);
    expect(m.wind).toBe(nextWind(seed, 0, 10));
    expect(m.ants[0].hp).toBe(100);
    expect(m.ammo[0]).toEqual({ meriam: -1, roket: 3 });
    expect(m.grid.length).toBe(GRID_W * GRID_H);

    applyShot(m, 0, { angle: 45, power: 50, weaponId: 'meriam' });
    expect(m.turn).toBe(1);
    expect(m.active).toBe(1);
    expect(m.wind).toBe(nextWind(seed, 1, 10));
    expect(m.ammo[0].meriam).toBe(-1);

    applyShot(m, 1, { angle: 45, power: 50, weaponId: 'roket' });
    expect(m.turn).toBe(2);
    expect(m.active).toBe(0);
    expect(m.ammo[1].roket).toBe(2);
    expect(m.winner).toBeNull();
  });
});
