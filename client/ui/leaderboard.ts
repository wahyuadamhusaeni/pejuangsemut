import type { App } from '../app.ts';
import type { GuildSummary, PlayerView } from '../../server/store.ts';
import { audio } from '../game/audio.ts';
import { apiRequest } from '../net/api.ts';
import { getOnlineMeta, getProfile } from '../profile.ts';
import { panelShell } from './common.ts';
import { fmt, h } from './dom.ts';

interface LeaderboardData {
  players: (PlayerView & { rank: number })[];
  guilds: (GuildSummary & { rank: number })[];
}

const MEDALS = ['🥇', '🥈', '🥉'];

function rankBadge(rank: number): HTMLElement {
  const medal = rank <= 3 ? MEDALS[rank - 1]! : null;
  return h('span', { class: `lb-rank${medal ? ' lb-medal r' + rank : ''}` }, medal ?? `#${rank}`);
}

export function buildLeaderboardPanel(app: App): HTMLElement {
  const profile = getProfile();
  const meta = getOnlineMeta();

  let tab: 'players' | 'guilds' = 'players';
  let data: LeaderboardData | null = null;
  let loading = true;
  let error: string | null = null;
  let destroyed = false;

  const tabPlayers = h('button', { class: 'tab-btn', type: 'button' }, '🐜 Pemain') as HTMLButtonElement;
  const tabGuilds = h('button', { class: 'tab-btn', type: 'button' }, '🛡️ Serikat') as HTMLButtonElement;
  const refreshBtn = h('button', { class: 'btn btn-secondary btn-sm lb-refresh', type: 'button', title: 'Muat ulang data dari server' }, '🔄 Segarkan') as HTMLButtonElement;
  const tabs = h('div', { class: 'tabs lb-tabs' }, tabPlayers, tabGuilds, h('span', { class: 'lb-refresh-wrap' }, refreshBtn));
  const listBox = h('div', { class: 'lb-list' });
  const noteBox = h('div', { class: 'lb-note' });

  const renderNote = () => {
    const inGuild = !!meta.guildId;
    noteBox.replaceChildren(
      h(
        'div',
        { class: 'lb-cta' },
        h('span', { class: 'lb-cta-text' }, tab === 'players' ? 'Makin sering menang PvP, makin tinggi ratingmu!' : 'Kumpulkan poin serikat dengan memenangkan pertandingan PvP!'),
        h(
          'button',
          {
            class: 'btn btn-primary btn-sm',
            type: 'button',
            onClick: () => {
              audio.click();
              if (tab === 'players') app.openPvp();
              else app.openGuild();
            },
          },
          tab === 'players' ? '🌐 Main PvP' : inGuild ? '🛡️ Kelola Serikat' : '🛡️ Buat / Gabung Serikat',
        ),
      ),
    );
  };

  const renderList = () => {
    if (loading) {
      listBox.replaceChildren(h('div', { class: 'lb-state' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Memuat papan peringkat...'));
      return;
    }
    if (error) {
      listBox.replaceChildren(
        h(
          'div',
          { class: 'lb-state lb-error' },
          h('div', { class: 'lb-state-emoji' }, '📡'),
          h('p', {}, error),
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: () => void load() }, '🔄 Coba Lagi'),
        ),
      );
      return;
    }
    if (!data) return;
    if (tab === 'players') {
      if (data.players.length === 0) {
        listBox.replaceChildren(
          h('div', { class: 'lb-state' }, h('div', { class: 'lb-state-emoji' }, '🐜'), h('p', {}, 'Belum ada pemain yang bertanding di PvP. Jadilah yang pertama!')),
        );
        return;
      }
      const rows = data.players.map((p) => {
        const isMe = p.id === profile.id;
        return h(
          'div',
          { class: `lb-row${isMe ? ' me' : ''}${p.rank <= 3 ? ' top' : ''}` },
          rankBadge(p.rank),
          h('span', { class: 'lb-avatar', 'aria-hidden': 'true' }, '🐜'),
          h(
            'div',
            { class: 'lb-main' },
            h(
              'div',
              { class: 'lb-name' },
              h('span', {}, p.name),
              p.guildTag ? h('span', { class: 'lb-tag' }, `[${p.guildTag}]`) : null,
              isMe ? h('span', { class: 'lb-you' }, 'Kamu') : null,
            ),
            h('div', { class: 'lb-sub' }, `Menang ${fmt(p.wins)} • Kalah ${fmt(p.losses)}`),
          ),
          h('div', { class: 'lb-value' }, h('b', {}, fmt(p.rating)), h('small', {}, 'rating')),
        );
      });
      listBox.replaceChildren(
        h('div', { class: 'lb-table' }, h('div', { class: 'lb-head-row' }, h('span', {}, '#'), h('span', {}, 'Semut'), h('span', {}, 'Rating')), ...rows),
      );
    } else {
      if (data.guilds.length === 0) {
        listBox.replaceChildren(
          h('div', { class: 'lb-state' }, h('div', { class: 'lb-state-emoji' }, '🛡️'), h('p', {}, 'Belum ada serikat yang terdaftar. Bentuk serikat pertamamu!')),
        );
        return;
      }
      const rows = data.guilds.map((g) => {
        const isMine = g.id === meta.guildId;
        return h(
          'div',
          { class: `lb-row lb-guild-row${isMine ? ' me' : ''}${g.rank <= 3 ? ' top' : ''}` },
          rankBadge(g.rank),
          h('span', { class: 'lb-guild-badge', 'aria-hidden': 'true' }, g.tag),
          h(
            'div',
            { class: 'lb-main' },
            h('div', { class: 'lb-name' }, h('span', {}, g.name), isMine ? h('span', { class: 'lb-you' }, 'Serikatmu') : null),
            h('div', { class: 'lb-sub' }, g.tagline ? `${g.tagline} • ` : '', `👥 ${g.members}/${g.maxMembers} anggota`),
          ),
          h('div', { class: 'lb-value' }, h('b', {}, fmt(g.points)), h('small', {}, 'poin')),
        );
      });
      listBox.replaceChildren(
        h('div', { class: 'lb-table' }, h('div', { class: 'lb-head-row lb-head-guild' }, h('span', {}, '#'), h('span', {}, 'Serikat'), h('span', {}, 'Poin')), ...rows),
      );
    }
  };

  const renderTabs = () => {
    tabPlayers.classList.toggle('active', tab === 'players');
    tabGuilds.classList.toggle('active', tab === 'guilds');
  };

  async function load(): Promise<void> {
    loading = true;
    error = null;
    refreshBtn.disabled = true;
    renderList();
    try {
      const res = await apiRequest<LeaderboardData>('GET', '/api/leaderboard');
      if (destroyed) return;
      data = {
        players: Array.isArray(res.players) ? res.players : [],
        guilds: Array.isArray(res.guilds) ? res.guilds : [],
      };
    } catch (err) {
      if (destroyed) return;
      error = err instanceof Error ? err.message : 'Gagal memuat papan peringkat.';
    } finally {
      if (!destroyed) {
        loading = false;
        refreshBtn.disabled = false;
        renderTabs();
        renderList();
        renderNote();
      }
    }
  }

  tabPlayers.addEventListener('click', () => {
    tab = 'players';
    audio.click();
    renderTabs();
    renderList();
    renderNote();
  });
  tabGuilds.addEventListener('click', () => {
    tab = 'guilds';
    audio.click();
    renderTabs();
    renderList();
    renderNote();
  });
  refreshBtn.addEventListener('click', () => {
    audio.click();
    void load();
  });

  const root = panelShell(
    {
      title: 'Papan Peringkat',
      emoji: '🏆',
      subtitle: 'Semut dan serikat terhebat di dunia mikro!',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    tabs,
    listBox,
    noteBox,
  );

  app.addPanelCleanup(() => {
    destroyed = true;
  });

  renderTabs();
  void load();
  return root;
}
