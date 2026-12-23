# 🐜 Pejuang Semut

Game tembak-menembak semut **turn-based 2D ala Perjuangan Semut** (Facebook, era 2010-an) — dibuat ulang untuk browser dengan **PixiJS v8**, **Vite**, **TypeScript**, dan **WebSocket**. Semua grafis digambar secara prosedural (chibi kartun colorful) dan semua suara disintesis lewat WebAudio; tidak ada aset pihak ketiga selain font.

![status](https://img.shields.io/badge/versi-v1.0-ffb02e) ![stack](https://img.shields.io/badge/PixiJS-v8-ff5a8a) ![node](https://img.shields.io/badge/Node-24%2B-5fd35a)

## ✨ Fitur

- **Latihan vs Bot** — 3 tingkat kesulitan (Mudah / Normal / Sulit). Bot membidik dengan simulasi lintasan + noise sesuai kesulitan.
- **Ekspedisi PvE** — 5 tahap berurutan melawan bos (Bang Pekerja, Kapten Tentara, Kumbang Badak, Ratu Tawon, Raja Rayap). Clear pertama tiap tahap memberi reward besar; menaklukkan tahap 5 membuka topi **Mahkota Emas** dan senjata ultimate **Kutuk Halilintar**.
- **PvP Online** — Quick Match, room privat dengan kode 5 karakter, dan rematch. Server bertindak sebagai wasit (otoritatif): giliran 30 detik, angin per giliran, amunisi, dan hasil tembakan dihitung di server.
  - Rating **ELO** (K=32, mulai 1000) + papan peringkat.
  - Putus koneksi? Ada masa tenggang 20 detik untuk `resume` sebelum dianggap menyerah.
  - Setelah pertandingan selesai, room ditahan 60 detik agar kedua pemain bisa rematch (giliran pertama bergantian).
- **Energi & Jalan Kaki (mekanisme khas Perjuangan Semut)** — tiap semut punya **240 energi** yang diisi penuh di awal gilirannya. Menahan tombol kiri/kanan membuat semut **berjalan** di atas terrain (8 px per langkah, memakai **3 energi** per langkah; 240 energi = 80 langkah). Jalan ke jurang tanpa pijakan = jatuh ring-out; tebing terlalu tinggi menahan langkah.
- **9 Tipe Serangan** — sebelum menembak, pilih tipe serangan yang juga memakai energi: Normal (gratis), Kekuatan +10%/+20%/+30%/+40%/+50% (50/55/70/80/85), Peluru +1 (110), Peluru +2 (110), dan Sebar 3 (110). Tipe yang biayanya melebihi energi tersisa otomatis nonaktif, jadi banyaknya tipe yang bisa dipakai tergantung energi semut.
- **7 Senjata** — Meriam Kayu, Pistol Angin, Roket Cabai, Granat Madu, Mortir Gempur, Hujan Peluru, Kutuk Halilintar. Loadout maksimal 3 senjata per pertandingan, masing-masing bisa di-**refine hingga +10** (+4% damage per level).
- **Warung Semut** — beli senjata (ada syarat level), refine, dan kosmetik (topi, kacamata, syal, warna badan semut).
- **Kustomisasi** — ganti nama, atur loadout, pasang topi/kacamata/syal, ganti warna badan, dengan pratinjau semut langsung.
- **Serikat (Guild)** — buat/gabung/keluar serikat, tag unik 2–5 huruf, semboyan, daftar anggota, poin serikat (menang PvP +10, kalah −5, minimal 0), dan peringkat serikat.
- **Papan Peringkat** — Top 50 pemain (rating) dan Top 20 serikat (poin).
- **Profil & Progres** — nama, level, EXP, koin, statistik, progres ekspedisi; tersimpan otomatis di `localStorage` (tersedia reset profil).
- **Arena hancur** — terrain (bukit + platform daun) dibangkitkan dari seed, bisa hancur oleh ledakan; semut bisa terlempar, jatuh, atau ring-out.
- **Game feel** — getar layar, partikel ledakan/asap/madu, kilatan, animasi squash & stretch, ekspresi semut (senang, kaget, KO), musik & SFX WebAudio.
- **Responsif** — kontrol keyboard, mouse/sentuh (drag untuk membidik), dan tombol HUD; tata letak menyesuaikan layar kecil.

## 🚀 Menjalankan

**Prasyarat:** Node.js **24+** (server menjalankan file `.ts` langsung tanpa langkah build) dan npm.

```bash
npm install

# Mode pengembangan (server :8787 dengan auto-reload + Vite dev server, proxy /api & /ws)
npm run dev

# Build produksi lalu jalankan satu server (menyajikan dist/ + REST + WebSocket)
npm run build
npm start            # buka http://localhost:8787
```

### Variabel lingkungan (server)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `8787` | Port HTTP + WebSocket |
| `HOST` | `0.0.0.0` | Interface bind |
| `DB_PATH` | `server/data/db.json` | Lokasi file database JSON (ditulis atomik) |

### Skrip npm

| Skrip | Fungsi |
|---|---|
| `npm run dev` | Server (watch) + Vite dev server sekaligus |
| `npm run dev:client` | Vite dev server saja |
| `npm run dev:server` | Server saja (`node --watch`) |
| `npm run build` | Build client ke `dist/` |
| `npm start` | Jalankan server produksi (menyajikan `dist/` + API + WS) |
| `npm test` | Jalankan seluruh test Vitest |
| `npm run typecheck` | `tsc --noEmit` |

## 🎮 Cara Bermain

Habiskan HP lawan (100 HP) atau lempar dia keluar arena. Giliran bergantian, 30 detik per giliran, angin berubah tiap giliran dan mendorong proyektil.

Setiap giliran semut yang aktif mendapat **energi penuh (240)**. Energi dipakai untuk **berjalan** (3 per langkah) dan **tipe serangan**; sisa energi tidak terbawa ke giliran berikutnya. Strategi klasik: jalan dulu untuk mencari posisi, lalu pilih tipe serangan yang pas dengan sisa energi (mis. jalan 20 langkah = −60 energi, sisa 180 masih cukup untuk Pow +50% (85) atau Sebar 3 (110)).

| Aksi | Kontrol |
|---|---|
| Jalan kiri / kanan | Tahan `A` / `D` atau `←` / `→`, atau tahan tombol **◀** / **▶** di HUD (memakai energi) |
| Atur sudut | `W` / `S` atau `↑` / `↓` (tahan `Shift` = langkah 5°) |
| Atur power | `E` (tambah) / `Q` (kurang), tahan `Shift` = langkah 5, atau tombol `−` / `+` di HUD |
| Pilih tipe serangan | Klik chip **TIPE SERANGAN** di HUD (Normal, +10%…+50%, Peluru +1/+2, Sebar 3) |
| Bidik dengan mouse/sentuh | **Tarik ke belakang** dari semutmu di arena lalu lepas (drag) |
| Isi power & tembak | Tahan `Spasi` / `Enter` untuk mengisi power lalu lepas, atau klik/tahan tombol **TEMBAK!** |
| Pilih senjata | `1` `2` `3` atau klik kartu senjata di HUD |
| Tutup dialog | `Esc` |

Tips: saat angin mendorong ke kanan, arahkan bidikan sedikit lebih rendah/kiri, dan sebaliknya. Ledakan menghancurkan tanah — kubu lawan bisa dikikis atau semut bisa dijatuhkan. Jangan jalan ke kawah/jurang: tidak ada pijakan = terjatuh dan langsung kalah!

## 🧱 Arsitektur

```
shared/    Simulasi & data murni (tanpa DOM) — dipakai client DAN server
  weapons.ts, energy.ts (energi & 9 tipe serangan), walk.ts (jalan kaki), cosmetics.ts, terrain.ts, sim.ts, bot.ts, progress.ts, expedition.ts, types.ts
client/    PixiJS v8 + DOM overlay
  main.ts, app.ts (orkestrator), styles.css, profile.ts
  game/    menuScene, arenaView, antArt, antPreview, fx, audio, battleScreen, battleLocal, battleOnline
  ui/      menu, battleHud, practice, shop, customize, expedition, pvp, guild, leaderboard, profileScreen, result, modal, toast, common, dom
  net/     socket.ts (WebSocket auto-reconnect), api.ts (REST)
server/    Node + ws + http
  gameServer.ts (matchmaking, room, match wasit, REST, static), store.ts (DB JSON, ELO, serikat), index.ts
tests/     Vitest: shared.*.test.ts (simulasi & data) + server.test.ts (integrasi REST/WS)
```

- **Satu simulasi deterministik.** `shared/sim.ts` (`simulateShot`, `applyShot`, `createMatch`, `passTurn`) dan `shared/walk.ts` (`stepWalk`, `walkAnt`) adalah fungsi murni tanpa RNG/DOM. Client memakainya untuk PvE lokal, prediksi gerak, & animasi; server memakainya untuk memvalidasi PvP. Client menganimasikan `shotResolved` dari server memakai hasil simulasi yang sama.
- **Server otoritatif** untuk PvP: memvalidasi giliran, perintah `move` (arah ±1, 1–20 langkah per pesan) dijalankan dengan `walkAnt` lalu disiarkan sebagai `antMoved` (termasuk state kanonik semut); memvalidasi `mode` serangan & kecukupan energi (`BAD_MODE`, `NO_ENERGY`), sudut/power (di-clamp 0–90 / 0–100), kepemilikan senjata & amunisi, refine (di-clamp 0–10), menjalankan simulasi, lalu menyiarkan `shotResolved`. Timer giliran, `turnPassed` (termasuk `ants` dengan energi terisi ulang), `matchEnd`, ELO, dan poin serikat dihitung di server.
- **Reconnect:** `GameSocket` menyambung ulang otomatis (backoff ≤ 3 dtk). Saat koneksi pulih di tengah match, client mengirim `resume {matchId, playerId}` dan menerima `stateSync` berisi snapshot terrain, semut, amunisi, dan giliran.
- **Persistensi:** profil pemain di `localStorage`; data online (rating, serikat, leaderboard) di `server/data/db.json` dengan penulisan atomik (temp + rename).

### WebSocket `/ws`

Pesan client: `queue`, `cancelQueue`, `createRoom`, `joinRoom`, `leaveRoom`, `move {dir, steps}`, `shoot {angle, power, weaponId, mode?}`, `rematch`, `resume`, `ping`.
Pesan server: `hello`, `queued`, `roomCreated`, `roomJoined`, `roomLeft`, `roomClosed`, `matchStart`, `antMoved {player, dir, steps, ant}`, `shotResolved`, `turnPassed {..., ants}`, `opponentLeft`, `opponentBack`, `stateSync`, `matchEnd`, `rematchWaiting`, `rematchDeclined`, `errorMsg`, `pong`.

Kode error tambahan: `BAD_MOVE` (perintah jalan tidak valid), `BAD_MODE` (tipe serangan tidak dikenal), `NO_ENERGY` (energi tidak cukup untuk tipe serangan).

### REST API

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/api/health` | Status server, jumlah room & pemain online |
| `GET` | `/api/leaderboard` | Top 50 pemain + Top 20 serikat |
| `GET` | `/api/guilds` | Daftar serikat |
| `POST` | `/api/guilds` | `{playerId, name, tag, tagline}` — buat serikat |
| `GET` | `/api/guilds/:id` | Detail serikat + anggota |
| `POST` | `/api/guilds/:id/join` | `{playerId}` — gabung serikat |
| `POST` | `/api/guilds/:id/leave` | `{playerId}` — keluar serikat |
| `POST` | `/api/players/sync` | `{playerId, name}` — upsert pemain, kembalikan rating & serikat |

## 🧪 Testing

```bash
npm test          # 55 test (4 file)
npm run typecheck
```

- `tests/shared.data.test.ts` — weapons, refine, kosmetik, progres, ekspedisi, profil.
- `tests/shared.sim.test.ts` — determinisme terrain, carve, balistik, falloff damage, cluster, ring-out, seri, bot, dan sinkronisasi `applyShot`.
- `tests/energy-walk.test.ts` — tabel biaya & efek 9 tipe serangan (multi-proyektil, pengali damage), pengurangan/pengisian ulang energi (`applyShot`, `passTurn`), serta jalan kaki (`walkAnt`: langkah & energi, energi habis, dinding/tangga, lawan, tepi arena, jurang/ring-out, fall damage, batas langkah).
- `tests/server.test.ts` — store (ELO, serikat), REST, quick match, room code, jalan & tipe serangan via WebSocket (`antMoved`, validasi `NOT_YOUR_TURN`/`BAD_MOVE`/`BAD_MODE`/`NO_ENERGY`), timeout pass, forfeit, rematch, disconnect/resume, match penuh hingga KO yang disinkronkan dengan simulasi lokal, masa tunggu rematch, rate limit & pesan rusak.

## 📝 Catatan

- Spesifikasi desain: [`docs/superpowers/specs/2026-12-22-pejuang-semut-design.md`](docs/superpowers/specs/2026-12-22-pejuang-semut-design.md). Rencana implementasi: [`docs/superpowers/plans/2026-12-22-pejuang-semut-v1.md`](docs/superpowers/plans/2026-12-22-pejuang-semut-v1.md).
- Proyek ini adalah remake penggemar yang orisinal: tidak memakai nama, logo, karakter, atau aset resmi *Perjuangan Semut*.
- Font: Baloo 2 & Nunito via `@fontsource` (SIL Open Font License).
