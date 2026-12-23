import { Application, Container, Graphics, Text } from 'pixi.js';
import type { AntState, AttackModeId, CarveEvent, ExplosionEvent, HpEvent, MatchPlayer, Shot, ShotResult, Trace, WeaponId } from '../../shared/types.ts';
import { WEAPONS, WORLD_H, WORLD_W, clampAngle, clampPower, GRAVITY, POWER_TO_SPEED, WIND_ACCEL, TURN_MS } from '../../shared/weapons.ts';
import { ENERGY_BASE, getAttackMode, modeAngleOffsets } from '../../shared/energy.ts';
import { WALK_SPEED, WALK_STEP_PX, stepWalk, type WalkStepResult } from '../../shared/walk.ts';
import { carveTerrain, isSolidAt } from '../../shared/terrain.ts';
import { getAmmo, hasAmmoFor } from '../../shared/sim.ts';
import { ArenaView } from './arenaView.ts';
import { AntArt } from './antArt.ts';
import { FxManager } from './fx.ts';
import { audio } from './audio.ts';
import { BattleHud } from '../ui/battleHud.ts';

export interface BattleTurn {
  active: 0 | 1;
  wind: number;
  turn: number;
  /** performance.now() saat waktu giliran habis. */
  deadlineAt: number;
  /** performance.now() saat input pemain boleh dimulai. */
  inputAt: number;
}

export interface BattleScreenOptions {
  app: Application;
  mode: 'local' | 'online';
  seed: number;
  grid: Uint8Array;
  players: [MatchPlayer, MatchPlayer];
  badges?: [string | undefined, string | undefined];
  ants: [AntState, AntState];
  ammo: [Record<string, number>, Record<string, number>];
  youIndex: 0 | 1;
  turn: BattleTurn;
  windMax: number;
  timeoutMode: 'local-pass' | 'online-wait';
  turnMs: number;
  hudLayer: HTMLElement;
  onFire: (shot: Shot) => void;
  onLocalTimeout: () => void;
  onSurrender: () => void;
  /** Dipanggil tiap kali semut pemain berhasil melangkah (langkah sudah diterapkan lokal). */
  onWalk?: (dir: -1 | 1, steps: number) => void;
  /** Dipanggil saat pemain berhenti berjalan (tombol dilepas / terhalang / giliran selesai). */
  onWalkStop?: () => void;
}

export interface ShotAnimData {
  shooter: 0 | 1;
  shot: Shot;
  wind: number;
  refine: number;
  extraDamageMul: number;
  result: Omit<ShotResult, 'finalGrid'> & { finalGrid?: Uint8Array };
  onDone: () => void;
}

interface AnimState {
  shooter: 0 | 1;
  shot: Shot;
  result: ShotAnimData['result'];
  onDone: () => void;
  startPerf: number;
  rate: number;
  D: number;
  wallDur: number;
  grid: Uint8Array;
  traceSprites: Graphics[];
  expIdx: number;
  hpIdx: number;
  moveBase: [{ x: number; y: number }, { x: number; y: number }];
  done: boolean;
  knockoutPlayed: [boolean, boolean];
}

const TRACE_STYLE: Record<WeaponId, { r: number; core: number }> = {
  meriam: { r: 11, core: 7 },
  pistol: { r: 8, core: 5 },
  roket: { r: 12, core: 7 },
  granat: { r: 12, core: 8 },
  mortir: { r: 14, core: 9 },
  hujan: { r: 12, core: 8 },
  kutuk: { r: 20, core: 12 },
};

/** Layar pertempuran: arena Pixi, semut, animasi tembakan, kontrol bidik, HUD. */
export class BattleScreen {
  readonly root = new Container();
  readonly mode: 'local' | 'online';
  private readonly opts: BattleScreenOptions;
  private readonly app: Application;
  private readonly world = new Container();
  private readonly arena: ArenaView;
  private readonly antsLayer = new Container();
  private readonly projectilesLayer = new Container();
  private readonly fx = new FxManager();
  private readonly antArts: [AntArt, AntArt];
  private readonly labels: [Text, Text];
  private readonly bars: [Graphics, Graphics];
  private readonly aimG = new Graphics();
  private readonly activeArrow = new Graphics();
  private readonly hud: BattleHud;

  private grid: Uint8Array;
  private ants: [AntState, AntState];
  private ammo: [Record<string, number>, Record<string, number>];
  private readonly players: [MatchPlayer, MatchPlayer];
  private readonly windMax: number;
  private readonly youIndex: 0 | 1;
  private readonly turnMs: number;

  private turn: BattleTurn;
  private aimAngle = 45;
  private aimPower = 60;
  private selectedWeapon: WeaponId;
  private selectedMode: AttackModeId = 'normal';
  private walkDir: -1 | 0 | 1 = 0;
  private keyWalkLeft = false;
  private keyWalkRight = false;
  private hudWalkDir: -1 | 0 | 1 = 0;
  private walkAccum = 0;
  private walkDustStep = 0;
  private remoteWalkUntil: [number, number] = [0, 0];
  private noteTimer: number | null = null;
  private noteText: string | null = null;
  private charging = false;
  private chargeStartPerf = 0;
  private previousPower = 60;
  private dragging = false;
  private dragPointerId = -1;
  private dragStart = { x: 0, y: 0 };
  private dragCurX = 0;
  private dragCurY = 0;
  private waitingFire = false;
  private finished = false;
  private timeoutFired = false;
  private anim: AnimState | null = null;
  private destroyed = false;
  private lastStatusKey = '';
  private lastTurnKey = '';
  private lastCanvasSize = { w: 0, h: 0 };
  private viewScale = 1;
  private viewX = 0;
  private viewY = 0;
  private startedAt = performance.now();
  private hintShown = false;

