import type { Application } from 'pixi.js';
import type {
  BattleReward,
  MatchEndInfo,
  MatchPlayer,
  MatchSnapshot,
  ServerMsg,
  Shot,
  ShotBroadcast,
  TurnInfo,
} from '../../shared/types.ts';
import { TURN_MS } from '../../shared/weapons.ts';
import { createMatch } from '../../shared/sim.ts';
import { PVP_REWARDS } from '../../shared/progress.ts';
import { BattleScreen, type BattleTurn } from './battleScreen.ts';
import type { GameSocket, SocketStatus } from '../net/socket.ts';

export type MatchStartMsg = Extract<ServerMsg, { type: 'matchStart' }>;

export interface OnlineBattleCallbacks {
  onEnd: (info: MatchEndInfo) => void;
  onSurrenderRequest: () => void;
  onRematchPending: () => void;
  onRematchDeclined: (reason: string) => void;
  onRematchStart: (msg: MatchStartMsg) => void;
  onConnectionLost: (reason: string) => void;
}

function toBattleTurn(t: TurnInfo, now = performance.now()): BattleTurn {
  const grace = Math.max(0, t.graceMs);
  const remaining = Math.max(grace, t.remainingMs);
  return {
    active: t.active,
    wind: t.wind,
    turn: t.turn,
    inputAt: now + grace,
    deadlineAt: now + remaining,
  };
}

function toMatchPlayers(start: MatchStartMsg): [MatchPlayer, MatchPlayer] {
  const make = (i: 0 | 1): MatchPlayer => ({
    id: start.players[i].id,
    name: start.players[i].name,
    guildTag: start.players[i].guildTag,
    level: start.players[i].level,
    loadout: [...start.loadouts[i].loadout],
    upgrades: { ...start.loadouts[i].upgrades },
    cosmetic: { ...start.players[i].cosmetic },
    scale: start.players[i].scale || 1,
  });
  return [make(0), make(1)];
}

/**
 * Controller pertandingan PvP online. Server yang otoritatif:
 * client mengirim tembakan, lalu menganimasikan `shotResolved` dari server dan menerapkan state kanonik.
 */
export class OnlineBattle {
  readonly matchId: string;
  readonly you: 0 | 1;
  readonly playerId: string;

  private readonly start: MatchStartMsg;
  private readonly cfg: OnlineBattleCallbacks;
  private readonly socket: GameSocket;
  private readonly screen: BattleScreen;
  private readonly unsubMsg: () => void;
  private readonly unsubStatus: () => void;

  private ended = false;
  private destroyed = false;
  private endTimer: number | null = null;
  private oppTimer: number | null = null;
  private oppLeftUntil = 0;
  private pendingEnd: MatchEndInfo | null = null;
  private sawDisconnect = false;
  private awaitingResume = false;
  private shots = 0;
  private hits = 0;

  constructor(opts: {
    app: Application;
    hudLayer: HTMLElement;
    socket: GameSocket;
    start: MatchStartMsg;
    callbacks: OnlineBattleCallbacks;
  }) {
    this.start = opts.start;
    this.cfg = opts.callbacks;
    this.socket = opts.socket;
    this.matchId = opts.start.matchId;
    this.you = opts.start.you;
    this.playerId = opts.start.players[this.you].id;

    const players = toMatchPlayers(opts.start);
    const initial = createMatch(opts.start.seed, players[0], players[1], {
      hp: opts.start.hp,
      windMax: opts.start.windMax,
    });
    const ammo: [Record<string, number>, Record<string, number>] = [
      { ...opts.start.loadouts[0].ammo },
      { ...opts.start.loadouts[1].ammo },
    ];

    this.screen = new BattleScreen({
      app: opts.app,
      mode: 'online',
      seed: opts.start.seed,
      grid: initial.grid,
      players,
      badges: [undefined, undefined],
      ants: initial.ants,
      ammo,
      youIndex: this.you,
      turn: toBattleTurn(opts.start.turn),
      windMax: opts.start.windMax,
      timeoutMode: 'online-wait',
      turnMs: TURN_MS,
      hudLayer: opts.hudLayer,
      onFire: (shot) => this.handleFire(shot),
      onWalk: (dir, steps) => this.handleWalk(dir, steps),
      onLocalTimeout: () => {
        // Server yang memutuskan giliran lewat pesan `turnPassed`.
      },
      onSurrender: () => {
        if (!this.ended) this.cfg.onSurrenderRequest();
      },
    });

    this.unsubMsg = this.socket.onMessage((msg) => this.onMessage(msg));
    this.unsubStatus = this.socket.onStatus((s) => this.onStatus(s));
  }

