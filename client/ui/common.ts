import { getProfile, subscribeProfile } from '../profile.ts';
import { expToNext } from '../../shared/progress.ts';
import { fmt, h } from './dom.ts';

// Sinkronkan semua elemen saldo/level di DOM ketika profil berubah.
subscribeProfile((p) => {
  document.querySelectorAll<HTMLElement>('.js-coins').forEach((el) => (el.textContent = fmt(p.coins)));
  document.querySelectorAll<HTMLElement>('.js-level').forEach((el) => (el.textContent = `Lv.${p.level}`));
  document.querySelectorAll<HTMLElement>('.js-name').forEach((el) => (el.textContent = p.name));
  document.querySelectorAll<HTMLElement>('.js-exp-fill').forEach((el) => {
    el.style.width = `${Math.min(100, (p.exp / expToNext(p.level)) * 100)}%`;
  });
  document.querySelectorAll<HTMLElement>('.js-exp-text').forEach((el) => {
    el.textContent = `${fmt(p.exp)} / ${fmt(expToNext(p.level))} EXP`;
  });
});

export function coinPill(extraClass = ''): HTMLElement {
  return h('span', { class: `pill pill-coin ${extraClass}` }, h('span', { class: 'pill-ic' }, '🪙'), h('span', { class: 'js-coins' }, fmt(getProfile().coins)));
}

export function levelPill(): HTMLElement {
  return h('span', { class: 'pill pill-level' }, h('span', { class: 'js-level' }, `Lv.${getProfile().level}`));
}

export function expBar(): HTMLElement {
  const p = getProfile();
  return h(
    'div',
    { class: 'exp-bar', title: 'EXP menuju level berikutnya' },
    h('div', { class: 'exp-fill js-exp-fill', style: { width: `${Math.min(100, (p.exp / expToNext(p.level)) * 100)}%` } }),
    h('span', { class: 'exp-text js-exp-text' }, `${fmt(p.exp)} / ${fmt(expToNext(p.level))} EXP`),
  );
}

export interface PanelShellOptions {
  title: string;
  emoji?: string;
  subtitle?: string;
  onBack: () => void;
  wide?: boolean;
  className?: string;
}

/** Kerangka layar panel dengan header (tombol kembali, judul, saldo koin). */
export function panelShell(opts: PanelShellOptions, ...content: (Node | string | null | undefined | false)[]): HTMLElement {
  const header = h(
    'header',
    { class: 'screen-header' },
    h(
      'button',
      {
        class: 'btn btn-back',
        type: 'button',
        onClick: () => opts.onBack(),
      },
      '← Kembali',
    ),
    h(
      'div',
      { class: 'screen-titles' },
      h('h2', { class: 'screen-title' }, `${opts.emoji ? opts.emoji + ' ' : ''}${opts.title}`),
      opts.subtitle ? h('p', { class: 'screen-subtitle' }, opts.subtitle) : null,
    ),
    h('div', { class: 'screen-header-right' }, levelPill(), coinPill()),
  );
  return h(
    'section',
    { class: `screen${opts.wide ? ' wide' : ''}${opts.className ? ' ' + opts.className : ''}` },
    header,
    h('div', { class: 'screen-body' }, ...content),
  );
}

/** Kartu ringkasan kecil untuk statistik. */
export function statCard(icon: string, label: string, value: string, extraClass = ''): HTMLElement {
  return h(
    'div',
    { class: `stat-card ${extraClass}` },
    h('div', { class: 'stat-icon' }, icon),
    h('div', { class: 'stat-value' }, value),
    h('div', { class: 'stat-label' }, label),
  );
}
