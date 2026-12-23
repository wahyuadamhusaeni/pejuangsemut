import { Container, Graphics } from 'pixi.js';
import { ANT_PALETTES, SCARF_COLORS } from '../../shared/cosmetics.ts';
import type { CosmeticConfig } from '../../shared/types.ts';

const OUTLINE = 0x2a1710;
const PINK = 0xff8fa3;

export type AntExpression = 'idle' | 'aim' | 'happy' | 'hurt' | 'ko';

/**
 * Semut chibi prosedural (Pixi Container). Origin di kaki (0,0), menghadap kanan.
 * Flip horizontal untuk menghadap kiri.
 */
export class AntArt {
  readonly root = new Container();
  private readonly bodyRoot = new Container();
  private readonly shadow = new Graphics();
  private readonly legsFar = new Graphics();
  private readonly legsNear = new Graphics();
  private readonly body = new Graphics();
  private readonly antennae = new Graphics();
  private readonly scarf = new Graphics();
  private readonly face = new Graphics();
  private readonly glasses = new Graphics();
  private readonly hat = new Graphics();

  private cosmetic: CosmeticConfig;
  private readonly homeFacing: 1 | -1;
  private facing: 1 | -1;
  private walkingDir: -1 | 0 | 1 = 0;
  private baseScale: number;
  private expr: AntExpression = 'idle';
  private t = Math.random() * 10;
  private blinkTimer = 2 + Math.random() * 2;
  private blinking = false;
  private faceDirty = true;
  private squash = 0;
  private hurtTimer = 0;
  private aimTilt = 0;
  private koTilt = 0;
  private lastLegPhase = -99;

  constructor(cosmetic: CosmeticConfig, opts: { scale?: number; facing?: 1 | -1 } = {}) {
    this.cosmetic = { ...cosmetic };
    this.homeFacing = opts.facing ?? 1;
    this.facing = this.homeFacing;
    this.baseScale = opts.scale ?? 0.95;

    this.bodyRoot.addChild(this.legsFar, this.legsNear, this.body, this.antennae, this.scarf, this.face, this.glasses, this.hat);
    this.root.addChild(this.shadow, this.bodyRoot);

    this.shadow.ellipse(0, 0, 40, 9).fill({ color: 0x1c2a12, alpha: 0.24 });
    this.applyTransform();
    this.redrawAll();
  }

  get expression(): AntExpression {
    return this.expr;
  }

  setCosmetic(cosmetic: CosmeticConfig): void {
    this.cosmetic = { ...cosmetic };
    this.redrawAll();
  }

  setFacing(dir: 1 | -1): void {
    this.facing = dir;
    this.applyTransform();
  }

  /**
   * Atur animasi jalan: -1 kiri, 1 kanan, 0 berhenti.
   * Saat berjalan semut menghadap arah langkah; saat berhenti kembali ke arah bidik.
   */
  setWalking(dir: -1 | 0 | 1): void {
    if (this.walkingDir === dir) return;
    this.walkingDir = dir;
    const f = dir !== 0 ? dir : this.homeFacing;
    if (this.facing !== f) {
      this.facing = f;
      this.applyTransform();
    }
  }

  get isWalking(): boolean {
    return this.walkingDir !== 0;
  }

  setBaseScale(s: number): void {
    this.baseScale = s;
    this.applyTransform();
  }

  setPosition(x: number, y: number): void {
    this.root.position.set(x, y);
  }

  setExpression(expr: AntExpression): void {
    if (this.expr === expr) return;
    this.expr = expr;
    if (expr === 'hurt') this.hurtTimer = 0.6;
    this.koTilt = expr === 'ko' ? -0.22 : 0;
    this.faceDirty = true;
    if (expr !== 'idle' && expr !== 'aim') this.blinking = false;
  }

  setAimAngle(angleDeg: number): void {
    this.aimTilt = -0.09 * (Math.max(0, Math.min(90, angleDeg)) / 90);
  }

  flashShoot(): void {
    this.squash = 1;
    if (this.expr !== 'ko') {
      this.expr = 'aim';
      this.faceDirty = true;
    }
  }

  flashHurt(): void {
    if (this.expr !== 'ko') {
      this.expr = 'hurt';
      this.hurtTimer = 0.6;
      this.faceDirty = true;
    }
  }

  private applyTransform(): void {
    this.root.scale.set(this.facing * this.baseScale, this.baseScale);
  }

  private redrawAll(): void {
    this.drawBody();
    this.drawAntennae();
    this.drawScarf();
    this.drawGlasses();
    this.drawHat();
    this.faceDirty = true;
    this.drawFace();
    this.lastLegPhase = -99;
  }

