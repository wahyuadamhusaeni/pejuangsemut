import { WEAPONS, weaponDamage } from '../../shared/weapons.ts';
import { ATTACK_MODES, ENERGY_BASE, type AttackModeDef } from '../../shared/energy.ts';
import { WALK_STEP_ENERGY } from '../../shared/walk.ts';
import type { AttackModeId, WeaponId } from '../../shared/types.ts';
import { h, fmt } from './dom.ts';

export interface HudPlayerInfo {
  name: string;
  guildTag?: string;
  level: number;
  badge?: string;
}

export interface HudWeaponInfo {
  id: WeaponId;
  ammo: number;
}

export interface BattleHudHandlers {
  onFireTap: () => void;
  onChargeStart: () => void;
  onChargeEnd: () => void;
  onSelectWeapon: (id: WeaponId) => void;
  onSelectMode: (id: AttackModeId) => void;
  onAdjust: (dAngle: number, dPower: number) => void;
  onWalkStart: (dir: -1 | 1) => void;
  onWalkStop: () => void;
  onSurrender: () => void;
}

export type HudStatusMode = 'input' | 'wait' | 'anim' | 'over';

/** HUD battle berbasis DOM overlay (di atas canvas Pixi). */
export class BattleHud {
  readonly root: HTMLElement;
  private readonly handlers: BattleHudHandlers;
  private readonly youIndex: 0 | 1;

  private readonly playerEls: [HTMLElement, HTMLElement];
  private readonly nameEls: [HTMLElement, HTMLElement];
  private readonly hpFillEls: [HTMLElement, HTMLElement];
  private readonly hpTextEls: [HTMLElement, HTMLElement];
  private readonly enFillEls: [HTMLElement, HTMLElement];
  private readonly enTextEls: [HTMLElement, HTMLElement];
  private readonly badgeEls: [HTMLElement, HTMLElement];

  private readonly windArrow: HTMLElement;
  private readonly windVal: HTMLElement;
  private readonly windBox: HTMLElement;
  private readonly turnText: HTMLElement;
  private readonly timerText: HTMLElement;
  private readonly timerBar: HTMLElement;

  private readonly weaponsBox: HTMLElement;
  private readonly angleEl: HTMLElement;
  private readonly powerEl: HTMLElement;
  private readonly powerFill: HTMLElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly aimBox: HTMLElement;
  private readonly actionBox: HTMLElement;
  private readonly moveBox: HTMLElement;
  private readonly walkLeftBtn: HTMLButtonElement;
  private readonly walkRightBtn: HTMLButtonElement;
  private readonly moveEnergyVal: HTMLElement;
  private readonly moveEnergyFill: HTMLElement;
  private readonly modesBox: HTMLElement;
  private readonly modeBtns = new Map<AttackModeId, { btn: HTMLButtonElement; def: AttackModeDef }>();
  private readonly bannerEl: HTMLElement;
  private readonly noteEl: HTMLElement;
  private readonly helpEl: HTMLElement;
  private readonly surrenderBtn: HTMLButtonElement;

  private bannerTimer: number | null = null;
  private firing = false;
  private selectedWeapon: WeaponId | null = null;
  private selectedMode: AttackModeId = 'normal';
  private energy: [number, number] = [ENERGY_BASE, ENERGY_BASE];
  private maxEnergy: [number, number] = [ENERGY_BASE, ENERGY_BASE];
  private alive: [boolean, boolean] = [true, true];
  private fireDownAt = 0;
  private inputEnabled = false;

