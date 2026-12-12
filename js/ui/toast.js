// 화면 아래에 잠깐 뜨는 알림
import { h } from './dom.js';

const DEFAULT_MS = 3500;
const ACTION_MS = 9000;

export function createToaster(container) {
  const dismiss = (el) => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 250);
  };

  /** show('문구', { tone: 'ok' | 'error' | 'live', action: { label, onClick } }) */
  const show = (message, { tone = 'info', action = null, ms } = {}) => {
    const el = h('div', { class: `toast toast--${tone}`, role: tone === 'error' ? 'alert' : 'status' },
      h('span', { class: 'toast__msg' }, message),
      action && h('button', {
        class: 'toast__action',
        type: 'button',
        onClick: () => { action.onClick(); dismiss(el); },
      }, action.label));
    container.append(el);
    setTimeout(() => dismiss(el), ms ?? (action ? ACTION_MS : DEFAULT_MS));
    return el;
  };

  return Object.freeze({ show });
}