  get isEnded(): boolean {
    return this.ended;
  }

  get shotsFired(): number {
    return this.shots;
  }

  get hitsLanded(): number {
    return this.hits;
  }

  update(dtMs: number): void {
    if (this.destroyed) return;
    this.screen.update(dtMs);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubMsg();
    this.unsubStatus();
    if (this.endTimer !== null) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    this.clearOppTimer();
    this.screen.destroy();
  }

  /** Menyerah: dihitung forfeit. Server memberi kemenangan ke lawan lewat `leaveRoom`. */
  surrender(): void {
    if (this.ended || this.destroyed) return;
    const me = this.you;
    const opp = (1 - me) as 0 | 1;
    const ra = this.start.players[0].rating;
    const rb = this.start.players[1].rating;
    const myBefore = me === 0 ? ra : rb;
    const oppBefore = me === 0 ? rb : ra;
    const expMe = 1 / (1 + Math.pow(10, (oppBefore - myBefore) / 400));
    const deltaMe = Math.round(32 * (0 - expMe));
    const myRating = Math.max(100, myBefore + deltaMe);
    const oppRating = Math.max(100, oppBefore - deltaMe);
    const myReward: BattleReward = {
      coins: PVP_REWARDS.lose.coins,
      exp: PVP_REWARDS.lose.exp,
      ratingDelta: deltaMe,
      ratingAfter: myRating,
    };
    const oppReward: BattleReward = {
      coins: PVP_REWARDS.win.coins,
      exp: PVP_REWARDS.win.exp,
      ratingDelta: -deltaMe,
      ratingAfter: oppRating,
    };
    const info: MatchEndInfo = {
      winner: opp,
      reason: 'forfeit',
      ratings: me === 0 ? [myRating, oppRating] : [oppRating, myRating],
      delta: me === 0 ? [deltaMe, -deltaMe] : [-deltaMe, deltaMe],
      rewards: me === 0 ? [myReward, oppReward] : [oppReward, myReward],
    };
    this.unsubMsg();
    this.unsubStatus();
    this.socket.send({ type: 'leaveRoom' });
    this.finishMatch(info);
  }

  // ===== Jalan & tembakan =====
  private handleWalk(dir: -1 | 1, steps: number): void {
    if (this.ended || this.destroyed) return;
    if (steps <= 0) return;
    const ok = this.socket.send({ type: 'move', dir, steps });
    if (!ok) {
      this.screen.stopWalking();
      this.screen.setNote('Koneksi terputus — langkah belum terkirim.', 'warn');
    }
  }

  private onAntMoved(msg: Extract<ServerMsg, { type: 'antMoved' }>): void {
    if (this.ended || this.destroyed) return;
    if (msg.player === this.you) {
      // State kanonik server: posisi & energi hasil otoritatif.
      this.screen.reconcileOwnAnt(msg.ant);
      if (msg.steps <= 0) {
        // Server menolak/tidak bisa melangkah (mis. terhalang) → berhenti menahan tombol.
        this.screen.stopWalking();
      }
    } else {
      this.screen.applyRemoteWalk(msg.player, msg.dir, msg.steps, msg.ant);
    }
  }

  private handleFire(shot: Shot): void {
    if (this.ended || this.destroyed) return;
    const ok = this.socket.send({
      type: 'shoot',
      angle: shot.angle,
      power: shot.power,
      weaponId: shot.weaponId,
      mode: shot.mode ?? 'normal',
    });
    if (!ok) {
      this.screen.cancelFire();
      this.screen.setNote('Koneksi terputus — tembakan belum terkirim.', 'warn');
    }
  }

