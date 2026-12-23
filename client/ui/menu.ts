import type { App } from '../app.ts';
import { getOnlineMeta, getProfile } from '../profile.ts';
import { audio } from '../game/audio.ts';
import { expBar } from './common.ts';
import { fmt, h } from './dom.ts';
import { openModal } from './modal.ts';
import { openPracticeModal } from './practice.ts';
import { toast } from './toast.ts';

function showHelpModal(): void {
  const rules: { icon: string; title: string; text: string }[] = [
    { icon: '🎯', title: 'Tujuan', text: 'Habiskan HP semut lawan (100 HP) atau buat dia terlempar keluar arena. Giliran bergantian, 30 detik per giliran.' },
    { icon: '🖱️', title: 'Membidik', text: 'Tarik ke belakang dari semutmu lalu lepas untuk menembak. Bisa juga pakai tombol sudut/power, tombol panah/WASD, atau tahan Spasi / tombol TEMBAK untuk mengisi power.' },
    { icon: '🌬️', title: 'Angin', text: 'Indikator angin di atas layar mendorong proyektil ke kiri atau kanan. Arahkan bidikan sedikit melawan angin untuk tembakan jitu.' },
    { icon: '🔫', title: 'Senjata', text: 'Bawa maksimal 3 senjata. Meriam Kayu amunisinya tak terbatas; roket, granat, mortir, hujan peluru, dan Kutuk Halilintar amunisinya terbatas. Refine menambah +4% damage per level (maks +10).' },
    { icon: '💰', title: 'Hadiah', text: 'Menang atau kalah tetap dapat koin & EXP. Pakai koin di Warung Semut untuk senjata baru, refine, dan kosmetik. Selesaikan Ekspedisi tahap 5 untuk membuka Kutuk Halilintar!' },
    { icon: '🌐', title: 'PvP Online', text: 'Quick Match mencari lawan acak, atau buat/gabung room privat dengan kode 5 huruf. Rating ELO (mulai 1000). Menang menambah +10 poin serikat, kalah mengurangi −5 (minimal 0).' },
  ];
  openModal({
    title: 'Cara Bermain',
    emoji: '📖',
    wide: true,
    body: h(
      'div',
      { class: 'help-body' },
      ...rules.map((r) =>
        h('div', { class: 'help-row' }, h('div', { class: 'help-ic' }, r.icon), h('div', { class: 'help-text' }, h('b', {}, r.title), h('p', {}, r.text))),
      ),
      h('p', { class: 'help-foot' }, '💡 Tips: pemain pertama (semut kiri) menembak lebih dulu. Setelah menembak, giliran berpindah dan angin berubah.'),
    ),
  });
}

