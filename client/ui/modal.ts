import { h } from './dom.ts';
import { audio } from '../game/audio.ts';

export interface ModalOptions {
  title?: string;
  emoji?: string;
  body: HTMLElement;
  wide?: boolean;
  dismissible?: boolean;
  onClose?: () => void;
}

export interface ModalHandle {
  close(): void;
  el: HTMLElement;
}

function modalLayer(): HTMLElement {
  let layer = document.getElementById('modal-layer');
  if (!layer) {
    layer = h('div', { id: 'modal-layer', class: 'modal-layer' });
    document.getElementById('ui-root')!.appendChild(layer);
  }
  return layer;
}

/** Buka modal di tengah layar. */
export function openModal(opts: ModalOptions): ModalHandle {
  const layer = modalLayer();
  layer.replaceChildren();
  layer.classList.add('open');

  let closed = false;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && opts.dismissible !== false) close();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    layer.classList.remove('open');
    layer.replaceChildren();
    opts.onClose?.();
  };

  const closeBtn = h(
    'button',
    {
      class: 'modal-close',
      type: 'button',
      'aria-label': 'Tutup',
      onClick: () => {
        audio.click();
        close();
      },
    },
    '✕',
  );
  const card = h(
    'div',
    { class: `modal-card${opts.wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    opts.title || opts.emoji
      ? h(
          'div',
          { class: 'modal-head' },
          h('h3', { class: 'modal-title' }, `${opts.emoji ? opts.emoji + ' ' : ''}${opts.title ?? ''}`),
          opts.dismissible !== false ? closeBtn : null,
        )
      : opts.dismissible !== false
        ? closeBtn
        : null,
    h('div', { class: 'modal-body' }, opts.body),
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, card);
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop && opts.dismissible !== false) close();
  });
  window.addEventListener('keydown', onKey);
  layer.appendChild(backdrop);
  return { close, el: card };
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  emoji?: string;
}

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const handle = openModal({
      title: opts.title,
      emoji: opts.emoji,
      onClose: () => resolve(result),
      body: h(
        'div',
        { class: 'confirm-body' },
        h('p', { class: 'confirm-text' }, opts.message),
        h(
          'div',
          { class: 'confirm-actions' },
          h(
            'button',
            {
              class: 'btn btn-secondary',
              type: 'button',
              onClick: () => {
                audio.click();
                handle.close();
              },
            },
            opts.cancelText ?? 'Batal',
          ),
          h(
            'button',
            {
              class: `btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`,
              type: 'button',
              onClick: () => {
                audio.click();
                result = true;
                handle.close();
              },
            },
            opts.confirmText ?? 'Ya, lanjut',
          ),
        ),
      ),
    });
  });
}

export function closeAllModals(): void {
  const layer = modalLayer();
  layer.classList.remove('open');
  layer.replaceChildren();
}

/** Input nama sederhana dalam modal. */
export function promptDialog(opts: {
  title: string;
  emoji?: string;
  label: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  confirmText?: string;
  hint?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const input = h('input', {
      class: 'input',
      type: 'text',
      value: opts.value,
      placeholder: opts.placeholder ?? '',
      maxlength: String(opts.maxLength ?? 16),
      autocomplete: 'off',
    }) as HTMLInputElement;
    const submit = () => {
      result = input.value;
      handle.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    const handle = openModal({
      title: opts.title,
      emoji: opts.emoji,
      onClose: () => resolve(result),
      body: h(
        'div',
        { class: 'prompt-body' },
        h('label', { class: 'field-label' }, opts.label),
        input,
        opts.hint ? h('p', { class: 'field-hint' }, opts.hint) : null,
        h(
          'div',
          { class: 'confirm-actions' },
          h(
            'button',
            { class: 'btn btn-secondary', type: 'button', onClick: () => handle.close() },
            'Batal',
          ),
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onClick: () => {
                audio.click();
                submit();
              },
            },
            opts.confirmText ?? 'Simpan',
          ),
        ),
      ),
    });
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 30);
  });
}
