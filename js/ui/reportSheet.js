// 개인 리포트 한 장(A4). 화면에서는 폭에 맞춰 비율 그대로 줄어들고, 인쇄하면 한 페이지가 된다.
import { h, pad2, fmt1 } from './dom.js';
import { barList } from './charts.js';
import { CRITERIA, SCORE_MAX } from '../domain/criteria.js';
import { summarize, strengths, commentsOf } from '../domain/stats.js';

const DENSE_CHARS = 900;
const XDENSE_CHARS = 1700;
const XXDENSE_CHARS = 2600;

const densityClass = (comments) => {
  const chars = comments.reduce((sum, c) => sum + [...c].length + 12, 0);
  if (chars > XXDENSE_CHARS) return ' sheet--xdense sheet--xxdense';
  if (chars > XDENSE_CHARS) return ' sheet--xdense';
  return chars > DENSE_CHARS ? ' sheet--dense' : '';
};

// 인쇄 시 종이 높이(296mm) ÷ 폭(210mm). 화면의 시트도 같은 비율(cqw)로 그려진다.
const PAGE_RATIO = 296 / 210;
const FIT_STEP = 0.93;
const FIT_MIN = 0.45;

/**
 * 한줄평이 아주 많아 한 장을 넘치면 한줄평 글자만 조금씩 줄여 한 장에 맞춘다.
 * 시트 안 크기는 모두 시트 폭 기준이라, 화면에서 맞추면 인쇄해도 한 장에 들어간다.
 */
export function fitSheets(root) {
  root.querySelectorAll('.sheet').forEach((sheet) => {
    const page = sheet.querySelector('.sheet__page');
    if (!page || sheet.clientWidth === 0) return;
    const limit = sheet.clientWidth * PAGE_RATIO;
    let scale = 1;
    sheet.style.removeProperty('--fit');
    // 최소 높이를 잠시 풀어야 내용이 실제로 차지하는 높이를 잴 수 있다.
    page.style.minHeight = '0';
    while (page.offsetHeight > limit && scale > FIT_MIN) {
      scale *= FIT_STEP;
      sheet.style.setProperty('--fit', scale.toFixed(3));
    }
    page.style.removeProperty('min-height');
  });
}

/** 지금 한 번, 웹폰트가 다 받아진 뒤 한 번 더 맞춘다(글꼴이 바뀌면 높이가 달라진다). */
export function fitSheetsWhenReady(root) {
  fitSheets(root);
  document.fonts?.ready
    .then(() => fitSheets(root))
    .catch((error) => console.error('글꼴 준비 확인 실패', error));
}

const formatDate = (date) => `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;

/**
 * @param {{ event:object, project:object, received:{scores:number[],comment:string}[],
 *           classAvg:(number|null)[]|null, printedAt?:Date }} model
 */
export function reportSheet({ event, project, received, classAvg, printedAt = new Date() }) {
  const summary = summarize(received);
  const comments = commentsOf(received);
  const insight = strengths(summary);
  const classValues = (classAvg ?? []).map((v) => (v === null || v === undefined ? null : Number(v)));
  const hasClass = classValues.some((v) => v !== null);

  const head = h('header', { class: 'sheet__head' },
    h('div', { class: 'sheet__event' }, `${event.title} ${event.titleAccent}`, h('span', null, event.subtitle)),
    h('div', { class: 'sheet__kicker' }, '동료 평가 리포트'),
    h('h1', { class: 'sheet__title' }, h('span', { class: 'sheet__no' }, pad2(project.id)), project.title),
    h('div', { class: 'sheet__meta' }, h('b', null, project.presenter), h('span', null, project.url)));

  if (summary.count === 0) {
    return h('article', { class: 'sheet' }, h('div', { class: 'sheet__page' }, head,
      h('div', { class: 'sheet__empty' }, '아직 도착한 평가가 없어요. 발표가 끝난 뒤 다시 확인해 주세요.'),
      h('footer', { class: 'sheet__foot' }, h('span', null, `출력일 ${formatDate(printedAt)}`))));
  }

  const chart = barList(CRITERIA.map((c, i) => ({
    label: c.label,
    value: summary.criteria[i],
    max: SCORE_MAX,
    reference: hasClass ? { value: classValues[i], label: '전체 평균' } : null,
  })), { referenceLabel: hasClass ? '전체 발표 평균' : null });

  return h('article', { class: `sheet${densityClass(comments)}` }, h('div', { class: 'sheet__page' },
    head,
    h('section', { class: 'sheet__summary' },
      h('div', { class: 'sheet__hero' },
        h('div', { class: 'sheet__hero-label' }, '종합 평균'),
        h('div', { class: 'sheet__hero-value' }, fmt1(summary.overall), h('small', null, ` / ${SCORE_MAX}.0`)),
        h('div', { class: 'sheet__hero-sub' }, `평가 ${summary.count}건 · 5문항 평균`)),
      h('div', { class: 'sheet__chart' }, h('h2', { class: 'sheet__h' }, '문항별 평균'), chart)),
    insight && h('section', { class: 'sheet__insight' },
      h('div', null, h('span', null, '가장 높게 평가된 항목'), h('b', null, `${CRITERIA[insight.best].label} ${fmt1(summary.criteria[insight.best])}`)),
      h('div', null, h('span', null, '더 다듬으면 좋을 항목'), h('b', null, `${CRITERIA[insight.worst].label} ${fmt1(summary.criteria[insight.worst])}`))),
    h('section', { class: 'sheet__comments' },
      h('h2', { class: 'sheet__h' }, `한줄평 ${comments.length}개`),
      comments.length === 0
        ? h('p', { class: 'sheet__none' }, '한줄평은 아직 없어요.')
        : h('ul', null, comments.map((c) => h('li', null, c)))),
    h('footer', { class: 'sheet__foot' },
      h('span', null, '평가자는 익명으로 표시됩니다 · 1(아쉬워요)~5(최고예요)'),
      h('span', null, `출력일 ${formatDate(printedAt)}`))));
}
