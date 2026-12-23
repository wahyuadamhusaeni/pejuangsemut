import type { Difficulty, WeaponId } from '../../shared/types.ts';
import { PVE_REWARDS } from '../../shared/progress.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { getProfile } from '../profile.ts';
import { buildPracticeBot } from '../game/battleLocal.ts';
import { audio } from '../game/audio.ts';
import { h } from './dom.ts';
import { openModal } from './modal.ts';
import type { App } from '../app.ts';

interface DiffInfo {
  id: Difficulty;
  name: string;
  emoji: string;
  color: string;
  desc: string;
}

const DIFFS: DiffInfo[] = [
  { id: 'easy', name: 'Mudah', emoji: '🌱', color: '#5fd35a', desc: 'Bot pemula yang bidikannya sering meleset. Cocok untuk pemanasan dan belajar kontrol.' },
  { id: 'normal', name: 'Normal', emoji: '🎯', color: '#ffb02e', desc: 'Bot jago yang sudah memakai roket & granat. Tembakannya mulai akurat!' },
  { id: 'hard', name: 'Sulit', emoji: '🔥', color: '#ff5a4f', desc: 'Bot sangar dengan mortir dan refine. Sekali lengah bisa langsung K.O.!' },
];

export function openPracticeModal(app: App): void {
  let selected: Difficulty = 'normal';
  const profile = getProfile();
  const loadoutText = profile.loadout.map((w: WeaponId) => `${WEAPONS[w].emoji} ${WEAPONS[w].name}`).join('  •  ');

  const cardsBox = h('div', { class: 'diff-cards' });
  const startBtn = h('button', { class: 'btn btn-primary btn-big', type: 'button' }, '⚔️ Mulai Pertarungan!') as HTMLButtonElement;

  const renderCards = () => {
    cardsBox.replaceChildren();
    for (const d of DIFFS) {
      const bot = buildPracticeBot(d.id);
      const rw = PVE_REWARDS[d.id];
      const card = h(
        'button',
        {
          class: `diff-card${selected === d.id ? ' selected' : ''}`,
          type: 'button',
          onClick: () => {
            audio.select();
            selected = d.id;
            renderCards();
          },
        },
        h('div', { class: 'diff-head' }, h('span', { class: 'diff-emoji' }, d.emoji), h('span', { class: 'diff-name', style: { color: d.color } }, d.name)),
        h('p', { class: 'diff-desc' }, d.desc),
        h('div', { class: 'diff-bot' }, 'Lawan: ', h('b', {}, bot.bot.name)),
        h(
          'div',
          { class: 'diff-rewards' },
          h('span', { class: 'reward-chip reward-coin' }, h('span', { class: 'reward-ic' }, '🪙'), `+${rw.win.coins} koin`),
          h('span', { class: 'reward-chip reward-exp' }, h('span', { class: 'reward-ic' }, '⭐'), `+${rw.win.exp} EXP`),
        ),
      );
      cardsBox.appendChild(card);
    }
  };
  renderCards();

  const handle = openModal({
    title: 'Latihan vs Bot',
    emoji: '⚔️',
    wide: true,
    body: h(
      'div',
      { class: 'practice-modal' },
      h('p', { class: 'modal-lead' }, 'Pilih tingkat kesulitan bot. Menang dapat koin & EXP, kalah tetap dapat sedikit hadiah penghibur.'),
      cardsBox,
      h('div', { class: 'practice-loadout' }, h('span', { class: 'pl-label' }, 'Loadout kamu:'), h('span', { class: 'pl-value' }, loadoutText || '—')),
      h('div', { class: 'practice-actions' }, startBtn),
    ),
  });

  startBtn.addEventListener('click', () => {
    audio.click();
    handle.close();
    app.startPveBattle(selected);
  });
}
