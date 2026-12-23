import type { App } from '../app.ts';
import type { GuildDetail, GuildSummary, PlayerView } from '../../server/store.ts';
import { audio } from '../game/audio.ts';
import { apiRequest } from '../net/api.ts';
import { getOnlineMeta, getProfile, setOnlineMeta } from '../profile.ts';
import { panelShell } from './common.ts';
import { fmt, h } from './dom.ts';
import { confirmDialog } from './modal.ts';
import { toast } from './toast.ts';

const MAX_MEMBERS = 20;

interface SyncRes {
  player: PlayerView | null;
}
interface GuildsRes {
  guilds: GuildSummary[];
}
interface GuildRes {
  guild: GuildDetail;
}
interface GuildActionRes {
  guild: GuildDetail;
  player: PlayerView;
}
interface LeaveRes {
  ok: boolean;
  player: PlayerView;
}

function errMsg(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function buildGuildPanel(app: App): HTMLElement {
  const profile = getProfile();
  let destroyed = false;
  let loading = true;
  let error: string | null = null;
  let busy = false;
  let guilds: GuildSummary[] = [];
  let myGuild: GuildDetail | null = null;

  const contentBox = h('div', { class: 'guild-content' });

  async function refresh(showSpinner = true): Promise<void> {
    if (showSpinner) {
      loading = true;
      error = null;
      render();
    }
    try {
      // 1) Sinkronkan data pemain dengan server (sumber kebenaran untuk serikat & rating).
      const sync = await apiRequest<SyncRes>('POST', '/api/players/sync', { playerId: profile.id, name: profile.name });
      if (destroyed) return;
      const me = sync.player;
      if (me) {
        setOnlineMeta({
          rating: me.rating,
          guildId: me.guildId,
          guildTag: me.guildTag,
          guildName: me.guildName,
        });
      }
      // 2) Daftar serikat.
      const listRes = await apiRequest<GuildsRes>('GET', '/api/guilds');
      if (destroyed) return;
      guilds = Array.isArray(listRes.guilds) ? listRes.guilds : [];
      // 3) Detail serikat sendiri (jika ada).
      const meta = getOnlineMeta();
      myGuild = null;
      if (meta.guildId) {
        try {
          const detail = await apiRequest<GuildRes>('GET', `/api/guilds/${encodeURIComponent(meta.guildId)}`);
          if (destroyed) return;
          myGuild = detail.guild;
        } catch (err) {
          // Serikat sudah tidak ada (dibubarkan) → bersihkan meta.
          if ((err as { status?: number }).status === 404) {
            setOnlineMeta({ guildId: null, guildTag: null, guildName: null });
          } else {
            throw err;
          }
        }
      }
      error = null;
    } catch (err) {
      if (destroyed) return;
      error = errMsg(err, 'Gagal memuat data serikat.');
    } finally {
      if (!destroyed) {
        loading = false;
        render();
      }
    }
  }

  async function createGuild(nameInput: HTMLInputElement, tagInput: HTMLInputElement, taglineInput: HTMLInputElement): Promise<void> {
    if (busy) return;
    const name = nameInput.value.trim();
    const tag = tagInput.value.trim().toUpperCase();
    const tagline = taglineInput.value.trim();
    if (name.length < 3 || name.length > 24) {
      toast('Nama serikat harus 3–24 karakter.', 'warn');
      audio.error();
      nameInput.focus();
      return;
    }
    if (!/^[A-Z0-9]{2,5}$/.test(tag)) {
      toast('Tag serikat harus 2–5 huruf/angka, contoh: SMT atau ANT01.', 'warn');
      audio.error();
      tagInput.focus();
      return;
    }
    busy = true;
    try {
      const res = await apiRequest<GuildActionRes>('POST', '/api/guilds', { playerId: profile.id, name, tag, tagline });
      if (destroyed) return;
      setOnlineMeta({
        rating: res.player.rating,
        guildId: res.guild.id,
        guildTag: res.guild.tag,
        guildName: res.guild.name,
      });
      audio.buy();
      toast(`Serikat [${res.guild.tag}] ${res.guild.name} berhasil dibuat! 🎉`, 'success');
      await refresh(false);
    } catch (err) {
      audio.error();
      toast(errMsg(err, 'Gagal membuat serikat.'), 'error');
    } finally {
      busy = false;
    }
  }

  async function joinGuild(guildId: string, guildName: string): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const res = await apiRequest<GuildActionRes>('POST', `/api/guilds/${encodeURIComponent(guildId)}/join`, { playerId: profile.id });
      if (destroyed) return;
      setOnlineMeta({
        rating: res.player.rating,
        guildId: res.guild.id,
        guildTag: res.guild.tag,
        guildName: res.guild.name,
      });
      audio.buy();
      toast(`Kamu bergabung dengan ${guildName} [${res.guild.tag}]! 🛡️`, 'success');
      await refresh(false);
    } catch (err) {
      audio.error();
      toast(errMsg(err, 'Gagal bergabung ke serikat.'), 'error');
      // Data mungkin sudah berubah (mis. sudah punya serikat) → muat ulang.
      await refresh(false);
    } finally {
      busy = false;
    }
  }

  async function leaveGuild(): Promise<void> {
    if (busy || !myGuild) return;
    const isLeader = myGuild.leaderId === profile.id;
    const count = myGuild.members.length;
    const message = isLeader
      ? count <= 1
        ? 'Kamu satu-satunya anggota tersisa. Jika keluar, serikat ini akan dibubarkan.'
        : 'Kamu adalah pemimpin serikat. Kepemimpinan akan otomatis dipindahkan ke anggota dengan rating tertinggi.'
      : 'Kamu masih bisa bergabung lagi nanti, tetapi poin dan posisimu di serikat akan hilang.';
    const ok = await confirmDialog({
      title: 'Keluar dari Serikat?',
      emoji: '🚪',
      message,
      confirmText: 'Ya, keluar',
      cancelText: 'Batal',
      danger: true,
    });
    if (!ok || destroyed) return;
    busy = true;
    try {
      const res = await apiRequest<LeaveRes>('POST', `/api/guilds/${encodeURIComponent(myGuild.id)}/leave`, { playerId: profile.id });
      if (destroyed) return;
      setOnlineMeta({
        rating: res.player?.rating ?? getOnlineMeta().rating,
        guildId: null,
        guildTag: null,
        guildName: null,
      });
      audio.select();
      toast('Kamu telah keluar dari serikat.', 'info');
      await refresh(false);
    } catch (err) {
      audio.error();
      toast(errMsg(err, 'Gagal keluar dari serikat.'), 'error');
    } finally {
      busy = false;
    }
  }

  // ===== Render =====
  function buildNoGuild(): HTMLElement {
    const nameInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'Contoh: Pasukan Semut Merah',
      maxlength: '24',
      autocomplete: 'off',
    }) as HTMLInputElement;
    const tagInput = h('input', {
      class: 'input guild-tag-input',
      type: 'text',
      placeholder: 'SMT',
      maxlength: '5',
      autocomplete: 'off',
    }) as HTMLInputElement;
    tagInput.addEventListener('input', () => {
      tagInput.value = tagInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    });
    const taglineInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'Contoh: Pantang pulang sebelum lawan KO!',
      maxlength: '60',
      autocomplete: 'off',
    }) as HTMLInputElement;

    const createBtn = h(
      'button',
      {
        class: 'btn btn-primary btn-big',
        type: 'button',
        onClick: () => void createGuild(nameInput, tagInput, taglineInput),
      },
      '🏗️ Dirikan Serikat',
    );

    const listBox = h('div', { class: 'guild-list' });
    if (guilds.length === 0) {
      listBox.appendChild(
        h('div', { class: 'guild-empty' }, 'Belum ada serikat yang terdaftar. Jadilah yang pertama mendirikan serikat! 🛡️'),
      );
    } else {
      for (const g of guilds) {
        const full = g.members >= g.maxMembers;
        listBox.appendChild(
          h(
            'div',
            { class: 'guild-list-item' },
            h('span', { class: 'guild-tag-badge' }, g.tag),
            h(
              'div',
              { class: 'gli-info' },
              h('b', { class: 'gli-name' }, g.name),
              h('span', { class: 'gli-tagline' }, g.tagline || 'Tanpa semboyan'),
              h('span', { class: 'gli-meta' }, `🏅 ${fmt(g.points)} poin • 👥 ${g.members}/${g.maxMembers} anggota`),
            ),
            h(
              'button',
              {
                class: 'btn btn-primary btn-sm',
                type: 'button',
                disabled: full,
                onClick: () => void joinGuild(g.id, g.name),
              },
              full ? 'Penuh' : 'Gabung',
            ),
          ),
        );
      }
    }

    return h(
      'div',
      { class: 'guild-noguild' },
      h(
        'section',
        { class: 'guild-card guild-create-card' },
        h('h3', { class: 'guild-card-title' }, '🏗️ Buat Serikat Baru'),
        h('p', { class: 'guild-card-desc' }, 'Pimpin pasukan semut pejuang! Pilih nama, tag unik 2–5 huruf, dan semboyan serikatmu.'),
        h('label', { class: 'field-label' }, 'Nama Serikat'),
        nameInput,
        h('label', { class: 'field-label' }, 'Tag Unik'),
        tagInput,
        h('p', { class: 'field-hint' }, '2–5 huruf/angka kapital, tampil di samping namamu saat bertanding. Contoh: SMT, ANT01'),
        h('label', { class: 'field-label' }, 'Semboyan (opsional)'),
        taglineInput,
        h('div', { class: 'guild-form-actions' }, createBtn),
      ),
      h(
        'section',
        { class: 'guild-card guild-list-card' },
        h('h3', { class: 'guild-card-title' }, '🤝 Gabung Serikat yang Ada'),
        h('p', { class: 'guild-card-desc' }, 'Pilih serikat yang cocok buatmu dan kumpulkan poin bersama anggota lain.'),
        listBox,
      ),
    );
  }

  function buildInGuild(g: GuildDetail): HTMLElement {
    const leader = g.members.find((m) => m.role === 'leader');
    const members = h(
      'div',
      { class: 'guild-members' },
      ...g.members.map((m) => {
        const isSelf = m.id === profile.id;
        return h(
          'div',
          { class: `guild-member${isSelf ? ' me' : ''}` },
          h('span', { class: 'gm-avatar', 'aria-hidden': 'true' }, '🐜'),
          h(
            'div',
            { class: 'gm-info' },
            h(
              'div',
              { class: 'gm-name' },
              h('span', {}, m.name),
              isSelf ? h('span', { class: 'lb-you' }, 'Kamu') : null,
            ),
            h('div', { class: 'gm-sub' }, `Menang ${fmt(m.wins)} • Kalah ${fmt(m.losses)}`),
          ),
          m.role === 'leader' ? h('span', { class: 'gm-role gm-leader' }, '👑 Pemimpin') : h('span', { class: 'gm-role' }, 'Anggota'),
          h('div', { class: 'gm-rating' }, h('b', {}, fmt(m.rating)), h('small', {}, 'rating')),
        );
      }),
    );

    return h(
      'div',
      { class: 'guild-inguild' },
      h(
        'section',
        { class: 'guild-banner' },
        h('div', { class: 'guild-banner-badge', 'aria-hidden': 'true' }, g.tag),
        h(
          'div',
          { class: 'guild-banner-main' },
          h('h3', { class: 'guild-banner-name' }, g.name),
          h('p', { class: 'guild-banner-tagline' }, g.tagline || 'Serikat ini belum punya semboyan.'),
          h(
            'div',
            { class: 'guild-banner-stats' },
            h('span', { class: 'guild-stat-pill' }, `🏅 ${fmt(g.points)} poin`),
            h('span', { class: 'guild-stat-pill' }, `👥 ${g.members.length}/${MAX_MEMBERS} anggota`),
            h('span', { class: 'guild-stat-pill' }, `👑 ${leader?.name ?? '—'}`),
          ),
        ),
        h(
          'button',
          {
            class: 'btn btn-danger btn-sm guild-leave-btn',
            type: 'button',
            onClick: () => void leaveGuild(),
          },
          '🚪 Keluar Serikat',
        ),
      ),
      h(
        'section',
        { class: 'guild-card' },
        h('h3', { class: 'guild-card-title' }, '👥 Anggota Serikat'),
        members,
        h(
          'p',
          { class: 'guild-note' },
          '💡 Setiap kemenangan PvP anggota menambah +10 poin serikat, dan kekalahan mengurangi −5 poin (tidak pernah di bawah 0). Poin serikat menentukan peringkat di Papan Peringkat!',
        ),
      ),
    );
  }

  function render(): void {
    if (loading) {
      contentBox.replaceChildren(h('div', { class: 'lb-state' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Memuat data serikat...'));
      return;
    }
    if (error) {
      contentBox.replaceChildren(
        h(
          'div',
          { class: 'lb-state lb-error' },
          h('div', { class: 'lb-state-emoji' }, '📡'),
          h('p', {}, error),
          h('button', { class: 'btn btn-primary', type: 'button', onClick: () => void refresh(true) }, '🔄 Coba Lagi'),
        ),
      );
      return;
    }
    if (myGuild) {
      contentBox.replaceChildren(buildInGuild(myGuild));
      return;
    }
    contentBox.replaceChildren(buildNoGuild());
  }

  const root = panelShell(
    {
      title: 'Serikat Semut',
      emoji: '🛡️',
      subtitle: 'Bersatu lebih kuat! Buat atau gabung serikat dan kumpulkan poin bersama.',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    contentBox,
  );

  app.addPanelCleanup(() => {
    destroyed = true;
  });

  render();
  void refresh(true);
  return root;
}