  private onShotResolved(data: ShotBroadcast): void {
    if (this.ended || this.destroyed) return;
    this.clearOppTimer();
    this.screen.setNote(null);
    const nextTurn = data.nextTurn ? toBattleTurn(data.nextTurn) : null;
    const end = data.matchEnd;

    if (data.shooter === this.you) {
      this.shots += 1;
      const enemy = (1 - this.you) as 0 | 1;
      if (data.result.damageDealt[enemy] > 0 || data.result.hpEvents.some((e) => e.target === enemy && e.ringOut)) {
        this.hits += 1;
      }
    }

    this.screen.animateShot({
      shooter: data.shooter,
      shot: data.shot,
      wind: data.wind,
      refine: data.refine,
      extraDamageMul: data.extraDamageMul,
      result: data.result,
      onDone: () => {
        if (this.destroyed || this.ended) return;
        if (end) {
          this.finishMatch(end);
        } else if (this.pendingEnd) {
          this.finishMatch(this.pendingEnd);
        } else if (nextTurn) {
          this.screen.setTurn(nextTurn);
        }
      },
    });
  }

  private finishMatch(info: MatchEndInfo): void {
    if (this.ended || this.destroyed) return;
    this.ended = true;
    this.clearOppTimer();
    this.screen.setNote(null);
    this.screen.markFinished();
    const win = info.winner === this.you;
    const draw = info.winner === 'draw';
    const text = draw ? 'SERI!' : win ? (info.reason === 'forfeit' ? 'LAWAN MENYERAH!' : 'KEMENANGAN!') : 'KALAH!';
    this.screen.showBanner(text, win ? 'turn' : 'ko', 1700);
    this.endTimer = window.setTimeout(() => {
      this.endTimer = null;
      if (this.destroyed) return;
      this.cfg.onEnd(info);
    }, 900);
  }

  // ===== Pesan server =====
  private onMessage(msg: ServerMsg): void {
    if (this.destroyed) return;
    switch (msg.type) {
      case 'shotResolved':
        if (msg.matchId === this.matchId) this.onShotResolved(msg.data);
        break;
      case 'antMoved':
        if (msg.matchId === this.matchId) this.onAntMoved(msg);
        break;
      case 'turnPassed':
        if (msg.matchId !== this.matchId || this.ended) break;
        this.screen.syncAnts(msg.ants);
        this.screen.setTurn(toBattleTurn(msg.turn));
        this.screen.showBanner(msg.skipped === this.you ? 'Waktumu habis — giliran dilewati!' : 'Waktu lawan habis — giliranmu!', 'warn', 1700);
        break;
      case 'opponentLeft':
        if (msg.matchId !== this.matchId || this.ended) break;
        this.oppLeftUntil = performance.now() + msg.graceMs;
        this.screen.showBanner('Lawan terputus!', 'warn', 1600);
        this.startOppTimer();
        break;
      case 'opponentBack':
        if (msg.matchId !== this.matchId || this.ended) break;
        this.clearOppTimer();
        this.screen.setNote(null);
        this.screen.showBanner('Lawan kembali!', 'info', 1400);
        break;
      case 'matchEnd':
        if (msg.matchId !== this.matchId) break;
        if (this.ended) break;
        if (this.screen.isAnimating) this.pendingEnd = msg.data;
        else this.finishMatch(msg.data);
        break;
      case 'stateSync':
        if (msg.matchId === this.matchId) this.onStateSync(msg.snapshot);
        break;
      case 'matchStart':
        // Rematch disetujui kedua pemain → App membuat OnlineBattle baru untuk match baru.
        if (this.ended) this.cfg.onRematchStart(msg);
        break;
      case 'rematchWaiting':
        if (this.ended) this.cfg.onRematchPending();
        break;
      case 'rematchDeclined':
        if (this.ended) this.cfg.onRematchDeclined('Lawan menolak rematch.');
        break;
      case 'roomClosed':
        if (this.ended) this.cfg.onRematchDeclined(msg.reason || 'Lawan meninggalkan room.');
        else this.onFatal(msg.reason || 'Room ditutup.');
        break;
      case 'errorMsg':
        this.onErrorMsg(msg.code, msg.message);
        break;
      default:
        break;
    }
  }