  constructor(players: [HudPlayerInfo, HudPlayerInfo], youIndex: 0 | 1, handlers: BattleHudHandlers) {
    this.handlers = handlers;
    this.youIndex = youIndex;

    const mkPlayer = (i: 0 | 1): {
      el: HTMLElement;
      name: HTMLElement;
      fill: HTMLElement;
      text: HTMLElement;
      enFill: HTMLElement;
      enText: HTMLElement;
      badge: HTMLElement;
    } => {
      const p = players[i];
      const name = h('div', { class: 'hud-pname' });
      const tag = p.guildTag ? h('span', { class: 'hud-tag' }, `[${p.guildTag}]`) : null;
      name.append(h('span', { class: 'hud-pname-text' }, p.name), tag ?? '', h('span', { class: 'hud-lv' }, `Lv.${p.level}`));
      const fill = h('div', { class: 'hud-hpfill' });
      const text = h('span', { class: 'hud-hptext' }, '100 / 100');
      const enFill = h('div', { class: 'hud-enfill' });
      const enText = h('span', { class: 'hud-entext' }, `⚡ ${ENERGY_BASE}`);
      const enBar = h('div', { class: 'hud-enbar', title: 'Energi: dipakai untuk berjalan dan memilih tipe serangan' }, enFill, enText);
      const badge = h('div', { class: 'hud-badge' }, p.badge ?? '');
      const el = h(
        'div',
        { class: `hud-player hud-p${i}` },
        h('div', { class: 'hud-avatar', 'aria-hidden': 'true' }, i === 0 ? '🐜' : '🐜'),
        h(
          'div',
          { class: 'hud-pinfo' },
          name,
          h('div', { class: 'hud-hpbar' }, fill, text),
          enBar,
        ),
        badge,
      );
      return { el, name, fill, text, enFill, enText, badge };
    };

    const p0 = mkPlayer(0);
    const p1 = mkPlayer(1);
    this.playerEls = [p0.el, p1.el];
    this.nameEls = [p0.name, p1.name];
    this.hpFillEls = [p0.fill, p1.fill];
    this.hpTextEls = [p0.text, p1.text];
    this.enFillEls = [p0.enFill, p1.enFill];
    this.enTextEls = [p0.enText, p1.enText];
    this.badgeEls = [p0.badge, p1.badge];

    this.windArrow = h('span', { class: 'wind-arrow' }, '➜');
    this.windVal = h('span', { class: 'wind-val' }, '0');
    this.windBox = h('div', { class: 'hud-wind' }, h('span', { class: 'wind-label' }, 'ANGIN'), this.windArrow, this.windVal);
    this.turnText = h('span', { class: 'hud-turn-text' }, 'Bersiap...');
    this.timerText = h('span', { class: 'hud-timer' }, '0:30');
    this.timerBar = h('div', { class: 'hud-timer-fill' });
    const top = h(
      'div',
      { class: 'hud-top' },
      p0.el,
      h(
        'div',
        { class: 'hud-center' },
        this.windBox,
        h('div', { class: 'hud-turn' }, this.turnText, this.timerText),
        h('div', { class: 'hud-timer-bar' }, this.timerBar),
      ),
      p1.el,
    );

    // Panel bawah: senjata, jalan, bidik, tembak
    this.weaponsBox = h('div', { class: 'hud-weapons' });
    this.angleEl = h('b', { class: 'aim-val' }, '45°');
    this.powerEl = h('b', { class: 'aim-val' }, '60');
    this.powerFill = h('div', { class: 'power-fill' });
    this.aimBox = h(
      'div',
      { class: 'hud-aim' },
      h(
        'div',
        { class: 'aim-row' },
        h('span', { class: 'aim-label' }, 'Sudut'),
        h('button', { class: 'aim-btn', type: 'button', 'aria-label': 'Kurangi sudut', onClick: () => handlers.onAdjust(-1, 0) }, '−'),
        this.angleEl,
        h('button', { class: 'aim-btn', type: 'button', 'aria-label': 'Tambah sudut', onClick: () => handlers.onAdjust(1, 0) }, '+'),
      ),
      h(
        'div',
        { class: 'aim-row' },
        h('span', { class: 'aim-label' }, 'Power'),
        h('button', { class: 'aim-btn', type: 'button', 'aria-label': 'Kurangi power', onClick: () => handlers.onAdjust(0, -1) }, '−'),
        this.powerEl,
        h('button', { class: 'aim-btn', type: 'button', 'aria-label': 'Tambah power', onClick: () => handlers.onAdjust(0, 1) }, '+'),
      ),
      h('div', { class: 'power-meter' }, this.powerFill),
    );

    // Kontrol jalan kiri/kanan + energi
    this.walkLeftBtn = h(
      'button',
      { class: 'move-btn', type: 'button', 'aria-label': 'Jalan ke kiri (tahan A atau panah kiri)', title: 'Jalan kiri (tahan A / ←) — memakai energi' },
      '◀',
    ) as HTMLButtonElement;
    this.walkRightBtn = h(
      'button',
      { class: 'move-btn', type: 'button', 'aria-label': 'Jalan ke kanan (tahan D atau panah kanan)', title: 'Jalan kanan (tahan D / →) — memakai energi' },
      '▶',
    ) as HTMLButtonElement;
    this.moveEnergyVal = h('span', { class: 'move-e-val' }, `⚡ ${ENERGY_BASE}`);
    this.moveEnergyFill = h('div', { class: 'energy-fill' });
    this.moveBox = h(
      'div',
      { class: 'hud-move disabled', title: 'Tahan tombol untuk berjalan. Setiap langkah memakai energi.' },
      h(
        'div',
        { class: 'move-row' },
        this.walkLeftBtn,
        h(
          'div',
          { class: 'move-energy' },
          h('span', { class: 'move-e-label' }, 'ENERGI'),
          this.moveEnergyVal,
          h('div', { class: 'energy-meter' }, this.moveEnergyFill),
        ),
        this.walkRightBtn,
      ),
    );
    this.bindWalkButton(this.walkLeftBtn, -1);
    this.bindWalkButton(this.walkRightBtn, 1);

    this.fireBtn = h(
      'button',
      { class: 'btn btn-fire', type: 'button' },
      h('span', { class: 'fire-main' }, 'TEMBAK!'),
      h('small', { class: 'fire-sub' }, 'klik cepat / tahan untuk isi power'),
    ) as HTMLButtonElement;
    this.fireBtn.addEventListener('pointerdown', (e) => {
      if (!this.inputEnabled) return;
      e.preventDefault();
      this.firing = true;
      try {
        this.fireBtn.setPointerCapture(e.pointerId);
      } catch {
        // abaikan
      }
      const now = performance.now();
      this.fireDownAt = now;
      this.fireBtn.classList.add('charging');
      handlers.onChargeStart();
    });
    const releaseFire = (e: PointerEvent) => {
      if (!this.firing) return;
      this.firing = false;
      this.fireBtn.classList.remove('charging');
      e.preventDefault();
      if (performance.now() - this.fireDownAt < 170) handlers.onFireTap();
      else handlers.onChargeEnd();
    };
    this.fireBtn.addEventListener('pointerup', releaseFire);
    this.fireBtn.addEventListener('pointercancel', () => {
      if (!this.firing) return;
      this.firing = false;
      this.fireBtn.classList.remove('charging');
      handlers.onChargeEnd();
    });

    this.surrenderBtn = h('button', { class: 'btn btn-surrender', type: 'button', onClick: () => handlers.onSurrender() }, '🏳️ Menyerah') as HTMLButtonElement;
    this.actionBox = h('div', { class: 'hud-actions' }, this.fireBtn);

    // Baris tipe serangan (memakai energi; yang tidak cukup energi jadi nonaktif)
    const chips: HTMLElement[] = [];
    for (const def of ATTACK_MODES) {
      const btn = h(
        'button',
        {
          class: 'mode-chip',
          type: 'button',
          title: `${def.name} — ${def.desc} (Biaya ${def.cost} energi)`,
          onClick: () => handlers.onSelectMode(def.id),
        },
        h('span', { class: 'mc-emoji', 'aria-hidden': 'true' }, def.emoji),
        h('span', { class: 'mc-name' }, def.short),
        h('span', { class: 'mc-cost' }, def.cost === 0 ? 'Gratis' : `⚡${def.cost}`),
      ) as HTMLButtonElement;
      this.modeBtns.set(def.id, { btn, def });
      chips.push(btn);
    }
    this.modesBox = h('div', { class: 'hud-modes disabled' }, h('span', { class: 'modes-label' }, 'TIPE SERANGAN'), h('div', { class: 'modes-chips' }, chips));

    const mainRow = h('div', { class: 'hud-mainrow' }, this.weaponsBox, this.moveBox, this.aimBox, this.actionBox);
    this.bannerEl = h('div', { class: 'hud-banner' });
    this.noteEl = h('div', { class: 'hud-note' });
    this.helpEl = h(
      'div',
      { class: 'hud-help' },
      'Tahan A/D atau ←/→ untuk jalan (pakai energi) • W/S atau ↑/↓ atur sudut • Q/E atur power • tahan Spasi untuk isi power & lepas untuk menembak',
    );
    // Catatan & bantuan diletakkan di dalam panel bawah agar selalu menempel di atasnya
    // (posisi tidak bergantung pada tinggi panel yang bisa berubah saat chip tipe serangan membungkus).
    const bottom = h('div', { class: 'hud-bottom' }, this.noteEl, this.helpEl, mainRow, this.modesBox);

    this.root = h('div', { class: 'battle-hud' }, top, this.bannerEl, this.surrenderBtn, bottom);
    this.setPlayers(players);
    this.setEnergy([ENERGY_BASE, ENERGY_BASE], [ENERGY_BASE, ENERGY_BASE], [true, true]);
    this.setModes('normal', ENERGY_BASE, false);
  }

