# Pejuang Semut — Design Spec (v1)

Tanggal: 2026-12-22
Status: Disetujui user

## 1. Latar Belakang

"Pejuang Semut" adalah remake web dari game Facebook jadul **Perjuangan Semut**
(`apps.facebook.com/idant_wars`, penerbit Boyaa, era warnet ~2010–2015): game
turn-based artillery 2D ala Gunbound/Worms dengan karakter semut imut. Pemain
bergiliran membidik sudut & kekuatan tembakan, memakai berbagai senjata, dan
bertahan sampai semut lawan KO.

Visi v1: menghadirkan kembali rasa nostalgia itu sebagai **web game** modern
(PixiJS v8 + Vite + TypeScript) dengan mode PvE (bot & ekspedisi) dan PvP online,
progresi, toko/refine, kustomisasi, serikat, dan papan peringkat. Semua grafis
dibuat prosedural (tanpa aset pihak ketiga berhak cipta).

## 2. Tujuan & Kriteria Sukses

- Bisa dimainkan langsung di browser desktop & mobile tanpa install.
- Satu pertandingan PvE/PvP selesai dalam 2–5 menit dan terasa responsif.
- PvP online sinkron antara dua browser (server autoritatif memakai simulasi bersama).
- Progres pemain (level, koin, senjata, kosmetik, ekspedisi) tersimpan di browser.
- Data online (rating, serikat, papan peringkat) tersimpan di server.
- `npm run dev` menjalankan client + server; `npm run build && npm start` menyajikan semuanya dari satu port.

## 3. Gameplay Inti

- **Arena**: dunia mikro 2D side-view, world 1280×720 unit, terrain grid 160×90 sel (8 px/sel) yang bisa hancur.
- **Pemain**: 1 semut per pemain, HP dasar 100. Giliran bergantian, pemain pertama = P1 (kiri).
- **Bidikan**: sudut 0–90° (0 = horizontal ke arah lawan, 90 = vertikal), power 0–100, angin acak per giliran (−10..+10).
- **Fisika**: proyektil dengan gravitasi + akselerasi angin; bertabrakan dengan terrain, semut, atau keluar arena. Ledakan: damage falloff linier, carve terrain, knockback, semut bisa jatuh dan tersingkir bila keluar arena.
- **Giliran**: timer 30 detik (server). Lewat waktu = giliran di-pass. Animasi tembakan diberi grace delay sebelum timer giliran berikutnya mulai.
- **Menang**: lawan HP ≤ 0 atau jatuh keluar arena. Jika kedua semut KO karena satu tembakan → seri.
- **Revisi mekanisme (2026-12-22)**: menambahkan mekanisme khas *Perjuangan Semut* yang sebelumnya belum ada — **jalan kiri/kanan memakai energi** dan **9 tipe serangan yang memakai energi** (lihat §3.3). Satu tembakan per giliran tetap dipertahankan (di game asli satu giliran bisa beberapa tembakan selama energi cukup) sebagai penyederhanaan v1.

### 3.1 Senjata

| ID | Nama | Ammo | Damage dasar | Radius | Catatan | Unlock |
|---|---|---|---|---|---|---|
| `meriam` | Meriam Kayu | ∞ | 30 | 62 | proyektil standar | default |
| `pistol` | Pistol Angin | 3 | 24 | 38 | sangat cepat, gravitasi kecil | level 2 / beli |
| `roket` | Roket Cabai | 3 | 46 | 52 | cepat, damage langsung tinggi | default |
| `granat` | Granat Madu | 2 | 42 | 88 | radius besar | level 3 / beli |
| `mortir` | Mortir Gempur | 2 | 55 | 105 | kawah paling besar | level 4 / beli |
| `hujan` | Hujan Peluru | 1 | 22 × 3 | 50 | pecah jadi 3 bom di puncak lintasan | level 6 / beli |
| `kutuk` | Kutuk Halilintar | 1 | 75 | 120 | ultimate | selesai Ekspedisi tahap 5 / beli mahal |

