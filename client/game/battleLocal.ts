import type { Application } from 'pixi.js';
import type { Difficulty, MatchPlayer, MatchState, MatchWinner, Shot } from '../../shared/types.ts';
import type { ExpeditionStage } from '../../shared/expedition.ts';
import { TURN_MS, WEAPONS, damageMultiplier } from '../../shared/weapons.ts';
import { applyShot, createMatch, hasAmmoFor, passTurn, shotHitEnemy } from '../../shared/sim.ts';
import { getAttackMode } from '../../shared/energy.ts';
import { walkAnt } from '../../shared/walk.ts';
import { mixSeed, mulberry32 } from '../../shared/terrain.ts';
import { chooseBotShot } from '../../shared/bot.ts';
import { BattleScreen, localTurn, type BattleTurn } from './battleScreen.ts';

export interface LocalBattleResult {
  winner: MatchWinner;
  reason: 'ko' | 'surrender';
  shots: number;
  hits: number;
}

export interface LocalBattleConfig {
  app: Application;
  hudLayer: HTMLElement;
  kind: 'pve' | 'expedition';
  difficulty: Difficulty;
  stage?: ExpeditionStage;
  seed: number;
  windMax: number;
  player: MatchPlayer;
  bot: MatchPlayer;
  hp: [number, number];
  botDamageMul: number;
  botBadge?: string;
  /** Dialog konfirmasi sebelum menyerah (opsional). */
  confirmSurrender?: () => Promise<boolean>;
  onFinish: (result: LocalBattleResult) => void;
}

/** Controller pertandingan lokal (PvE vs bot / ekspedisi). Pemain manusia selalu index 0. */
export class LocalBattle {
  private readonly cfg: LocalBattleConfig;
  private readonly state: MatchState;
  private readonly screen: BattleScreen;
  private botTimer: number | null = null;
  private destroyed = false;
  private finished = false;
  private humanShots = 0;
  private humanHits = 0;
  private turnSeq = 0;

  constructor(cfg: LocalBattleConfig) {
    this.cfg = cfg;
    this.state = createMatch(cfg.seed, cfg.player, cfg.bot, { hp: cfg.hp, windMax: cfg.windMax });
    this.screen = new BattleScreen({
      app: cfg.app,
      mode: 'local',
      seed: this.state.seed,
      grid: this.state.grid,
      players: this.state.players,
      badges: [undefined, cfg.botBadge ?? (cfg.kind === 'expedition' ? 'BOSS' : 'BOT')],
      ants: this.state.ants,
      ammo: this.state.ammo,
      youIndex: 0,
      turn: this.turnFor(0, 700),
      windMax: this.state.windMax,
      timeoutMode: 'local-pass',
      turnMs: TURN_MS,
      hudLayer: cfg.hudLayer,
      onFire: (shot) => this.handleHumanFire(shot),
      onWalk: (dir, steps) => this.handleHumanWalk(dir, steps),
      onLocalTimeout: () => this.handleHumanTimeout(),
      onSurrender: () => {
        void this.handleSurrenderClick();
      },
    });
  }

  /** Jalan pemain sudah diprediksi di layar; terapkan langkah yang sama ke state pertandingan. */
  private handleHumanWalk(dir: -1 | 1, steps: number): void {
    if (this.finished || this.destroyed) return;
    if (this.state.active !== 0 || this.state.winner !== null) return;
    const res = walkAnt(this.state.grid, this.state.ants, 0, dir, steps);
    if (res.damaged > 0) this.screen.showBanner(`Terjatuh! -${res.damaged} HP`, 'warn', 1100);
    if (res.ringOut) {
      const a0 = this.state.ants[0].alive;
      const a1 = this.state.ants[1].alive;
      this.state.winner = !a0 && !a1 ? 'draw' : !a0 ? 1 : 0;
      this.finish('ko');
    }
  }

  private async handleSurrenderClick(): Promise<void> {
    if (this.finished || this.destroyed) return;
    if (this.cfg.confirmSurrender) {
      const ok = await this.cfg.confirmSurrender();
      if (!ok || this.finished || this.destroyed) return;
    }
    this.surrender();
  }

  /** Dipanggil App tiap frame. */
  update(dtMs: number): void {
    if (this.destroyed) return;
    this.screen.update(dtMs);
  }

  get playerHp(): number {
    return this.state.ants[0].hp;
  }

  get enemyHp(): number {
    return this.state.ants[1].hp;
  }

  private turnFor(active: 0 | 1, delayMs = 0, windOverride?: number): BattleTurn {
    this.turnSeq += 1;
    const t = localTurn(active, windOverride ?? this.state.wind, this.turnSeq, delayMs, TURN_MS);
    return t;
  }

  private handleHumanFire(shot: Shot): void {
    if (this.finished || this.destroyed) return;
    if (this.state.active !== 0 || this.state.winner !== null) {
      this.screen.cancelFire();
      return;
    }
    // Validasi senjata, ammo, & energi untuk tipe serangan
    const weaponId = shot.weaponId;
    if (!WEAPONS[weaponId] || !(weaponId in this.state.ammo[0]) || !hasAmmoFor(this.state.ammo[0], weaponId)) {
      this.screen.cancelFire();
      return;
    }
    const mode = getAttackMode(shot.mode);
    if (this.state.ants[0].energy < mode.cost) {
      this.screen.cancelFire();
      this.screen.setNote('Energi tidak cukup untuk tipe serangan itu!', 'warn');
      window.setTimeout(() => {
        if (!this.destroyed && !this.finished) this.screen.setNote(null);
      }, 1800);
      return;
    }
    const fullShot: Shot = { ...shot, mode: mode.id };
    const windUsed = this.state.wind;
    const refine = this.state.players[0].upgrades[weaponId] ?? 0;
    const result = applyShot(this.state, 0, fullShot);
    this.humanShots += 1;
    if (shotHitEnemy(result, 0) || result.damageDealt[1] > 0) this.humanHits += 1;

    this.screen.animateShot({
      shooter: 0,
      shot: fullShot,
      wind: windUsed,
      refine,
      extraDamageMul: 1,
      result,
      onDone: () => {
        if (this.finished || this.destroyed) return;
        this.screen.setAmmo(this.state.ammo);
        if (this.state.winner !== null) {
          this.finish('ko');
        } else {
          this.beginBotTurn();
        }
      },
    });
  }