export function buildMenu(app: App): HTMLElement {
  const profile = getProfile();
  const meta = getOnlineMeta();

  const soundBtn = h(
    'button',
    { class: 'icon-btn sound-toggle', type: 'button', title: 'Suara aktif / nonaktif', 'aria-label': 'Atur suara' },
    profile.settings.sound ? '🔊' : '🔇',
  );
  soundBtn.addEventListener('click', () => {
    const on = app.toggleSound();
    soundBtn.textContent = on ? '🔊' : '🔇';
    toast(on ? 'Suara diaktifkan 🔊' : 'Suara dimatikan 🔇', 'info', 1500);
  });

  const bigBtn = (kind: string, icon: string, title: string, desc: string, onClick: () => void): HTMLElement =>
    h(
      'button',
      { class: `menu-big-btn big-${kind}`, type: 'button', onClick },
      h('span', { class: 'mbb-icon', 'aria-hidden': 'true' }, icon),
      h('span', { class: 'mbb-text' }, h('span', { class: 'mbb-title' }, title), h('span', { class: 'mbb-desc' }, desc)),
      h('span', { class: 'mbb-arrow', 'aria-hidden': 'true' }, '▶'),
    );

  const tile = (kind: string, icon: string, title: string, desc: string, onClick: () => void): HTMLElement =>
    h(
      'button',
      { class: `menu-tile tile-${kind}`, type: 'button', onClick },
      h('span', { class: 'tile-icon', 'aria-hidden': 'true' }, icon),
      h('span', { class: 'tile-text' }, h('span', { class: 'tile-title' }, title), h('span', { class: 'tile-desc' }, desc)),
    );

  const root = h(
    'div',
    { class: 'menu' },
    h(
      'header',
      { class: 'menu-top' },
      h(
        'div',
        { class: 'menu-brand' },
        h('span', { class: 'brand-ant', 'aria-hidden': 'true' }, '🐜'),
        h(
          'div',
          { class: 'brand-text' },
          h('span', { class: 'brand-title' }, 'Pejuang Semut'),
          h('span', { class: 'brand-sub' }, 'Turnamen tembak semut paling seru di taman!'),
        ),
      ),
      h(
        'div',
        { class: 'menu-top-right' },
        h('span', { class: 'pill pill-level' }, h('span', { class: 'js-level' }, `Lv.${profile.level}`)),
        h('span', { class: 'pill pill-coin' }, h('span', { class: 'pill-ic' }, '🪙'), h('span', { class: 'js-coins' }, fmt(profile.coins))),
        soundBtn,
      ),
    ),
    h(
      'main',
      { class: 'menu-content' },
      h(
        'section',
        { class: 'menu-hero' },
        h('div', { class: 'menu-kicker' }, '🐜 Game tembak-menembak semut klasik, kini di browser!'),
        h('h1', { class: 'menu-title' }, h('span', {}, 'Pejuang '), h('span', { class: 'menu-title-accent' }, 'Semut')),
        h(
          'p',
          { class: 'menu-tagline' },
          'Atur sudut, isi power, perhitungkan angin — lalu BOOM! Kalahkan bot, taklukkan 5 bos ekspedisi, dan tantang semut lain di PvP online.',
        ),
        h(
          'div',
          { class: 'menu-profile-card' },
          h('div', { class: 'mpc-avatar', 'aria-hidden': 'true' }, '🐜'),
          h(
            'div',
            { class: 'mpc-info' },
            h(
              'div',
              { class: 'mpc-row' },
              h('b', { class: 'mpc-name js-name' }, profile.name),
              h('span', { class: 'mpc-lv js-level' }, `Lv.${profile.level}`),
            ),
            expBar(),
            h(
              'div',
              { class: 'mpc-meta' },
              h('span', { class: 'mpc-rating' }, `🏅 Rating PvP: ${meta.rating}`),
              meta.guildTag ? h('span', { class: 'mpc-guild' }, `🛡️ [${meta.guildTag}] ${meta.guildName ?? 'Serikat'}`) : null,
            ),
          ),
        ),
        h(
          'div',
          { class: 'menu-primary-row' },
          bigBtn('bot', '⚔️', 'Latihan vs Bot', '3 level kesulitan — seru buat pemanasan', () => {
            audio.click();
            openPracticeModal(app);
          }),
          bigBtn('pvp', '🌐', 'PvP Online', 'Quick Match atau tantang teman lewat kode room', () => {
            audio.click();
            app.openPvp();
          }),
        ),
      ),
      h(
        'section',
        { class: 'menu-grid' },
        tile('expedition', '🗺️', 'Ekspedisi', '5 bos menanti. Rebut Kutuk Halilintar!', () => {
          audio.click();
          app.openExpedition();
        }),
        tile('custom', '🎨', 'Kustomisasi', 'Ganti nama, atur loadout, topi & warna semut.', () => {
          audio.click();
          app.openCustomize();
        }),
        tile('shop', '🛒', 'Warung Semut', 'Beli senjata, refine sampai +10, dan kosmetik.', () => {
          audio.click();
          app.openShop('weapons');
        }),
        tile('guild', '🛡️', 'Serikat', 'Buat atau gabung serikat, kumpulkan poin.', () => {
          audio.click();
          app.openGuild();
        }),
        tile('rank', '🏆', 'Papan Peringkat', 'Top 50 semut & top 20 serikat terhebat.', () => {
          audio.click();
          app.openLeaderboard();
        }),
        tile('profile', '👤', 'Profil', 'Lihat statistik, atur suara, reset profil.', () => {
          audio.click();
          app.openProfile();
        }),
      ),
      h(
        'div',
        { class: 'menu-links' },
        h(
          'button',
          {
            class: 'link-btn',
            type: 'button',
            onClick: () => {
              audio.click();
              showHelpModal();
            },
          },
          '❓ Cara Bermain',
        ),
      ),
    ),
    h('footer', { class: 'menu-footer' }, 'Progres tersimpan otomatis di browser • Dibuat dengan PixiJS v8 • v1.0'),
  );

  return root;
}