  private bindWalkButton(btn: HTMLButtonElement, dir: -1 | 1): void {
    let activePointer: number | null = null;
    const release = (e?: PointerEvent) => {
      if (activePointer === null) return;
      if (e && e.pointerId !== activePointer) return;
      activePointer = null;
      btn.classList.remove('held');
      this.handlers.onWalkStop();
    };
    btn.addEventListener('pointerdown', (e) => {
      if (!this.inputEnabled || btn.disabled) return;
      e.preventDefault();
      activePointer = e.pointerId;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // abaikan
      }
      btn.classList.add('held');
      this.handlers.onWalkStart(dir);
    });
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Lepas status tombol jalan yang sedang ditahan (mis. saat terhalang / giliran habis). */
  releaseWalkHold(): void {
    this.walkLeftBtn.classList.remove('held');
    this.walkRightBtn.classList.remove('held');
  }

  setPlayers(players: [HudPlayerInfo, HudPlayerInfo]): void {
    for (const i of [0, 1] as const) {
      const p = players[i];
      const nameEl = this.nameEls[i];
      nameEl.replaceChildren(
        h('span', { class: 'hud-pname-text' }, p.name),
        ...(p.guildTag ? [h('span', { class: 'hud-tag' }, `[${p.guildTag}]`)] : []),
        h('span', { class: 'hud-lv' }, `Lv.${p.level}`),
      );
      this.badgeEls[i].textContent = p.badge ?? '';
      this.badgeEls[i].style.display = p.badge ? '' : 'none';
    }
    this.playerEls[0].classList.toggle('is-you', this.youIndex === 0);
    this.playerEls[1].classList.toggle('is-you', this.youIndex === 1);
  }

