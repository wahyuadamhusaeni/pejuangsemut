# Pejuang Semut v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web game turn-based artillery 2D "Pejuang Semut" (remake Perjuangan Semut) dengan PvE bot, ekspedisi, PvP online, progresi, toko, kustomisasi, serikat, dan papan peringkat.

**Architecture:** Modul simulasi deterministik murni di `shared/` dipakai bersama client (PvE lokal & animasi) dan server (wasit PvP). Client memakai PixiJS v8 untuk arena/animasi dan DOM overlay untuk menu/HUD. Server Node + `ws` menyediakan PvP, serikat, dan leaderboard dengan persistensi JSON.

**Tech Stack:** TypeScript, Vite 8, PixiJS v8.24, Vitest, Node 24 (`ws`), `@fontsource/baloo-2`.

## Global Constraints

- World 1280×720, grid terrain 160×90 sel (8 px), HP dasar 100, timer giliran 30 s, grace animasi 5 s, reconnect grace 20 s.
- Simulasi `shared/` murni (tanpa DOM/RNG), fixed timestep 1/120 s, import berekstensi `.ts`, hanya sintaks TS yang bisa di-eras (tanpa enum/namespace/parameter properties).
- Angka gameplay (senjata, kosmetik, progresi) hanya didefinisikan di `shared/`.
- Tidak ada aset eksternal berhak cipta; semua grafis prosedural, audio disintesis WebAudio.
- UI berbahasa Indonesia; warna cerah kartun chibi.

---

### Task 1: Scaffold proyek

**Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `README.md`

- [ ] Inisialisasi npm + install `pixi.js`, `ws`, `@fontsource/baloo-2`, `@fontsource/nunito`; dev: `vite`, `typescript`, `vitest`, `@types/ws`, `@types/node`.
- [ ] Script: `dev` (vite + node server via concurrently sederhana / dua terminal), `dev:client`, `dev:server`, `build`, `start`, `test`, `typecheck`.
- [ ] Vite root proyek, proxy `/api` & `/ws` ke `http://localhost:8787`, output `dist/`.
- [ ] Verifikasi: `npm run typecheck` dan `npx vite build` sukses dengan halaman placeholder.

### Task 2: Shared data & terrain

**Files:** `shared/types.ts`, `shared/weapons.ts`, `shared/cosmetics.ts`, `shared/progress.ts`, `shared/terrain.ts`, `tests/shared.data.test.ts`

**Interfaces (Produces):**
- `WEAPONS: Record<WeaponId, WeaponDef>`, `WEAPON_ORDER: WeaponId[]`, `DEFAULT_LOADOUT`, `weaponDamage(id, refine)`, `refineCost(level)`, `MAX_REFINE = 10`.
- `COSMETICS` (hats, glasses, scarves, colors) + `DEFAULT_COSMETIC`.
- `expToNext(level)`, `applyBattleRewards(profile, {exp, coins, ...})`, `defaultProfile()`, `sanitizeProfile(raw)`.
- `generateTerrain(seed): Uint8Array`, `isSolid(grid, cx, cy)`, `carveTerrain(grid, x, y, r)`, `groundYAt(grid, x)`, `spawnPoints(grid)`.
- [ ] Test: terrain deterministik & punya tanah di kedua sisi; carve mengurangi sel; rumus damage refine; sanitize profil korup.

### Task 3: Shared simulasi & bot

**Files:** `shared/sim.ts`, `shared/bot.ts`, `tests/shared.sim.test.ts`, `tests/shared.bot.test.ts`

**Interfaces (Produces):**
- `simulateShot(input: ShotInput): ShotResult` — input `{grid, ants, wind, shot, arena?}`; hasil `{traces, explosions, hpEvents, carves, antMoves, finalGrid, ants, winner}`.
- `chooseBotShot(ctx: BotContext): Shot` — `ctx {difficulty, grid, self, foe, wind, ammo, turn}`.
- `createMatchState(seed, p1, p2)` → state awal (grid, ants, wind, ammo, turn) + helper `nextWind(seed, turn)`.
- [ ] Test: balistik mengenai target pada sudut/power diketahui; damage falloff; cluster 3 bom; carve; knockback/jatuh/ring-out; menang/seri; bot valid & sulit lebih akurat dari mudah.

### Task 4: Client foundation & menu

**Files:** `client/main.ts`, `client/styles.css`, `client/profile.ts`, `client/ui/dom.ts`, `client/ui/toast.ts`, `client/ui/screens.ts`, `client/game/audio.ts`, `client/ui/menu.ts`

