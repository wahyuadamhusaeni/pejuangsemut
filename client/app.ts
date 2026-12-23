import { Application } from 'pixi.js';
import type { Difficulty, MatchEndInfo, MatchPlayer, PlayerProfile } from '../shared/types.ts';
import { BASE_HP, MAX_LOADOUT, WEAPONS, WIND_DEFAULT_MAX, WORLD_H, WORLD_W } from '../shared/weapons.ts';
import { PVE_REWARDS, grantReward } from '../shared/progress.ts';
import {
  EXPEDITION_FIRST_EXP_BONUS,
  EXPEDITION_REPEAT_COINS,
  EXPEDITION_REPEAT_EXP,
  EXPEDITION_STAGES,
  type ExpeditionStage,
} from '../shared/expedition.ts';
import { HATS } from '../shared/cosmetics.ts';
import { getOnlineMeta, getProfile, setOnlineMeta, updateProfile } from './profile.ts';
import { audio } from './game/audio.ts';
import { MenuScene } from './game/menuScene.ts';
import { LocalBattle, buildPracticeBot, practiceSeed, type LocalBattleResult } from './game/battleLocal.ts';
import { OnlineBattle, type MatchStartMsg } from './game/battleOnline.ts';
import { GameSocket } from './net/socket.ts';
import { closeAllModals, confirmDialog } from './ui/modal.ts';
import { hideResultOverlay, showResultOverlay, updateResultOverlay, formatDelta, type ResultButton, type ResultData, type ResultRewardChip } from './ui/result.ts';
import { toast } from './ui/toast.ts';
import { fmt, h } from './ui/dom.ts';
import { buildMenu } from './ui/menu.ts';
import { buildShopPanel } from './ui/shop.ts';
import { buildCustomizePanel } from './ui/customize.ts';
import { buildExpeditionPanel } from './ui/expedition.ts';
import { buildPvpPanel } from './ui/pvp.ts';
import { buildGuildPanel } from './ui/guild.ts';
import { buildLeaderboardPanel } from './ui/leaderboard.ts';
import { buildProfilePanel } from './ui/profileScreen.ts';

export type ShopTab = 'weapons' | 'cosmetics';

type LocalFinishCtx =
  | { kind: 'pve'; difficulty: Difficulty; result: LocalBattleResult }
  | { kind: 'expedition'; stage: ExpeditionStage; result: LocalBattleResult };

interface OnlineSession {
  start: MatchStartMsg;
  info: MatchEndInfo | null;
}

interface OnlineOverlayState {
  info: MatchEndInfo;
  you: 0 | 1;
  oppName: string;
  canRematch: boolean;
  baseRewards: ResultRewardChip[];
  stats: { label: string; value: string }[];
  levelUp: number | null;
}

const HERO_X = 915;

function matchPlayerFromProfile(profile: PlayerProfile): MatchPlayer {
  const meta = getOnlineMeta();
  return {
    id: profile.id,
    name: profile.name,
    guildTag: meta.guildTag ?? undefined,
    level: profile.level,
    loadout: profile.loadout.length ? [...profile.loadout] : ['meriam'],
    upgrades: { ...profile.upgrades },
    cosmetic: { ...profile.cosmetic },
    scale: 1,
  };
}

export class App {
  private readonly pixi = new Application();
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly menuLayer: HTMLElement;
  private readonly panelLayer: HTMLElement;
  private readonly hudLayer: HTMLElement;

