// 무대 화면(프로젝터용): 지금 발표 · 타이머 · 입장 QR · 도착한 평가 수 · 다음 순서
import { h, replace, pad2 } from '../ui/dom.js';
import { thumb, onAirBadge } from '../ui/projectBits.js';
import { qrSvg } from '../ui/qr.js';
import { remainingMs, formatClock } from '../domain/live.js';
import { REACTIONS } from '../domain/criteria.js';
import { href } from '../app/router.js';

const NEXT_COUNT = 4;
const WARN_MS = 30_000;
const JOIN_CODE_REFRESH_MS = 30_000;

/** 입장 QR. 진행자 코드가 있으면 입장 코드를 QR 주소에 넣고 크게 보여 준다. */
function joinPanel(ctx, siteUrl) {
  const box = h('div', { class: 'stage__join' });
  let shown;

  const paint = ({ code, known }) => {
    const key = `${known}:${code}`;
    if (key === shown) return;
    shown = key;
    const target = code ? `${siteUrl}#/join/${code}` : siteUrl;
    const qr = qrSvg(target, { label: '쇼케이스 입장 QR 코드' });
    replace(box,
      h('div', { class: 'stage__qr' }, qr ?? h('span', { class: 'stage__qr-fallback' }, 'QR을 만들 수 없어요')),
      h('div', { class: 'stage__join-text' },
        h('b', null, 'QR로 입장해서 평가하기'),
        code && h('span', { class: 'stage__joincode' }, h('small', null, '입장 코드'), code),
        h('span', null, siteUrl.replace(/^https?:\/\//, '')),
        !known && h('span', { class: 'stage__join-hint' }, '진행자 화면의 "무대 화면 열기"로 열면 입장 코드가 표시돼요.')));
  };

  const refresh = async () => {
    const adminCode = ctx.store.getState().adminCode;
    if (!adminCode) { paint({ code: null, known: false }); return; }
    try {
      const result = await ctx.repo.admin.verify(adminCode);
      paint({ code: result.joinCode ?? null, known: true });
    } catch (error) {
      console.error('입장 코드 불러오기 실패', error);
      if (error.code === 'VC_ADMIN_DENIED') paint({ code: null, known: false });
      // 일시적 오류면 지금 보이는 QR을 그대로 둔다.
    }
  };

  paint({ code: null, known: Boolean(ctx.store.getState().adminCode) });
  refresh();
  const timer = setInterval(refresh, JOIN_CODE_REFRESH_MS);
  return { el: box, destroy: () => clearInterval(timer) };
}

export function renderStage(ctx) {
  const unsubs = [];
  const siteUrl = `${window.location.origin}${window.location.pathname}`;
  const main = h('div', { class: 'stage__main' });
  const timer = h('div', { class: 'stage__timer', hidden: true });
  const count = h('div', { class: 'stage__count' });
  const cheers = h('div', { class: 'stage__cheers' });
  const next = h('div', { class: 'stage__next' });

  const join = joinPanel(ctx, siteUrl);
  unsubs.push(join.destroy);

  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      console.error('전체 화면 전환 실패', error);
      ctx.toast.show('전체 화면으로 바꾸지 못했어요. F11을 눌러 주세요.', { tone: 'error' });
    }
  };

  unsubs.push(ctx.store.select((s) => [s.live?.currentProjectId ?? null, s.live?.lastProjectId ?? null], ([current, last]) => {
    const project = ctx.projectById(current);
    if (!project) {
      replace(main, h('div', { class: 'stage__idle' },
        h('p', { class: 'eyebrow' }, ctx.config.event.subtitle),
        h('h1', { class: 'stage__idle-title' }, ctx.config.event.title, h('span', { class: 'hero__accent' }, ctx.config.event.titleAccent)),
        h('p', { class: 'stage__idle-sub' }, last === null ? '곧 시작합니다 · QR로 먼저 입장해 주세요' : '잠시 쉬어 갑니다 · 곧 다음 발표가 이어집니다')));
    } else {
      replace(main,
        h('div', { class: 'stage__info' },
          h('div', { class: 'stage__kicker' }, onAirBadge('NOW ON STAGE'), h('span', null, `${ctx.projects.indexOf(project) + 1} / ${ctx.projects.length}`)),
          h('div', { class: 'stage__no' }, pad2(project.id)),
          h('h1', { class: 'stage__title' }, project.title),
          h('p', { class: 'stage__by' }, project.presenter)),
        h('div', { class: 'stage__media' }, thumb(project, { eager: true })));
    }
    // 대기 중이면 마지막으로 진행한 발표 다음부터 보여 준다.
    const index = ctx.projects.indexOf(project ?? ctx.projectById(last));
    const upcoming = ctx.projects.slice(index + 1, index + 1 + NEXT_COUNT);
    replace(next, upcoming.length > 0 && [h('span', { class: 'stage__next-label' }, 'NEXT'),
      upcoming.map((p) => h('span', { class: 'stage__next-item' }, h('b', null, pad2(p.id)), `${p.presenter} · ${p.title}`))]);
  }));

  unsubs.push(ctx.store.select((s) => ({
    n: s.live?.evalCounts?.[s.live?.currentProjectId] ?? 0, total: s.live?.evaluationCount ?? 0,
    live: s.live?.currentProjectId ?? null, rx: s.live?.reactions ?? {},
  }), ({ n, total, live, rx }) => {
    replace(count,
      h('div', { class: 'stage__count-value' }, live === null ? total : n),
      h('div', { class: 'stage__count-label' }, live === null ? '지금까지 도착한 평가' : '이 발표에 도착한 평가'));
    replace(cheers, REACTIONS.map((emoji) => h('span', { class: 'stage__cheer' }, emoji, h('b', null, rx[emoji] ?? 0))));
  }));

  unsubs.push(ctx.onTick((nowMs) => {
    const left = remainingMs(ctx.store.getState().live?.timerEndsAt ?? null, nowMs);
    timer.hidden = left === null;
    if (left === null) return;
    timer.textContent = left === 0 ? 'TIME!' : formatClock(left);
    timer.classList.toggle('is-warn', left > 0 && left <= WARN_MS);
    timer.classList.toggle('is-over', left === 0);
  }));

  const el = h('div', { class: 'stage' },
    h('div', { class: 'stage__top no-print' },
      h('a', { class: 'btn btn--ghost btn--xs', href: href('') }, '← 쇼케이스'),
      h('button', { class: 'btn btn--ghost btn--xs', type: 'button', onClick: fullscreen }, '전체 화면')),
    main,
    h('aside', { class: 'stage__rail' }, timer, count, cheers, join.el),
    next);

  return { el, destroy: () => unsubs.forEach((off) => off()) };
}