- Loadout: maksimal 3 senjata per battle (default `meriam`, `roket`, `granat`).
- **Refine** +1..+10: +4% damage per level (pemain). Biaya naik bertahap. Nilai refine dikirim ke server saat PvP dan di-clamp 0..10.
- Semua angka detail berada di `shared/weapons.ts`.

### 3.2 Terrain

- Dibangkitkan deterministik dari `seed` (bukit tanah + beberapa platform daun + cekungan).
- Carve: sel dalam radius ledakan dihapus; semut yang kehilangan pijakan jatuh.
- Render terrain: PixiJS redraw dari grid (gabung run sel vertikal) + layer dekorasi (rumput, bunga, batu).

### 3.3 Energi, Jalan Kaki & Tipe Serangan (mekanisme Perjuangan Semut)

Riset dari blog/komunitas game asli (2010–2014) menunjukkan dua mekanisme inti yang hilang di remake awal:
setiap semut punya **energi** (dasar 240; di game asli skala kecil dipengaruhi "kelincahan") yang habis untuk **berjalan
kiri/kanan** dan untuk **memilih tipe serangan**; banyaknya tipe serangan yang bisa dipakai bergantung pada sisa energi
("baru jalan 5 langkah saja energi langsung habis", "Berjalan Unlimited Free" = cheat energi, tabel biaya tipe serangan
dari panduan komunitas). Keduanya kini diimplementasikan di `shared/energy.ts` & `shared/walk.ts` dan dipakai
client (PvE + prediksi) maupun server (PvP otoritatif).

**Energi**
- `ENERGY_BASE = 240`. Tiap semut punya `energy` & `maxEnergy` di `AntState`.
- Energi **diisi penuh (240) di awal setiap giliran semut yang aktif** — baik setelah tembakan maupun setelah giliran
  di-pass karena waktu habis. Energi tidak terbawa antar giliran; saat match selesai tidak ada pengisian.
- Energi tidak memengaruhi HP.

**Jalan kaki (`shared/walk.ts`)**
- Menahan tombol kiri/kanan (atau tombol HUD ◀ ▶) membuat semut berjalan kontinu: `WALK_SPEED = 144 px/s`,
  satu langkah `WALK_STEP_PX = 8 px` (= 1 sel terrain), memakai `WALK_STEP_ENERGY = 3` energi.
  Energi penuh 240 = 80 langkah = 640 px.
- Setiap langkah mencari permukaan padat di kolom tujuan mulai `ant.y − 16 px`:
  - Tidak ada pijakan sama sekali → **jatuh ring-out** (`hp = 0`, `alive = false`, `y = WORLD_H + 40`), lawan menang.
  - Turun > 24 px dianggap jatuh; bila kecepatan benturan > 650 px/s kena fall damage (maks 12 HP, sama seperti fisika ledakan).
  - Naik/turun ≤ 8 px (1 sel) normal; dinding/tanah yang menabrak badan (`bodyHitsTerrain`) menahan langkah (`block: 'wall'`).
- Batas: `x ∈ [16, 1264]` (`edge`), jarak horizontal minimum dengan lawan 52 px (`enemy`), langkah butuh ≥ 3 energi (`energy`),
  semut mati tidak bisa jalan (`dead`).
- Perintah jalan per pesan `move` dibatasi 20 langkah (`WALK_MAX_STEPS_PER_MSG`); client mengirim batch beberapa langkah per frame.
- Ring-out karena berjalan langsung mengakhiri match dengan alasan `ko` (seri bila kedua semut mati).

**Tipe serangan (`AttackModeId`)** — biaya mengikuti tabel komunitas game asli:

