// 리포트: 내 리포트(본인) · 진행자용 개별/전체 리포트. 인쇄하면 발표자 한 명당 A4 한 장.
import { h, replace, icon } from '../ui/dom.js';
import { reportSheet, fitSheetsWhenReady } from '../ui/reportSheet.js';
import { summarize } from '../domain/stats.js';
import { messageFor } from '../services/errors.js';
import { href } from '../app/router.js';

const printButton = (label = 'PDF로 저장 · 인쇄') => h('button', {
  class: 'btn btn--primary', type: 'button', onClick: () => window.print(),
}, icon('printer'), label);

const toolbar = (...children) => h('div', { class: 'report__bar no-print' }, children);

const printHint = () => h('p', { class: 'fineprint no-print' },
  '인쇄 창에서 대상을 "PDF로 저장"으로 고르면 PDF 파일이 됩니다. 용지는 A4, 여백은 "기본값"을 권장해요.');

const message = (title, body, action) => h('section', { class: 'empty' }, h('h1', null, title), body && h('p', null, body), action);

export function renderReport(ctx) {
  const unsubs = [];
  let alive = true;
  const el = h('div', { class: 'report' });

  // 응답이 오는 사이 다른 이름으로 바꿔 입장했으면 그 응답은 버린다.
  const stillCurrent = (session) => alive && ctx.store.getState().session?.token === session.token;

  const load = async (session) => {
    replace(el, message('리포트를 불러오는 중…'));
    try {
      const report = await ctx.repo.myReport(session.token);
      if (!stillCurrent(session)) return;
      const project = ctx.projectById(report.projectId);
      if (!project) throw new Error(`알 수 없는 발표 번호: ${report.projectId}`);
      replace(el,
        toolbar(
          h('div', null, h('p', { class: 'eyebrow' }, 'MY REPORT'), h('h1', { class: 'page-title' }, '내 리포트')),
          h('div', { class: 'report__actions' },
            h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => load(session) }, '새로고침'), printButton())),
        reportSheet({ event: ctx.config.event, project, received: report.received, classAvg: report.classAvg }),
        report.classAvg === null && h('p', { class: 'fineprint no-print' }, '전체 평균선은 진행자가 결과를 공개한 뒤에 표시됩니다.'),
        printHint());
      fitSheetsWhenReady(el);
    } catch (error) {
      if (!stillCurrent(session)) return;
      if (error.code === 'VC_AUTH') { ctx.actions.handleError(error, '리포트 불러오기 실패'); return; }
      console.error('리포트 불러오기 실패', error);
      replace(el, message('리포트를 불러오지 못했어요', messageFor(error),
        h('button', { class: 'btn btn--primary', type: 'button', onClick: () => load(session) }, '다시 시도')));
    }
  };

  unsubs.push(ctx.store.select((s) => s.session?.participant ?? null, (me) => {
    if (!me) {
      replace(el, message('내 리포트', '입장하면 내 발표에 도착한 점수와 한줄평을 한 장으로 볼 수 있어요.',
        h('button', { class: 'btn btn--primary btn--lg', type: 'button', onClick: ctx.actions.openJoin }, '입장하기')));
    } else if (me.role !== 'presenter') {
      replace(el, message('게스트는 받은 리포트가 없어요', '발표자 본인만 자기 리포트를 볼 수 있습니다.',
        h('a', { class: 'btn btn--primary', href: href('dashboard') }, '대시보드로')));
    } else {
      load(ctx.store.getState().session);
    }
  }));

  return { el, destroy: () => { alive = false; unsubs.forEach((off) => off()); } };
}

/** 진행자용: 전체 평가를 받아 발표자별 리포트를 만든다. only가 있으면 그 발표만. */
function adminReports(ctx, only) {
  let alive = true;
  const el = h('div', { class: 'report' });

  const load = async () => {
    const { adminCode } = ctx.store.getState();
    if (!adminCode) {
      replace(el, message('진행자 전용 화면이에요', '진행자 화면에서 코드를 입력한 뒤 다시 열어 주세요.',
        h('a', { class: 'btn btn--primary', href: href('host') }, '진행자 화면으로')));
      return;
    }
    replace(el, message('리포트를 만드는 중…'));
    try {
      const all = await ctx.repo.admin.getAll(adminCode);
      if (!alive) return;
      const classAvg = summarize(all.evaluations).criteria;
      const targets = ctx.projects.filter((p) => only === null || p.id === only);
      if (targets.length === 0) { replace(el, message('없는 발표 번호예요')); return; }
      replace(el,
        toolbar(
          h('div', null, h('p', { class: 'eyebrow' }, 'HOST'), h('h1', { class: 'page-title' }, only === null ? `전체 리포트 ${targets.length}장` : '개별 리포트')),
          h('div', { class: 'report__actions' },
            h('a', { class: 'btn btn--ghost', href: href('host') }, '진행자 화면'),
            printButton(only === null ? '전체 인쇄 · PDF 저장' : 'PDF로 저장 · 인쇄'))),
        targets.map((project) => reportSheet({
          event: ctx.config.event,
          project,
          received: all.evaluations.filter((e) => e.projectId === project.id),
          classAvg,
        })),
        printHint());
      fitSheetsWhenReady(el);
    } catch (error) {
      if (!alive) return;
      console.error('전체 리포트 불러오기 실패', error);
      if (error.code === 'VC_ADMIN_DENIED') ctx.actions.setAdminCode(null);
      replace(el, message('리포트를 불러오지 못했어요', messageFor(error),
        h('a', { class: 'btn btn--primary', href: href('host') }, '진행자 화면으로')));
    }
  };

  load();
  return { el, destroy: () => { alive = false; } };
}

export const renderAdminReport = (ctx, { id }) => adminReports(ctx, id);
export const renderAdminReports = (ctx) => adminReports(ctx, null);
