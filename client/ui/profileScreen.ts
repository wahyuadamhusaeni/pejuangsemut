import type { App } from '../app.ts';
import { EXPEDITION_STAGES } from '../../shared/expedition.ts';
import { getOnlineMeta, getProfile, resetProfile, setProfileName } from '../profile.ts';
import { AntPreview } from '../game/antPreview.ts';
import { audio } from '../game/audio.ts';
import { expBar, panelShell, statCard } from './common.ts';
import { fmt, h } from './dom.ts';
import { confirmDialog, promptDialog } from './modal.ts';
import { toast } from './toast.ts';

export function buildProfilePanel(app: App): HTMLElement {
  let preview: AntPreview | null = null;
  let destroyed = false;

  const previewMount = h('div', { class: 'ant-preview-mount' });
  const nameEl = h('div', { class: 'cust-name js-name' }, getProfile().name);
  const metaEl = h('div', { class: 'cust-meta' });

  const refreshMeta = () => {
    const p = getProfile();
    const joined = new Date(p.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    metaEl.textContent = `Lv.${p.level} • 🪙 ${fmt(p.coins)} koin • Bergabung ${joined}`;
  };

  const renameBtn = h(
    'button',
    {
      class: 'btn btn-secondary btn-sm',
      type: 'button',
      onClick: async () => {
        audio.click();
        const next = await promptDialog({
          title: 'Ubah Nama Semut',
          emoji: '✏️',
          label: 'Nama panggilanmu (maks 16 karakter)',
          value: getProfile().name,
          maxLength: 16,
          hint: 'Nama ini tampil di pertempuran PvE, PvP, dan papan peringkat.',
        });
        if (next === null) return;
        const clean = setProfileName(next);
        nameEl.textContent = clean;
        toast('Nama berhasil diubah!', 'success');
        audio.buy();
      },
    },
    '✏️ Ubah Nama',
  );

  const customizeBtn = h(
    'button',
    {
      class: 'btn btn-primary btn-sm',
      type: 'button',
      onClick: () => {
        audio.click();
        app.openCustomize();
      },
    },
    '🎨 Kustomisasi',
  );

  // ===== Statistik =====
  const statsBox = h('div', { class: 'profile-stats' });
  const renderStats = () => {
    const p = getProfile();
    const s = p.stats;
    const acc = s.shots > 0 ? `${Math.round((s.hits / Math.max(1, s.shots)) * 100)}%` : '—';
    const totalGames = s.wins + s.losses + s.draws;
    const winRate = totalGames > 0 ? `${Math.round((s.wins / totalGames) * 100)}%` : '—';
    const cleared = EXPEDITION_STAGES.filter((st) => s.expeditionsCleared.includes(st.id)).length;
    statsBox.replaceChildren(
      statCard('🏆', 'Kemenangan', fmt(s.wins), 'sc-green'),
      statCard('💀', 'Kekalahan', fmt(s.losses), 'sc-red'),
      statCard('📊', 'Rasio Menang', winRate, 'sc-blue'),
      statCard('🤝', 'Seri', fmt(s.draws), 'sc-yellow'),
      statCard('🎯', 'Akurasi', acc, 'sc-orange'),
      statCard('⚔️', 'Total Tembakan', fmt(s.shots), 'sc-purple'),
      statCard('🌐', 'PvP (M/K)', `${fmt(s.pvpWins)} / ${fmt(s.pvpLosses)}`, 'sc-blue'),
      statCard('🗺️', 'Ekspedisi', `${cleared} / ${EXPEDITION_STAGES.length}`, 'sc-green'),
    );
  };

  // ===== Kartu online =====
  const onlineBox = h('section', { class: 'profile-section' });
  const renderOnline = () => {
    const meta = getOnlineMeta();
    onlineBox.replaceChildren(
      h('h3', { class: 'cust-section-title' }, '🌐 Status Online'),
      h(
        'div',
        { class: 'profile-online' },
        h('div', { class: 'po-item' }, h('span', { class: 'po-ic' }, '🏅'), h('div', {}, h('small', {}, 'Rating PvP'), h('b', {}, fmt(meta.rating)))),
        h(
          'div',
          { class: 'po-item' },
          h('span', { class: 'po-ic' }, '🛡️'),
          h('div', {}, h('small', {}, 'Serikat'), h('b', {}, meta.guildTag ? `[${meta.guildTag}] ${meta.guildName ?? 'Serikat'}` : 'Belum punya serikat')),
        ),
      ),
      h(
        'div',
        { class: 'profile-online-actions' },
        h(
          'button',
          {
            class: 'btn btn-secondary btn-sm',
            type: 'button',
            onClick: () => {
              audio.click();
              app.openGuild();
            },
          },
          '🛡️ Kelola Serikat',
        ),
        h(
          'button',
          {
            class: 'btn btn-secondary btn-sm',
            type: 'button',
            onClick: () => {
              audio.click();
              app.openLeaderboard();
            },
          },
          '🏆 Papan Peringkat',
        ),
      ),
    );
  };

  // ===== Pengaturan =====
  const soundBtn = h('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, '');
  const updateSoundBtn = () => {
    const on = getProfile().settings.sound;
    soundBtn.textContent = on ? '🔊 Suara: Aktif' : '🔇 Suara: Mati';
  };
  soundBtn.addEventListener('click', () => {
    const on = app.toggleSound();
    updateSoundBtn();
    toast(on ? 'Suara diaktifkan 🔊' : 'Suara dimatikan 🔇', 'info', 1500);
  });

  const resetBtn = h(
    'button',
    {
      class: 'btn btn-danger btn-sm',
      type: 'button',
      onClick: async () => {
        audio.click();
        const ok = await confirmDialog({
          title: 'Reset Profil?',
          emoji: '⚠️',
          message: 'Semua progres lokal akan dihapus: level, EXP, koin, senjata, refine, kosmetik, dan pencapaian ekspedisi. Tindakan ini tidak bisa dibatalkan!',
          confirmText: 'Ya, hapus semua',
          cancelText: 'Batal',
          danger: true,
        });
        if (!ok || destroyed) return;
        resetProfile();
        audio.setEnabled(true);
        audio.startMusic();
        audio.pop();
        toast('Profil direset. Mulai petualangan baru! 🐜', 'success');
        app.openProfile();
      },
    },
    '🗑️ Reset Profil',
  );

  const settingsBox = h(
    'section',
    { class: 'profile-section' },
    h('h3', { class: 'cust-section-title' }, '⚙️ Pengaturan'),
    h(
      'div',
      { class: 'profile-settings' },
      h('div', { class: 'ps-row' }, h('div', {}, h('b', {}, 'Efek Suara & Musik'), h('small', {}, 'Semua suara disintesis langsung di browser.')), soundBtn),
      h('div', { class: 'ps-row' }, h('div', {}, h('b', {}, 'Reset Profil'), h('small', {}, 'Hapus progres lokal dan mulai dari awal.')), resetBtn),
    ),
  );

  const root = panelShell(
    {
      title: 'Profil Semut',
      emoji: '👤',
      subtitle: 'Statistik, pencapaian, dan pengaturan akunmu.',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    h(
      'div',
      { class: 'profile-layout' },
      h(
        'div',
        { class: 'profile-card preview-panel' },
        previewMount,
        nameEl,
        metaEl,
        expBar(),
        h('div', { class: 'profile-actions' }, renameBtn, customizeBtn),
        h('p', { class: 'cust-tip' }, '💡 Progres tersimpan otomatis di browser ini. Main di perangkat lain akan memakai profil baru.'),
      ),
      h(
        'div',
        { class: 'profile-right' },
        h('section', { class: 'profile-section' }, h('h3', { class: 'cust-section-title' }, '📊 Statistik Pertempuran'), statsBox),
        onlineBox,
        settingsBox,
      ),
    ),
  );

  app.addPanelCleanup(() => {
    destroyed = true;
    preview?.destroy();
    preview = null;
  });

  AntPreview.create(previewMount, getProfile().cosmetic, 250)
    .then((pv) => {
      if (destroyed) {
        pv.destroy();
        return;
      }
      preview = pv;
    })
    .catch(() => undefined);

  refreshMeta();
  renderStats();
  renderOnline();
  updateSoundBtn();
  return root;
}
