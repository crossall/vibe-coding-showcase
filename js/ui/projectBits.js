// 여러 화면에서 함께 쓰는 발표 관련 조각들
import { h, pad2 } from './dom.js';

/** 썸네일. 이미지가 없으면 번호가 크게 들어간 포스터로 대체한다. */
export function thumb(project, { eager = false } = {}) {
  const poster = h('div', { class: 'thumb__poster', 'aria-hidden': 'true' },
    h('span', { class: 'thumb__poster-no' }, pad2(project.id)),
    h('span', { class: 'thumb__poster-title' }, project.title));
  const img = project.thumb && h('img', {
    class: 'thumb__img', src: project.thumb, alt: `${project.title} 화면`, loading: eager ? 'eager' : 'lazy',
    decoding: 'async', width: 800, height: 500,
    onError: () => { img.remove(); },
  });
  return h('div', { class: 'thumb', style: { '--hue': String((project.id * 47) % 360) } }, poster, img);
}

export const onAirBadge = (text = 'ON AIR') => h('span', { class: 'badge badge--live' },
  h('span', { class: 'badge__dot', 'aria-hidden': 'true' }), text);

export const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