  setHp(hp: [number, number], maxHp: [number, number]): void {
    for (const i of [0, 1] as const) {
      const ratio = Math.max(0, Math.min(1, hp[i] / Math.max(1, maxHp[i])));
      this.hpFillEls[i].style.width = `${ratio * 100}%`;
      this.hpFillEls[i].classList.toggle('low', ratio <= 0.3);
      this.hpFillEls[i].classList.toggle('mid', ratio > 0.3 && ratio <= 0.6);
      this.hpTextEls[i].textContent = `${fmt(Math.max(0, hp[i]))} / ${fmt(maxHp[i])}`;
    }
  }

  /** Perbarui bar energi kedua pemain + indikator energi di panel jalan. */
  setEnergy(energy: [number, number], maxEnergy: [number, number], alive: [boolean, boolean] = [true, true]): void {
    this.energy = [energy[0], energy[1]];
    this.maxEnergy = [Math.max(1, maxEnergy[0]), Math.max(1, maxEnergy[1])];
    this.alive = [alive[0], alive[1]];
    for (const i of [0, 1] as const) {
      const e = Math.max(0, Math.round(energy[i]));
      const max = this.maxEnergy[i];
      const ratio = Math.max(0, Math.min(1, e / max));
      this.enFillEls[i].style.width = `${ratio * 100}%`;
      this.enFillEls[i].classList.toggle('low', ratio <= 0.25);
      this.enTextEls[i].textContent = `⚡ ${e}`;
    }
    const you = this.youIndex;
    const eYou = Math.max(0, Math.round(energy[you]));
    const ratioYou = Math.max(0, Math.min(1, eYou / this.maxEnergy[you]));
    this.moveEnergyVal.textContent = `⚡ ${eYou} / ${this.maxEnergy[you]}`;
    this.moveEnergyFill.style.width = `${ratioYou * 100}%`;
    this.moveEnergyFill.classList.toggle('low', ratioYou <= 0.25);
    this.moveBox.classList.toggle('no-energy', eYou < WALK_STEP_ENERGY);
    this.root.dataset.energyYou = String(eYou);
    this.updateWalkButtons();
  }

