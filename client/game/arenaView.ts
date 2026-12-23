import { Container, FillGradient, Graphics } from 'pixi.js';
import { CELL, GRID_H, GRID_W, WORLD_H, WORLD_W } from '../../shared/weapons.ts';
import { mulberry32 } from '../../shared/terrain.ts';

interface Cloud {
  c: Container;
  speed: number;
  x: number;
  y: number;
}

const SOIL_LIGHT = 0xa5653a;
const SOIL_MID = 0x90542c;
const SOIL_DEEP = 0x774222;
const GRASS = 0x74c844;
const GRASS_LIGHT = 0xa6e65e;
const GRASS_DARK = 0x4c9a2c;

function hash2(x: number, y: number, seed: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + seed * 0.0137) * 43758.5453;
  return v - Math.floor(v);
}

/** Latar dunia mikro (langit, matahari, awan, bukit) + terrain yang bisa hancur. */
export class ArenaView {
  readonly root = new Container();
  readonly terrainLayer = new Container();
  private readonly terrainG = new Graphics();
  private readonly terrainDetail = new Graphics();
  private readonly cloudLayer = new Container();
  private readonly clouds: Cloud[] = [];
  private readonly sunRays = new Container();
  private readonly decor = new Container();
  private readonly pollen: { g: Graphics; x: number; y: number; vx: number; vy: number; phase: number }[] = [];
  private readonly hillFlowers: { c: Container; phase: number }[] = [];
  private readonly seed: number;
  private t = 0;

  constructor(seed: number, grid: Uint8Array) {
    this.seed = seed >>> 0;
    this.buildBackground();
    this.root.addChild(this.terrainLayer);
    this.terrainLayer.addChild(this.terrainG, this.terrainDetail);
    this.rebuildTerrain(grid);
  }

