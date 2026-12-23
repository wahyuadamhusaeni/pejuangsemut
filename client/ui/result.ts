import { fmt, h } from './dom.ts';
import { audio } from '../game/audio.ts';

export interface ResultRewardChip {
  icon: string;
  text: string;
  kind?: 'coin' | 'exp' | 'rating' | 'rank';
}

export interface ResultButton {
  label: string;
  kind: 'primary' | 'secondary' | 'ghost';
  onClick: () => void;
  disabled?: boolean;
}

export interface ResultData {
  outcome: 'win' | 'lose' | 'draw';
  emoji: string;
  title: string;
  subtitle?: string;
  rewards: ResultRewardChip[];
  stats: { label: string; value: string }[];
  buttons: ResultButton[];
  note?: string;
}

function layer(): HTMLElement {
  let el = document.getElementById('result-layer');
  if (!el) {
    el = h('div', { id: 'result-layer', class: 'result-layer' });
    document.getElementById('ui-root')!.appendChild(el);
  }
  return el;
}

function makeResultButtons(buttons: ResultButton[]): HTMLElement {
  return h(
    'div',
    { class: 'result-buttons' },
    ...buttons.map((b) =>
      h(
        'button',
        {
          class: `btn btn-${b.kind} result-btn${b.disabled ? ' disabled' : ''}`,
          type: 'button',
          disabled: !!b.disabled,
          onClick: () => {
            if (b.disabled) return;
            audio.click();
            b.onClick();
          },
        },
        b.label,
      ),
    ),
  );
}

/** Perbarui catatan & tombol pada overlay hasil yang sedang terbuka (tanpa render ulang penuh). */
export function updateResultOverlay(opts: { note?: string; buttons?: ResultButton[] }): void {
  const root = document.getElementById('result-layer');
  if (!root || !root.classList.contains('open')) return;
  const card = root.querySelector('.result-card');
  if (!card) return;
  if (opts.note !== undefined) {
    let note = card.querySelector('.result-note') as HTMLElement | null;
    if (!note) {
      note = h('p', { class: 'result-note' });
      const btns = card.querySelector('.result-buttons');
      if (btns) card.insertBefore(note, btns);
      else card.appendChild(note);
    }
    note.textContent = opts.note;
    (note as HTMLElement).style.display = opts.note ? '' : 'none';
  }
  if (opts.buttons) {
    const old = card.querySelector('.result-buttons');
    if (old) old.replaceWith(makeResultButtons(opts.buttons));
  }
}

export function showResultOverlay(data: ResultData): void {
  const root = layer();
  root.replaceChildren();
  root.classList.add('open');

  // Konfeti untuk kemenangan
  const confetti: HTMLElement[] = [];
  if (data.outcome === 'win') {
    const colors = ['#ffd23f', '#ff7a5c', '#5fd35a', '#4fbef5', '#c39bff', '#ff8fa3'];
    for (let i = 0; i < 36; i++) {
      const c = colors[i % colors.length]!;
      confetti.push(
        h('span', {
          class: 'confetti',
          style: {
            left: `${Math.random() * 100}%`,
            background: c,
            animationDelay: `${Math.random() * 0.9}s`,
            animationDuration: `${2.1 + Math.random() * 1.4}s`,
            transform: `rotate(${Math.random() * 360}deg)`,
            width: `${6 + Math.random() * 7}px`,
            height: `${10 + Math.random() * 8}px`,
          },
        }),
      );
    }
  }

  const rewards = data.rewards.length
    ? h(
        'div',
        { class: 'result-rewards' },
        ...data.rewards.map((r) =>
          h('span', { class: `reward-chip reward-${r.kind ?? 'coin'}` }, h('span', { class: 'reward-ic' }, r.icon), r.text),
        ),
      )
    : null;

  const stats = data.stats.length
    ? h(
        'div',
        { class: 'result-stats' },
        ...data.stats.map((s) => h('div', { class: 'result-stat' }, h('span', { class: 'rs-label' }, s.label), h('span', { class: 'rs-value' }, s.value))),
      )
    : null;

  const buttons = makeResultButtons(data.buttons);

  const card = h(
    'div',
    { class: `result-card outcome-${data.outcome}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'result-burst', 'aria-hidden': 'true' }),
    h('div', { class: 'result-emoji' }, data.emoji),
    h('h2', { class: 'result-title' }, data.title),
    data.subtitle ? h('p', { class: 'result-sub' }, data.subtitle) : null,
    rewards,
    stats,
    data.note ? h('p', { class: 'result-note' }, data.note) : null,
    buttons,
  );

  root.appendChild(h('div', { class: 'result-confetti', 'aria-hidden': 'true' }, ...confetti));
  root.appendChild(card);

  if (data.outcome === 'win') window.setTimeout(() => audio.win(), 120);
  else if (data.outcome === 'lose') window.setTimeout(() => audio.lose(), 120);
}

export function hideResultOverlay(): void {
  const root = layer();
  root.classList.remove('open');
  root.replaceChildren();
}

export function formatDelta(n: number): string {
  return (n >= 0 ? '+' : '') + fmt(n);
}