- [ ] Load font Baloo 2/Nunito, layout app shell + layar menu utama (judul, tombol Latihan, Ekspedisi, PvP Online, Toko, Kustomisasi, Serikat, Peringkat, Profil, Pengaturan).
- [ ] `profile.ts`: load/save localStorage (`ps_profile_v1`), reward helpers, reset.
- [ ] `audio.ts`: WebAudio synth SFX (klik, tembak, ledakan, koin, menang, kalah) + mute.
- [ ] Verifikasi: halaman memuat menu tanpa error console.

### Task 5: Battle scene Pixi + PvE

**Files:** `client/game/battleScene.ts`, `client/game/antArt.ts`, `client/game/arenaView.ts`, `client/game/fx.ts`, `client/ui/battleHud.ts`, `client/game/battleLocal.ts`

- [ ] `arenaView`: langit, matahari, awan, bukit, terrain Graphics dari grid, dekorasi.
- [ ] `antArt`: semut chibi prosedural + aksesori + animasi (idle, bidik, senang, kena, KO) + nama/HP.
- [ ] `battleHud` (DOM): HP, angin, sudut/power, kartu senjata/ammo, timer, menyerah, umpan balik giliran.
- [ ] Kontrol bidik: drag mouse/touch di canvas (tarik ke belakang = sudut & power), panah kiri/kanan & atas/bawah untuk fine-tune, tahan Spasi/klik tombol Tembak untuk charge, lepas = tembak; garis bantu lintasan parsial; prediksi angin.
- [ ] `battleLocal`: state machine giliran pemain ↔ bot, animasi trace/ledakan/knockback, hasil menang/kalah/seri, reward ke profil.
- [ ] Verifikasi: PvE vs bot bisa diselesaikan sampai layar hasil; tidak ada error console.

### Task 6: Server PvP + REST + persistensi

**Files:** `server/index.ts`, `server/store.ts`, `server/rooms.ts`, `server/match.ts`, `tests/server.test.ts`

- [ ] `store.ts`: JSON DB (`players`, `guilds`), upsert player, rating ELO, guild CRUD/join/leave, poin serikat, atomic write.
- [ ] REST: `/api/health`, `/api/leaderboard`, `/api/guilds` (GET/POST), `/api/guilds/:id`, `/api/guilds/:id/join|leave`, `/api/players/sync`.
- [ ] `rooms.ts` + `match.ts`: quick match queue, room code 5 huruf, match state dengan ammo/HP/wind/turn, validasi shoot, timeout pass, rematch, reconnect grace 20 s, forfeit.
- [ ] WS `/ws`: `queue`, `createRoom`, `joinRoom`, `shoot`, `rematch`, `resume`, `leaveRoom`, `cancelQueue`; broadcast `queued`, `roomCreated`, `roomJoined`, `matchStart`, `turnStart`, `shotResolved`, `turnPassed`, `matchEnd`, `opponentLeft`, `errorMsg`.
- [ ] Static file serving `dist/` di produksi.
- [ ] Test integrasi: dua client WS main penuh, giliran invalid ditolak, ammo, matchEnd + rating, REST guild & leaderboard.

### Task 7: Client online & layar progresi

**Files:** `client/net/socket.ts`, `client/game/battleOnline.ts`, `client/ui/battleOnline.ts`, `client/ui/pvp.ts`, `client/ui/shop.ts`, `client/ui/customize.ts`, `client/ui/expedition.ts`, `client/ui/guild.ts`, `client/ui/leaderboard.ts`, `client/ui/profileScreen.ts`, `client/data/expedition.ts`

- [ ] `battleOnline`: kirim `shoot` ke server, animasi dari `shotResolved`, timer server, reconnect notice, rematch, hasil + kirim reward/rating.
- [ ] `pvp.ts`: input nama, pilih loadout, Cari Lawan, Buat Room, Gabung Room, status antrean, kode room.
- [ ] `shop.ts`: beli senjata (syarat level), refine +1..+10, beli & pasang kosmetik.
- [ ] `customize.ts`: preview semut live + pilih kosmetik & loadout (maks 3).
- [ ] `expedition.ts`: 5 tahap boss dengan progres tersimpan, masuk battle PvE dengan modifier boss.
- [ ] `guild.ts` & `leaderboard.ts`: daftar serikat, buat/gabung/keluar, detail anggota, papan peringkat pemain & serikat.
- [ ] `profileScreen.ts`: statistik, EXP bar, reset profil; pengaturan suara.
- [ ] Verifikasi: dua tab browser bisa PvP; semua layar terbuka tanpa error.

### Task 8: Polish, build, dokumentasi

- [ ] Efek game feel (screen shake, hit stop, partikel, floating damage, slow-mo kematian), responsif mobile, empty/loading/error state.
- [ ] `npm test` (semua hijau), `npm run typecheck`, `npm run build`, smoke test `npm start` + HTTP check.
- [ ] E2E browser (Playwright bila tersedia; kalau tidak, smoke test HTTP + WS).
- [ ] README: cara jalan, kontrol, fitur, struktur, deploy.
