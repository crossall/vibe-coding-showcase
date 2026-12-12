// 가로 막대 차트 (HTML/CSS). 색은 단일 계열 하나만 쓰고, 값·이름은 글자색으로 표시한다.
import { h, fmt1 } from './dom.js';

let tooltipEl = null;

const ensureTooltip = () => {
  if (!tooltipEl) {
    tooltipEl = h('div', { class: 'chart-tip', role: 'tooltip', hidden: true });
    document.body.append(tooltipEl);
  }
  return tooltipEl;
};

const moveTooltip = (event) => {
  const tip = ensureTooltip();
  const x = Math.min(event.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${event.clientY + 16}px`;
};

/** 요소에 마우스/포커스 툴팁을 붙인다. lines: 문자열 배열 */
export function withTooltip(el, lines) {
  const show = (event) => {
    const tip = ensureTooltip();
    tip.replaceChildren(...lines.map((line, i) => h('div', { class: i === 0 ? 'chart-tip__title' : null }, line)));
    tip.hidden = false;
    if (event.clientX !== undefined) moveTooltip(event);
  };
  const hide = () => { ensureTooltip().hidden = true; };
  el.addEventListener('pointerenter', show);
  el.addEventListener('pointermove', moveTooltip);
  el.addEventListener('pointerleave', hide);
  el.setAttribute('aria-label', lines.join(', '));
  return el;
}

export const hideTooltip = () => { if (tooltipEl) tooltipEl.hidden = true; };

/**
 * 가로 막대 한 줄.
 * row: { label, sub?, value, max, valueText?, reference?: { value, label }, tip?: string[], emphasis? }
 */
export function barRow(row) {
  const ratio = row.value === null || row.value === undefined ? 0 : Math.max(0, Math.min(1, row.value / row.max));
  const valueText = row.valueText ?? fmt1(row.value);
  const track = h('div', { class: 'bar__track' },
    h('div', { class: 'bar__fill', style: { width: `${ratio * 100}%` } }),
    row.reference && row.reference.value !== null && h('div', {
      class: 'bar__ref', style: { left: `${Math.max(0, Math.min(1, row.reference.value / row.max)) * 100}%` },
    }));
  const tip = row.tip ?? [row.label, valueText, row.reference ? `${row.reference.label} ${fmt1(row.reference.value)}` : null]
    .filter(Boolean);
  return withTooltip(h('div', { class: `bar${row.emphasis ? ' bar--emphasis' : ''}`, tabIndex: 0 },
    h('div', { class: 'bar__label' }, row.label, row.sub && h('span', { class: 'bar__sub' }, row.sub)),
    track,
    h('div', { class: 'bar__value' }, valueText)), tip);
}

/** 막대 목록 + (선택) 기준선 범례 */
export function barList(rows, { referenceLabel = null, dense = false } = {}) {
  return h('div', { class: `bars${dense ? ' bars--dense' : ''}` },
    rows.map(barRow),
    referenceLabel && h('div', { class: 'bars__legend' }, h('span', { class: 'bars__legend-key' }), referenceLabel));
}
