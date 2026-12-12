// 대시보드: 참여 현황 · (공개 후) 결과 · 내 리포트 바로가기
import { h, replace, pad2, fmt1, icon } from '../ui/dom.js';
import { barList } from '../ui/charts.js';
import { CRITERIA, SCORE_MAX } from '../domain/criteria.js';
import { presentedCount } from '../domain/live.js';
import { href } from '../app/router.js';

const RETRY_MS = 5000;

const tile = (label, value, sub) => h('div', { class: 'tile' },
  h('div', { class: 'tile__label' }, label),
  h('div', { class: 'tile__value' }, value),
  sub && h('div', { class: 'tile__sub' }, sub));

function tiles(ctx, data) {
  const s = ctx.store.getState();
  const me = s.session?.participant ?? null;
  const total = ctx.projects.length;
  const current = ctx.projectById(s.live?.currentProjectId ?? null);
  const presented = presentedCount(s.live?.currentProjectId ?? null, ctx.projects.map((p) => p.id), s.live?.lastProjectId ?? null);
  const mineTotal = me ? total - (me.role === 'presenter' ? 1 : 0) : null;
  const progressSub = current ? `지금: ${current.presenter}` : (presented > 0 ? '쉬는 중 · 곧 이어집니다' : '발표 대기 중');
  return h('div', { class: 'tiles' },
    tile('도착한 평가', data?.evaluationCount ?? '–', '지금까지 제출된 평가 수'),
    tile('평가에 참여한 사람', data?.evaluatorCount ?? '–', data ? `입장 ${data.joinedCount}명` : null),
    tile('발표 진행', `${presented > 0 ? presented : '–'} / ${total}`, progressSub),
    me && tile('내가 한 평가', `${Object.keys(s.myEvals).length} / ${mineTotal}`, '남은 발표는 라인업의 "평가 전"에서'));
}

const projectLabel = (ctx, projectId) => {
  const project = ctx.projectById(projectId);
  return project ? { label: `${pad2(project.id)} ${project.title}`, sub: project.presenter } : { label: `#${projectId}` };
};

function results(ctx, data, failed) {
  if (!data) {
    return h('p', { class: 'empty empty--inline', role: 'status' },
      failed ? '대시보드를 불러오지 못했어요. 잠시 후 자동으로 다시 시도합니다.' : '불러오는 중…');
  }
  if (!data.resultsOpen) {
    return h('div', { class: 'locked' },
      h('div', { class: 'locked__icon', 'aria-hidden': 'true' }, icon('lock', 28)),
      h('h3', null, '결과는 아직 비공개예요'),
      h('p', null, '모든 발표가 끝나면 진행자가 결과를 공개합니다. 그때까지는 참여 현황만 볼 수 있어요.'));
  }
  if (data.topOverall.length === 0) return h('p', { class: 'empty empty--inline' }, '아직 집계할 평가가 없어요.');

  const podium = h('ol', { class: 'podium' }, data.topOverall.map((row) => {
    const project = ctx.projectById(row.projectId);
    return h('li', { class: 'podium__item', dataset: { rank: String(row.rank) } },
      h('span', { class: 'podium__rank' }, row.rank),
      h('a', { class: 'podium__name', href: href(`p/${row.projectId}`) },
        h('b', null, project?.title ?? `#${row.projectId}`), h('span', null, project?.presenter ?? '')),
      h('span', { class: 'podium__score' }, fmt1(row.value), h('small', null, ` · ${row.count}건`)));
  }));

  const classBars = barList(CRITERIA.map((c, i) => ({
    label: c.label, value: data.classAvg[i] === null ? null : Number(data.classAvg[i]), max: SCORE_MAX,
    tip: [c.label, `전체 평균 ${fmt1(data.classAvg[i])} / ${SCORE_MAX}`],
  })));

  const awards = h('div', { class: 'awards' }, CRITERIA.map((c, i) => h('div', { class: 'award' },
    h('div', { class: 'award__label' }, `${c.label} 부문`),
    h('ol', { class: 'award__list' }, (data.topByCriterion[i] ?? []).map((row) => {
      const { label, sub } = projectLabel(ctx, row.projectId);
      return h('li', null, h('span', { class: 'award__rank' }, row.rank), h('span', { class: 'award__name' }, label, h('small', null, sub)),
        h('b', null, fmt1(row.value)));
    })))));

  return h('div', { class: 'results' },
    h('div', { class: 'results__col' }, h('h3', { class: 'sub-title' }, '종합 TOP 5'), podium,
      h('p', { class: 'fineprint' }, `평가를 ${data.minCount}건 이상 받은 발표 기준 · 5문항 평균`)),
    h('div', { class: 'results__col' }, h('h3', { class: 'sub-title' }, '문항별 전체 평균'), classBars),
    h('div', { class: 'results__wide' }, h('h3', { class: 'sub-title' }, '부문별 TOP 3'), awards));
}

