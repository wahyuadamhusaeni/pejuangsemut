import type { AntState, Difficulty, Shot, WeaponId } from './types.ts';
import { clampAngle, clampPower, WEAPONS } from './weapons.ts';
import { hasAmmoFor, simulateShot } from './sim.ts';

export interface BotContext {
  difficulty: Difficulty;
  grid: Uint8Array;
  ants: [AntState, AntState];
  wind: number;
  selfIndex: 0 | 1;
  ammo: Record<string, number>;
  /** Pengali damage per senjata (refine × modifier boss). */
  damageMulFor: (weaponId: WeaponId) => number;
  rng: () => number;
  /** Senjata yang dipertimbangkan (default: semua kunci ammo). */
  weaponIds?: WeaponId[];
}

export interface BotChoice {
  shot: Shot;
  expectedScore: number;
}

const NOISE: Record<Difficulty, { angle: number; power: number }> = {
  easy: { angle: 9, power: 14 },
  normal: { angle: 3.2, power: 5.5 },
  hard: { angle: 1.4, power: 2.4 },
};

/** Evaluasi satu kandidat tembakan: skor tinggi = lebih baik bagi bot. */
export function evaluateBotShot(ctx: BotContext, shot: Shot): number {
  const enemy = (1 - ctx.selfIndex) as 0 | 1;
  const res = simulateShot({
    grid: ctx.grid,
    ants: ctx.ants,
    wind: ctx.wind,
    shooter: ctx.selfIndex,
    shot,
    damageMul: ctx.damageMulFor(shot.weaponId),
  });
  let dmgEnemy = 0;
  let dmgSelf = 0;
  for (const ev of res.hpEvents) {
    if (ev.target === enemy) dmgEnemy += ev.delta;
    else dmgSelf += ev.delta;
  }
  let score = dmgEnemy - dmgSelf * 0.7;
  if (res.winner === ctx.selfIndex) score += 600;
  else if (res.winner === 'draw') score -= 150;
  else if (res.winner === (enemy as 0 | 1)) score -= 400;

  // Bonus kedekatan dengan lawan (supaya tembakan meleset tetap terarah).
  const target = ctx.ants[enemy];
  let minDist = Infinity;
  for (const tr of res.traces) {
    for (const pt of tr.points) {
      const d = Math.hypot(pt.x - target.x, pt.y - (target.y - 26));
      if (d < minDist) minDist = d;
    }
  }
  for (const ex of res.explosions) {
    const d = Math.hypot(ex.x - target.x, ex.y - (target.y - 26));
    if (d < minDist) minDist = d;
  }
  if (Number.isFinite(minDist)) score += Math.max(0, 90 - minDist) * 0.12;

  // Sedikit preferensi ke senjata dasar agar ammo khusus tidak terbuang sia-sia.
  if (shot.weaponId !== 'meriam' && dmgEnemy <= 0) score -= 6;
  else if (shot.weaponId !== 'meriam' && dmgEnemy < 14) score -= 2;

  return score;
}

interface Candidate {
  shot: Shot;
  score: number;
}

function searchWeapon(
  ctx: BotContext,
  weaponId: WeaponId,
  angleMin: number,
  angleMax: number,
  angleStep: number,
  powerMin: number,
  powerMax: number,
  powerStep: number,
): Candidate {
  let best: Candidate = { shot: { angle: 45, power: 60, weaponId }, score: -Infinity };
  for (let a = angleMin; a <= angleMax; a += angleStep) {
    for (let p = powerMin; p <= powerMax; p += powerStep) {
      const shot: Shot = { angle: a, power: p, weaponId };
      const score = evaluateBotShot(ctx, shot);
      if (score > best.score) best = { shot, score };
    }
  }
  return best;
}

function refineWeapon(ctx: BotContext, base: Candidate, radius: number): Candidate {
  let best = base;
  const a0 = Math.round(base.shot.angle);
  const p0 = Math.round(base.shot.power);
  for (let a = Math.max(1, a0 - radius); a <= Math.min(89, a0 + radius); a++) {
    for (let p = 0; p <= 100; p += 1) {
      if (Math.abs(p - p0) > radius) continue;
      const shot: Shot = { angle: a, power: p, weaponId: base.shot.weaponId };
      const score = evaluateBotShot(ctx, shot);
      if (score > best.score) best = { shot, score };
    }
  }
  return best;
}

/**
 * Pilih tembakan bot: pencarian grid sudut/power + noise sesuai kesulitan.
 * Deterministik terhadap ctx.rng.
 */
export function chooseBotShot(ctx: BotContext): BotChoice {
  const { difficulty, rng } = ctx;
  let weaponIds = (ctx.weaponIds ?? Object.keys(ctx.ammo)).filter(
    (w): w is WeaponId => !!WEAPONS[w as WeaponId] && hasAmmoFor(ctx.ammo, w as WeaponId),
  );
  if (weaponIds.length === 0) {
    return { shot: { angle: 45, power: 50, weaponId: 'meriam' }, expectedScore: 0 };
  }

  if (difficulty === 'easy' && weaponIds.includes('meriam')) {
    weaponIds = ['meriam'];
  }

  const results: Candidate[] = [];
  for (const w of weaponIds) {
    let coarse: Candidate;
    if (difficulty === 'easy') {
      coarse = searchWeapon(ctx, w, 12, 82, 5, 20, 100, 5);
      results.push(coarse);
    } else {
      coarse = searchWeapon(ctx, w, 8, 84, 4, 16, 100, 4);
      const fine = refineWeapon(ctx, coarse, difficulty === 'hard' ? 3 : 3);
      results.push(fine);
    }
  }
  results.sort((a, b) => b.score - a.score);

  let chosen: Candidate;
  if (difficulty === 'easy' && results.length > 1 && rng() < 0.35) {
    // Sesekali pilih kandidat acak dari beberapa teratas agar tidak monoton.
    const pool = results.slice(0, Math.min(4, results.length));
    chosen = pool[Math.floor(rng() * pool.length)]!;
  } else {
    chosen = results[0]!;
  }

  // Tambahkan noise bidikan sesuai kesulitan.
  const n = NOISE[difficulty];
  const mult = difficulty === 'easy' && rng() < 0.3 ? 1.7 : 1;
  const dAngle = (rng() * 2 - 1) * n.angle * mult;
  const dPower = (rng() * 2 - 1) * n.power * mult;
  const shot: Shot = {
    angle: Math.round(clampAngle(chosen.shot.angle + dAngle)),
    power: Math.round(clampPower(chosen.shot.power + dPower)),
    weaponId: chosen.shot.weaponId,
  };
  return { shot, expectedScore: chosen.score };
}