  // ===== Latar =====
  private buildBackground(): void {
    const sky = new Graphics();
    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 520 },
      colorStops: [
        { offset: 0, color: '#45b6f2' },
        { offset: 0.45, color: '#7fd6fb' },
        { offset: 0.82, color: '#d2f2ff' },
        { offset: 1, color: '#fff2c4' },
      ],
    });
    sky.rect(0, 0, WORLD_W, 540).fill(grad);
    sky.rect(0, 535, WORLD_W, WORLD_H - 535).fill('#bfe8b1');
    this.root.addChild(sky);

    // Matahari dengan sinar berputar & wajah lucu
    this.sunRays.position.set(1090, 112);
    const rays = new Graphics();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = 76;
      const r1 = i % 2 === 0 ? 104 : 92;
      rays
        .moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
        .lineTo(Math.cos(a) * r1, Math.sin(a) * r1)
        .stroke({ width: 7, color: 0xffe066, alpha: 0.85, cap: 'round' });
    }
    this.sunRays.addChild(rays);
    this.root.addChild(this.sunRays);

    const sun = new Graphics();
    sun.circle(1090, 112, 118).fill({ color: 0xfff3a8, alpha: 0.18 });
    sun.circle(1090, 112, 90).fill({ color: 0xfff3a8, alpha: 0.25 });
    sun.circle(1090, 112, 62).fill('#ffe066').stroke({ width: 5, color: 0xf5c43a });
    sun.circle(1090, 112, 50).fill({ color: 0xfff2a6, alpha: 0.55 });
    // wajah matahari
    sun.ellipse(1073, 108, 5, 7).fill(0x9a6a1c);
    sun.ellipse(1107, 108, 5, 7).fill(0x9a6a1c);
    sun.arc(1090, 118, 16, 0.25, Math.PI - 0.25).stroke({ width: 4, color: 0x9a6a1c, cap: 'round' });
    sun.ellipse(1062, 120, 7, 4).fill({ color: 0xff9f7a, alpha: 0.55 });
    sun.ellipse(1118, 120, 7, 4).fill({ color: 0xff9f7a, alpha: 0.55 });
    this.root.addChild(sun);

    // Awan
    this.root.addChild(this.cloudLayer);
    const rng = mulberry32(this.seed ^ 0x51a7c0d);
    const cloudCount = 6;
    for (let i = 0; i < cloudCount; i++) {
      const c = new Container();
      const g = new Graphics();
      const w = 70 + rng() * 50;
      g.ellipse(0, 0, w, 26).fill({ color: 0xffffff, alpha: 0.92 });
      g.ellipse(-w * 0.55, 6, w * 0.5, 18).fill({ color: 0xffffff, alpha: 0.92 });
      g.ellipse(w * 0.5, 7, w * 0.52, 19).fill({ color: 0xffffff, alpha: 0.92 });
      g.ellipse(w * 0.05, -18, w * 0.45, 24).fill({ color: 0xffffff, alpha: 0.95 });
      g.ellipse(w * 0.3, 16, w * 0.75, 10).fill({ color: 0xcfe9fb, alpha: 0.55 });
      c.addChild(g);
      const scale = 0.65 + rng() * 0.7;
      c.scale.set(scale);
      const x = (i / cloudCount) * (WORLD_W + 300) + rng() * 120 - 150;
      const y = 50 + rng() * 170;
      c.position.set(x, y);
      this.cloudLayer.addChild(c);
      this.clouds.push({ c, speed: 5 + rng() * 11, x, y });
    }

    // Bukit jauh
    const hills = new Graphics();
    hills.ellipse(150, 590, 330, 190).fill('#a9e6a0');
    hills.ellipse(520, 610, 380, 170).fill('#98df94');
    hills.ellipse(920, 600, 420, 185).fill('#a9e6a0');
    hills.ellipse(1280, 610, 300, 170).fill('#93d98e');
    hills.rect(0, 540, WORLD_W, 180).fill('#8fd48a');
    // semak-semak kecil di horizon
    for (let i = 0; i < 14; i++) {
      const x = 40 + i * 95 + ((i * 37) % 30);
      hills.circle(x, 548, 34 + ((i * 13) % 18)).fill(i % 2 ? '#7fca7c' : '#74c273');
    }
    hills.rect(0, 560, WORLD_W, 160).fill('#74c273');
    this.root.addChild(hills);

    // Rumpun rumput raksasa di kiri-kanan (frame dedaunan)
    const leaves = new Graphics();
    const blade = (bx: number, by: number, tipX: number, tipY: number, w: number, col: string) => {
      leaves
        .moveTo(bx - w, by)
        .quadraticCurveTo(bx - w * 0.4 + (tipX - bx) * 0.4, (by + tipY) / 2, tipX, tipY)
        .quadraticCurveTo(bx + w * 0.4 + (tipX - bx) * 0.55, (by + tipY) / 2 + 12, bx + w, by)
        .closePath()
        .fill(col);
    };
    blade(-10, 730, 40, 330, 46, '#3f8f3f');
    blade(18, 740, 130, 400, 40, '#4ea24a');
    blade(70, 750, 25, 430, 34, '#5cb355');
    blade(1290, 730, 1235, 310, 48, '#3f8f3f');
    blade(1258, 745, 1140, 420, 38, '#4ea24a');
    blade(1220, 752, 1262, 450, 30, '#5cb355');
    this.root.addChild(leaves);

    // Bunga-bunga kecil bergoyang di bukit
    const rngF = mulberry32((this.seed ^ 0xbeef11) >>> 0);
    for (let i = 0; i < 7; i++) {
      const c = new Container();
      const g = new Graphics();
      const col = [0xff8fa3, 0xffd23f, 0xff7a5c, 0xc39bff][i % 4]!;
      const stemH = 40 + rngF() * 34;
      g.moveTo(0, 0).quadraticCurveTo(6, -stemH * 0.5, 0, -stemH).stroke({ width: 5, color: 0x3f8f3f, cap: 'round' });
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        g.circle(Math.cos(a) * 12, -stemH + Math.sin(a) * 12, 9).fill(col);
      }
      g.circle(0, -stemH, 7).fill('#fff3b0').stroke({ width: 2, color: 0xd9a52b });
      c.addChild(g);
      const x = i < 4 ? 190 + i * 105 + rngF() * 30 : 760 + (i - 4) * 120 + rngF() * 30;
      c.position.set(x, 566);
      c.alpha = 0.92;
      this.root.addChild(c);
      this.hillFlowers.push({ c, phase: rngF() * Math.PI * 2 });
    }

    // Serbuk sari melayang (ambient)
    this.root.addChild(this.decor);
    const rngP = mulberry32((this.seed ^ 0x90f00d) >>> 0);
    for (let i = 0; i < 16; i++) {
      const g = new Graphics();
      const r = 2 + rngP() * 3;
      g.circle(0, 0, r).fill({ color: 0xfff6c9, alpha: 0.75 });
      g.circle(-r * 0.3, -r * 0.3, r * 0.4).fill({ color: 0xffffff, alpha: 0.8 });
      const x = rngP() * WORLD_W;
      const y = 120 + rngP() * 420;
      g.position.set(x, y);
      g.alpha = 0.35 + rngP() * 0.45;
      this.decor.addChild(g);
      this.pollen.push({
        g,
        x,
        y,
        vx: (rngP() - 0.5) * 16,
        vy: -4 - rngP() * 8,
        phase: rngP() * Math.PI * 2,
      });
    }
  }

  // ===== Terrain =====
  rebuildTerrain(grid: Uint8Array): void {
    const g = this.terrainG;
    const d = this.terrainDetail;
    g.clear();
    d.clear();

    for (let cx = 0; cx < GRID_W; cx++) {
      // cari baris teratas solid di kolom ini (untuk gradasi kedalaman)
      let topRow = -1;
      for (let cy = 0; cy < GRID_H; cy++) {
        if (grid[cy * GRID_W + cx] === 1) {
          topRow = cy;
          break;
        }
      }
      if (topRow < 0) continue;

      let runType = 0;
      let runStart = 0;
      for (let cy = 0; cy <= GRID_H; cy++) {
        let type = 0;
        if (cy < GRID_H && grid[cy * GRID_W + cx] === 1) {
          const above = cy > 0 && grid[(cy - 1) * GRID_W + cx] === 1;
          if (!above) type = 1; // rumput
          else {
            const depth = cy - topRow;
            type = depth <= 4 ? 2 : depth <= 12 ? 3 : 4;
          }
        }
        if (type !== runType) {
          if (runType !== 0) {
            const x = cx * CELL;
            const y0 = runStart * CELL;
            const h = (cy - runStart) * CELL;
            const col = runType === 1 ? GRASS : runType === 2 ? SOIL_LIGHT : runType === 3 ? SOIL_MID : SOIL_DEEP;
            g.rect(x, y0, CELL, h).fill(col);
          }
          runType = type;
          runStart = cy;
        }
      }
    }

    // Detail: highlight rumput, lip rumput gelap, helai rumput, kerikil
    let prevGrass = false;
    for (let cx = 0; cx < GRID_W; cx++) {
      let topRow = -1;
      for (let cy = 0; cy < GRID_H; cy++) {
        if (grid[cy * GRID_W + cx] === 1) {
          topRow = cy;
          break;
        }
      }
      if (topRow < 0) {
        prevGrass = false;
        continue;
      }
      for (let cy = 0; cy < GRID_H; cy++) {
        const idx = cy * GRID_W + cx;
        if (grid[idx] !== 1) {
          prevGrass = false;
          continue;
        }
        const solidAbove = cy > 0 && grid[(cy - 1) * GRID_W + cx] === 1;
        const x = cx * CELL;
        const y = cy * CELL;
        if (!solidAbove) {
          // highlight rumput di tepi atas
          d.rect(x, y, CELL, 3).fill(GRASS_LIGHT);
          d.rect(x, y + CELL - 2.5, CELL, 2.5).fill({ color: GRASS_DARK, alpha: 0.85 });
          // helai rumput kecil di beberapa kolom (hanya jika atasnya kosong & bukan di bawah platform)
          const h1 = hash2(cx, 0, this.seed);
          if (h1 < 0.38) {
            const hx = x + 1 + (h1 / 0.38) * 5;
            const hh = 5 + h1 * 12;
            d.moveTo(hx, y + 2).lineTo(hx - 4, y - hh).stroke({ width: 3, color: GRASS_DARK, cap: 'round' });
            d.moveTo(hx + 3, y + 2).lineTo(hx + 5, y - hh * 0.8).stroke({ width: 2.5, color: GRASS_LIGHT, cap: 'round' });
          }
          // bunga kecil sesekali
          const fb = hash2(cx, 99, this.seed);
          if (fb < 0.035) {
            const fx = x + 4;
            const fy = y - 16;
            d.moveTo(fx, y).lineTo(fx, fy).stroke({ width: 2.5, color: GRASS_DARK, cap: 'round' });
            d.circle(fx, fy, 4.5).fill(fb < 0.017 ? '#ffd23f' : '#ff8fa3');
            d.circle(fx, fy, 2).fill('#fff6d6');
          }
          prevGrass = true;
        } else {
          // kerikil & akar di dalam tanah
          const hp = hash2(cx, cy, this.seed);
          if (hp < 0.045) {
            const px = x + 2 + hp * 80;
            const py = y + 2 + hash2(cx, cy + 7, this.seed) * 4;
            d.circle(px % (x + 7) < 4 ? px : x + 4, py, 1.6 + hp * 22).fill({ color: hp < 0.022 ? SOIL_LIGHT : SOIL_DEEP, alpha: 0.75 });
          }
        }
      }
    }
  }

  update(dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    this.t += dt;
    this.sunRays.rotation += dt * 0.1;

    for (const cl of this.clouds) {
      cl.x += cl.speed * dt;
      if (cl.x > WORLD_W + 190) cl.x = -190;
      cl.c.position.x = cl.x;
      cl.c.position.y = cl.y + Math.sin(this.t * 0.4 + cl.speed) * 3;
    }

    for (const f of this.hillFlowers) {
      f.c.rotation = Math.sin(this.t * 1.6 + f.phase) * 0.07;
    }

    for (const p of this.pollen) {
      p.x += (p.vx + Math.sin(this.t * 0.9 + p.phase) * 9) * dt;
      p.y += p.vy * dt;
      if (p.y < 60) {
        p.y = 560;
        p.x = (p.x + 370) % WORLD_W;
      }
      if (p.x < -20) p.x = WORLD_W + 10;
      if (p.x > WORLD_W + 20) p.x = -10;
      p.g.position.set(p.x, p.y);
      p.g.alpha = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(this.t * 2 + p.phase));
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
