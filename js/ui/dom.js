// DOM 도우미. 사용자 입력은 항상 텍스트 노드로만 넣는다(innerHTML을 쓰지 않는다).
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'g', 'polyline', 'text']);

const applyProp = (el, key, value) => {
  if (value === null || value === undefined || value === false) return;
  if (key === 'class') el.setAttribute('class', value);
  else if (key === 'dataset') Object.entries(value).forEach(([k, v]) => { el.dataset[k] = v; });
  else if (key === 'style') {
    Object.entries(value).forEach(([k, v]) => (k.startsWith('--') ? el.style.setProperty(k, v) : (el.style[k] = v)));
  } else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
  else if (key in el && !(el instanceof SVGElement) && key !== 'list' && key !== 'form') el[key] = value;
  else el.setAttribute(key, value === true ? '' : String(value));
};

const append = (el, child) => {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) child.forEach((c) => append(el, c));
  else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
};

/** h('div', { class: 'card', onClick }, '텍스트', childEl, [...]) */
export function h(tag, props, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  Object.entries(props ?? {}).forEach(([key, value]) => applyProp(el, key, value));
  children.forEach((child) => append(el, child));
  return el;
}

export const replace = (el, ...children) => {
  el.replaceChildren();
  children.forEach((child) => append(el, child));
  return el;
};

export const pad2 = (n) => String(n).padStart(2, '0');

export const fmt1 = (value) => (value === null || value === undefined ? '–' : Number(value).toFixed(1));

/** 간단한 선 아이콘 */
const ICON_PATHS = Object.freeze({
  external: 'M14 4h6v6M20 4l-9 9M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',
  printer: 'M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  screen: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 21h8M12 17v4',
});

export const icon = (name, size = 18) => h('svg', {
  class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
}, h('path', { d: ICON_PATHS[name] ?? '' }));