  private drawBody(): void {
    const pal = ANT_PALETTES[this.cosmetic.color];
    const [light, main, dark] = pal;
    const g = this.body;
    g.clear();

    // abdomen
    g.ellipse(-34, -42, 25, 21).fill(main).stroke({ width: 3.5, color: OUTLINE });
    g.ellipse(-38, -50, 16, 10).fill({ color: light, alpha: 0.6 });
    g.circle(-46, -54, 4).fill({ color: 0xffffff, alpha: 0.45 });
    g.moveTo(-52, -34).quadraticCurveTo(-34, -25, -15, -34).stroke({ width: 3, color: dark, alpha: 0.65, cap: 'round' });
    g.moveTo(-50, -44).quadraticCurveTo(-36, -36, -20, -42).stroke({ width: 2.5, color: dark, alpha: 0.35, cap: 'round' });

    // thorax
    g.ellipse(-6, -38, 16, 15).fill(main).stroke({ width: 3.5, color: OUTLINE });
    g.ellipse(-9, -43, 9, 6).fill({ color: light, alpha: 0.55 });

    // kepala
    g.circle(24, -52, 25).fill(main).stroke({ width: 3.5, color: OUTLINE });
    g.ellipse(17, -63, 15, 9).fill({ color: light, alpha: 0.42 });
  }

  private drawAntennae(): void {
    const pal = ANT_PALETTES[this.cosmetic.color];
    const g = this.antennae;
    g.clear();
    const w = 3.5;
    g.moveTo(14, -70).quadraticCurveTo(6, -96, -4, -100).stroke({ width: w, color: OUTLINE, cap: 'round' });
    g.circle(-5, -101, 5.5).fill(pal[1]).stroke({ width: 2.5, color: OUTLINE });
    g.moveTo(31, -74).quadraticCurveTo(38, -97, 49, -99).stroke({ width: w, color: OUTLINE, cap: 'round' });
    g.circle(50, -99, 5.5).fill(pal[1]).stroke({ width: 2.5, color: OUTLINE });
  }

  private drawScarf(): void {
    const g = this.scarf;
    g.clear();
    if (this.cosmetic.scarf === 'none') return;
    const col = SCARF_COLORS[this.cosmetic.scarf];
    // ekor syal berkibar ke belakang
    g.moveTo(-4, -24).quadraticCurveTo(-22, -18, -42, -24).stroke({ width: 11, color: OUTLINE, cap: 'round', join: 'round' });
    g.moveTo(-4, -24).quadraticCurveTo(-22, -18, -42, -24).stroke({ width: 7, color: col, cap: 'round', join: 'round' });
    // lilitan leher
    g.ellipse(7, -23, 19, 9).fill(col).stroke({ width: 3, color: OUTLINE });
    g.moveTo(0, -24).quadraticCurveTo(8, -20, 16, -24).stroke({ width: 2, color: 0xffffff, alpha: 0.35, cap: 'round' });
  }

  private drawGlasses(): void {
    const g = this.glasses;
    g.clear();
    const id = this.cosmetic.glasses;
    if (id === 'none') return;
    if (id === 'hitam') {
      g.moveTo(26, -55).lineTo(30, -55).stroke({ width: 3, color: OUTLINE });
      g.moveTo(4, -55).lineTo(-2, -56).stroke({ width: 3, color: OUTLINE });
      g.roundRect(4, -62, 22, 15, 6).fill(0x20242e).stroke({ width: 2.5, color: OUTLINE });
      g.roundRect(30, -61, 21, 15, 6).fill(0x20242e).stroke({ width: 2.5, color: OUTLINE });
      g.moveTo(8, -58).lineTo(14, -58).stroke({ width: 2.5, color: 0xffffff, alpha: 0.45, cap: 'round' });
      g.moveTo(34, -57).lineTo(40, -57).stroke({ width: 2.5, color: 0xffffff, alpha: 0.45, cap: 'round' });
    } else if (id === 'tigaD') {
      g.moveTo(26, -55).lineTo(30, -55).stroke({ width: 4, color: 0xffffff });
      g.roundRect(3, -63, 23, 16, 4).fill({ color: '#39c5ff', alpha: 0.88 }).stroke({ width: 3, color: 0xffffff });
      g.roundRect(29, -62, 23, 16, 4).fill({ color: '#ff4d6d', alpha: 0.88 }).stroke({ width: 3, color: 0xffffff });
      g.roundRect(3, -63, 23, 16, 4).stroke({ width: 1, color: OUTLINE, alpha: 0.5 });
      g.roundRect(29, -62, 23, 16, 4).stroke({ width: 1, color: OUTLINE, alpha: 0.5 });
      g.moveTo(7, -59).lineTo(12, -59).stroke({ width: 2, color: 0xffffff, alpha: 0.7, cap: 'round' });
    } else if (id === 'bulat') {
      g.moveTo(27, -54).lineTo(31, -54).stroke({ width: 3, color: OUTLINE });
      g.circle(16, -52, 11.5).fill({ color: 0xffffff, alpha: 0.28 }).stroke({ width: 3, color: OUTLINE });
      g.circle(37, -51, 11.5).fill({ color: 0xffffff, alpha: 0.28 }).stroke({ width: 3, color: OUTLINE });
      g.moveTo(8, -58).quadraticCurveTo(7, -52, 9, -48).stroke({ width: 2, color: 0xffffff, alpha: 0.6, cap: 'round' });
    }
  }

