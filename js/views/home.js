// 쇼케이스 홈: 히어로 · 지금 무대 · 발표 라인업
import { h, replace, pad2, icon } from '../ui/dom.js';
import { thumb, onAirBadge, hostOf } from '../ui/projectBits.js';
import { reactionBar } from '../ui/reactions.js';
import { lineupStatus } from '../domain/live.js';
import { href } from '../app/router.js';

const STATUS_LABEL = Object.freeze({ done: '발표 완료', upcoming: '' });

function hero(ctx, unsubs) {
  const { event } = ctx.config;
  const stats = h('dl', { class: 'hero__stats' });
  const cta = h('div', { class: 'hero__cta' });

  unsubs.push(ctx.store.select((s) => [s.live?.joinedCount ?? null, s.live?.evaluationCount ?? null], ([joined, evals]) => {
    const stat = (value, label) => h('div', { class: 'hero__stat' }, h('dt', null, label), h('dd', null, value ?? '–'));
    replace(stats, stat(ctx.projects.length, 'PROJECTS'), stat(joined, '입장'), stat(evals, '도착한 평가'));
  }));

  unsubs.push(ctx.store.select((s) => [Boolean(s.session), s.live?.currentProjectId ?? null], ([joined, current]) => {
    replace(cta,
      !joined && h('button', { class: 'btn btn--primary btn--lg', type: 'button', onClick: ctx.actions.openJoin }, '입장하고 평가 시작하기'),
      current && h('a', { class: `btn btn--lg ${joined ? 'btn--primary' : 'btn--ghost'}`, href: href(`p/${current}`) }, '지금 발표 보기', icon('arrowRight')),
      h('a', { class: 'btn btn--lg btn--ghost', href: '#lineup-title', onClick: (e) => {
        e.preventDefault();
        document.getElementById('lineup-title')?.scrollIntoView({ behavior: 'smooth' });
      } }, '라인업 보기'));
  }));

  const marqueeItems = () => ctx.projects.map((p) => h('span', { class: 'marquee__item' },
    h('b', null, pad2(p.id)), p.title, h('span', { class: 'marquee__star' }, '✦')));

  return h('section', { class: 'hero' },
    h('p', { class: 'eyebrow' }, event.subtitle),
    h('h1', { class: 'hero__title' },
      h('span', null, event.title), h('span', { class: 'hero__accent' }, event.titleAccent)),
    h('p', { class: 'hero__tagline' }, event.tagline),
    cta, stats,
    h('div', { class: 'marquee', 'aria-hidden': 'true' },
      h('div', { class: 'marquee__track' }, marqueeItems(), marqueeItems())));
}

const countLabel = (count) => `평가 ${count}건 도착`;