  private onErrorMsg(code: string, message: string): void {
    if (this.destroyed) return;
    if (this.ended) {
      // Setelah match selesai, error hanya relevan untuk permintaan rematch
      // (mis. room sudah dibubarkan karena lawan pergi / waktu tunggu habis).
      if (code === 'NO_MATCH') this.cfg.onRematchDeclined(message || 'Rematch tidak tersedia.');
      return;
    }
    if (code === 'NOT_YOUR_TURN' || code === 'BAD_MOVE' || code === 'NO_ENERGY') {
      this.screen.stopWalking();
    }
    this.screen.cancelFire();
    if (code === 'MATCH_NOT_FOUND') {
      this.awaitingResume = false;
      if (this.sawDisconnect) {
        this.onFatal(message || 'Pertandingan sudah berakhir.');
        return;
      }
    }
    this.screen.setNote(message || 'Tembakan ditolak server.', 'warn');
    window.setTimeout(() => {
      if (!this.destroyed && !this.ended) this.screen.setNote(null);
    }, 2200);
  }

  private onStateSync(snapshot: MatchSnapshot): void {
    if (this.destroyed || this.ended) return;
    this.awaitingResume = false;
    this.sawDisconnect = false;
    this.clearOppTimer();
    const grid = Uint8Array.from(snapshot.grid);
    this.screen.syncState({ grid, ants: snapshot.ants, ammo: snapshot.ammo });
    this.screen.setTurn(toBattleTurn(snapshot.turn));
    this.screen.setNote(null);
    this.screen.showBanner('Koneksi pulih!', 'info', 1400);
  }

  // ===== Status koneksi =====
  private onStatus(s: SocketStatus): void {
    if (this.destroyed) return;
    if (s === 'open') {
      if (!this.sawDisconnect) return;
      if (this.ended) {
        this.sawDisconnect = false;
        return;
      }
      this.awaitingResume = true;
      this.screen.setNote('Menyambung ulang ke pertandingan...', 'info');
      this.socket.send({ type: 'resume', matchId: this.matchId, playerId: this.playerId });
      return;
    }
    // 'closed' atau 'connecting'
    if (this.ended) {
      if (s === 'closed' && this.sawDisconnect === false) {
        this.sawDisconnect = true;
        this.cfg.onRematchDeclined('Koneksi terputus. Rematch tidak tersedia.');
      }
      return;
    }
    if (!this.sawDisconnect) {
      this.sawDisconnect = true;
      this.screen.showBanner('Koneksi terputus — menyambung ulang...', 'warn', 2000);
    }
    this.screen.setNote('Koneksi terputus — menyambung ulang...', 'warn');
  }

  private onFatal(reason: string): void {
    if (this.destroyed) return;
    this.unsubMsg();
    this.unsubStatus();
    this.cfg.onConnectionLost(reason);
  }

  // ===== Timer lawan terputus =====
  private startOppTimer(): void {
    this.clearOppTimer();
    const tick = () => {
      if (this.destroyed || this.ended) return;
      const left = Math.max(0, this.oppLeftUntil - performance.now());
      if (left <= 0) {
        this.screen.setNote('Waktu tunggu lawan habis...', 'warn');
        return;
      }
      this.screen.setNote(`Lawan terputus! Menunggu koneksi... (${Math.ceil(left / 1000)} dtk)`, 'warn');
    };
    tick();
    this.oppTimer = window.setInterval(tick, 250);
  }

  private clearOppTimer(): void {
    if (this.oppTimer !== null) {
      clearInterval(this.oppTimer);
      this.oppTimer = null;
    }
    this.oppLeftUntil = 0;
  }
}
