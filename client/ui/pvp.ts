import type { App } from '../app.ts';
import type { NetProfile, ServerMsg } from '../../shared/types.ts';
import { audio } from '../game/audio.ts';
import type { SocketStatus } from '../net/socket.ts';
import { apiRequest } from '../net/api.ts';
import { getOnlineMeta, getProfile, setOnlineMeta, toNetProfile } from '../profile.ts';
import { panelShell } from './common.ts';
import { fmt, h } from './dom.ts';
import { toast } from './toast.ts';

type LobbyState = 'connecting' | 'error' | 'idle' | 'queued' | 'hosting' | 'joining';

interface SyncResponse {
  player: {
    id: string;
    rating: number;
    guildId: string | null;
    guildTag: string | null;
    guildName: string | null;
  } | null;
}

function fmtElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec} dtk`;
  return `${Math.floor(sec / 60)} mnt ${String(sec % 60).padStart(2, '0')} dtk`;
}

export function buildPvpPanel(app: App): HTMLElement {
  const socket = app.getPvpSocket();
  const meta = getOnlineMeta();

  let state: LobbyState = 'connecting';
  let destroyed = false;
  let handedOff = false;
  let queuePos = 0;
  let roomCode = '';
  let pendingJoinCode = '';
  let searchStartedAt = 0;
  let elapsedTimer: number | null = null;

  // ===== Elemen meta (rating & serikat) =====
  const metaRating = h('b', { class: 'pvp-rating-val' }, fmt(meta.rating));
  const metaGuild = h(
    'span',
    { class: 'pvp-guild' },
    meta.guildTag ? `🛡️ [${meta.guildTag}] ${meta.guildName ?? 'Serikat'}` : '🛡️ Belum punya serikat',
  );
  const updateMetaView = () => {
    const m = getOnlineMeta();
    metaRating.textContent = fmt(m.rating);
    metaGuild.textContent = m.guildTag ? `🛡️ [${m.guildTag}] ${m.guildName ?? 'Serikat'}` : '🛡️ Belum punya serikat';
  };

  // ===== View: connecting =====
  const viewConnecting = h(
    'div',
    { class: 'pvp-state' },
    h('div', { class: 'spinner big', 'aria-hidden': 'true' }),
    h('h3', {}, 'Menyambungkan ke server PvP...'),
    h('p', {}, 'Sebentar ya, semut sedang menyiapkan arena.'),
  );

  // ===== View: error =====
  const retryBtn = h('button', { class: 'btn btn-primary btn-big', type: 'button', onClick: () => void connectLobby() }, '🔄 Coba Lagi');
  const viewError = h(
    'div',
    { class: 'pvp-state pvp-error' },
    h('div', { class: 'pvp-state-emoji' }, '📡'),
    h('h3', {}, 'Tidak dapat terhubung ke server PvP'),
    h('p', {}, 'Pastikan server Pejuang Semut sedang berjalan (mode dev: npm run dev, produksi: npm start), lalu coba lagi.'),
    retryBtn,
  );

  // ===== View: idle (pilih mode) =====
  const codeInput = h('input', {
    class: 'input pvp-code-input',
    type: 'text',
    placeholder: 'KODE5',
    maxlength: '5',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Kode room',
  }) as HTMLInputElement;
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  });
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom();
  });

  const viewIdle = h(
    'div',
    { class: 'pvp-idle' },
    h(
      'div',
      { class: 'pvp-modes' },
      h(
        'div',
        { class: 'pvp-mode-card mode-quick' },
        h('div', { class: 'pmc-icon' }, '⚡'),
        h('h3', { class: 'pmc-title' }, 'Quick Match'),
        h('p', { class: 'pmc-desc' }, 'Cari lawan acak dari seluruh dunia. Begitu ketemu, pertandingan langsung dimulai!'),
        h(
          'button',
          {
            class: 'btn btn-primary btn-big',
            type: 'button',
            onClick: () => {
              audio.click();
              startQueue();
            },
          },
          '🔍 Cari Lawan',
        ),
      ),
      h(
        'div',
        { class: 'pvp-mode-card mode-host' },
        h('div', { class: 'pmc-icon' }, '🏠'),
        h('h3', { class: 'pmc-title' }, 'Buat Room'),
        h('p', { class: 'pmc-desc' }, 'Buat room privat dan bagikan kode 5 huruf ke temanmu. Pertandingan mulai saat dia bergabung.'),
        h(
          'button',
          {
            class: 'btn btn-secondary btn-big',
            type: 'button',
            onClick: () => {
              audio.click();
              createRoom();
            },
          },
          '➕ Buat Room',
        ),
      ),
      h(
        'div',
        { class: 'pvp-mode-card mode-join' },
        h('div', { class: 'pmc-icon' }, '🔑'),
        h('h3', { class: 'pmc-title' }, 'Gabung Room'),
        h('p', { class: 'pmc-desc' }, 'Punya kode dari teman? Masukkan kode room 5 huruf/angka di sini.'),
        h(
          'div',
          { class: 'pvp-join-row' },
          codeInput,
          h(
            'button',
            {
              class: 'btn btn-secondary btn-big',
              type: 'button',
              onClick: () => {
                audio.click();
                joinRoom();
              },
            },
            '🚪 Gabung',
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'pvp-rules' },
      h('h4', {}, '📜 Aturan PvP Online'),
      h(
        'ul',
        {},
        h('li', {}, 'Server yang menjadi wasit: giliran 30 detik, lewat waktu = giliran dilewati.'),
        h('li', {}, 'Menang +16 / kalah −16 rating (ELO, K=32) untuk pemain baru. Menang menambah +10 poin serikat, kalah mengurangi −5 (minimal 0).'),
        h('li', {}, 'Terputus? Kamu punya waktu 20 detik untuk kembali sebelum dianggap menyerah.'),
        h('li', {}, 'Setelah selesai, setujui Rematch bersama lawan untuk tanding ulang di arena baru!'),
      ),
    ),
  );

  // ===== View: queued =====
  const queuePosEl = h('div', { class: 'pvp-queue-pos' }, 'Masuk antrean...');
  const queueElapsedEl = h('div', { class: 'pvp-queue-elapsed' }, '0 dtk');
  const viewQueued = h(
    'div',
    { class: 'pvp-state' },
    h('div', { class: 'spinner big', 'aria-hidden': 'true' }),
    h('h3', {}, 'Mencari lawan yang sepadan...'),
    queuePosEl,
    queueElapsedEl,
    h(
      'button',
      {
        class: 'btn btn-secondary',
        type: 'button',
        onClick: () => {
          audio.click();
          socket.send({ type: 'cancelQueue' });
        },
      },
      '✖ Batalkan Pencarian',
    ),
  );

  // ===== View: hosting room =====
  const roomCodeBox = h('div', { class: 'pvp-code', 'aria-label': 'Kode room' });
  const viewHosting = h(
    'div',
    { class: 'pvp-state pvp-host' },
    h('div', { class: 'pvp-state-emoji' }, '🏠'),
    h('h3', {}, 'Room Privat Dibuat!'),
    h('p', {}, 'Bagikan kode ini ke temanmu. Pertandingan dimulai otomatis begitu dia bergabung.'),
    roomCodeBox,
    h(
      'div',
      { class: 'pvp-host-actions' },
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          onClick: () => void copyCode(),
        },
        '📋 Salin Kode',
      ),
      h(
        'button',
        {
          class: 'btn btn-secondary',
          type: 'button',
          onClick: () => {
            audio.click();
            socket.send({ type: 'leaveRoom' });
            setState('idle');
          },
        },
        '✖ Tutup Room',
      ),
    ),
    h('p', { class: 'pvp-wait-note' }, h('span', { class: 'spinner small', 'aria-hidden': 'true' }), ' Menunggu lawan bergabung...'),
  );

  // ===== View: joining room =====
  const joinCodeEl = h('b', {}, '');
  const viewJoining = h(
    'div',
    { class: 'pvp-state' },
    h('div', { class: 'spinner big', 'aria-hidden': 'true' }),
    h('h3', {}, 'Bergabung ke room...'),
    h('p', {}, joinCodeEl),
    h(
      'button',
      {
        class: 'btn btn-secondary',
        type: 'button',
        onClick: () => {
          audio.click();
          setState('idle');
        },
      },
      '✖ Batal',
    ),
  );

  const bodyBox = h('div', { class: 'pvp-body' });

  // ===== Logika lobby =====
  function stopElapsed(): void {
    if (elapsedTimer !== null) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  }

  function startElapsed(): void {
    stopElapsed();
    searchStartedAt = performance.now();
    queueElapsedEl.textContent = '0 dtk';
    elapsedTimer = window.setInterval(() => {
      if (destroyed) {
        stopElapsed();
        return;
      }
      queueElapsedEl.textContent = fmtElapsed(performance.now() - searchStartedAt);
    }, 250);
  }

  function setState(next: LobbyState): void {
    state = next;
    if (next !== 'queued') stopElapsed();
    if (next !== 'hosting') roomCode = '';
    render();
  }

  function render(): void {
    switch (state) {
      case 'connecting':
        bodyBox.replaceChildren(viewConnecting);
        break;
      case 'error':
        bodyBox.replaceChildren(viewError);
        break;
      case 'idle':
        bodyBox.replaceChildren(viewIdle);
        break;
      case 'queued':
        queuePosEl.textContent = queuePos > 0 ? `Posisi antrean: #${queuePos}` : 'Masuk antrean...';
        bodyBox.replaceChildren(viewQueued);
        break;
      case 'hosting':
        roomCodeBox.replaceChildren(...[...roomCode].map((ch) => h('span', { class: 'pvp-code-char' }, ch)));
        bodyBox.replaceChildren(viewHosting);
        break;
      case 'joining':
        joinCodeEl.textContent = `Room ${pendingJoinCode}`;
        bodyBox.replaceChildren(viewJoining);
        break;
    }
  }

  function makeProfile(): NetProfile {
    const p = getProfile();
    const m = getOnlineMeta();
    return toNetProfile(p, m.guildTag ?? undefined);
  }

  function startQueue(): void {
    if (socket.status !== 'open') {
      toast('Sedang menyambung ke server PvP... coba sebentar lagi.', 'info');
      return;
    }
    queuePos = 0;
    if (!socket.send({ type: 'queue', profile: makeProfile() })) {
      toast('Gagal mengirim permintaan. Coba lagi.', 'warn');
      return;
    }
    setState('queued');
    startElapsed();
  }

  function createRoom(): void {
    if (socket.status !== 'open') {
      toast('Sedang menyambung ke server PvP... coba sebentar lagi.', 'info');
      return;
    }
    if (!socket.send({ type: 'createRoom', profile: makeProfile() })) {
      toast('Gagal membuat room. Coba lagi.', 'warn');
      return;
    }
  }

  function joinRoom(): void {
    if (socket.status !== 'open') {
      toast('Sedang menyambung ke server PvP... coba sebentar lagi.', 'info');
      return;
    }
    const code = codeInput.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) {
      toast('Kode room terdiri dari 5 huruf/angka. Contoh: SMT42', 'warn');
      audio.error();
      return;
    }
    pendingJoinCode = code;
    if (!socket.send({ type: 'joinRoom', code, profile: makeProfile() })) {
      toast('Gagal mengirim permintaan. Coba lagi.', 'warn');
      return;
    }
    setState('joining');
  }

  async function copyCode(): Promise<void> {
    if (!roomCode) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomCode);
        audio.coin();
        toast(`Kode room disalin: ${roomCode}`, 'success');
        return;
      }
    } catch {
      // clipboard tidak tersedia → tampilkan saja kodenya
    }
    toast(`Kode room: ${roomCode}`, 'info');
  }

  async function syncPlayer(): Promise<void> {
    try {
      const p = getProfile();
      const res = await apiRequest<SyncResponse>('POST', '/api/players/sync', { playerId: p.id, name: p.name });
      if (destroyed || handedOff || !res.player) return;
      setOnlineMeta({
        rating: res.player.rating,
        guildId: res.player.guildId,
        guildTag: res.player.guildTag,
        guildName: res.player.guildName,
      });
      updateMetaView();
    } catch {
      // Gagal sync REST bukan masalah fatal; data lokal tetap dipakai.
    }
  }

  async function connectLobby(): Promise<void> {
    if (destroyed) return;
    setState('connecting');
    try {
      await socket.connect();
      if (destroyed || handedOff) return;
      if (state === 'connecting') setState('idle');
      void syncPlayer();
    } catch {
      if (destroyed || handedOff) return;
      setState('error');
    }
  }

  function onStatus(s: SocketStatus): void {
    if (destroyed || handedOff) return;
    if (s === 'open') {
      if (state === 'connecting' || state === 'error') setState('idle');
      void syncPlayer();
      return;
    }
    if (s === 'closed') {
      if (state === 'queued' || state === 'hosting' || state === 'joining') {
        toast('Koneksi ke server terputus. Menyambung ulang...', 'warn');
        queuePos = 0;
        pendingJoinCode = '';
        setState('connecting');
      } else if (state === 'idle') {
        setState('connecting');
      }
    }
  }

  function onMsg(msg: ServerMsg): void {
    if (destroyed || handedOff) return;
    switch (msg.type) {
      case 'hello':
        setOnlineMeta({ rating: msg.rating, guildId: msg.guildId, guildTag: msg.guildTag });
        updateMetaView();
        break;
      case 'queued':
        queuePos = msg.position;
        if (state === 'queued') queuePosEl.textContent = `Posisi antrean: #${queuePos}`;
        break;
      case 'roomCreated':
        roomCode = msg.code;
        setState('hosting');
        audio.coin();
        break;
      case 'roomJoined':
        // matchStart akan menyusul; tidak perlu aksi.
        break;
      case 'matchStart':
        handedOff = true;
        stopElapsed();
        app.startOnlineMatch(msg);
        break;
      case 'matchEnd':
        // Match selesai sebelum lobby sempat ditutup (jarang) → biarkan App menangani.
        break;
      case 'roomLeft':
        pendingJoinCode = '';
        if (state !== 'connecting') setState('idle');
        break;
      case 'roomClosed':
        toast(msg.reason || 'Room ditutup.', 'info');
        pendingJoinCode = '';
        roomCode = '';
        if (state !== 'connecting') setState('idle');
        break;
      case 'errorMsg':
        audio.error();
        toast(msg.message || 'Terjadi kesalahan.', 'warn');
        pendingJoinCode = '';
        if (state !== 'idle' && state !== 'connecting' && state !== 'error') setState('idle');
        break;
      default:
        break;
    }
  }

  const unsubMsg = socket.onMessage(onMsg);
  const unsubStatus = socket.onStatus(onStatus);

  app.addPanelCleanup(() => {
    destroyed = true;
    stopElapsed();
    unsubMsg();
    unsubStatus();
    if (!handedOff && socket.status === 'open' && (state === 'queued' || state === 'hosting' || state === 'joining')) {
      socket.send({ type: 'leaveRoom' });
    }
  });

  const root = panelShell(
    {
      title: 'PvP Online',
      emoji: '🌐',
      subtitle: 'Tantang semut lain dari seluruh dunia — Quick Match atau room privat!',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
      className: 'pvp-screen',
    },
    h(
      'div',
      { class: 'pvp-meta-card' },
      h('div', { class: 'pvp-meta-main' }, h('span', { class: 'pvp-meta-ic' }, '🏅'), h('div', {}, h('span', { class: 'pvp-meta-label' }, 'Rating PvP'), h('div', { class: 'pvp-rating-val-wrap' }, metaRating))),
      metaGuild,
    ),
    bodyBox,
  );

  render();
  void connectLobby();
  return root;
}