  private drawHat(): void {
    const g = this.hat;
    g.clear();
    const id = this.cosmetic.hat;
    if (id === 'none') return;
    if (id === 'jerami') {
      g.ellipse(22, -68, 41, 11).fill('#f2d16b').stroke({ width: 3, color: OUTLINE });
      g.ellipse(22, -76, 21, 17).fill('#f7dc84').stroke({ width: 3, color: OUTLINE });
      g.roundRect(5, -76, 34, 7, 3).fill('#e2554f').stroke({ width: 2, color: OUTLINE });
      g.moveTo(-8, -67).quadraticCurveTo(22, -60, 52, -67).stroke({ width: 2, color: 0xb08a2e, alpha: 0.7 });
    } else if (id === 'koboi') {
      g.ellipse(22, -68, 45, 10).fill('#8b5a2b').stroke({ width: 3, color: OUTLINE });
      g.moveTo(-18, -70).quadraticCurveTo(-26, -82, -14, -76).stroke({ width: 4, color: '#8b5a2b', cap: 'round' });
      g.moveTo(62, -70).quadraticCurveTo(70, -82, 58, -76).stroke({ width: 4, color: '#8b5a2b', cap: 'round' });
      g.ellipse(22, -78, 19, 18).fill('#a36a35').stroke({ width: 3, color: OUTLINE });
      g.roundRect(4, -76, 36, 8, 3).fill('#4b2c16').stroke({ width: 2, color: OUTLINE });
      g.roundRect(15, -80, 9, 6, 2).fill('#ffd23f');
    } else if (id === 'daun') {
      g.moveTo(22, -72).quadraticCurveTo(-4, -96, -26, -84).quadraticCurveTo(-2, -66, 22, -72).fill('#59b83a').stroke({ width: 3, color: OUTLINE });
      g.moveTo(22, -72).quadraticCurveTo(48, -102, 70, -90).quadraticCurveTo(46, -68, 22, -72).fill('#6fd04c').stroke({ width: 3, color: OUTLINE });
      g.moveTo(-20, -82).lineTo(18, -73).stroke({ width: 2, color: '#2f7a1f', cap: 'round' });
      g.moveTo(26, -73).lineTo(64, -89).stroke({ width: 2, color: '#2f7a1f', cap: 'round' });
      g.circle(22, -72, 5).fill('#8a5a2b').stroke({ width: 2, color: OUTLINE });
    } else if (id === 'ksatria') {
      g.moveTo(22, -86).quadraticCurveTo(10, -112, 0, -102).stroke({ width: 8, color: '#e63946', cap: 'round' });
      g.arc(22, -68, 27, Math.PI, 0).fill('#b8c4d6').stroke({ width: 3.5, color: OUTLINE });
      g.roundRect(-8, -73, 60, 9, 4).fill('#8e9bb0').stroke({ width: 3, color: OUTLINE });
      g.moveTo(14, -80).quadraticCurveTo(22, -76, 30, -80).stroke({ width: 3, color: OUTLINE, cap: 'round' });
      g.moveTo(24, -92).lineTo(24, -74).stroke({ width: 3, color: 0xffffff, alpha: 0.45, cap: 'round' });
    } else if (id === 'properti') {
      g.roundRect(-11, -73, 66, 9, 4).fill('#f08c00').stroke({ width: 3, color: OUTLINE });
      g.ellipse(22, -74, 24, 17).fill('#ff9f1c').stroke({ width: 3, color: OUTLINE });
      g.moveTo(22, -90).lineTo(22, -74).stroke({ width: 2.5, color: '#c76f00', alpha: 0.8 });
      g.circle(38, -82, 6).fill('#fff3b0').stroke({ width: 2.5, color: OUTLINE });
    } else if (id === 'mahkota') {
      g.poly([-6, -70, -8, -98, 4, -84, 14, -104, 24, -84, 34, -104, 44, -84, 54, -98, 52, -70])
        .fill('#ffd23f')
        .stroke({ width: 3.5, color: OUTLINE, join: 'round' });
      g.roundRect(-6, -76, 58, 10, 4).fill('#f2b705').stroke({ width: 3, color: OUTLINE });
      g.circle(14, -70, 3.5).fill('#e63946');
      g.circle(23, -70, 3.5).fill('#3a86ff');
      g.circle(32, -70, 3.5).fill('#2a9d8f');
      g.circle(-7, -99, 4).fill('#fff3b0').stroke({ width: 2, color: OUTLINE });
      g.circle(54, -99, 4).fill('#fff3b0').stroke({ width: 2, color: OUTLINE });
    }
  }

