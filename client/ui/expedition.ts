import type { App } from '../app.ts';
import type { Difficulty } from '../../shared/types.ts';
import {
  EXPEDITION_FIRST_EXP_BONUS,
  EXPEDITION_REPEAT_COINS,
  EXPEDITION_REPEAT_EXP,
  EXPEDITION_STAGES,
} from '../../shared/expedition.ts';
import { HATS } from '../../shared/cosmetics.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { getProfile } from '../profile.ts';
import { audio } from '../game/audio.ts';
import { panelShell } from './common.ts';
import { fmt, h } from './dom.ts';

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'Mudah', normal: 'Normal', hard: 'Sulit' };
const DIFF_CLASS: Record<Difficulty, string> = { easy: 'diff-easy', normal: 'diff-normal', hard: 'diff-hard' };

export function buildExpeditionPanel(app: App): HTMLElement {
  const profile = getProfile();
  const cleared = profile.stats.expeditionsCleared;
  const clearedCount = EXPEDITION_STAGES.filter((s) => cleared.includes(s.id)).length;

  const intro = h(
    'div',
    { class: 'exp-intro' },
    h(
      'div',
      { class: 'exp-intro-text' },
      h('h3', {}, '🗺️ Petualangan di Dunia Mikro'),
      h(
        'p',
        {},
        'Kalahkan 5 bos ekspedisi secara berurutan. Tiap bos punya HP lebih besar, angin lebih kencang, dan bidikan lebih mematikan. Selesaikan tahap 5 untuk mendapatkan senjata legendaris ',
        h('b', {}, '⚡ Kutuk Halilintar'),
        '!',
      ),
      h(
        'div',
        { class: 'exp-progress' },
        h('div', { class: 'exp-progress-fill', style: { width: `${(clearedCount / EXPEDITION_STAGES.length) * 100}%` } }),
        h('span', { class: 'exp-progress-text' }, `${clearedCount} / ${EXPEDITION_STAGES.length} tahap selesai`),
      ),
    ),
    h('div', { class: 'exp-intro-art' }, '👑'),
  );

  const list = h('div', { class: 'exp-stages' });
  EXPEDITION_STAGES.forEach((stage, idx) => {
    const isCleared = cleared.includes(stage.id);
    const prevCleared = idx === 0 || cleared.includes(EXPEDITION_STAGES[idx - 1]!.id);
    const isUnlocked = isCleared || prevCleared;
    const isNext = isUnlocked && !isCleared;

    const rewards: HTMLElement[] = [
      h('span', { class: 'reward-chip reward-coin' }, h('span', { class: 'reward-ic' }, '🪙'), isCleared ? `+${EXPEDITION_REPEAT_COINS} (ulang)` : `+${fmt(stage.rewardCoins)}`),
      h('span', { class: 'reward-chip reward-exp' }, h('span', { class: 'reward-ic' }, '⭐'), isCleared ? `+${EXPEDITION_REPEAT_EXP} EXP (ulang)` : `+${stage.rewardExp + EXPEDITION_FIRST_EXP_BONUS} EXP`),
    ];
    if (!isCleared) {
      if (stage.rewardHat) {
        const hat = HATS.find((x) => x.id === stage.rewardHat);
        rewards.push(h('span', { class: 'reward-chip reward-item' }, h('span', { class: 'reward-ic' }, '🎁'), `${hat?.name ?? 'Topi'}${!profile.ownedCosmetics.hats.includes(stage.rewardHat) ? ' (baru!)' : ''}`));
      }
      if (stage.rewardWeapon) {
        rewards.push(
          h(
            'span',
            { class: 'reward-chip reward-item reward-legend' },
            h('span', { class: 'reward-ic' }, WEAPONS[stage.rewardWeapon].emoji),
            WEAPONS[stage.rewardWeapon].name,
          ),
        );
      }
    }

    let action: HTMLElement;
    if (!isUnlocked) {
      action = h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: true }, '🔒 Terkunci');
    } else if (isCleared) {
      action = h(
        'button',
        {
          class: 'btn btn-secondary btn-sm',
          type: 'button',
          onClick: () => {
            audio.click();
            app.startExpeditionBattle(stage);
          },
        },
        '🔁 Ulangi',
      );
    } else {
      action = h(
        'button',
        {
          class: 'btn btn-primary btn-sm',
          type: 'button',
          onClick: () => {
            audio.click();
            app.startExpeditionBattle(stage);
          },
        },
        '⚔️ Mulai',
      );
    }

    const card = h(
      'div',
      { class: `exp-stage${isCleared ? ' cleared' : ''}${isNext ? ' next' : ''}${!isUnlocked ? ' locked' : ''}` },
      h(
        'div',
        { class: 'exp-stage-badge' },
        h('span', { class: 'exp-stage-no' }, isCleared ? '✓' : String(stage.no)),
        h('span', { class: 'exp-stage-emoji' }, stage.emoji),
      ),
      h(
        'div',
        { class: 'exp-stage-info' },
        h(
          'div',
          { class: 'exp-stage-head' },
          h('h4', {}, `${stage.no}. ${stage.name}`),
          h('span', { class: `diff-pill ${DIFF_CLASS[stage.difficulty]}` }, `Bos: ${DIFF_LABEL[stage.difficulty]}`),
          h('span', { class: 'hp-pill' }, `❤️ ${stage.hp} HP`),
          h('span', { class: 'wind-pill' }, `🌬️ angin ±${stage.windMax}`),
        ),
        h('p', { class: 'exp-stage-tagline' }, h('b', {}, `Lawan: ${stage.bossName}`), ` — ${stage.tagline}`),
        h('p', { class: 'exp-stage-desc' }, stage.desc),
        h('div', { class: 'exp-rewards' }, ...rewards),
      ),
      h('div', { class: 'exp-stage-action' }, action),
    );
    list.appendChild(card);
  });

  const tip = h(
    'p',
    { class: 'exp-tip' },
    '💡 Tips: bawa Mortir Gempur atau Roket Cabai untuk damage besar. Manfaatkan angin — kalau angin mendorong ke arah bos, kurangi power sedikit. Selesaikan tahap 5 untuk membuka Kutuk Halilintar di Toko & loadout.',
  );

  return panelShell(
    {
      title: 'Ekspedisi Semut',
      emoji: '🗺️',
      subtitle: 'Taklukkan 5 bos dunia mikro dan rebut Kutuk Halilintar!',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    intro,
    list,
    tip,
  );
}