  private updateWalkButtons(): void {
    const you = this.youIndex;
    const canWalk = this.inputEnabled && this.alive[you] && this.energy[you] >= WALK_STEP_ENERGY;
    this.walkLeftBtn.disabled = !canWalk;
    this.walkRightBtn.disabled = !canWalk;
    this.moveBox.classList.toggle('disabled', !this.inputEnabled);
    if (!canWalk) this.releaseWalkHold();
  }

  setActive(active: 0 | 1): void {
    this.playerEls[0].classList.toggle('active', active === 0);
    this.playerEls[1].classList.toggle('active', active === 1);
  }

  setWind(wind: number, windMax: number): void {
    const dir = wind > 0 ? 1 : wind < 0 ? -1 : 0;
    const strength = Math.abs(wind) / Math.max(1, windMax);
    this.windArrow.textContent = dir > 0 ? '➜' : dir < 0 ? '⬅' : '•';
    this.windArrow.style.color = dir === 0 ? '#6b7280' : dir > 0 ? '#2f9e44' : '#e8590c';
    this.windVal.textContent = String(Math.abs(wind));
    this.windBox.classList.toggle('wind-strong', Math.abs(wind) >= Math.max(1, windMax) * 0.7);
    this.windBox.setAttribute('title', `Angin ${dir > 0 ? 'ke kanan' : dir < 0 ? 'ke kiri' : 'tenang'} (${wind}) • kekuatan ${Math.round(strength * 100)}%`);
  }

  setAim(angle: number, power: number): void {
    this.angleEl.textContent = `${Math.round(angle)}°`;
    this.powerEl.textContent = String(Math.round(power));
    this.powerFill.style.width = `${Math.max(0, Math.min(100, power))}%`;
    this.powerFill.classList.toggle('high', power > 85);
  }

  setWeapons(weapons: HudWeaponInfo[], selected: WeaponId, upgrades: Partial<Record<WeaponId, number>>, enabled: boolean): void {
    this.weaponsBox.replaceChildren();
    for (let i = 0; i < weapons.length; i++) {
      const w = weapons[i]!;
      const def = WEAPONS[w.id];
      const refine = upgrades[w.id] ?? 0;
      const empty = w.ammo === 0;
      const isSel = w.id === selected;
      const btn = h(
        'button',
        {
          class: `weapon-card${isSel ? ' selected' : ''}${empty ? ' empty' : ''}`,
          type: 'button',
          disabled: empty || !enabled,
          title: `${def.name} — ${def.desc} (Damage ${weaponDamage(w.id, refine)}${refine ? ` • Refine +${refine}` : ''})`,
          onClick: () => this.handlers.onSelectWeapon(w.id),
        },
        h('span', { class: 'wc-key' }, String(i + 1)),
        h('span', { class: 'wc-emoji' }, def.emoji),
        h(
          'span',
          { class: 'wc-info' },
          h('span', { class: 'wc-name' }, def.name),
          h('span', { class: 'wc-meta' }, refine > 0 ? `Refine +${refine} • Dmg ${weaponDamage(w.id, refine)}` : `Dmg ${weaponDamage(w.id, refine)}`),
        ),
        h('span', { class: `wc-ammo${w.ammo === -1 ? ' inf' : ''}` }, w.ammo === -1 ? '∞' : `${w.ammo}×`),
      );
      this.weaponsBox.appendChild(btn);
    }
    this.selectedWeapon = selected;
  }