  constructor(opts: BattleScreenOptions) {
    this.opts = opts;
    this.app = opts.app;
    this.mode = opts.mode;
    this.windMax = opts.windMax;
    this.youIndex = opts.youIndex;
    this.turnMs = opts.turnMs;
    this.players = opts.players;
    this.grid = opts.grid.slice();
    this.ants = [{ ...opts.ants[0] }, { ...opts.ants[1] }];
    this.ammo = [{ ...opts.ammo[0] }, { ...opts.ammo[1] }];
    this.turn = opts.turn;
    this.selectedWeapon = this.pickDefaultWeapon();

    // ===== Scene Pixi =====
    this.arena = new ArenaView(opts.seed, this.grid);
    this.world.addChild(this.arena.root, this.antsLayer, this.fx.container, this.projectilesLayer);
    this.antsLayer.addChild(this.aimG, this.activeArrow);
    this.root.addChild(this.world);
    this.app.stage.addChild(this.root);

    this.antArts = [0, 1].map((i) => {
      const idx = i as 0 | 1;
      const p = this.players[idx];
      const art = new AntArt(p.cosmetic, {
        scale: 0.95 * (p.scale ?? 1),
        facing: idx === 0 ? 1 : -1,
      });
      art.setPosition(this.ants[idx].x, this.ants[idx].y);
      this.antsLayer.addChild(art.root);
      return art;
    }) as [AntArt, AntArt];

    this.labels = [0, 1].map((i) => {
      const idx = i as 0 | 1;
      const p = this.players[idx];
      const text = new Text({
        text: p.guildTag ? `${p.name} [${p.guildTag}]` : p.name,
        style: {
          fontFamily: "'Baloo 2', 'Nunito', sans-serif",
          fontWeight: '700',
          fontSize: 20,
          fill: idx === this.youIndex ? '#fff7c2' : '#ffffff',
          stroke: { color: '#2a1710', width: 5, join: 'round' },
        },
      });
      text.anchor.set(0.5);
      this.antsLayer.addChild(text);
      return text;
    }) as [Text, Text];

    this.bars = [0, 1].map((i) => {
      const g = new Graphics();
      this.antsLayer.addChild(g);
      return g;
    }) as [Graphics, Graphics];

    this.activeArrow
      .poly([0, 0, -13, -16, 13, -16])
      .fill('#ffd23f')
      .stroke({ width: 3.5, color: '#2a1710', join: 'round' });

    // ===== HUD DOM =====
    this.hud = new BattleHud(
      [
        { name: opts.players[0].name, guildTag: opts.players[0].guildTag, level: opts.players[0].level, badge: opts.badges?.[0] },
        { name: opts.players[1].name, guildTag: opts.players[1].guildTag, level: opts.players[1].level, badge: opts.badges?.[1] },
      ],
      opts.youIndex,
      {
        onFireTap: () => this.handleFireTap(),
        onChargeStart: () => this.startCharge(),
        onChargeEnd: () => this.endCharge(),
        onSelectWeapon: (id) => this.selectWeapon(id),
        onSelectMode: (id) => this.selectMode(id),
        onAdjust: (dA, dP) => this.adjustAim(dA, dP, true),
        onWalkStart: (dir) => this.handleHudWalkStart(dir),
        onWalkStop: () => this.handleHudWalkStop(),
        onSurrender: () => {
          if (!this.finished) this.opts.onSurrender();
        },
      },
    );
    opts.hudLayer.appendChild(this.hud.root);

    this.bindInput();
    this.applyTurnVisuals(true);
    this.refreshHudWeapons();
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.hud.setAim(this.aimAngle, this.aimPower);
    this.updateAntVisuals(0.016);
    this.layout();
  }

  // ===== Getter publik =====
  get currentAim(): { angle: number; power: number; weaponId: WeaponId; mode: AttackModeId } {
    return { angle: this.aimAngle, power: this.aimPower, weaponId: this.selectedWeapon, mode: this.selectedMode };
  }

  /** Salinan state semut (posisi, hp, energi) untuk controller online. */
  getAnt(player: 0 | 1): AntState {
    return { ...this.ants[player] };
  }

  get isAnimating(): boolean {
    return this.anim !== null;
  }

  // ===== Layout =====
  private layout(): void {
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const s = Math.min(sw / WORLD_W, sh / WORLD_H);
    this.viewScale = s;
    this.viewX = (sw - WORLD_W * s) / 2;
    this.viewY = (sh - WORLD_H * s) / 2;
    this.world.scale.set(s);
    this.world.position.set(this.viewX, this.viewY);
    this.lastCanvasSize = { w: sw, h: sh };
  }

