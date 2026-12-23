import { Container, Graphics, Text } from 'pixi.js';
import { WEAPONS } from '../../shared/weapons.ts';
import type { WeaponId } from '../../shared/types.ts';

interface Particle {
  g: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  grow: number;
  spin: number;
  smoke: boolean;
}

interface Ring {
  g: Graphics;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  r0: number;
  r1: number;
  color: string;
  width: number;
}

interface Flash {
  g: Graphics;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

interface FloatText {
  t: Text;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
}

/** Efek visual: ledakan, partikel, asap, getar layar, teks melayang. */
export class FxManager {
  readonly container = new Container();
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private texts: FloatText[] = [];
  private trauma = 0;
  private trailBudget = 0;

  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  getShake(): { x: number; y: number } {
    if (this.trauma <= 0.001) return { x: 0, y: 0 };
    const s = this.trauma * this.trauma * 16;
    return { x: (Math.random() * 2 - 1) * s, y: (Math.random() * 2 - 1) * s };
  }

  muzzle(x: number, y: number, weaponId: WeaponId): void {
    const def = WEAPONS[weaponId];
    const f = new Graphics();
    f.circle(x, y, 26).fill({ color: def.glow, alpha: 0.9 });
    f.circle(x, y, 14).fill({ color: 0xffffff, alpha: 0.95 });
    this.container.addChild(f);
    this.flashes.push({ g: f, x, y, life: 0.12, maxLife: 0.12, r: 26, color: def.glow });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 150;
      this.addParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + Math.random() * 0.2, 3 + Math.random() * 3, def.glow, 0, 0.9);
    }
    this.addShake(0.08);
  }

  trail(x: number, y: number, weaponId: WeaponId): void {
    this.trailBudget += 1;
    if (this.trailBudget % 2 !== 0) return;
    const def = WEAPONS[weaponId];
    const kind = def.trail;
    if (kind === 'smoke') {
      this.addSmoke(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6, 6 + Math.random() * 5, 0xd9d2c5, 0.5 + Math.random() * 0.3);
    } else if (kind === 'flame') {
      this.addParticle(x, y, (Math.random() - 0.5) * 30, -20 - Math.random() * 30, 0.22 + Math.random() * 0.14, 5 + Math.random() * 4, Math.random() < 0.5 ? def.glow : def.color, -40, 0.92);
    } else if (kind === 'honey') {
      this.addParticle(x, y, (Math.random() - 0.5) * 26, 20 + Math.random() * 30, 0.3 + Math.random() * 0.2, 3 + Math.random() * 3, def.glow, 260, 0.95);
    } else if (kind === 'wind') {
      this.addParticle(x, y, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, 0.18 + Math.random() * 0.12, 2.5 + Math.random() * 2.5, def.glow, 0, 0.9);
    } else {
      this.addParticle(x, y, (Math.random() - 0.5) * 46, (Math.random() - 0.5) * 46, 0.28 + Math.random() * 0.18, 3 + Math.random() * 3, Math.random() < 0.5 ? def.glow : '#ffffff', -20, 0.92);
    }
  }

  private addParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string | number,
    gravity = 0,
    drag = 1,
    grow = 0,
    smoke = false,
    alpha = 1,
  ): void {
    const g = new Graphics();
    g.circle(0, 0, size).fill({ color, alpha });
    g.position.set(x, y);
    this.container.addChild(g);
    this.particles.push({ g, x, y, vx, vy, life, maxLife: life, gravity, drag, grow, spin: 0, smoke });
  }

  private addSmoke(x: number, y: number, size: number, color: number, life: number, vx = 0, vy = -14): void {
    const g = new Graphics();
    g.circle(0, 0, size).fill({ color, alpha: 0.55 });
    g.position.set(x, y);
    this.container.addChild(g);
    this.particles.push({ g, x, y, vx, vy, life, maxLife: life, gravity: -12, drag: 0.985, grow: 1.6, spin: 0, smoke: true });
  }

  explosion(x: number, y: number, radius: number, weaponId: WeaponId, child = false): void {
    const def = WEAPONS[weaponId] ?? WEAPONS.meriam;
    const R = radius * (child ? 0.75 : 1);

    // kilatan
    const f = new Graphics();
    f.circle(0, 0, R * 0.72).fill({ color: 0xffffff, alpha: 0.95 });
    f.position.set(x, y);
    this.container.addChild(f);
    this.flashes.push({ g: f, x, y, life: 0.16, maxLife: 0.16, r: R * 0.85, color: '#ffffff' });

    // cincin ledakan (2 lapis)
    this.addRing(x, y, R * 0.25, R * 1.18, def.glow, 10, 0.34);
    this.addRing(x, y, R * 0.1, R * 0.8, 0xffffff, 6, 0.22);

    // percikan warna
    const sparks = child ? 10 : 18;
    for (let i = 0; i < sparks; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = R * (2.2 + Math.random() * 3.4);
      this.addParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - R * 0.8, 0.35 + Math.random() * 0.35, 3 + Math.random() * 5, Math.random() < 0.55 ? def.glow : def.color, 640, 0.965);
    }

    // gumpalan tanah
    const debris = child ? 8 : 14;
    for (let i = 0; i < debris; i++) {
      const a = -Math.PI * (0.1 + Math.random() * 0.8) + (Math.random() < 0.5 ? 0 : Math.PI);
      const sp = R * (1.4 + Math.random() * 2.6);
      const size = 3 + Math.random() * 5;
      const g = new Graphics();
      g.roundRect(-size / 2, -size / 2, size, size, 1.5).fill(Math.random() < 0.5 ? 0x8a5230 : 0x6f4124);
      g.position.set(x, y);
      g.rotation = Math.random() * 3;
      this.container.addChild(g);
      this.particles.push({
        g,
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.7 + Math.random() * 0.5,
        maxLife: 1.2,
        gravity: 1250,
        drag: 0.99,
        grow: 0,
        spin: (Math.random() - 0.5) * 12,
        smoke: false,
      });
    }

    // asap
    const smokes = child ? 5 : 9;
    for (let i = 0; i < smokes; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * R * 0.55;
      this.addSmoke(
        x + Math.cos(a) * d,
        y + Math.sin(a) * d - 6,
        10 + Math.random() * R * 0.16,
        Math.random() < 0.5 ? 0xf4efe6 : 0xcfc7ba,
        0.55 + Math.random() * 0.5,
        (Math.random() - 0.5) * 60,
        -24 - Math.random() * 34,
      );
    }

    this.addShake(Math.min(0.75, 0.16 + R / 260));
  }

  poof(x: number, y: number, color: string): void {
    this.addRing(x, y, 6, 60, color, 7, 0.3);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 70 + Math.random() * 130;
      this.addParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, 0.3 + Math.random() * 0.25, 3 + Math.random() * 4, color, 300, 0.94);
    }
  }

  sparkle(x: number, y: number, color = '#ffd23f', count = 12): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 170;
      this.addParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 70, 0.4 + Math.random() * 0.35, 3 + Math.random() * 3, color, 220, 0.95);
    }
  }

  private addRing(x: number, y: number, r0: number, r1: number, color: string | number, width: number, life: number): void {
    const g = new Graphics();
    g.position.set(x, y);
    this.container.addChild(g);
    this.rings.push({ g, x, y, life, maxLife: life, r0, r1, color: typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color, width });
  }

  floatingText(x: number, y: number, text: string, color: string, size = 34): void {
    const t = new Text({
      text,
      style: {
        fontFamily: "'Baloo 2', 'Nunito', sans-serif",
        fontWeight: '800',
        fontSize: size,
        fill: color,
        stroke: { color: '#2a1710', width: 6, join: 'round' },
        align: 'center',
      },
    });
    t.anchor.set(0.5);
    t.position.set(x, y);
    this.container.addChild(t);
    this.texts.push({ t, x, y, vy: -64, life: 1.05, maxLife: 1.05 });
  }

  update(dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    if (this.trauma > 0) this.trauma = Math.max(0, this.trauma - dt * 1.5);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        p.g.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.g.position.set(p.x, p.y);
      const k = p.life / p.maxLife;
      if (p.smoke) {
        p.g.alpha = Math.min(0.55, k * 0.75);
        p.g.scale.set(1 + (1 - k) * p.grow);
      } else {
        p.g.alpha = Math.min(1, k * 1.7);
        if (p.spin) p.g.rotation += p.spin * dt;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      r.life -= dt;
      if (r.life <= 0) {
        r.g.destroy();
        this.rings.splice(i, 1);
        continue;
      }
      const k = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - k, 3);
      const rad = r.r0 + (r.r1 - r.r0) * ease;
      r.g.clear();
      r.g.circle(0, 0, rad).stroke({ width: Math.max(0.5, r.width * (1 - k)), color: r.color, alpha: 1 - k * 0.85 });
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.life -= dt;
      if (f.life <= 0) {
        f.g.destroy();
        this.flashes.splice(i, 1);
        continue;
      }
      const k = 1 - f.life / f.maxLife;
      f.g.alpha = 1 - k;
      f.g.scale.set(0.6 + k * 0.9);
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const tx = this.texts[i]!;
      tx.life -= dt;
      if (tx.life <= 0) {
        tx.t.destroy();
        this.texts.splice(i, 1);
        continue;
      }
      const k = 1 - tx.life / tx.maxLife;
      tx.t.y = tx.y + tx.vy * k - 20 * k * k;
      tx.t.x = tx.x + Math.sin(k * 9) * 4;
      tx.t.alpha = k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
      const s = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
      tx.t.scale.set(s);
    }
  }

  clearAll(): void {
    for (const p of this.particles) p.g.destroy();
    for (const r of this.rings) r.g.destroy();
    for (const f of this.flashes) f.g.destroy();
    for (const t of this.texts) t.t.destroy();
    this.particles = [];
    this.rings = [];
    this.flashes = [];
    this.texts = [];
    this.trauma = 0;
    this.trailBudget = 0;
  }
}
