// 공통 틀: 상단바, 현재 발표 알림줄, 하단 탭, 푸터
import { h, replace, pad2, icon } from '../ui/dom.js';
import { onAirBadge } from '../ui/projectBits.js';
import { remainingMs, formatClock } from '../domain/live.js';
import { href } from './router.js';

const NAV = Object.freeze([
  { route: 'home', path: '', label: '쇼케이스' },
  { route: 'dashboard', path: 'dashboard', label: '대시보드' },
  { route: 'report', path: 'report', label: '내 리포트' },
]);

export function createShell(ctx) {
  const view = h('main', { class: 'view', id: 'view', tabIndex: -1 });
  const userSlot = h('div', { class: 'topbar__user' });
  const liveBar = h('div', { class: 'livebar', hidden: true });
  const liveTimer = h('span', { class: 'livebar__timer', hidden: true });
  const offline = h('div', { class: 'notice notice--warn', role: 'status', hidden: true },
    '연결이 불안정해요. 다시 연결하는 중…');

  const navLinks = (cls) => NAV.map((item) => h('a', { class: cls, href: href(item.path), dataset: { route: item.route } }, item.label));
  const topNav = h('nav', { class: 'topbar__nav', 'aria-label': '주요 메뉴' }, navLinks('navlink'));
  const tabBar = h('nav', { class: 'tabbar', 'aria-label': '주요 메뉴' }, navLinks('tabbar__link'));

  const brand = h('a', { class: 'brand', href: href('') },
    h('span', { class: 'brand__mark', 'aria-hidden': 'true' }, '✦'),
    h('span', null, ctx.config.event.title, ' ', h('em', null, ctx.config.event.titleAccent)));

  const demoNotice = ctx.repo.isDemo && h('div', { class: 'notice notice--demo' },
    h('strong', null, '데모 모드'),
    ' 지금은 이 브라우저에만 저장됩니다(입장 코드 000000). 여러 사람이 함께 쓰려면 README의 Supabase 연결을 마쳐 주세요. ',
    h('a', { href: href('host') }, '진행자 화면에서 가짜 데이터 채우기 →'));

  const footer = h('footer', { class: 'footer' },
    h('span', null, ctx.config.event.subtitle),
    h('span', { class: 'footer__links' },
      h('a', { href: href('stage') }, '무대 화면'),
      h('a', { href: href('host') }, '진행자')));

  const root = h('div', { class: 'shell' },
    h('a', { class: 'skip-link', href: '#view', onClick: (e) => { e.preventDefault(); view.focus(); } }, '본문으로 건너뛰기'),
    h('div', { class: 'sticky-top' }, h('header', { class: 'topbar' }, brand, topNav, userSlot), liveBar),
    offline, demoNotice, view, footer, tabBar);

  // --- 사용자 영역 ---
  ctx.store.select((s) => s.session?.participant ?? null, (participant) => {
    if (!participant) {
      replace(userSlot, h('button', { class: 'btn btn--primary btn--sm', type: 'button', onClick: ctx.actions.openJoin }, '입장하기'));
      return;
    }
    const label = participant.role === 'presenter' ? `${pad2(participant.id)} ${participant.name}` : `${participant.name} (게스트)`;
    replace(userSlot, h('details', { class: 'usermenu' },
      h('summary', { class: 'usermenu__chip' }, icon('user', 16), label),
      h('div', { class: 'usermenu__panel' },
        participant.role === 'presenter' && h('a', { href: href(`p/${participant.id}`) }, '내 발표 보기'),
        h('button', { type: 'button', onClick: ctx.actions.logout }, '나가기 (다른 이름으로 입장)'))));
  });

  // --- 현재 발표 알림줄 ---
  ctx.store.select((s) => ({
    current: s.live?.currentProjectId ?? null,
    done: s.live?.currentProjectId ? Boolean(s.myEvals[s.live.currentProjectId]) : false,
    mine: s.session?.participant.id ?? null,
  }), ({ current, done, mine }) => {
    const project = ctx.projectById(current);
    liveBar.hidden = !project;
    if (!project) return;
    const cta = mine === project.id
      ? h('span', { class: 'livebar__state' }, '내 발표 중!')
      : h('a', { class: `btn btn--sm ${done ? 'btn--ghost' : 'btn--primary'}`, href: href(`p/${project.id}`) },
        done ? [icon('check', 16), '평가 완료'] : ['평가하기', icon('arrowRight', 16)]);
    replace(liveBar,
      onAirBadge(),
      h('a', { class: 'livebar__title', href: href(`p/${project.id}`) },
        h('span', { class: 'livebar__no' }, pad2(project.id)), project.title,
        h('span', { class: 'livebar__by' }, project.presenter)),
      liveTimer, cta);
  });

  ctx.onTick((nowMs) => {
    const left = remainingMs(ctx.store.getState().live?.timerEndsAt ?? null, nowMs);
    liveTimer.hidden = left === null;
    if (left !== null) {
      liveTimer.textContent = formatClock(left);
      liveTimer.classList.toggle('is-over', left === 0);
    }
  });

  ctx.store.select((s) => s.liveOk, (ok) => { offline.hidden = ok; });

  const setRoute = (routeName) => {
    root.dataset.route = routeName;
    root.querySelectorAll('[data-route]').forEach((el) => {
      if (el === root) return;
      const active = el.dataset.route === routeName || (routeName === 'project' && el.dataset.route === 'home');
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  };

  return Object.freeze({ root, view, setRoute });
}
