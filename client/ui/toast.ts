import { h } from './dom.ts';

let root: HTMLElement | null = null;

function getRoot(): HTMLElement {
  if (!root) {
    root = document.getElementById('toast-root');
    if (!root) {
      root = h('div', { id: 'toast-root', class: 'toast-root' });
      document.body.appendChild(root);
    }
  }
  return root;
}

export function toast(message: string, kind: 'info' | 'success' | 'error' | 'warn' = 'info', ms = 2600): void {
  const el = h('div', { class: `toast toast-${kind}` }, message);
  getRoot().appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  window.setTimeout(() => {
    el.classList.remove('show');
    window.setTimeout(() => el.remove(), 260);
  }, ms);
}
