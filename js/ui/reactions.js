// 화면 위로 떠오르는 리액션 이모지
import { h } from './dom.js';
import { REACTIONS } from '../domain/criteria.js';

const FLOAT_MS = 2600;
const STAGGER_MS = 110;
const MAX_ON_SCREEN = 40;

export function createReactionLayer(container) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const spawn = (emoji) => {
    if (reduceMotion || container.childElementCount >= MAX_ON_SCREEN) return;
    const el = h('span', {
      class: 'float-emoji',
      'aria-hidden': 'true',
      style: {
        '--x': `${8 + Math.random() * 84}%`,
        '--drift': `${(Math.random() - 0.5) * 120}px`,
        '--scale': String(0.9 + Math.random() * 0.9),
      },
    }, emoji);
    container.append(el);
    setTimeout(() => el.remove(), FLOAT_MS);
  };

  /** 여러 개를 살짝 시차를 두고 띄운다. */
  const burst = (emojis) => emojis.forEach((emoji, i) => setTimeout(() => spawn(emoji), i * STAGGER_MS));

  return Object.freeze({ spawn, burst });
}

/** 리액션 버튼 줄. onSend(emoji)를 호출한다. */
export function reactionBar({ onSend, label = '응원 보내기' }) {
  return h('div', { class: 'reaction-bar', role: 'group', 'aria-label': label },
    REACTIONS.map((emoji) => h('button', {
      class: 'reaction-btn', type: 'button', 'aria-label': `${emoji} 보내기`, onClick: () => onSend(emoji),
    }, emoji)));
}