  /**
   * Perbarui daftar tipe serangan. Tipe yang biayanya melebihi energi saat ini
   * otomatis nonaktif — banyaknya tipe yang bisa dipakai tergantung energi semut.
   */
  setModes(selected: AttackModeId, energy: number, enabled: boolean): void {
    this.selectedMode = selected;
    this.root.dataset.mode = selected;
    this.modesBox.classList.toggle('disabled', !enabled);
    this.modesBox.classList.toggle('low-energy', this.modeBtns.get(selected)?.def.cost !== undefined && (this.modeBtns.get(selected)?.def.cost ?? 0) > energy);
    for (const [id, entry] of this.modeBtns) {
      const affordable = entry.def.cost <= energy;
      entry.btn.classList.toggle('selected', id === selected);
      entry.btn.classList.toggle('unaffordable', !affordable);
      entry.btn.disabled = !enabled || !affordable;
      entry.btn.setAttribute('aria-pressed', id === selected ? 'true' : 'false');
    }
  }

  /** Atur status turn: mengaktifkan/menonaktifkan kontrol & teks giliran. */
  setInputEnabled(enabled: boolean, turnText?: string): void {
    const wasEnabled = this.inputEnabled;
    this.inputEnabled = enabled;
    this.root.classList.toggle('input-enabled', enabled);
    this.fireBtn.disabled = !enabled;
    this.aimBox.classList.toggle('disabled', !enabled);
    this.weaponsBox.classList.toggle('disabled', !enabled);
    this.modesBox.classList.toggle('disabled', !enabled);
    const youEnergy = this.energy[this.youIndex];
    const prevSelected = this.selectedMode;
    this.setModes(prevSelected, youEnergy, enabled);
    this.updateWalkButtons();
    if (wasEnabled && !enabled) {
      this.releaseWalkHold();
      this.handlers.onWalkStop();
    }
    if (turnText !== undefined) this.turnText.textContent = turnText;
  }

  get isInputEnabled(): boolean {
    return this.inputEnabled;
  }

  setTurnText(text: string): void {
    this.turnText.textContent = text;
  }

  setTimer(remainingMs: number, totalMs: number): void {
    const sec = Math.max(0, Math.ceil(remainingMs / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    this.timerText.textContent = `${m}:${String(s).padStart(2, '0')}`;
    const ratio = Math.max(0, Math.min(1, remainingMs / Math.max(1, totalMs)));
    this.timerBar.style.width = `${ratio * 100}%`;
    this.timerBar.classList.toggle('low', remainingMs < 6000);
  }

  setNote(text: string | null, kind: 'info' | 'warn' = 'info'): void {
    this.noteEl.textContent = text ?? '';
    this.noteEl.classList.toggle('show', !!text);
    this.noteEl.classList.toggle('warn', kind === 'warn');
  }

  showBanner(text: string, kind: 'turn' | 'warn' | 'ko' | 'info' = 'turn', ms = 1500): void {
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.bannerEl.textContent = text;
    this.bannerEl.className = `hud-banner show banner-${kind}`;
    // retrigger animasi
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('pop');
    this.bannerTimer = window.setTimeout(() => {
      this.bannerEl.classList.remove('show');
    }, ms);
  }

  /** Menampilkan/menyembunyikan tombol menyerah (mis. sembunyikan saat selesai). */
  showSurrender(v: boolean): void {
    this.surrenderBtn.style.display = v ? '' : 'none';
  }

  destroy(): void {
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.root.remove();
  }
}