  private drawFace(): void {
    const g = this.face;
    g.clear();
    const expr = this.expr;
    const pal = ANT_PALETTES[this.cosmetic.color];
    const hasGlasses = this.cosmetic.glasses !== 'none';

    const drawWhites = (open: boolean) => {
      const eyes: [number, number][] = [
        [16, -52],
        [37, -51],
      ];
      for (const [ex, ey] of eyes) {
        if (!open) {
          g.moveTo(ex - 8, ey + 1).quadraticCurveTo(ex, ey + 5, ex + 8, ey + 1).stroke({ width: 3.5, color: OUTLINE, cap: 'round' });
          continue;
        }
        g.circle(ex, ey, 9.8).fill(0xffffff).stroke({ width: 2.8, color: OUTLINE });
        g.circle(ex + 2.2, ey + 0.8, 4.9).fill(OUTLINE);
        g.circle(ex + 4, ey - 1.2, 1.8).fill(0xffffff);
        if (expr === 'aim') {
          // alis fokus
          g.moveTo(ex - 8, ey - 10).lineTo(ex + 7, ey - 8).stroke({ width: 3, color: OUTLINE, cap: 'round' });
        }
      }
    };

    if (expr === 'idle' || expr === 'aim') {
      drawWhites(!this.blinking);
      // pipi merona
      if (!hasGlasses) {
        g.ellipse(6, -41, 5, 3).fill({ color: PINK, alpha: 0.55 });
        g.ellipse(45, -41, 5, 3).fill({ color: PINK, alpha: 0.55 });
      }
      // mulut
      if (expr === 'aim') {
        g.moveTo(23, -39).lineTo(33, -39).stroke({ width: 3, color: OUTLINE, cap: 'round' });
      } else {
        g.moveTo(22, -41).quadraticCurveTo(28, -35, 34, -41).stroke({ width: 3, color: OUTLINE, cap: 'round' });
      }
    } else if (expr === 'happy') {
      // mata ^ ^
      g.arc(16, -49, 9, Math.PI * 1.1, Math.PI * 1.9).stroke({ width: 3.8, color: OUTLINE, cap: 'round' });
      g.arc(37, -48, 9, Math.PI * 1.1, Math.PI * 1.9).stroke({ width: 3.8, color: OUTLINE, cap: 'round' });
      g.ellipse(6, -40, 5.5, 3.4).fill({ color: PINK, alpha: 0.65 });
      g.ellipse(45, -40, 5.5, 3.4).fill({ color: PINK, alpha: 0.65 });
      // mulut terbuka lebar
      g.ellipse(28, -37, 8.5, 6.5).fill('#7c2d2d').stroke({ width: 2.8, color: OUTLINE });
      g.ellipse(28, -33.5, 5, 2.6).fill('#ff8fa3');
    } else if (expr === 'hurt') {
      // mata > <
      for (const [ex, ey, dir] of [
        [16, -52, 1],
        [37, -51, -1],
      ] as [number, number, number][]) {
        g.moveTo(ex - 7 * dir, ey - 7).lineTo(ex + 6 * dir, ey).lineTo(ex - 7 * dir, ey + 7).stroke({ width: 3.8, color: OUTLINE, cap: 'round', join: 'round' });
      }
      g.ellipse(28, -39, 4.5, 5.5).fill('#7c2d2d').stroke({ width: 2.6, color: OUTLINE });
      // keringat
      g.moveTo(54, -72).quadraticCurveTo(60, -62, 54, -58).quadraticCurveTo(48, -62, 54, -72).fill('#9bdcff').stroke({ width: 2, color: 0x3f8ec4 });
    } else if (expr === 'ko') {
      for (const [ex, ey] of [
        [16, -52],
        [37, -51],
      ] as [number, number][]) {
        g.moveTo(ex - 7, ey - 7).lineTo(ex + 7, ey + 7).stroke({ width: 3.8, color: OUTLINE, cap: 'round' });
        g.moveTo(ex + 7, ey - 7).lineTo(ex - 7, ey + 7).stroke({ width: 3.8, color: OUTLINE, cap: 'round' });
      }
      g.ellipse(28, -38, 5, 4).fill('#7c2d2d').stroke({ width: 2.6, color: OUTLINE });
      g.roundRect(26, -35, 9, 8, 4).fill('#ff8fa3').stroke({ width: 2.4, color: OUTLINE });
    }
    void pal;
  }