function receivedCounts(ctx) {
  const counts = ctx.store.getState().live?.evalCounts ?? {};
  const max = Math.max(1, ...ctx.projects.map((p) => counts[p.id] ?? 0));
  return barList(ctx.projects.map((p) => ({
    label: `${pad2(p.id)} ${p.presenter}`, value: counts[p.id] ?? 0, max, valueText: String(counts[p.id] ?? 0),
    tip: [`${pad2(p.id)} ${p.title}`, `${p.presenter} · 받은 평가 ${counts[p.id] ?? 0}건`],
  })), { dense: true });
}

export function renderDashboard(ctx) {
  const unsubs = [];
  let data = null;
  let failed = false;
  let alive = true;
  let seq = 0;
  let retryTimer = null;
  const tilesSlot = h('div');
  const resultsSlot = h('div');
  const countsSlot = h('div');
  const reportSlot = h('div');

  const draw = () => {
    replace(tilesSlot, tiles(ctx, data));
    replace(resultsSlot, results(ctx, data, failed));
  };

  // 늦게 도착한 옛 응답은 버린다. 실패하면 보이던 결과는 그대로 두고 5초 뒤 다시 시도한다.
  const load = async () => {
    clearTimeout(retryTimer);
    const mine = ++seq;
    try {
      const next = await ctx.repo.dashboard();
      if (!alive || mine !== seq) return;
      data = next;
      failed = false;
      draw();
    } catch (error) {
      console.error('대시보드를 불러오지 못했습니다', error);
      if (!alive || mine !== seq) return;
      failed = true;
      if (!data) draw();
      retryTimer = setTimeout(load, RETRY_MS);
    }
  };

  unsubs.push(ctx.store.select((s) => [s.live?.evaluationCount ?? null, s.live?.resultsOpen ?? null], load));
  unsubs.push(ctx.store.select((s) => [
    s.live?.currentProjectId ?? null, s.live?.lastProjectId ?? null, s.session?.participant.id ?? null, Object.keys(s.myEvals).length,
  ], draw));
  unsubs.push(ctx.store.select((s) => s.live?.evalCounts ?? {}, () => replace(countsSlot, receivedCounts(ctx))));
  unsubs.push(ctx.store.select((s) => s.session?.participant ?? null, (me) => {
    if (!me) {
      replace(reportSlot, h('div', { class: 'cta-card' },
        h('div', null, h('h3', null, '내 리포트'), h('p', null, '입장하면 내 발표에 도착한 점수와 한줄평을 한 장으로 볼 수 있어요.')),
        h('button', { class: 'btn btn--primary', type: 'button', onClick: ctx.actions.openJoin }, '입장하기')));
    } else if (me.role === 'presenter') {
      replace(reportSlot, h('div', { class: 'cta-card' },
        h('div', null, h('h3', null, `${me.name}님의 리포트`), h('p', null, '받은 점수와 한줄평을 A4 한 장으로 정리했어요. PDF로 저장할 수 있습니다.')),
        h('a', { class: 'btn btn--primary', href: href('report') }, icon('printer'), '리포트 보기 · PDF 저장')));
    } else {
      replace(reportSlot);
    }
  }));

  const el = h('div', { class: 'dashboard' },
    h('header', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'DASHBOARD'), h('h1', { class: 'page-title' }, '평가 대시보드')),
    tilesSlot,
    reportSlot,
    h('section', { class: 'panel' }, h('h2', { class: 'panel__title' }, '결과'), resultsSlot),
    h('section', { class: 'panel' }, h('h2', { class: 'panel__title' }, '발표별 받은 평가 수'), countsSlot));

  return { el, destroy: () => { alive = false; clearTimeout(retryTimer); unsubs.forEach((off) => off()); } };
}
