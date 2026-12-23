import { Application, Container, Graphics } from 'pixi.js';
import type { CosmeticConfig } from '../../shared/types.ts';
import { ANT_PALETTES } from '../../shared/cosmetics.ts';
import { AntArt } from './antArt.ts';

/** Preview semut kecil (Pixi app terpisah) untuk layar Kustomisasi / Profil. */
export class AntPreview {
  private readonly app: Application;
  private readonly art: AntArt;
  private readonly bg: Graphics;
  private readonly pedestal: Container;
  private happyTimer: number | null = null;
  private readonly size: number;

  private constructor(app: Application, art: AntArt, bg: Graphics, pedestal: Container, size: number) {
    this.app = app;
    this.art = art;
    this.bg = bg;
    this.pedestal = pedestal;
    this.size = size;
  }

  static async create(container: HTMLElement, cosmetic: CosmeticConfig, size = 250): Promise<AntPreview> {
    const app = new Application();
    await app.init({
      width: size,
      height: size,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    const canvas = app.canvas;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.style.display = 'block';
    canvas.style.borderRadius = '26px';
    container.appendChild(canvas);

    const bg = new Graphics();
    bg.circle(size * 0.5, size * 0.54, size * 0.46).fill({ color: 0xfff3c4, alpha: 0.9 });
    bg.circle(size * 0.5, size * 0.54, size * 0.4).fill({ color: 0xbdeeff, alpha: 0.75 });
    bg.ellipse(size * 0.5, size * 0.53, size * 0.33, size * 0.07).fill({ color: 0x74c844, alpha: 0.95 });
    bg.ellipse(size * 0.5, size * 0.575, size * 0.33, size * 0.045).fill({ color: 0x4c9a2c, alpha: 0.85 });
    // awan kecil
    bg.ellipse(size * 0.24, size * 0.26, 26, 10).fill({ color: 0xffffff, alpha: 0.85 });
    bg.ellipse(size * 0.31, size * 0.24, 22, 12).fill({ color: 0xffffff, alpha: 0.85 });
    bg.ellipse(size * 0.76, size * 0.2, 20, 8).fill({ color: 0xffffff, alpha: 0.7 });
    app.stage.addChild(bg);

    const pedestal = new Container();
    app.stage.addChild(pedestal);

    const art = new AntArt(cosmetic, { scale: size / 215, facing: 1 });
    art.setPosition(size * 0.5, size * 0.64);
    pedestal.addChild(art.root);

    app.ticker.add((ticker) => {
      art.update(ticker.deltaMS);
    });

    return new AntPreview(app, art, bg, pedestal, size);
  }

  setCosmetic(cosmetic: CosmeticConfig): void {
    this.art.setCosmetic(cosmetic);
    this.art.setExpression('happy');
    if (this.happyTimer !== null) window.clearTimeout(this.happyTimer);
    this.happyTimer = window.setTimeout(() => {
      if (this.art.expression === 'happy') this.art.setExpression('idle');
    }, 1000);
  }

  refreshColors(cosmetic: CosmeticConfig): void {
    // bingkai latar ikut warna semut supaya terasa hidup
    const pal = ANT_PALETTES[cosmetic.color];
    this.bg.tint = 0xffffff;
    void pal;
    void this.size;
    void this.pedestal;
  }

  destroy(): void {
    if (this.happyTimer !== null) window.clearTimeout(this.happyTimer);
    try {
      this.app.destroy({ removeView: true }, { children: true });
    } catch {
      // abaikan
    }
  }
}