  private drawLegs(phase: number): void {
    const pal = ANT_PALETTES[this.cosmetic.color];
    const far = this.legsFar;
    const near = this.legsNear;
    far.clear();
    near.clear();

    const w1 = Math.sin(phase) * 2.4;
    const w2 = Math.sin(phase + 1.3) * 2.4;
    const w3 = Math.sin(phase + 2.4) * 2.4;

    // kaki sisi jauh (lebih gelap)
    const drawLeg = (g: Graphics, x0: number, y0: number, kx: number, ky: number, fx: number, fy: number, col: string) => {
      g.moveTo(x0, y0).lineTo(kx, ky).lineTo(fx, fy).stroke({ width: 5.5, color: OUTLINE, cap: 'round', join: 'round' });
      g.moveTo(x0, y0).lineTo(kx, ky).lineTo(fx, fy).stroke({ width: 2.4, color: col, cap: 'round', join: 'round' });
      g.ellipse(fx + 2, fy, 4, 2.4).fill(OUTLINE);
    };

    drawLeg(far, -30, -34, -44, -14, -52 + w1, -1, pal[2]);
    drawLeg(far, -10, -28, -20, -10, -28 + w2, -1, pal[2]);
    drawLeg(far, 4, -30, 12, -10, 16 + w3, -1, pal[2]);

    // kaki sisi dekat
    drawLeg(near, -24, -34, -38, -13, -44 + w2, 0, pal[1]);
    drawLeg(near, -2, -28, -8, -9, -14 + w3, 0, pal[1]);
    drawLeg(near, 12, -30, 22, -11, 30 + w1, 0, pal[1]);
  }

  /** Update animasi; panggil tiap frame dengan delta ms. */
  update(dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    this.t += dt;

    // Blink
    if (this.expr === 'idle' || this.expr === 'aim') {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        if (!this.blinking) {
          this.blinking = true;
          this.blinkTimer = 0.11;
          this.faceDirty = true;
        } else {
          this.blinking = false;
          this.blinkTimer = 2 + Math.random() * 2.6;
          this.faceDirty = true;
        }
      }
    }

    // Hurt berakhir otomatis
    if (this.expr === 'hurt') {
      this.hurtTimer -= dt;
      if (this.hurtTimer <= 0) {
        this.expr = 'idle';
        this.faceDirty = true;
      }
    }

    if (this.faceDirty) {
      this.drawFace();
      this.faceDirty = false;
    }

    // Kaki
    const walking = this.walkingDir !== 0 && this.expr !== 'ko' && this.expr !== 'happy';
    const legSpeed = walking ? 12 : this.expr === 'aim' ? 5 : this.expr === 'happy' ? 9 : this.expr === 'ko' ? 0 : 3.2;
    const phase = this.t * legSpeed;
    if (Math.abs(phase - this.lastLegPhase) > 0.12) {
      this.lastLegPhase = phase;
      this.drawLegs(phase);
    }

    // Squash & stretch
    if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 5.5);
    }
    const sq = this.squash * 0.14;
    this.bodyRoot.scale.set(1 + sq, 1 - sq);

    // Bob + tilt
    const bob = walking ? Math.abs(Math.sin(this.t * 12)) * 4 : Math.sin(this.t * 2.4) * 2.2;
    const hurtShake = this.expr === 'hurt' ? Math.sin(this.t * 70) * 3.5 : 0;
    this.bodyRoot.position.set(hurtShake + (walking ? Math.sin(this.t * 12) * 1.5 : 0), bob);
    const tiltTarget = this.expr === 'aim' ? this.aimTilt : this.expr === 'ko' ? this.koTilt : walking ? 0.06 : 0;
    this.bodyRoot.rotation += (tiltTarget - this.bodyRoot.rotation) * Math.min(1, dt * 10);

    // KO: sedikit pudar
    const targetAlpha = this.expr === 'ko' ? 0.86 : 1;
    this.root.alpha += (targetAlpha - this.root.alpha) * Math.min(1, dt * 8);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