  private handleHumanTimeout(): void {
    if (this.finished || this.destroyed) return;
    if (this.state.active !== 0 || this.state.winner !== null) return;
    this.screen.showBanner('Waktu habis! Giliran dilewati', 'warn', 1500);
    passTurn(this.state);
    this.screen.syncAnts(this.state.ants);
    this.screen.setAmmo(this.state.ammo);
    this.beginBotTurn();
  }

  private beginBotTurn(): void {
    if (this.finished || this.destroyed) return;
    this.screen.setTurn(this.turnFor(1));
    const delay = 900 + Math.floor(Math.random() * 450);
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      this.botFire();
    }, delay);
  }

  private botFire(): void {
    if (this.finished || this.destroyed) return;
    if (this.state.active !== 1 || this.state.winner !== null) return;

    const rng = mulberry32(mixSeed(this.state.seed, this.state.turn * 131 + 17));
    const choice = chooseBotShot({
      difficulty: this.cfg.difficulty,
      grid: this.state.grid,
      ants: this.state.ants,
      wind: this.state.wind,
      selfIndex: 1,
      ammo: this.state.ammo[1],
      damageMulFor: (w) => damageMultiplier(this.state.players[1].upgrades[w] ?? 0) * this.cfg.botDamageMul,
      rng,
      weaponIds: this.cfg.bot.loadout,
    });
    let shot = choice.shot;
    if (!(shot.weaponId in this.state.ammo[1]) || !hasAmmoFor(this.state.ammo[1], shot.weaponId)) {
      shot = { ...shot, weaponId: 'meriam' };
      this.state.ammo[1].meriam = -1;
      this.state.ammo[1][shot.weaponId] = -1;
    }

    const windUsed = this.state.wind;
    const refine = this.state.players[1].upgrades[shot.weaponId] ?? 0;
    const extraMul = this.cfg.botDamageMul;
    const result = applyShot(this.state, 1, shot, extraMul);

    this.screen.animateShot({
      shooter: 1,
      shot,
      wind: windUsed,
      refine,
      extraDamageMul: extraMul,
      result,
      onDone: () => {
        if (this.finished || this.destroyed) return;
        this.screen.setAmmo(this.state.ammo);
        if (this.state.winner !== null) {
          this.finish('ko');
        } else {
          this.screen.setTurn(this.turnFor(0));
        }
      },
    });
  }

  private surrender(): void {
    if (this.finished || this.destroyed) return;
    this.finish('surrender');
  }

  private finish(reason: 'ko' | 'surrender'): void {
    if (this.finished) return;
    this.finished = true;
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.screen.markFinished();
    const winner: MatchWinner = reason === 'surrender' ? 1 : (this.state.winner ?? 1);
    // Beri jeda singkat supaya efek kemenangan terlihat.
    window.setTimeout(() => {
      if (this.destroyed) return;
      this.cfg.onFinish({
        winner,
        reason,
        shots: this.humanShots,
        hits: this.humanHits,
      });
    }, reason === 'ko' ? 950 : 250);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.screen.destroy();
  }
}

// ===== Konfigurasi bot PvE =====

export interface PracticeBotDef {
  name: string;
  title: string;
  bot: MatchPlayer;
}

export function buildPracticeBot(difficulty: Difficulty): PracticeBotDef {
  if (difficulty === 'easy') {
    return {
      name: 'Semut Pemula',
      title: 'Mudah',
      bot: {
        id: 'bot-easy',
        name: 'Semut Pemula',
        level: 1,
        loadout: ['meriam', 'roket', 'granat'],
        upgrades: {},
        cosmetic: { hat: 'jerami', glasses: 'none', scarf: 'none', color: 'hitam' },
        scale: 1,
      },
    };
  }
  if (difficulty === 'normal') {
    return {
      name: 'Semut Jago',
      title: 'Normal',
      bot: {
        id: 'bot-normal',
        name: 'Semut Jago',
        level: 3,
        loadout: ['meriam', 'roket', 'granat'],
        upgrades: { meriam: 2, roket: 1 },
        cosmetic: { hat: 'koboi', glasses: 'hitam', scarf: 'none', color: 'merah' },
        scale: 1,
      },
    };
  }
  return {
    name: 'Semut Sangar',
    title: 'Sulit',
    bot: {
      id: 'bot-hard',
      name: 'Semut Sangar',
      level: 6,
      loadout: ['meriam', 'roket', 'mortir'],
      upgrades: { meriam: 3, roket: 2, mortir: 1 },
      cosmetic: { hat: 'ksatria', glasses: 'hitam', scarf: 'merah', color: 'ungu' },
      scale: 1.05,
    },
  };
}

export function practiceSeed(): number {
  return (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
}