| ID | Nama | Biaya energi | Efek |
|---|---|---|---|
| `normal` | Tembakan Normal | 0 | 1 proyektil, damage ×1 |
| `pow10`..`pow50` | Kekuatan +10%..+50% | 50 / 55 / 70 / 80 / 85 | 1 proyektil, damage ×1.1 .. ×1.5 |
| `peluru1` | Peluru +1 | 110 | 2 proyektil, sudut ±1.5°, damage tiap peluru ×0.65 |
| `peluru2` | Peluru +2 | 110 | 3 proyektil, sudut −2.5°/0°/+2.5°, damage tiap peluru ×0.48 |
| `sebar3` | Sebar 3 | 110 | 3 proyektil menyebar lebar (−9°/0°/+9°), damage tiap peluru ×1/3 (sesuai "dibagi 3" di game asli) |

- Multiplier damage `peluru1`/`peluru2` adalah pilihan balancing remake; `sebar3` mengikuti aturan asli.
- Biaya dipotong dari energi penembak setelah simulasi. Tipe dengan biaya > energi tersisa otomatis nonaktif di HUD
  (server menolak dengan `NO_ENERGY`; mode tidak dikenal → `BAD_MODE`).
- Jika energi tidak cukup untuk mode terpilih (mis. setelah berjalan), pilihan kembali ke `normal`.
- Mode default `normal`; pemain memilih mode lewat chip "TIPE SERANGAN" di HUD sebelum menembak.
- Proyektil utama ganda memakai `modeAngleOffsets(mode)` di `simulateShot`; anak proyektil `hujan` ikut memakai pengali damage mode.
- Bot PvE memakai mode `normal` (belum memilih tipe serangan / berjalan).

## 4. Mode & Fitur

1. **Latihan vs Bot** — 3 kesulitan (Mudah/Normal/Sulit). Bot memakai `shared/bot.ts` (pencarian sudut/power dengan evaluasi simulasi + noise sesuai kesulitan).
2. **Ekspedisi PvE** — 5 tahap berurutan, lawan boss dengan HP & modifier meningkat; reward koin + EXP; tahap 5 membuka `kutuk`.
3. **PvP Online** — Quick Match, Buat Room (kode 5 karakter), Gabung Room, Rematch. Rating ELO (K=32, mulai 1000). Kontribusi poin serikat: menang +10, kalah −5 (minimum 0).
4. **Profil & Progres** — nama, level, EXP, koin, statistik, tahap ekspedisi; localStorage; ada reset profil.
5. **Warung Semut** — beli senjata (syarat level), refine, kosmetik (topi, kacamata, syal, warna badan).
6. **Serikat** — buat/gabung/keluar, tag unik 2–5 huruf, tagline, daftar anggota, poin, papan peringkat serikat. Tanpa chat/guild war di v1.
7. **Papan Peringkat** — top 50 pemain (rating) & top 20 serikat (poin).

### 4.1 Rumus Progresi

- EXP naik level: `100 + (level − 1) × 60`.
- EXP per battle: PvE menang 80 / kalah 30; PvP menang 90 / kalah 35; ekspedisi +40 bonus pada clear pertama.
- Koin: PvE Mudah 60 / Normal 80 / Sulit 110; PvP menang 100 / kalah 40; ekspedisi 150–300 (clear pertama) + 40 saat ulang.
- Harga & nilai kosmetik/senjata ada di `shared/weapons.ts` dan `shared/cosmetics.ts`.

## 5. Arsitektur Teknis

### 5.1 Stack

- **Client**: PixiJS v8 (canvas game), Vite 8, TypeScript ketat, DOM overlay untuk menu/HUD, WebAudio untuk SFX, font bundled via `@fontsource`.
- **Shared**: TypeScript murni tanpa DOM (`shared/`), diimpor oleh client dan server. Node 24 menjalankan TS langsung (erasable syntax, import berekstensi `.ts`).
- **Server**: Node + `ws` (WebSocket) + `http` bawaan; REST JSON kecil; persistensi file JSON (`server/data/db.json`, atomic write).

### 5.2 Struktur Folder

