import { Container } from 'pixi.js';
import type { CosmeticConfig } from '../../shared/types.ts';
import { generateTerrain, groundYAt } from '../../shared/terrain.ts';
import { ArenaView } from './arenaView.ts';
import { AntArt } from './antArt.ts';
import { FxManager } from './fx.ts';

/** Latar menu utama: taman mikro + semut maskot besar di sisi kanan. */
export class MenuScene {
  readonly root = new Container();
  private readonly arena: ArenaView;
  private readonly hero: AntArt;
  private readonly fx = new FxManager();
  private readonly heroX = 915;
  private t = 0;
  private nextHop = 3;

  constructor(cosmetic: CosmeticConfig, seed = 20260422) {
    const grid = generateTerrain(seed);
    this.arena = new ArenaView(seed, grid);
    this.hero = new AntArt(cosmetic, { scale: 2.15, facing: -1 });
    const gy = groundYAt(grid, this.heroX);
    this.hero.setPosition(this.heroX, gy);
    this.root.addChild(this.arena.root, this.hero.root, this.fx.container);
  }

  setCosmetic(cosmetic: CosmeticConfig): void {
    this.hero.setCosmetic(cosmetic);
  }

  /** Efek kecil saat maskot diklik (mis. selebrasi). */
  cheer(x: number, y: number, color = '#ffd23f'): void {
    this.fx.sparkle(x, y, color, 14);
  }

  getHeroPosition(): { x: number; y: number } {
    return { x: this.hero.root.position.x, y: this.hero.root.position.y };
  }

  update(dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    this.t += dt;
    this.arena.update(dtMs);
    this.hero.update(dtMs);
    this.fx.update(dtMs);
    this.nextHop -= dt;
    if (this.nextHop <= 0) {
      this.nextHop = 6 + Math.random() * 6;
      this.hero.setExpression('happy');
      window.setTimeout(() => {
        if (this.hero.expression === 'happy') this.hero.setExpression('idle');
      }, 900);
    }
  }

  destroy(): void {
    this.fx.clearAll();
    this.root.destroy({ children: true });
  }
}