  private clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    // canvas internal size = app.screen; CSS size = rect
    const cx = px * (this.app.screen.width / Math.max(1, rect.width));
    const cy = py * (this.app.screen.height / Math.max(1, rect.height));
    return { x: (cx - this.viewX) / this.viewScale, y: (cy - this.viewY) / this.viewScale };
  }

  // ===== Input =====
  private boundDown = (e: PointerEvent) => this.onPointerDown(e);
  private boundMove = (e: PointerEvent) => this.onPointerMove(e);
  private boundUp = (e: PointerEvent) => this.onPointerUp(e);
  private boundCancel = () => {
    this.dragging = false;
    this.charging = false;
  };
  private boundKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
  private boundKeyUp = (e: KeyboardEvent) => this.onKeyUp(e);
  private boundBlur = () => {
    this.dragging = false;
    this.charging = false;
    this.keyWalkLeft = false;
    this.keyWalkRight = false;
    this.hudWalkDir = 0;
  };

  private bindInput(): void {
    const c = this.app.canvas;
    c.addEventListener('pointerdown', this.boundDown);
    c.addEventListener('pointermove', this.boundMove);
    c.addEventListener('pointerup', this.boundUp);
    c.addEventListener('pointercancel', this.boundCancel);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
  }

  private unbindInput(): void {
    const c = this.app.canvas;
    c.removeEventListener('pointerdown', this.boundDown);
    c.removeEventListener('pointermove', this.boundMove);
    c.removeEventListener('pointerup', this.boundUp);
    c.removeEventListener('pointercancel', this.boundCancel);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!this.canAim()) return;
    audio.unlock();
    this.stopWalking();
    this.dragging = true;
    this.dragPointerId = e.pointerId;
    this.charging = false;
    const w = this.clientToWorld(e.clientX, e.clientY);
    this.dragStart = w;
    this.dragCurX = w.x;
    this.dragCurY = w.y;
    this.updateAimFromPointer(w.x, w.y);
    try {
      this.app.canvas.setPointerCapture(e.pointerId);
    } catch {
      // abaikan
    }
    e.preventDefault();
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    const w = this.clientToWorld(e.clientX, e.clientY);
    this.dragCurX = w.x;
    this.dragCurY = w.y;
    this.updateAimFromPointer(w.x, w.y);
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    const w = this.clientToWorld(e.clientX, e.clientY);
    const dist = Math.hypot(w.x - this.dragStart.x, w.y - this.dragStart.y);
    if (dist >= 26 && this.canAim()) {
      this.updateAimFromPointer(w.x, w.y);
      this.fire();
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.destroyed) return;
    const tag = (document.activeElement?.tagName ?? '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    const code = e.code;
    const isWalkKey = code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight';
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code)) {
      // cegah scroll halaman saat battle
      if (this.root.parent) e.preventDefault();
    }
    if (isWalkKey) {
      // Tahan untuk berjalan. Tetap catat walau belum bisa bergerak agar keyup sinkron.
      if (!e.repeat) {
        if (code === 'KeyA' || code === 'ArrowLeft') this.keyWalkLeft = true;
        else this.keyWalkRight = true;
      }
      if (this.canAim()) audio.unlock();
      return;
    }
    if (e.repeat) return;
    if (!this.canAim()) return;
    audio.unlock();
    const step = e.shiftKey ? 5 : 1;
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.adjustAim(step, 0, false);
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.adjustAim(-step, 0, false);
        break;
      case 'KeyE':
        this.adjustAim(0, step, false);
        break;
      case 'KeyQ':
        this.adjustAim(0, -step, false);
        break;
      case 'Space':
      case 'Enter':
        this.startCharge();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3': {
        const idx = Number(code.slice(5)) - 1;
        const list = this.humanWeaponIds();
        const id = list[idx];
        if (id) this.selectWeapon(id);
        break;
      }
      default:
        break;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    if (code === 'KeyA' || code === 'ArrowLeft') this.keyWalkLeft = false;
    else if (code === 'KeyD' || code === 'ArrowRight') this.keyWalkRight = false;
    if ((code === 'Space' || code === 'Enter') && this.charging) {
      e.preventDefault();
      this.endCharge();
    }
  }

  private canAim(now = performance.now()): boolean {
    if (this.finished || this.destroyed || this.waitingFire || this.anim) return false;
    if (this.turn.active !== this.youIndex) return false;
    return now >= this.turn.inputAt && now < this.turn.deadlineAt;
  }

  private updateAimFromPointer(px: number, py: number): void {
    const ant = this.ants[this.youIndex];
    const facing = this.youIndex === 0 ? 1 : -1;
    const mx = ant.x + facing * 38;
    const my = ant.y - 46;
    const dx = mx - px;
    const dy = my - py;
    const forward = Math.max(1, dx * facing);
    const angle = (Math.atan2(dy, forward) * 180) / Math.PI;
    const dist = Math.hypot(dx, dy);
    this.aimAngle = clampAngle(angle);
    this.aimPower = clampPower((dist / 2.45) * 0.98 + (dist > 0 ? 2 : 0));
    this.aimAngle = Math.round(this.aimAngle);
    this.aimPower = Math.round(this.aimPower);
    this.hud.setAim(this.aimAngle, this.aimPower);
  }

  private adjustAim(dAngle: number, dPower: number, sound: boolean): void {
    if (!this.canAim()) return;
    this.aimAngle = Math.round(clampAngle(this.aimAngle + dAngle));
    this.aimPower = Math.round(clampPower(this.aimPower + dPower));
    this.hud.setAim(this.aimAngle, this.aimPower);
    if (sound) audio.tick();
  }

  private startCharge(): void {
    if (!this.canAim()) return;
    this.stopWalking();
    this.dragging = false;
    this.charging = true;
    this.chargeStartPerf = performance.now();
    this.previousPower = this.aimPower;
  }

  private endCharge(): void {
    if (!this.charging) return;
    this.charging = false;
    if (this.canAim()) this.fire();
  }

  private handleFireTap(): void {
    if (!this.canAim()) return;
    if (this.charging) {
      // tap singkat: kembalikan power semula lalu tembak
      this.charging = false;
      this.aimPower = this.previousPower;
      this.hud.setAim(this.aimAngle, this.aimPower);
    }
    this.fire();
  }

  private humanWeaponIds(): WeaponId[] {
    const player = this.players[this.youIndex];
    const ammoMap = this.ammo[this.youIndex];
    return player.loadout.filter((w) => w in ammoMap && !!WEAPONS[w]);
  }

  private pickDefaultWeapon(): WeaponId {
    const ids = this.humanWeaponIds();
    const ammoMap = this.ammo[this.youIndex];
    if (ids.includes(this.selectedWeapon) && hasAmmoFor(ammoMap, this.selectedWeapon)) return this.selectedWeapon;
    const basic = ids.find((w) => WEAPONS[w].ammo === -1);
    if (basic && hasAmmoFor(ammoMap, basic)) return basic;
    return ids.find((w) => hasAmmoFor(ammoMap, w)) ?? ids[0] ?? 'meriam';
  }

  selectWeapon(id: WeaponId): void {
    if (!this.canAim()) return;
    if (!this.humanWeaponIds().includes(id)) return;
    if (!hasAmmoFor(this.ammo[this.youIndex], id)) return;
    if (this.selectedWeapon === id) return;
    this.selectedWeapon = id;
    audio.select();
    this.refreshHudWeapons();
  }

  private refreshHudWeapons(): void {
    const ids = this.humanWeaponIds();
    const ammoMap = this.ammo[this.youIndex];
    const weapons = ids.map((id) => ({ id, ammo: getAmmo(ammoMap, id) }));
    const upgrades = this.players[this.youIndex].upgrades;
    const enabled = this.canAim();
    this.hud.setWeapons(weapons, this.selectedWeapon, upgrades, enabled);
  }

  // ===== Energi & tipe serangan =====
  private get ownEnergy(): number {
    return this.ants[this.youIndex].energy ?? ENERGY_BASE;
  }

  private modeCost(id: AttackModeId): number {
    return getAttackMode(id).cost;
  }

  private refreshEnergyHud(): void {
    this.hud.setEnergy(
      [this.ants[0].energy ?? ENERGY_BASE, this.ants[1].energy ?? ENERGY_BASE],
      [this.ants[0].maxEnergy ?? ENERGY_BASE, this.ants[1].maxEnergy ?? ENERGY_BASE],
      [this.ants[0].alive, this.ants[1].alive],
    );
  }

  private refreshHudModes(): void {
    this.hud.setModes(this.selectedMode, this.ownEnergy, this.canAim());
  }

  /** Jika energi sudah tidak cukup untuk tipe serangan terpilih, kembali ke Normal. */
  private ensureModeAffordable(): void {
    if (this.modeCost(this.selectedMode) > this.ownEnergy) this.selectedMode = 'normal';
    this.refreshHudModes();
  }

  selectMode(id: AttackModeId): void {
    if (!this.canAim()) return;
    const def = getAttackMode(id);
    if (def.id !== id) return;
    if (def.cost > this.ownEnergy) {
      audio.error();
      return;
    }
    if (this.selectedMode === id) return;
    this.selectedMode = id;
    audio.select();
    this.refreshHudModes();
  }

  // ===== Jalan kaki (memakai energi) =====
  private handleHudWalkStart(dir: -1 | 1): void {
    if (!this.canAim()) return;
    audio.unlock();
    this.hudWalkDir = dir;
  }

  private handleHudWalkStop(): void {
    this.hudWalkDir = 0;
  }

  private currentWalkIntent(): -1 | 0 | 1 {
    if (this.keyWalkLeft && this.keyWalkRight) return 0;
    if (this.keyWalkLeft) return -1;
    if (this.keyWalkRight) return 1;
    return this.hudWalkDir;
  }

  private setWalkDir(dir: -1 | 0 | 1): void {
    if (this.walkDir === dir) return;
    const prev = this.walkDir;
    this.walkDir = dir;
    this.walkAccum = 0;
    const art = this.antArts[this.youIndex];
    if (dir !== 0) {
      if (this.ants[this.youIndex].alive) art.setWalking(dir);
    } else {
      art.setWalking(0);
      if (prev !== 0) this.opts.onWalkStop?.();
    }
  }

  /** Hentikan jalan sepenuhnya, termasuk melepas tombol yang sedang ditahan. */
  stopWalking(): void {
    this.keyWalkLeft = false;
    this.keyWalkRight = false;
    this.hudWalkDir = 0;
    this.walkAccum = 0;
    this.hud.releaseWalkHold();
    if (this.walkDir !== 0) {
      this.walkDir = 0;
      this.antArts[this.youIndex].setWalking(0);
      this.opts.onWalkStop?.();
    }
  }

  private handleWalkBlocked(res: WalkStepResult): void {
    const block = res.block;
    this.stopWalking();
    if (block === 'energy') {
      audio.error();
      this.flashNote('Energi habis! Tidak bisa jalan lagi.', 'warn');
    } else if (block === 'wall') {
      audio.error();
      this.flashNote('Jalan terhalang tanah!', 'warn', 1100);
    } else if (block === 'enemy') {
      audio.error();
      this.flashNote('Tidak bisa melewati lawan!', 'warn', 1100);
    } else if (block === 'edge') {
      audio.error();
      this.flashNote('Sudah mencapai ujung arena.', 'warn', 1100);
    }
  }

  private updateWalking(now: number, dtMs: number): void {
    // Akhiri animasi jalan lawan (online) yang sudah lewat waktunya.
    for (const i of [0, 1] as const) {
      if (this.remoteWalkUntil[i] > 0 && now >= this.remoteWalkUntil[i]) {
        this.remoteWalkUntil[i] = 0;
        if (i !== this.youIndex) this.antArts[i].setWalking(0);
      }
    }

    const want = this.canAim(now) && !this.charging && !this.dragging ? this.currentWalkIntent() : 0;
    if (want !== this.walkDir) this.setWalkDir(want);
    if (this.walkDir === 0) return;

    const ant = this.ants[this.youIndex];
    if (!ant.alive) {
      this.stopWalking();
      return;
    }

    this.walkAccum += (Math.min(dtMs, 100) / 1000) * (WALK_SPEED / WALK_STEP_PX);
    const n = Math.min(4, Math.floor(this.walkAccum));
    if (n <= 0) return;
    this.walkAccum -= n;

    const dir = this.walkDir;
    let moved = 0;
    let ringOut = false;
    let blocked: WalkStepResult | null = null;
    for (let k = 0; k < n; k++) {
      const res = stepWalk(this.grid, this.ants, this.youIndex, dir);
      if (!res.ok) {
        blocked = res;
        break;
      }
      moved += 1;
      if (res.ringOut) {
        ringOut = true;
        break;
      }
    }
    if (moved > 0) {
      this.afterOwnWalk(moved);
      this.opts.onWalk?.(dir, moved);
    }
    if (blocked) {
      this.handleWalkBlocked(blocked);
      return;
    }
    if (ringOut) {
      this.stopWalking();
      this.showBanner('TERJATUH!', 'ko', 1500);
    }
  }

  private afterOwnWalk(moved: number): void {
    const you = this.youIndex;
    const ant = this.ants[you];
    const art = this.antArts[you];
    art.setPosition(ant.x, ant.y);
    if (ant.alive) {
      art.setWalking(this.walkDir !== 0 ? this.walkDir : 0);
    } else {
      art.setWalking(0);
      art.setExpression('ko');
      if (ant.y > WORLD_H) art.root.visible = false;
    }
    // Debu & bunyi langkah kecil tiap beberapa langkah.
    this.walkDustStep += moved;
    if (this.walkDustStep >= 3) {
      this.walkDustStep = 0;
      const dir = this.walkDir || 1;
      this.fx.poof(ant.x - dir * 14, ant.y, '#e9d8b8');
      audio.step();
    }
    this.drawMiniBar(you);
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.ensureModeAffordable();
  }

  private fire(): void {
    if (!this.canAim()) return;
    this.stopWalking();
    let w = this.selectedWeapon;
    if (!hasAmmoFor(this.ammo[this.youIndex], w)) {
      w = this.pickDefaultWeapon();
      this.selectedWeapon = w;
      this.refreshHudWeapons();
      if (!hasAmmoFor(this.ammo[this.youIndex], w)) {
        audio.error();
        return;
      }
    }
    if (this.modeCost(this.selectedMode) > this.ownEnergy) {
      this.selectedMode = 'normal';
    }
    this.refreshHudModes();
    this.waitingFire = true;
    this.charging = false;
    this.dragging = false;
    this.aimG.clear();
    const shot: Shot = {
      angle: Math.round(clampAngle(this.aimAngle)),
      power: Math.round(clampPower(this.aimPower)),
      weaponId: w,
      mode: this.selectedMode,
    };
    this.hud.setInputEnabled(false, 'Menembak...');
    this.opts.onFire(shot);
  }

  /** Dipanggil controller bila server menolak tembakan. */
  cancelFire(): void {
    this.waitingFire = false;
    this.refreshHudModes();
  }

  // ===== Turn & sinkronisasi =====
  setTurn(turn: BattleTurn, silent = false): void {
    this.turn = turn;
    this.timeoutFired = false;
    this.waitingFire = false;
    this.charging = false;
    this.dragging = false;
    this.stopWalking();
    this.selectedMode = 'normal';
    this.applyTurnVisuals(silent);
  }

  private applyTurnVisuals(silent: boolean): void {
    const turn = this.turn;
    this.hud.setActive(turn.active);
    this.hud.setWind(turn.wind, this.windMax);
    this.hud.setTimer(Math.max(0, turn.deadlineAt - performance.now()), this.turnMs);
    this.lastStatusKey = '';
    this.selectedWeapon = this.pickDefaultWeapon();
    this.refreshHudWeapons();
    this.refreshEnergyHud();
    this.refreshHudModes();
    const key = `${turn.turn}:${turn.active}`;
    if (this.lastTurnKey !== key) {
      this.lastTurnKey = key;
      if (!silent) {
        const mine = turn.active === this.youIndex;
        const who = mine ? 'Giliranmu!' : this.mode === 'local' ? 'Giliran Bot' : 'Giliran Lawan';
        this.hud.showBanner(who, mine ? 'turn' : 'info', 1250);
      }
    }
  }

  private normalizeAnt(a: AntState): AntState {
    return { ...a, energy: a.energy ?? ENERGY_BASE, maxEnergy: a.maxEnergy ?? ENERGY_BASE };
  }

  /** Sinkronkan state kedua semut dari state kanonik (mis. setelah giliran dilewati). */
  syncAnts(ants: [AntState, AntState]): void {
    if (this.destroyed) return;
    this.stopWalking();
    this.ants = [this.normalizeAnt(ants[0]), this.normalizeAnt(ants[1])];
    for (const i of [0, 1] as const) {
      const art = this.antArts[i];
      const ant = this.ants[i];
      art.setWalking(0);
      art.setPosition(ant.x, ant.y);
      if (ant.alive) {
        art.root.visible = true;
        art.setExpression('idle');
      } else {
        art.setExpression('ko');
        art.root.visible = ant.y <= WORLD_H;
      }
      this.drawMiniBar(i);
    }
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.ensureModeAffordable();
  }

  /** Samakan posisi/energi semut pemain dengan state kanonik server (ack jalan). */
  reconcileOwnAnt(ant: AntState): void {
    if (this.destroyed) return;
    const you = this.youIndex;
    const next = this.normalizeAnt(ant);
    this.ants[you] = next;
    const art = this.antArts[you];
    art.setPosition(next.x, next.y);
    if (next.alive) {
      art.root.visible = true;
      if (art.expression === 'ko') art.setExpression('idle');
    } else {
      art.setExpression('ko');
      art.root.visible = next.y <= WORLD_H;
    }
    this.drawMiniBar(you);
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.ensureModeAffordable();
  }

  /** Terapkan langkah semut lawan (online) dari broadcast server. */
  applyRemoteWalk(player: 0 | 1, dir: -1 | 1, steps: number, ant: AntState): void {
    if (this.destroyed) return;
    const next = this.normalizeAnt(ant);
    this.ants[player] = next;
    const art = this.antArts[player];
    art.setPosition(next.x, next.y);
    if (next.alive && steps > 0) {
      art.setWalking(dir);
      this.remoteWalkUntil[player] = performance.now() + 200;
    } else {
      art.setWalking(0);
      this.remoteWalkUntil[player] = 0;
      if (!next.alive) {
        art.setExpression('ko');
        art.root.visible = next.y <= WORLD_H;
      }
    }
    this.drawMiniBar(player);
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
  }

  /** Sinkronkan ulang seluruh state (mis. setelah reconnect). */
  syncState(data: { grid: Uint8Array; ants: [AntState, AntState]; ammo: [Record<string, number>, Record<string, number>] }): void {
    if (this.destroyed) return;
    this.stopWalking();
    this.grid = data.grid.slice();
    this.arena.rebuildTerrain(this.grid);
    this.ants = [this.normalizeAnt(data.ants[0]), this.normalizeAnt(data.ants[1])];
    this.ammo = [{ ...data.ammo[0] }, { ...data.ammo[1] }];
    for (const i of [0, 1] as const) {
      const art = this.antArts[i];
      const a = this.ants[i];
      art.setWalking(0);
      art.setPosition(a.x, a.y);
      art.root.visible = a.alive || a.y <= WORLD_H;
      art.setExpression(a.alive ? 'idle' : 'ko');
    }
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.selectedWeapon = this.pickDefaultWeapon();
    this.selectedMode = 'normal';
    this.refreshHudWeapons();
    this.refreshHudModes();
    this.updateAntVisuals(0.016);
  }

  setAmmo(ammo: [Record<string, number>, Record<string, number>]): void {
    this.ammo = [{ ...ammo[0] }, { ...ammo[1] }];
    this.selectedWeapon = this.pickDefaultWeapon();
    this.refreshHudWeapons();
  }

  setNote(text: string | null, kind: 'info' | 'warn' = 'info'): void {
    this.noteText = text;
    this.hud.setNote(text, kind);
  }

  /** Tampilkan catatan singkat yang hilang otomatis. */
  private flashNote(text: string, kind: 'info' | 'warn' = 'warn', ms = 1600): void {
    this.setNote(text, kind);
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => {
      this.noteTimer = null;
      if (!this.destroyed && this.noteText === text) this.setNote(null);
    }, ms);
  }

  showBanner(text: string, kind: 'turn' | 'warn' | 'ko' | 'info' = 'info', ms = 1400): void {
    this.hud.showBanner(text, kind, ms);
  }

  /** Tandai pertandingan selesai (kunci input). */
  markFinished(): void {
    this.finished = true;
    this.charging = false;
    this.dragging = false;
    this.stopWalking();
    this.aimG.clear();
    this.hud.setInputEnabled(false, 'Pertandingan selesai');
    this.hud.showSurrender(false);
  }

  // ===== Animasi tembakan =====
  animateShot(data: ShotAnimData): void {
    if (this.destroyed) return;
    // Batalkan mode bidik & konsumsi ammo secara visual.
    this.stopWalking();
    this.waitingFire = false;
    this.charging = false;
    this.dragging = false;
    this.aimG.clear();
    // HUD bidikan hanya menampilkan bidikan pemain sendiri; bidikan bot jangan
    // menimpa sudut/power yang sudah disetel pemain untuk giliran berikutnya.
    if (data.shooter === this.youIndex) {
      this.aimPower = data.shot.power;
      this.aimAngle = data.shot.angle;
      this.hud.setAim(this.aimAngle, this.aimPower);
    }

    const left = this.ammo[data.shooter][data.shot.weaponId];
    if (typeof left === 'number' && left > 0) {
      this.ammo[data.shooter][data.shot.weaponId] = left - 1;
    }

    const shooterAnt = this.ants[data.shooter];
    const facing = data.shooter === 0 ? 1 : -1;
    const muzzleX = shooterAnt.x + facing * 38;
    const muzzleY = shooterAnt.y - 42;
    this.fx.muzzle(muzzleX, muzzleY, data.shot.weaponId);
    const kind = data.shot.weaponId === 'pistol' || data.shot.weaponId === 'hujan' ? 'fizz' : data.shot.weaponId === 'kutuk' || data.shot.weaponId === 'mortir' ? 'boom' : 'pop';
    audio.shoot(kind);
    this.antArts[data.shooter].flashShoot();
    this.antArts[data.shooter].setExpression('aim');
    this.antArts[data.shooter].setAimAngle(data.shot.angle);
    if (data.shooter === this.youIndex) this.hud.setInputEnabled(false, 'Menembak...');

    // Sembunyikan preview
    this.aimG.clear();

    // Sprite proyektil untuk tiap trace
    const traceSprites: Graphics[] = [];
    for (const tr of data.result.traces) {
      const st = TRACE_STYLE[tr.weaponId] ?? TRACE_STYLE.meriam;
      const def = WEAPONS[tr.weaponId] ?? WEAPONS.meriam;
      const g = new Graphics();
      g.circle(0, 0, st.r + 5).fill({ color: def.glow, alpha: 0.3 });
      g.circle(0, 0, st.r).fill(def.color).stroke({ width: 3, color: 0x2a1710 });
      g.circle(-st.core * 0.25, -st.core * 0.25, st.core * 0.55).fill({ color: def.glow, alpha: 0.95 });
      if (tr.weaponId === 'hujan') {
        g.moveTo(-9, 0).lineTo(-17, 0).stroke({ width: 3, color: def.glow, cap: 'round' });
        g.moveTo(9, 0).lineTo(17, 0).stroke({ width: 3, color: def.glow, cap: 'round' });
      } else if (tr.weaponId === 'roket' || tr.weaponId === 'mortir') {
        g.poly([-st.r - 2, -5, -st.r - 12, 0, -st.r - 2, 5]).fill({ color: def.glow, alpha: 0.9 });
      }
      g.visible = false;
      this.projectilesLayer.addChild(g);
      traceSprites.push(g);
    }

    const D = Math.max(0.05, data.result.duration || 0.05);
    const rate = Math.max(1.15, D / 4.6);
    const wallDur = D / rate;
    this.anim = {
      shooter: data.shooter,
      shot: data.shot,
      result: data.result,
      onDone: data.onDone,
      startPerf: performance.now(),
      rate,
      D,
      wallDur,
      grid: this.grid,
      traceSprites,
      expIdx: 0,
      hpIdx: 0,
      moveBase: [
        { x: this.ants[0].x, y: this.ants[0].y },
        { x: this.ants[1].x, y: this.ants[1].y },
      ],
      done: false,
      knockoutPlayed: [false, false],
    };
  }

  private tracePosition(tr: Trace, simT: number): { x: number; y: number; active: boolean } {
    if (simT < tr.startT) return { x: tr.points[0]!.x, y: tr.points[0]!.y, active: false };
    if (simT > tr.endT) return { x: 0, y: 0, active: false };
    const idxF = (simT - tr.startT) * 120;
    const i0 = Math.max(0, Math.min(tr.points.length - 1, Math.floor(idxF)));
    const i1 = Math.min(tr.points.length - 1, i0 + 1);
    const frac = Math.max(0, Math.min(1, idxF - i0));
    const p0 = tr.points[i0]!;
    const p1 = tr.points[i1]!;
    return { x: p0.x + (p1.x - p0.x) * frac, y: p0.y + (p1.y - p0.y) * frac, active: true };
  }

  private advanceAnimation(now: number): void {
    const a = this.anim;
    if (!a || a.done) return;
    const elapsed = (now - a.startPerf) / 1000;
    const simT = elapsed * a.rate;
    const dispT = Math.min(simT, a.D + 0.05);

    // Proyektil
    for (let i = 0; i < a.result.traces.length; i++) {
      const tr = a.result.traces[i]!;
      const sp = a.traceSprites[i]!;
      const pos = this.tracePosition(tr, dispT);
      if (pos.active) {
        sp.visible = true;
        sp.position.set(pos.x, pos.y);
        this.fx.trail(pos.x, pos.y, tr.weaponId);
        if (tr.weaponId === 'kutuk') {
          // kilat kecil di sekitar bola petir
          if (Math.random() < 0.25) {
            const ox = (Math.random() - 0.5) * 30;
            const oy = (Math.random() - 0.5) * 30;
            this.fx.sparkle(pos.x + ox, pos.y + oy, '#fff7c2', 1);
          }
        }
      } else {
        sp.visible = false;
      }
    }

    // Ledakan
    while (a.expIdx < a.result.explosions.length && dispT >= a.result.explosions[a.expIdx]!.t) {
      const ex = a.result.explosions[a.expIdx]!;
      this.spawnExplosion(a, ex);
      a.expIdx += 1;
    }

    // Event HP
    while (a.hpIdx < a.result.hpEvents.length && dispT >= a.result.hpEvents[a.hpIdx]!.t) {
      const ev = a.result.hpEvents[a.hpIdx]!;
      this.applyHpEvent(ev);
      a.hpIdx += 1;
    }

    // Gerakan semut (knockback / jatuh)
    for (const mv of a.result.antMoves) {
      const frames = mv.frames;
      if (frames.length === 0) continue;
      let x = a.moveBase[mv.player].x;
      let y = a.moveBase[mv.player].y;
      if (dispT >= frames[frames.length - 1]!.t) {
        const last = frames[frames.length - 1]!;
        x = last.x;
        y = last.y;
      } else if (dispT >= frames[0]!.t) {
        let lo = 0;
        let hi = frames.length - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (frames[mid]!.t <= dispT) lo = mid;
          else hi = mid;
        }
        const f0 = frames[lo]!;
        const f1 = frames[hi]!;
        const k = f1.t > f0.t ? Math.max(0, Math.min(1, (dispT - f0.t) / (f1.t - f0.t))) : 1;
        x = f0.x + (f1.x - f0.x) * k;
        y = f0.y + (f1.y - f0.y) * k;
      }
      this.ants[mv.player].x = x;
      this.ants[mv.player].y = y;
      this.antArts[mv.player].setPosition(x, y);
      if (mv.fell && y > WORLD_H + 12) {
        this.antArts[mv.player].root.visible = false;
      }
    }

    if (elapsed >= a.wallDur + 0.24) {
      this.finishAnimation();
    }
  }

  private spawnExplosion(a: AnimState, ex: ExplosionEvent): void {
    this.fx.explosion(ex.x, ex.y, ex.radius, ex.weaponId, ex.child);
    audio.explode(ex.radius / 70);
    carveTerrain(a.grid, ex.x, ex.y, ex.radius * 0.95);
    this.arena.rebuildTerrain(a.grid);
    if (a.grid !== this.grid) {
      // jaga referensi tetap sinkron
      this.grid = a.grid;
    }
  }

  private applyHpEvent(ev: HpEvent): void {
    const art = this.antArts[ev.target];
    this.ants[ev.target].hp = ev.hpAfter;
    if (ev.ko) this.ants[ev.target].alive = false;
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.drawMiniBar(ev.target);

    const pos = art.root.position;
    if (ev.ringOut) {
      this.fx.floatingText(pos.x, pos.y - 96, 'TERSINGKIR!', '#ffd23f', 30);
      this.fx.poof(pos.x, pos.y - 30, '#ffffff');
      audio.ko();
      art.setExpression('ko');
    } else if (ev.delta > 0) {
      const col = ev.target === this.youIndex ? '#ff6b5e' : '#ffe066';
      this.fx.floatingText(pos.x, pos.y - 112, `-${ev.delta}`, col, ev.delta >= 40 ? 40 : 34);
      if (ev.ko) {
        this.fx.floatingText(pos.x, pos.y - 158, 'K.O.!', '#ff8f6b', 42);
        this.fx.poof(pos.x, pos.y - 40, '#ffd23f');
        audio.ko();
        art.setExpression('ko');
      } else {
        audio.hit();
        art.flashHurt();
      }
    }
    if (ev.ko && !ev.ringOut && !this.anim?.knockoutPlayed[ev.target]) {
      if (this.anim) this.anim.knockoutPlayed[ev.target] = true;
    }
  }

  private finishAnimation(): void {
    const a = this.anim;
    if (!a) return;
    a.done = true;
    this.anim = null;

    // Terapkan state final
    const ants = a.result.ants;
    this.ants = [this.normalizeAnt(ants[0]), this.normalizeAnt(ants[1])];
    const winner = a.result.winner;
    for (const i of [0, 1] as const) {
      const art = this.antArts[i];
      const ant = this.ants[i];
      const fell = a.result.antMoves.some((m) => m.player === i && m.fell);
      art.setPosition(ant.x, ant.y);
      if (!ant.alive && (fell || ant.y > WORLD_H)) {
        art.root.visible = false;
      } else {
        art.root.visible = true;
        if (!ant.alive) art.setExpression('ko');
        else if (winner === i) art.setExpression('happy');
        else art.setExpression('idle');
      }
      this.drawMiniBar(i);
    }

    if (a.result.finalGrid) {
      this.grid = a.result.finalGrid.slice();
      this.arena.rebuildTerrain(this.grid);
    } else {
      this.grid = a.grid;
    }

    for (const sp of a.traceSprites) sp.destroy();
    this.projectilesLayer.removeChildren();
    this.hud.setHp([this.ants[0].hp, this.ants[1].hp], [this.ants[0].maxHp, this.ants[1].maxHp]);
    this.refreshEnergyHud();
    this.selectedWeapon = this.pickDefaultWeapon();
    this.refreshHudWeapons();

    const cb = a.onDone;
    cb();
  }

  // ===== Update per frame =====
  update(dtMs: number): void {
    if (this.destroyed) return;
    const now = performance.now();

    // Layout bila ukuran berubah
    if (this.lastCanvasSize.w !== this.app.screen.width || this.lastCanvasSize.h !== this.app.screen.height) {
      this.layout();
    }
    const shake = this.fx.getShake();
    this.world.position.set(this.viewX + shake.x, this.viewY + shake.y);

    this.arena.update(dtMs);
    this.fx.update(dtMs);

    // Timer & status input
    const remaining = this.turn.deadlineAt - now;
    this.hud.setTimer(Math.max(0, remaining), this.turnMs);

    if (remaining <= 0 && !this.timeoutFired && !this.finished && !this.anim) {
      this.timeoutFired = true;
      this.charging = false;
      this.dragging = false;
      this.aimG.clear();
      if (this.opts.timeoutMode === 'local-pass') {
        this.opts.onLocalTimeout();
      }
    }

    // Charge power
    if (this.charging) {
      if (!this.canAim(now)) {
        this.charging = false;
      } else {
        const k = Math.min(1, (now - this.chargeStartPerf) / 1150);
        this.aimPower = Math.round(k * 100);
        this.hud.setAim(this.aimAngle, this.aimPower);
      }
    }

    this.updateWalking(now, dtMs);
    this.updateAntVisuals(dtMs);
    this.advanceAnimation(now);

    // Status input HUD (hanya diperbarui saat status berubah)
    const canNow = this.canAim(now);
    const waitingInput = this.turn.active === this.youIndex && now < this.turn.inputAt;
    const expired = remaining <= 0;
    const statusKey = [
      this.turn.turn,
      this.turn.active,
      this.turn.deadlineAt,
      canNow ? 1 : 0,
      this.anim ? 1 : 0,
      expired ? 1 : 0,
      waitingInput ? 1 : 0,
      this.finished ? 1 : 0,
      this.waitingFire ? 1 : 0,
    ].join('|');
    if (statusKey !== this.lastStatusKey) {
      this.lastStatusKey = statusKey;
      let txt = '';
      if (this.finished) txt = 'Pertandingan selesai';
      else if (this.anim) txt = 'Sedang menembak...';
      else if (expired) txt = 'Waktu habis!';
      else if (this.turn.active === this.youIndex) txt = waitingInput ? 'Bersiap...' : this.waitingFire ? 'Mengirim tembakan...' : 'Giliranmu!';
      else txt = this.mode === 'local' ? 'Bot sedang berpikir...' : 'Menunggu lawan...';
      this.hud.setInputEnabled(canNow, txt);
      this.refreshHudWeapons();
      this.refreshHudModes();
    }

    // Preview lintasan saat bisa membidik
    if (this.canAim(now) && !this.anim) {
      this.drawPreview();
    } else if (!this.anim) {
      this.aimG.clear();
    }

    // Petunjuk singkat di awal battle
    if (!this.hintShown && now - this.startedAt > 600 && now - this.startedAt < 9000) {
      this.hintShown = true;
      this.hud.showBanner('Tahan A/D untuk jalan (pakai energi), lalu bidik & tembak!', 'info', 2000);
    }
  }

  private updateAntVisuals(dtMs: number): void {
    const now = performance.now();
    for (const i of [0, 1] as const) {
      const art = this.antArts[i];
      const ant = this.ants[i];
      art.update(dtMs);
      const p = art.root.position;
      const vis = art.root.visible;
      const off = 102 * (0.95 * (this.players[i].scale ?? 1));
      this.labels[i].visible = vis;
      this.bars[i].visible = vis;
      this.labels[i].position.set(p.x, p.y - off - 24);
      this.drawMiniBar(i);
    }
    // Panah penunjuk giliran
    const active = this.turn.active;
    const art = this.antArts[active];
    if (art.root.visible && !this.finished && !this.anim && this.ants[active].alive) {
      const p = art.root.position;
      const off = 102 * (0.95 * (this.players[active].scale ?? 1));
      this.activeArrow.visible = true;
      this.activeArrow.position.set(p.x, p.y - off - 44 + Math.sin(now / 230) * 7);
      this.activeArrow.rotation = 0;
    } else {
      this.activeArrow.visible = false;
    }
  }

  private drawMiniBar(i: 0 | 1): void {
    const g = this.bars[i];
    g.clear();
    const art = this.antArts[i];
    const p = art.root.position;
    const off = 102 * (0.95 * (this.players[i].scale ?? 1));
    const w = 72;
    const h = 10;
    const eh = 5;
    const gap = 4;
    const x = p.x - w / 2;
    const y = p.y - off - 6;
    const ant = this.ants[i];
    const ratio = Math.max(0, Math.min(1, ant.hp / Math.max(1, ant.maxHp)));
    const col = ratio > 0.55 ? '#5fd35a' : ratio > 0.28 ? '#ffb02e' : '#ff5a4f';
    const eMax = Math.max(1, ant.maxEnergy ?? ENERGY_BASE);
    const eRatio = Math.max(0, Math.min(1, (ant.energy ?? ENERGY_BASE) / eMax));
    g.roundRect(x - 2, y - 2, w + 4, h + gap + eh + 4, 6).fill({ color: 0x2a1710, alpha: 0.85 });
    // Bar HP
    g.roundRect(x, y, w, h, 4).fill({ color: 0x3a2418 });
    if (ratio > 0) {
      g.roundRect(x, y, Math.max(4, w * ratio), h, 4).fill(col);
      g.roundRect(x + 2, y + 1.5, Math.max(2, w * ratio - 4), 3, 2).fill({ color: 0xffffff, alpha: 0.35 });
    }
    // Bar energi (biru) di bawah HP
    const ey = y + h + gap;
    g.roundRect(x, ey, w, eh, 2.5).fill({ color: 0x1b2534 });
    if (eRatio > 0) {
      g.roundRect(x, ey, Math.max(3, w * eRatio), eh, 2.5).fill(eRatio > 0.25 ? '#5cd6ff' : '#ff9a5c');
    }
  }

  private drawPreview(): void {
    const g = this.aimG;
    g.clear();
    const ant = this.ants[this.youIndex];
    if (!ant.alive) return;
    const facing = this.youIndex === 0 ? 1 : -1;
    const mx = ant.x + facing * 38;
    const my = ant.y - 46;
    const def = WEAPONS[this.selectedWeapon] ?? WEAPONS.meriam;
    const mode = getAttackMode(this.selectedMode);
    const offsets = modeAngleOffsets(mode);
    const speed = this.aimPower * POWER_TO_SPEED * def.speedMul;
    const grav = GRAVITY * def.gravityMul;
    const windAcc = this.turn.wind * WIND_ACCEL;

    // Garis arah bidik + titik lintasan parsial (0.6 dtk pertama) untuk tiap proyektil.
    for (let m = 0; m < offsets.length; m++) {
      const main = m === 0;
      const rad = (clampAngle(this.aimAngle + offsets[m]!) * Math.PI) / 180;
      const dx = Math.cos(rad) * facing;
      const dy = -Math.sin(rad);
      const len = (30 + this.aimPower * 0.45) * (main ? 1 : 0.86);
      g.moveTo(mx, my).lineTo(mx + dx * len, my + dy * len).stroke({ width: 7, color: 0x2a1710, alpha: main ? 0.35 : 0.2, cap: 'round' });
      g.moveTo(mx, my).lineTo(mx + dx * len, my + dy * len).stroke({ width: main ? 3.5 : 2.5, color: '#fff7c2', alpha: main ? 0.95 : 0.6, cap: 'round' });

      let vx = Math.cos(rad) * speed * facing;
      let vy = -Math.sin(rad) * speed;
      let x = mx;
      let y = my;
      const dt = 1 / 60;
      const dots: { x: number; y: number; k: number }[] = [];
      for (let step = 1; step <= 42; step++) {
        vx += windAcc * dt;
        vy += grav * dt;
        x += vx * dt;
        y += vy * dt;
        if (x < 0 || x > WORLD_W || y > WORLD_H || isSolidAt(this.grid, x, y)) break;
        if (step % 2 === 0) dots.push({ x, y, k: step / 42 });
      }
      for (const d of dots) {
        const r = (main ? 5 : 3.8) - d.k * 2.4;
        g.circle(d.x, d.y, r + 1.5).fill({ color: 0x2a1710, alpha: (main ? 0.28 : 0.16) * (1 - d.k) });
        g.circle(d.x, d.y, r).fill({ color: d.k < 0.3 ? '#ffd23f' : '#ffffff', alpha: (main ? 0.92 : 0.6) - d.k * 0.55 });
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.noteTimer !== null) {
      clearTimeout(this.noteTimer);
      this.noteTimer = null;
    }
    this.unbindInput();
    this.hud.destroy();
    this.fx.clearAll();
    this.root.removeFromParent();
    this.root.destroy({ children: true });
  }
}

/** Helper: hitung TurnInfo lokal (untuk PvE) → BattleTurn. */
export function localTurn(active: 0 | 1, wind: number, turn: number, delayMs = 0, turnMs = TURN_MS): BattleTurn {
  const now = performance.now();
  return { active, wind, turn, inputAt: now + delayMs, deadlineAt: now + delayMs + turnMs };
}