```
package.json, tsconfig.json, vite.config.ts, index.html (client root)
shared/   types.ts, weapons.ts, energy.ts, walk.ts, cosmetics.ts, terrain.ts, sim.ts, bot.ts, progress.ts, expedition.ts
client/   main.ts, app.ts, styles.css, profile.ts, game/ (menuScene, arenaView, antArt, antPreview, fx, audio, battleScreen, battleLocal, battleOnline), ui/ (menu, battleHud, practice, shop, customize, expedition, pvp, guild, leaderboard, profileScreen, result, modal, toast, common, dom), net/ (socket, api)
server/   index.ts, store.ts, gameServer.ts, data/ (runtime, gitignored)
tests/    shared tests + energy-walk + server integration (Vitest)
docs/
```

### 5.3 Simulasi Bersama (`shared/sim.ts`, `shared/walk.ts`, `shared/energy.ts`)

Fungsi murni `simulateShot(input) -> ShotResult`:

- Input: terrain grid, ant states (hp, x, y, energy, maxEnergy), wind, shot `{angle, power, weaponId, mode?, damageMul}`, arena dimensions.
- Mode serangan (`getAttackMode`) menentukan pengali damage & jumlah/offset sudut proyektil utama (`modeAngleOffsets`).
- Fixed timestep 1/120 s; merekam `traces` (proyektil), `explosions` (waktu, posisi, radius, weapon), `carves`, `antMoves` (keyframes jatuh/knockback), `hpEvents`.
- Output: `finalState` (`ants` hp/x/y/energy, terrain grid baru), `winner` (null | 0 | 1 | 'draw').
- `applyShot(state, shooter, shot, extraDamageMul?)`: menjalankan simulasi, mengurangi ammo, memotong energi penembak sebesar biaya mode, memajukan giliran; bila match belum selesai, mengisi penuh energi semut aktif baru (`refillEnergy`). `passTurn(state)` untuk giliran yang dilewati (timeout): maju giliran, angin baru, isi penuh energi semut aktif.
- `stepWalk(grid, ants, idx, dir)` / `walkAnt(grid, ants, idx, dir, steps)`: satu langkah 8 px / batch maks 20 langkah; memutasi `ants[idx]` (posisi, energi, hp/alive saat jatuh); deterministik dan identik di client & server.
- Fungsi murni tanpa RNG & tanpa DOM → deterministik di client & server.

### 5.4 Alur PvE (lokal)

`LocalBattle` membungkus state pertandingan di client:
- Giliran pemain: `BattleScreen` memprediksi langkah kaki secara lokal dengan `stepWalk` (posisi, energi, animasi jalan, debu, SFX) lalu melaporkan `(dir, steps)` ke `LocalBattle` yang menjalankan `walkAnt` pada `MatchState` (sinkron karena input sama). Ring-out saat berjalan → match selesai. Menembak: validasi senjata/ammo/energi mode → `applyShot` → animasi → giliran bot.
- Timeout pemain → `passTurn(state)` (energi bot diisi penuh) → `syncAnts` → giliran bot.
- Giliran bot → `chooseBotShot` (mode normal) → `applyShot` (energi pemain diisi penuh untuk giliran berikutnya) → animasi → giliran pemain.
- Selesai → hasil → update profil lokal.

### 5.5 Alur PvP Online