  private menuScene: MenuScene | null = null;
  private panelCleanups: (() => void)[] = [];
  private localBattle: LocalBattle | null = null;
  private onlineBattle: OnlineBattle | null = null;
  private pvpSocket: GameSocket | null = null;
  private currentOnline: OnlineSession | null = null;
  private onlineOverlay: OnlineOverlayState | null = null;
  private rematchState: 'idle' | 'pending' | 'declined' = 'idle';
  private rematchDeclinedReason = '';

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    const uiRoot = document.getElementById('ui-root');
    if (!canvas || !uiRoot) throw new Error('Elemen #game-canvas atau #ui-root tidak ditemukan.');
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.menuLayer = h('div', { class: 'layer menu-layer' });
    this.panelLayer = h('div', { class: 'layer panel-layer hidden' });
    this.hudLayer = h('div', { class: 'layer battle-layer' });
    uiRoot.append(this.menuLayer, this.panelLayer, this.hudLayer);
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
  }

  // ===== Boot =====
  async boot(): Promise<void> {
    await this.pixi.init({
      canvas: this.canvas,
      width: Math.max(320, window.innerWidth),
      height: Math.max(240, window.innerHeight),
      background: 0x8fdcff,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      powerPreference: 'high-performance',
    });
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
    this.pixi.ticker.add((ticker) => this.tick(ticker.deltaMS));

    audio.enabled = getProfile().settings.sound;
    audio.startMusic();
    const unlock = () => {
      audio.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    this.showMenu();
  }

  private onResize(): void {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.pixi.renderer.resize(w, h);
    this.layoutMenuScene();
  }

  private tick(dtMs: number): void {
    if (this.localBattle) {
      this.localBattle.update(dtMs);
      return;
    }
    if (this.onlineBattle) {
      this.onlineBattle.update(dtMs);
      return;
    }
    if (this.menuScene && this.menuScene.root.visible && this.menuScene.root.parent) {
      this.menuScene.update(dtMs);
    }
  }

  // ===== Menu & latar =====
  private ensureMenuScene(): void {
    if (!this.menuScene) {
      this.menuScene = new MenuScene({ ...getProfile().cosmetic });
      this.pixi.stage.addChild(this.menuScene.root);
    } else {
      this.menuScene.setCosmetic({ ...getProfile().cosmetic });
    }
    this.menuScene.root.visible = true;
    this.layoutMenuScene();
  }

  private layoutMenuScene(): void {
    const scene = this.menuScene;
    if (!scene) return;
    const sw = this.pixi.screen.width;
    const sh = this.pixi.screen.height;
    const scale = Math.max(sw / WORLD_W, sh / WORLD_H);
    let ox = sw * 0.72 - HERO_X * scale;
    const minOx = sw - WORLD_W * scale;
    if (ox > 0) ox = 0;
    if (ox < minOx) ox = minOx;
    const oy = (sh - WORLD_H * scale) / 2;
    scene.root.scale.set(scale);
    scene.root.position.set(ox, oy);
  }

  private refreshMenuDom(): void {
    if (this.menuScene) {
      this.menuScene.setCosmetic({ ...getProfile().cosmetic });
      this.menuScene.root.visible = true;
    }
    this.layoutMenuScene();
    this.hudLayer.replaceChildren();
    this.panelLayer.classList.add('hidden');
    this.menuLayer.replaceChildren(buildMenu(this));
    this.menuLayer.classList.remove('hidden');
  }

  /** Kembali ke menu utama (menutup panel, battle, overlay, dan modal). */
  showMenu(): void {
    hideResultOverlay();
    closeAllModals();
    this.onlineOverlay = null;
    this.rematchState = 'idle';
    this.disposeBattle();
    this.clearPanel();
    this.ensureMenuScene();
    this.refreshMenuDom();
  }

  private onCanvasPointerDown(e: PointerEvent): void {
    const scene = this.menuScene;
    if (!scene || this.localBattle || this.onlineBattle || this.menuLayer.classList.contains('hidden')) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (this.pixi.screen.width / Math.max(1, rect.width));
    const py = (e.clientY - rect.top) * (this.pixi.screen.height / Math.max(1, rect.height));
    const s = scene.root.scale.x || 1;
    const wx = (px - scene.root.position.x) / s;
    const wy = (py - scene.root.position.y) / s;
    const hero = scene.getHeroPosition();
    if (Math.hypot(wx - hero.x, wy - (hero.y - 110)) < 200) {
      audio.unlock();
      audio.pop();
      const colors = ['#ffd23f', '#ff8fa3', '#8fdcff', '#c39bb0', '#c39bff', '#8be072'];
      scene.cheer(hero.x + (Math.random() - 0.5) * 120, hero.y - 150 - Math.random() * 60, colors[Math.floor(Math.random() * colors.length)]!);
      scene.cheer(hero.x + (Math.random() - 0.5) * 150, hero.y - 110 - Math.random() * 50, colors[Math.floor(Math.random() * colors.length)]!);
    }
  }

  // ===== Panel =====
  addPanelCleanup(fn: () => void): void {
    this.panelCleanups.push(fn);
  }

  private mountPanel(root: HTMLElement): void {
    this.menuLayer.classList.add('hidden');
    this.panelLayer.replaceChildren(root);
    this.panelLayer.scrollTop = 0;
    this.panelLayer.classList.remove('hidden');
  }

  private clearPanel(): void {
    const cbs = this.panelCleanups.splice(0);
    for (const fn of cbs) {
      try {
        fn();
      } catch (err) {
        console.error('[panel] cleanup error', err);
      }
    }
    this.panelLayer.replaceChildren();
    this.panelLayer.classList.add('hidden');
  }

  /** Tutup panel yang terbuka dan kembali ke menu (dipanggil tombol Kembali di panel). */
  closePanel(): void {
    this.clearPanel();
    if (!this.localBattle && !this.onlineBattle) {
      this.refreshMenuDom();
    }
  }

  private canOpenPanel(): boolean {
    return !this.localBattle && !this.onlineBattle;
  }

  openShop(tab: ShopTab = 'weapons'): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildShopPanel(this, tab));
  }

  openCustomize(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildCustomizePanel(this));
  }

  openExpedition(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildExpeditionPanel(this));
  }

  openPvp(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildPvpPanel(this));
  }

  openGuild(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildGuildPanel(this));
  }

  openLeaderboard(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildLeaderboardPanel(this));
  }

  openProfile(): void {
    if (!this.canOpenPanel()) return;
    this.clearPanel();
    this.mountPanel(buildProfilePanel(this));
  }

  toggleSound(): boolean {
    let on = true;
    updateProfile((p) => {
      p.settings.sound = !p.settings.sound;
      on = p.settings.sound;
    });
    audio.setEnabled(on);
    if (on) {
      audio.unlock();
      audio.startMusic();
      audio.click();
    } else {
      audio.stopMusic();
    }
    return on;
  }

  // ===== PvP socket =====
  getPvpSocket(): GameSocket {
    if (!this.pvpSocket) this.pvpSocket = new GameSocket();
    return this.pvpSocket;
  }

  // ===== Battle lokal (PvE / Ekspedisi) =====
  private prepareBattleView(): void {
    this.menuLayer.classList.add('hidden');
    this.panelLayer.classList.add('hidden');
    if (this.menuScene) this.menuScene.root.visible = false;
    this.hudLayer.replaceChildren();
  }

  private disposeBattle(): void {
    if (this.onlineBattle) {
      const ob = this.onlineBattle;
      this.onlineBattle = null;
      ob.destroy();
    }
    if (this.localBattle) {
      const lb = this.localBattle;
      this.localBattle = null;
      lb.destroy();
    }
    this.currentOnline = null;
    this.hudLayer.replaceChildren();
  }

  private surrenderConfirm(): Promise<boolean> {
    return confirmDialog({
      title: 'Menyerah?',
      emoji: '🏳️',
      message: 'Kamu akan dianggap kalah. Kamu tetap mendapat hadiah penghibur kecil.',
      confirmText: 'Ya, menyerah',
      cancelText: 'Lanjut Bertempur',
      danger: true,
    });
  }

  startPveBattle(difficulty: Difficulty): void {
    hideResultOverlay();
    closeAllModals();
    this.clearPanel();
    this.disposeBattle();
    this.prepareBattleView();
    const profile = getProfile();
    const botDef = buildPracticeBot(difficulty);
    this.localBattle = new LocalBattle({
      app: this.pixi,
      hudLayer: this.hudLayer,
      kind: 'pve',
      difficulty,
      seed: practiceSeed(),
      windMax: WIND_DEFAULT_MAX,
      player: matchPlayerFromProfile(profile),
      bot: botDef.bot,
      hp: [BASE_HP, BASE_HP],
      botDamageMul: 1,
      botBadge: 'BOT',
      confirmSurrender: () => this.surrenderConfirm(),
      onFinish: (result) => this.handleLocalFinish({ kind: 'pve', difficulty, result }),
    });
    audio.select();
  }

  startExpeditionBattle(stage: ExpeditionStage): void {
    hideResultOverlay();
    closeAllModals();
    this.clearPanel();
    this.disposeBattle();
    this.prepareBattleView();
    const profile = getProfile();
    const boss: MatchPlayer = {
      id: `boss-${stage.id}`,
      name: stage.bossName,
      level: 10 + stage.no * 2,
      loadout: [...stage.bossLoadout],
      upgrades: {},
      cosmetic: { ...stage.bossCosmetic },
      scale: stage.bossScale,
    };
    this.localBattle = new LocalBattle({
      app: this.pixi,
      hudLayer: this.hudLayer,
      kind: 'expedition',
      difficulty: stage.difficulty,
      stage,
      seed: stage.seed,
      windMax: stage.windMax,
      player: matchPlayerFromProfile(profile),
      bot: boss,
      hp: [BASE_HP, stage.hp],
      botDamageMul: stage.bossDamageMul,
      botBadge: 'BOSS',
      confirmSurrender: () => this.surrenderConfirm(),
      onFinish: (result) => this.handleLocalFinish({ kind: 'expedition', stage, result }),
    });
    audio.select();
  }

  private handleLocalFinish(ctx: LocalFinishCtx): void {
    const { result } = ctx;
    const profile = getProfile();
    const youWon = result.winner === 0;
    const isDraw = result.winner === 'draw';
    const lb = this.localBattle;
    const myHp = lb ? lb.playerHp : 0;
    const foeHp = lb ? lb.enemyHp : 0;

    let coins = 0;
    let exp = 0;
    let title = '';
    let subtitle = '';
    let emoji = '🏆';
    let nextStage: ExpeditionStage | null = null;
    let firstClear = false;

    if (ctx.kind === 'pve') {
      const table = PVE_REWARDS[ctx.difficulty];
      const reward = youWon ? table.win : table.lose;
      coins = reward.coins;
      exp = reward.exp;
      if (youWon) {
        title = 'Kemenangan!';
        emoji = '🏆';
        subtitle = 'Semut lawan berhasil K.O.! Pertahankan formasi juaramu.';
      } else if (isDraw) {
        title = 'Seri!';
        emoji = '🤝';
        subtitle = 'Kedua semut tumbang bersamaan. Duel yang epik!';
      } else if (result.reason === 'surrender') {
        title = 'Menyerah';
        emoji = '🏳️';
        subtitle = 'Tidak apa-apa, istirahat dulu lalu coba lagi!';
      } else {
        title = 'Kalah!';
        emoji = '💪';
        subtitle = 'Jangan menyerah! Coba lagi atau beli senjata lebih kuat di Warung.';
      }
    } else {
      const stage = ctx.stage;
      firstClear = youWon && !profile.stats.expeditionsCleared.includes(stage.id);
      if (youWon && firstClear) {
        coins = stage.rewardCoins;
        exp = stage.rewardExp + EXPEDITION_FIRST_EXP_BONUS;
        title = `Tahap ${stage.no} Ditaklukkan!`;
        emoji = stage.emoji;
        subtitle = `${stage.bossName} berhasil dikalahkan di ${stage.name}!`;
      } else if (youWon) {
        coins = EXPEDITION_REPEAT_COINS;
        exp = EXPEDITION_REPEAT_EXP;
        title = `Tahap ${stage.no} Ditaklukkan Lagi!`;
        emoji = '🔁';
        subtitle = `${stage.bossName} kalah lagi. Bonus ulangan diberikan.`;
      } else if (isDraw) {
        coins = 15;
        exp = 15;
        title = 'Seri!';
        emoji = '🤝';
        subtitle = 'Kamu dan bos tumbang bersamaan. Coba sekali lagi!';
      } else {
        coins = 20;
        exp = 20;
        title = 'Kalah dari Bos';
        emoji = '😤';
        subtitle = `${stage.bossName} masih terlalu tangguh. Perkuat senjata & refine, lalu tantang lagi!`;
      }
      const idx = EXPEDITION_STAGES.findIndex((s) => s.id === stage.id);
      if (youWon && idx >= 0 && idx + 1 < EXPEDITION_STAGES.length) {
        nextStage = EXPEDITION_STAGES[idx + 1]!;
      }
    }

    // Terapkan hadiah ke profil lokal.
    let levelInfo = { leveledUp: false, levelsGained: 0, newLevel: profile.level };
    let unlockedHatName: string | null = null;
    let unlockedWeaponName: string | null = null;
    let unlockedWeaponEmoji = '⚡';
    updateProfile((p) => {
      levelInfo = grantReward(p, { coins, exp });
      p.stats.shots += result.shots;
      p.stats.hits += result.hits;
      if (youWon) p.stats.wins += 1;
      else if (isDraw) p.stats.draws += 1;
      else p.stats.losses += 1;

      if (ctx.kind === 'expedition' && youWon) {
        const stage = ctx.stage;
        if (!p.stats.expeditionsCleared.includes(stage.id)) {
          p.stats.expeditionsCleared.push(stage.id);
          if (stage.rewardHat && !p.ownedCosmetics.hats.includes(stage.rewardHat)) {
            p.ownedCosmetics.hats.push(stage.rewardHat);
            unlockedHatName = HATS.find((x) => x.id === stage.rewardHat)?.name ?? stage.rewardHat;
          }
          if (stage.rewardWeapon && !p.ownedWeapons.includes(stage.rewardWeapon)) {
            p.ownedWeapons.push(stage.rewardWeapon);
            unlockedWeaponName = WEAPONS[stage.rewardWeapon].name;
            unlockedWeaponEmoji = WEAPONS[stage.rewardWeapon].emoji;
            if (p.loadout.length < MAX_LOADOUT) p.loadout.push(stage.rewardWeapon);
          }
        }
      }
    });

    if (unlockedHatName) toast(`Topi baru terpasang di koleksimu: ${unlockedHatName}! 🎩`, 'success', 3400);
    if (unlockedWeaponName) toast(`Senjata legendaris baru: ${unlockedWeaponName}! ⚡`, 'success', 3800);
    if (levelInfo.leveledUp) {
      window.setTimeout(() => audio.levelUp(), 520);
      toast(`🎉 Naik ke Level ${levelInfo.newLevel}!`, 'success', 3000);
    }

    const rewards: ResultRewardChip[] = [
      { icon: '🪙', text: `+${fmt(coins)} koin`, kind: 'coin' },
      { icon: '⭐', text: `+${fmt(exp)} EXP`, kind: 'exp' },
    ];
    if (levelInfo.leveledUp) rewards.push({ icon: '⬆️', text: `Naik ke Lv.${levelInfo.newLevel}!`, kind: 'rank' });
    if (unlockedHatName) rewards.push({ icon: '🎩', text: `Topi ${unlockedHatName} (baru!)`, kind: 'rank' });
    if (unlockedWeaponName) rewards.push({ icon: unlockedWeaponEmoji, text: `${unlockedWeaponName} (baru!)`, kind: 'rank' });

    const acc = result.shots > 0 ? `${Math.round((result.hits / result.shots) * 100)}%` : '—';
    const stats = [
      { label: 'Tembakan', value: String(result.shots) },
      { label: 'Akurasi', value: acc },
      { label: 'Nyawa tersisa', value: `${Math.max(0, Math.round(myHp))}` },
      { label: 'Nyawa lawan', value: `${Math.max(0, Math.round(foeHp))}` },
    ];

    const buttons: ResultButton[] = [];
    const toShop = () => {
      hideResultOverlay();
      this.disposeBattle();
      this.showMenu();
      this.openShop('weapons');
    };

    if (ctx.kind === 'pve') {
      buttons.push({
        label: '🔁 Main Lagi',
        kind: 'primary',
        onClick: () => {
          hideResultOverlay();
          this.startPveBattle(ctx.difficulty);
        },
      });
      buttons.push({ label: '🛒 Warung Semut', kind: 'secondary', onClick: toShop });
      buttons.push({
        label: '🏠 Menu Utama',
        kind: 'ghost',
        onClick: () => {
          hideResultOverlay();
          this.disposeBattle();
          this.showMenu();
        },
      });
    } else {
      const stage = ctx.stage;
      if (nextStage) {
        const next = nextStage;
        buttons.push({
          label: `➡️ Tahap ${next.no}: ${next.name}`,
          kind: 'primary',
          onClick: () => {
            hideResultOverlay();
            this.startExpeditionBattle(next);
          },
        });
      } else if (!youWon) {
        buttons.push({
          label: '🔁 Coba Lagi',
          kind: 'primary',
          onClick: () => {
            hideResultOverlay();
            this.startExpeditionBattle(stage);
          },
        });
      } else {
        buttons.push({
          label: '🗺️ Daftar Ekspedisi',
          kind: 'primary',
          onClick: () => {
            hideResultOverlay();
            this.disposeBattle();
            this.showMenu();
            this.openExpedition();
          },
        });
      }
      buttons.push({ label: '🛒 Warung Semut', kind: 'secondary', onClick: toShop });
      if (nextStage || !youWon) {
        buttons.push({
          label: '🗺️ Ekspedisi',
          kind: 'ghost',
          onClick: () => {
            hideResultOverlay();
            this.disposeBattle();
            this.showMenu();
            this.openExpedition();
          },
        });
      }
    }

    const outcome: ResultData['outcome'] = youWon ? 'win' : isDraw ? 'draw' : 'lose';
    let note: string | undefined;
    if (ctx.kind === 'expedition' && !youWon) {
      note = '💡 Tips: refine senjata di Warung Semut (+4% damage per level) atau bawa Mortir Gempur untuk ledakan besar.';
    } else if (ctx.kind === 'expedition' && firstClear && ctx.stage.id === 'exp5') {
      note = '👑 Kamu menaklukkan seluruh ekspedisi! Kutuk Halilintar kini ada di loadout-mu.';
    }

    showResultOverlay({ outcome, emoji, title, subtitle, rewards, stats, buttons, note });
  }

  // ===== Battle online (PvP) =====
  startOnlineMatch(start: MatchStartMsg): void {
    hideResultOverlay();
    closeAllModals();
    this.clearPanel();
    this.disposeBattle();
    this.onlineOverlay = null;
    this.rematchState = 'idle';
    this.rematchDeclinedReason = '';
    this.prepareBattleView();
    const socket = this.pvpSocket;
    if (!socket) return;
    this.currentOnline = { start, info: null };
    this.onlineBattle = new OnlineBattle({
      app: this.pixi,
      hudLayer: this.hudLayer,
      socket,
      start,
      callbacks: {
        onEnd: (info) => this.handleOnlineEnd(info),
        onSurrenderRequest: () => void this.confirmOnlineSurrender(),
        onRematchPending: () => this.handleRematchPending(),
        onRematchDeclined: (reason) => this.handleRematchDeclined(reason),
        onRematchStart: (msg) => this.startOnlineMatch(msg),
        onConnectionLost: (reason) => this.handleOnlineFatal(reason),
      },
    });
    audio.select();
    toast(start.rematch ? '🔄 Rematch dimulai! Giliran pertama bergantian.' : '⚔️ Pertandingan dimulai! Semoga beruntung!', 'info', 2200);
  }

  private async confirmOnlineSurrender(): Promise<void> {
    const ob = this.onlineBattle;
    if (!ob || ob.isEnded) return;
    const ok = await confirmDialog({
      title: 'Menyerah?',
      emoji: '🏳️',
      message: 'Kamu akan dianggap kalah, rating PvP berkurang, dan lawan langsung dinyatakan menang.',
      confirmText: 'Ya, menyerah',
      cancelText: 'Lanjut Bertempur',
      danger: true,
    });
    if (!ok) return;
    const cur = this.onlineBattle;
    if (!cur || cur.isEnded) return;
    cur.surrender();
  }

  private handleOnlineEnd(info: MatchEndInfo): void {
    const cur = this.currentOnline;
    const ob = this.onlineBattle;
    if (!cur || !ob || cur.info) return;
    cur.info = info;

    const you = cur.start.you;
    const opp = (1 - you) as 0 | 1;
    const won = info.winner === you;
    const draw = info.winner === 'draw';
    const myReward = info.rewards[you];
    const oppName = cur.start.players[opp].name;
    const myShots = ob.shotsFired;
    const myHits = ob.hitsLanded;

    let levelInfo = { leveledUp: false, levelsGained: 0, newLevel: getProfile().level };
    updateProfile((p) => {
      levelInfo = grantReward(p, { coins: myReward.coins, exp: myReward.exp });
      p.stats.shots += myShots;
      p.stats.hits += myHits;
      if (draw) {
        p.stats.draws += 1;
      } else if (won) {
        p.stats.wins += 1;
        p.stats.pvpWins += 1;
      } else {
        p.stats.losses += 1;
        p.stats.pvpLosses += 1;
      }
    });
    const myRating = info.ratings[you];
    setOnlineMeta({ rating: myRating });

    const baseRewards: ResultRewardChip[] = [
      { icon: '🪙', text: `+${fmt(myReward.coins)} koin`, kind: 'coin' },
      { icon: '⭐', text: `+${fmt(myReward.exp)} EXP`, kind: 'exp' },
      { icon: '🏅', text: `${formatDelta(myReward.ratingDelta)} rating → ${fmt(myRating)}`, kind: 'rating' },
    ];
    if (levelInfo.leveledUp) {
      baseRewards.push({ icon: '⬆️', text: `Naik ke Lv.${levelInfo.newLevel}!`, kind: 'rank' });
      window.setTimeout(() => audio.levelUp(), 520);
    }

    const stats = [
      { label: 'Tembakan', value: String(myShots) },
      { label: 'Akurasi', value: myShots > 0 ? `${Math.round((myHits / myShots) * 100)}%` : '—' },
      { label: 'Ratingmu', value: `${fmt(myRating)} (${formatDelta(myReward.ratingDelta)})` },
      { label: `Rating ${oppName}`, value: fmt(info.ratings[opp]) },
    ];
    const gp = info.guildPoints?.[you];
    if (gp !== undefined && (gp > 0 || getOnlineMeta().guildId)) {
      stats.push({ label: 'Poin serikat', value: fmt(gp) });
    }

    const surrendered = info.reason === 'forfeit' && !won && !draw;
    const canRematch = !surrendered && this.pvpSocket?.status === 'open';
    this.onlineOverlay = {
      info,
      you,
      oppName,
      canRematch,
      baseRewards,
      stats,
      levelUp: levelInfo.leveledUp ? levelInfo.newLevel : null,
    };
    this.rematchState = 'idle';
    this.rematchDeclinedReason = '';
    const data = this.buildOnlineOverlayData();
    if (data) showResultOverlay(data);
  }

  private buildOnlineOverlayData(): ResultData | null {
    const ov = this.onlineOverlay;
    if (!ov) return null;
    const { info, you, oppName } = ov;
    const won = info.winner === you;
    const draw = info.winner === 'draw';
    const outcome: ResultData['outcome'] = draw ? 'draw' : won ? 'win' : 'lose';
    const title = draw ? 'Seri!' : won ? 'Kemenangan PvP!' : 'Kalah PvP';
    const emoji = draw ? '🤝' : won ? '🏆' : '💪';
    let subtitle: string;
    if (draw) subtitle = `Pertandingan melawan ${oppName} berakhir imbang.`;
    else if (won) {
      subtitle = info.reason === 'forfeit' ? `${oppName} menyerah atau terputus. Kamu dinyatakan menang!` : `${oppName} K.O.! Kamu menang!`;
    } else {
      subtitle = info.reason === 'forfeit' ? 'Kamu menyerah dari pertandingan. Rating PvP tetap disesuaikan.' : `${oppName} masih lebih jago kali ini. Bangkit dan coba lagi!`;
    }

    let note: string | undefined;
    let buttons: ResultButton[];
    if (this.rematchState === 'pending') {
      note = '⏳ Menunggu lawan menyetujui rematch...';
      buttons = [
        { label: '⏳ Menunggu lawan...', kind: 'primary', disabled: true, onClick: () => undefined },
        { label: '🏠 Menu Utama', kind: 'secondary', onClick: () => this.leaveOnlineToMenu() },
      ];
    } else if (this.rematchState === 'declined') {
      note = this.rematchDeclinedReason || 'Rematch tidak tersedia.';
      buttons = [
        {
          label: '🌐 Cari Lawan Baru',
          kind: 'primary',
          onClick: () => {
            this.leaveOnlineToMenu();
            this.openPvp();
          },
        },
        { label: '🏠 Menu Utama', kind: 'secondary', onClick: () => this.leaveOnlineToMenu() },
      ];
    } else if (ov.canRematch) {
      if (ov.levelUp !== null) note = `🎉 Naik ke Level ${ov.levelUp}!`;
      buttons = [
        { label: '🔄 Rematch', kind: 'primary', onClick: () => this.requestRematch() },
        { label: '🏠 Menu Utama', kind: 'secondary', onClick: () => this.leaveOnlineToMenu() },
      ];
    } else {
      if (ov.levelUp !== null) note = `🎉 Naik ke Level ${ov.levelUp}!`;
      buttons = [
        {
          label: '🌐 Cari Lawan Baru',
          kind: 'primary',
          onClick: () => {
            this.leaveOnlineToMenu();
            this.openPvp();
          },
        },
        { label: '🏠 Menu Utama', kind: 'secondary', onClick: () => this.leaveOnlineToMenu() },
      ];
    }

    return {
      outcome,
      emoji,
      title,
      subtitle,
      rewards: ov.baseRewards,
      stats: ov.stats,
      buttons,
      note,
    };
  }

  private refreshOnlineOverlay(): void {
    const data = this.buildOnlineOverlayData();
    if (!data) return;
    updateResultOverlay({ note: data.note ?? '', buttons: data.buttons });
  }

  private requestRematch(): void {
    const ov = this.onlineOverlay;
    if (!ov || !ov.canRematch) return;
    const sock = this.pvpSocket;
    if (!sock || sock.status !== 'open' || !sock.send({ type: 'rematch' })) {
      this.rematchState = 'declined';
      this.rematchDeclinedReason = 'Koneksi ke server terputus. Rematch tidak tersedia.';
      this.refreshOnlineOverlay();
      return;
    }
    this.rematchState = 'pending';
    this.refreshOnlineOverlay();
  }

  private handleRematchPending(): void {
    if (!this.onlineOverlay) return;
    if (this.rematchState !== 'pending') {
      this.rematchState = 'pending';
      this.refreshOnlineOverlay();
    }
  }

  private handleRematchDeclined(reason: string): void {
    if (!this.onlineOverlay) return;
    this.rematchState = 'declined';
    this.rematchDeclinedReason = reason || 'Lawan menolak rematch.';
    this.refreshOnlineOverlay();
  }

  private leaveOnlineToMenu(): void {
    hideResultOverlay();
    this.onlineOverlay = null;
    this.rematchState = 'idle';
    const sock = this.pvpSocket;
    if (sock && sock.status === 'open') sock.send({ type: 'leaveRoom' });
    this.disposeBattle();
    this.showMenu();
  }

  private handleOnlineFatal(reason: string): void {
    hideResultOverlay();
    this.onlineOverlay = null;
    this.disposeBattle();
    toast(reason || 'Koneksi ke pertandingan terputus.', 'warn', 3400);
    this.showMenu();
  }
}