function spotlight(ctx, unsubs) {
  const section = h('section', { class: 'spotlight', hidden: true, 'aria-labelledby': 'spotlight-title' });
  const countText = h('span', null, countLabel(0));
  // 구조(누가 발표 중인지, 내가 평가했는지)가 바뀔 때만 다시 그린다. 반응 버튼이 깜빡이지 않게.
  unsubs.push(ctx.store.select((s) => ({
    current: s.live?.currentProjectId ?? null,
    done: Boolean(s.myEvals[s.live?.currentProjectId]),
    me: s.session?.participant.id ?? null,
  }), ({ current, done, me }) => {
    const project = ctx.projectById(current);
    section.hidden = !project;
    if (!project) return;
    const isMine = me === project.id;
    replace(section,
      h('a', { class: 'spotlight__media', href: project.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${project.title} 사이트 새 탭에서 열기` },
        thumb(project, { eager: true })),
      h('div', { class: 'spotlight__body' },
        h('div', { class: 'spotlight__kicker' }, onAirBadge('NOW ON STAGE'), countText),
        h('h2', { class: 'spotlight__title', id: 'spotlight-title' }, h('span', { class: 'spotlight__no' }, pad2(project.id)), project.title),
        h('p', { class: 'spotlight__by' }, project.presenter, ' · ', hostOf(project.url)),
        h('div', { class: 'spotlight__actions' },
          h('a', { class: 'btn btn--ghost', href: project.url, target: '_blank', rel: 'noopener noreferrer' }, '사이트 열기', icon('external')),
          isMine
            ? h('span', { class: 'chip chip--accent' }, '내 발표 중! 화이팅 🙌')
            : h('a', { class: `btn ${done ? 'btn--ghost' : 'btn--primary'}`, href: href(`p/${project.id}`) },
              done ? [icon('check'), '평가 완료 · 수정하기'] : ['평가하기', icon('arrowRight')])),
        reactionBar({ onSend: (emoji) => ctx.actions.sendReaction(project.id, emoji) })));
  }));
  // 건수는 숫자만 바꾼다.
  unsubs.push(ctx.store.select((s) => s.live?.evalCounts?.[s.live?.currentProjectId] ?? 0, (count) => {
    countText.textContent = countLabel(count);
  }));
  return section;
}

function card(project, { status, countEl, done, isMine }) {
  return h('a', { class: 'card', href: href(`p/${project.id}`), dataset: { status } },
    h('div', { class: 'card__media' },
      thumb(project),
      h('span', { class: 'card__no' }, pad2(project.id)),
      h('span', { class: 'card__badges' },
        status === 'live' && onAirBadge(),
        STATUS_LABEL[status] && h('span', { class: 'badge' }, STATUS_LABEL[status]))),
    h('div', { class: 'card__body' },
      h('h3', { class: 'card__title' }, project.title),
      h('p', { class: 'card__by' }, project.presenter, isMine && h('span', { class: 'chip chip--accent chip--xs' }, '내 발표'))),
    h('div', { class: 'card__foot' },
      countEl,
      done && h('span', { class: 'card__done' }, icon('check', 14), '평가 완료')));
}

function lineup(ctx, unsubs) {
  let filter = 'all';
  const grid = h('div', { class: 'grid' });
  // 필터 칩은 한 번만 만들고 글자와 눌림 상태만 바꾼다(키보드 포커스가 유지되게).
  const setFilter = (value) => { filter = value; draw(); };
  const chipAll = h('button', { class: 'chip chip--toggle', type: 'button', onClick: () => setFilter('all') });
  const chipTodo = h('button', { class: 'chip chip--toggle', type: 'button', onClick: () => setFilter('todo') });
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': '라인업 필터' }, chipAll, chipTodo);
  const ids = ctx.projects.map((p) => p.id);
  // 카드마다 평가 건수 칸을 하나씩 두고, 건수가 바뀌면 글자만 고친다.
  const countEls = new Map(ctx.projects.map((p) => [p.id, h('span', null, '평가 0')]));
  const paintCounts = (counts) => countEls.forEach((el, id) => { el.textContent = `평가 ${counts[id] ?? 0}`; });

  const draw = () => {
    const s = ctx.store.getState();
    const me = s.session?.participant.id ?? null;
    const current = s.live?.currentProjectId ?? null;
    const last = s.live?.lastProjectId ?? null;
    if (!s.session) filter = 'all';
    const todo = ctx.projects.filter((p) => p.id !== me && !s.myEvals[p.id]);
    const visible = filter === 'todo' ? todo : ctx.projects;

    chipAll.textContent = `전체 ${ctx.projects.length}`;
    chipAll.setAttribute('aria-pressed', String(filter === 'all'));
    chipTodo.hidden = !s.session;
    chipTodo.textContent = `평가 전 ${todo.length}`;
    chipTodo.setAttribute('aria-pressed', String(filter === 'todo'));

    replace(grid, visible.length === 0
      ? h('p', { class: 'empty empty--inline' }, '모든 발표를 평가했어요. 수고하셨습니다! 🎉')
      : visible.map((p) => card(p, {
        status: lineupStatus(p.id, current, ids, last),
        countEl: countEls.get(p.id),
        done: Boolean(s.myEvals[p.id]),
        isMine: p.id === me,
      })));
  };

  unsubs.push(ctx.store.select((s) => [
    s.session?.participant.id ?? null, s.live?.currentProjectId ?? null, s.live?.lastProjectId ?? null, Object.keys(s.myEvals),
  ], draw));
  unsubs.push(ctx.store.select((s) => s.live?.evalCounts ?? {}, paintCounts));

  return h('section', { class: 'lineup', 'aria-labelledby': 'lineup-title' },
    h('div', { class: 'section-head' },
      h('div', null, h('p', { class: 'eyebrow' }, 'LINE-UP'), h('h2', { class: 'section-title', id: 'lineup-title' }, '발표 순서')),
      filters),
    grid);
}

export function renderHome(ctx) {
  const unsubs = [];
  const el = h('div', { class: 'home' }, hero(ctx, unsubs), spotlight(ctx, unsubs), lineup(ctx, unsubs));
  return { el, destroy: () => unsubs.forEach((off) => off()) };
}