Pemain terhubung via WebSocket `/ws`:
1. `queue` / `createRoom` / `joinRoom` dengan profil ringkas `{playerId, name, level, guildTag, loadout, upgrades, cosmetics}`.
2. Server membuat match: seed arena, P1/P2, ammo tiap senjata, energi 240 untuk keduanya, rating.
3. `matchStart` → `turnStart {turn, active, wind, deadlineMs}`.
4. Jalan: pemain aktif mengirim `move {dir: -1|1, steps: 1..20}` (client memprediksi lokal lalu mengirim batch langkah per frame). Server memvalidasi giliran (`NOT_YOUR_TURN`), arah & langkah (`BAD_MOVE`), menjalankan `walkAnt`, lalu broadcast `antMoved {player, dir, steps, ant}` (state semut kanonik; `steps` bisa 0 bila terhalang/habis energi). Pemain yang mengirim merekonsiliasi semut sendiri; lawan menganimasikan langkah. Bila ring-out → server langsung `matchEnd` (`reason: 'ko'`).
5. Tembakan: pemain aktif mengirim `shoot {angle, power, weaponId, mode?}`. Server memvalidasi giliran, clamp sudut/power, senjata ada di loadout & ammo > 0, `mode` dikenal (`BAD_MODE`), energi cukup (`NO_ENERGY`), menjalankan `applyShot` (memotong energi mode; bila giliran pindah, mengisi penuh energi pemain berikutnya), lalu broadcast `shotResolved {shot (dengan mode), wind, refine, extraDamageMul, result, nextTurn, matchEnd}`.
6. Client menganimasikan tembakan dari data `shotResolved` (memakai `simulateShot` lokal untuk trace yang sama), lalu menerapkan state kanonik (termasuk energi).
7. Timer habis → server `passTurn` (isi penuh energi semut berikutnya) lalu broadcast `turnPassed {turn, skipped, ants}`; client menyinkronkan `ants`.
8. `matchEnd` → update rating, poin serikat, hadiah; pemain bisa `rematch` (keduanya setuju, giliran pertama bergantian).
9. Disconnect: grace 20 detik untuk `resume {matchId, playerId}`; jika tidak kembali, lawan menang forfeit. `stateSync` menyertakan energi semut.

Pesan divalidasi ketat (tipe, panjang string, rentang angka). Rate limit ringan per koneksi. Kode error: `NOT_YOUR_TURN`, `NO_AMMO`, `BAD_MODE`, `NO_ENERGY`, `BAD_MOVE`, `NO_MATCH`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `SAME_PLAYER`, `BAD_CODE`, `MATCH_NOT_FOUND`, dsb.

### 5.6 REST API

- `GET /api/health`
- `GET /api/leaderboard` → `{players:[...top50], guilds:[...top20]}`
- `GET /api/guilds` → daftar serikat (poin, anggota, tagline)
- `POST /api/guilds` `{playerId, name, tag, tagline}` → buat serikat
- `POST /api/guilds/:id/join` `{playerId}`, `POST /api/guilds/:id/leave` `{playerId}`
- `GET /api/guilds/:id` → detail + anggota
- `POST /api/players/sync` `{playerId, name}` → upsert pemain, kembalikan profil online (rating, guild)

### 5.7 Visual & Audio

- **Semut chibi prosedural** (Pixi Container): badan 3 ruas, mata besar berkedip, antena melengkung, kaki beranimasi, ekspresi (normal, senang, kena pukulan, KO), aksesori (topi, kacamata, syal), warna badan. Animasi idle bob, squash & stretch saat menembak, knockback, hit flash.
- **Arena**: langit gradien, matahari, awan bergerak, bukit jauh, tanah bertekstur (rumput + tanah), daun platform, genangan air dekoratif. Semua digambar dengan Pixi Graphics; partikel ledakan, asap, percikan, retakan, getar layar (game feel).
- **HUD battle**: HP bar + bar energi tiap pemain, nama + tag serikat, indikator angin, sudut/power, panel jalan ◀ ▶ dengan meter energi, baris chip **TIPE SERANGAN** (biaya & status nonaktif bila energi kurang), kartu senjata + ammo, timer giliran, tombol menyerah, teks bantuan kontrol.
- **Kontrol battle**: tahan `A`/`D` atau `←`/`→` (atau tombol ◀ ▶) untuk jalan; `W`/`S` atau `↑`/`↓` atur sudut; `E`/`Q` atur power; `Shift` = langkah 5; tahan `Spasi`/`Enter` untuk isi power lalu lepas untuk menembak; `1–3` pilih senjata; klik chip untuk tipe serangan; drag arena untuk membidik. Animasi semut berjalan (`AntArt.setWalking`: kaki lebih cepat, badan memantul, menghadap arah langkah) + debu & SFX langkah.
- **Menu**: overlay DOM bergaya kartun chunky (rounded, warna hangat, font Baloo 2/Nunito bundled), responsif mobile.
- **Audio**: WebAudio disintesis (tembakan, ledakan, klik, koin, menang/kalah), tombol mute tersimpan di pengaturan.

## 6. Error Handling & Edge Cases

- Disconnect/timeout PvP seperti §5.5; semua kegagalan jaringan menampilkan pesan dan kembali ke menu dengan aman.
- Server menolak aksi tidak valid tanpa crash; koneksi dengan pesan rusak diputus.
- Room penuh/kode tidak ada → error jelas. Pemain tidak bisa gabung room sendiri.
- localStorage korup/versi lama → migrasi/default aman. Profil tanpa `id` dibuatkan UUID.
- Data server hilang/korup → mulai dari kosong, file ditulis atomik (temp + rename).
- Layar kecil: canvas menyesuaikan (letterbox), kontrol sentuh drag; HUD bawah membungkus baris (senjata → jalan/bidik/tembak → chip tipe serangan yang bisa digeser horizontal).
- Jalan kaki: terhalang dinding/lawan/tepi → langkah berhenti + catatan singkat di HUD; energi habis → berhenti ("Energi habis!"); lawan berjalan masuk jurang → ring-out langsung menang; pada mode online, server tetap otoritatif (ack `antMoved` dengan `steps: 0` menghentikan tahan tombol klien).
- Tipe serangan: energi tidak cukup → chip nonaktif & pilihan jatuh ke `normal`; server menolak dengan `NO_ENERGY`/`BAD_MODE`; klien membatalkan status menembak.
- Mode/energi tidak valid dari klien lama (tanpa field `mode`/`energy`) → dianggap `normal` / 240.

## 7. Testing

- **Unit (Vitest)**: `tests/shared.data.test.ts`, `tests/shared.sim.test.ts` (terrain deterministik, carve, balistik, damage falloff, cluster 3 bom, knockback/fall/ring-out, seri, refine scaling, bot), `tests/energy-walk.test.ts` (tabel biaya & efek 9 mode serangan, multi-proyektil, pengali damage, pengurangan/pengisian energi `applyShot`/`passTurn`, `walkAnt`: langkah & energi, energi habis, dinding/tangga, lawan, tepi, jurang/ring-out, fall damage, batas langkah).
- **Integrasi server (`tests/server.test.ts`)**: dua client WS menyelesaikan match, giliran tidak valid ditolak, ammo berkurang, room code, rematch, REST serikat & leaderboard, timeout pass (dengan konfigurasi waktu pendek) + energi terisi ulang, jalan & tipe serangan via WS (`antMoved` tersinkron, `BAD_MOVE`, `BAD_MODE`, `NO_ENERGY`).
- **E2E browser**: bila Playwright tersedia, uji alur menu → PvE → hasil → toko; jika tidak, verifikasi manual via server lokal + pengecekan HTTP/WS.

## 8. Implementasi Bertahap

1. Scaffold proyek (package.json, tsconfig, vite, index.html), `shared/` lengkap + unit test.
2. Client: Pixi battle scene, semut, arena, HUD, kontrol bidik, efek, audio, PvE vs bot.
3. Server: WS PvP (antrean, room, match, timer, reconnect, rematch), REST serikat/leaderboard, persistensi.
4. Client: menu utama, profil, toko/refine, kustomisasi, ekspedisi, serikat, peringkat, integrasi online.
5. Polish, integration test, E2E, README, build produksi & smoke test.

## 9. Non-Goals (v1)

- Chat, guild war, turnamen, akun/login dengan password, database eksternal, matchmaking berperingkat ketat, skin event.
- Aset resmi Perjuangan Semut (semua original & prosedural).
