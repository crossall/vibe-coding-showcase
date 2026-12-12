// 진행자 화면: 코드 확인 → 발표 진행(순서·타이머·결과 공개) → 데이터 관리
import { h, replace, pad2, icon } from '../ui/dom.js';
import { onAirBadge } from '../ui/projectBits.js';
import { remainingMs, formatClock } from '../domain/live.js';
import { messageFor } from '../services/errors.js';
import { DEMO_ADMIN_CODE } from '../services/localRepo.js';
import { hostDataPanel } from './hostData.js';
import { href } from '../app/router.js';

function gate(ctx) {
  const input = h('input', {
    class: 'input', id: 'host-code', type: 'password', autocomplete: 'off', required: true,
    placeholder: ctx.repo.isDemo ? `데모 모드 코드: ${DEMO_ADMIN_CODE}` : '진행자 코드',
  });
  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, '진행자 화면 열기');
  const onSubmit = async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      await ctx.repo.admin.verify(input.value);
      ctx.actions.setAdminCode(input.value);
    } catch (error) {
      console.error('진행자 코드 확인 실패', error);
      errorBox.textContent = messageFor(error);
      errorBox.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
  return h('section', { class: 'panel gate' },
    h('h1', { class: 'panel__title' }, '진행자 화면'),
    h('p', { class: 'panel__lead' }, '발표 순서 진행, 타이머, 결과 공개, 전체 리포트 인쇄를 여기서 합니다.'),
    h('form', { onSubmit, noValidate: true },
      h('label', { class: 'field', for: 'host-code' }, h('span', { class: 'field__label' }, '진행자 코드'), input),
      errorBox, button));
}

/** 입장 코드: 처음 입장하는 사람만 필요. 무대 화면 QR에 들어간다. */
function joinCodeTool(ctx, run) {
  const admin = () => ctx.store.getState().adminCode;
  const value = h('span', { class: 'host__joincode' }, '······');
  const toggle = h('button', { class: 'btn btn--ghost btn--sm', type: 'button', disabled: true }, '켜기/끄기');
  const renewBtn = h('button', { class: 'btn btn--ghost btn--sm', type: 'button', hidden: true }, '새 코드');

  const paint = (code) => {
    value.textContent = code ?? '꺼짐';
    value.classList.toggle('is-off', !code);
    renewBtn.hidden = !code;
    toggle.disabled = false;
    toggle.textContent = code ? '끄기' : '켜기';
    toggle.onclick = () => change(!code);
  };
  const change = async (enabled) => {
    toggle.disabled = true;
    renewBtn.disabled = true;
    const result = await run(() => ctx.repo.admin.setJoinCode(admin(), enabled),
      enabled ? '새 입장 코드를 만들었어요. 무대 화면 QR도 바뀝니다.' : '입장 코드를 껐어요. 링크만 있으면 누구나 입장할 수 있어요.');
    toggle.disabled = false;
    renewBtn.disabled = false;
    if (result) paint(result.joinCode);
  };
  renewBtn.addEventListener('click', () => change(true));

  // 표시용으로 한 번 받아 온다. 실패하면 코드 칸만 비워 두고 진행자는 계속 쓸 수 있다.
  ctx.repo.admin.verify(admin())
    .then((result) => paint(result.joinCode))
    .catch((error) => { console.error('입장 코드 불러오기 실패', error); value.textContent = '불러오지 못함'; });

  return h('div', { class: 'host__tool' },
    h('span', { class: 'host__tool-label' }, '입장 코드'), value, renewBtn, toggle,
    h('span', { class: 'host__tool-hint' }, '처음 입장할 때만 필요해요. 무대 화면 QR에 들어 있어요.'));
}

function controlPanel(ctx, run, unsubs) {
  const now = h('div', { class: 'host__now' });
  const nowCount = h('span', null, '0');
  const timer = h('span', { class: 'host__timer' });
  const resultsBtn = h('button', { class: 'btn', type: 'button' });
  const list = h('ol', { class: 'host__list' });
  const ids = ctx.projects.map((p) => p.id);
  const admin = () => ctx.store.getState().adminCode;

  const setCurrent = (projectId) => run(() => ctx.repo.admin.setCurrent(admin(), projectId));
  const step = (delta) => {
    const { currentProjectId = null, lastProjectId = null } = ctx.store.getState().live ?? {};
    // 대기 화면에서 "다음"을 누르면 마지막으로 진행한 발표 다음부터 이어 간다.
    const anchor = currentProjectId ?? lastProjectId;
    const index = anchor === null ? (delta > 0 ? -1 : ids.length) : ids.indexOf(anchor) + (currentProjectId === null && delta < 0 ? 1 : 0);
    const target = ids[index + delta];
    if (target !== undefined) setCurrent(target);
  };

  const rowCounts = new Map(ctx.projects.map((p) => [p.id, h('span', { class: 'host__row-count' }, '평가 0')]));

  // 구조(현재 발표)가 바뀔 때만 다시 그린다. 버튼을 누르는 중에 깜빡이지 않게.
  unsubs.push(ctx.store.select((s) => [s.live?.currentProjectId ?? null, s.live?.lastProjectId ?? null], ([current, last]) => {
    const project = ctx.projectById(current);
    const index = project ? ctx.projects.indexOf(project) : -1;
    const lastProject = ctx.projectById(last);
    const resumeHint = lastProject && index === -1
      ? `마지막 발표: ${pad2(lastProject.id)} ${lastProject.presenter}. "이어서 진행"을 누르면 다음 순서로 넘어갑니다.`
      : '"다음 발표"를 누르면 1번부터 시작합니다.';
    replace(now,
      h('div', { class: 'host__now-info' },
        project ? onAirBadge() : h('span', { class: 'badge' }, '대기 중'),
        h('div', { class: 'host__now-title' }, project ? `${pad2(project.id)} ${project.title}` : '지금은 대기 화면이에요'),
        h('div', { class: 'host__now-by' }, project ? [project.presenter, ' · 도착한 평가 ', nowCount, '건'] : resumeHint)),
      h('div', { class: 'host__now-actions' },
        h('button', { class: 'btn btn--ghost', type: 'button', disabled: project ? index <= 0 : !lastProject, onClick: () => step(-1) }, icon('arrowLeft'), '이전'),
        h('button', { class: 'btn btn--primary btn--lg', type: 'button', disabled: (project ?? lastProject) === ctx.projects.at(-1), onClick: () => step(1) },
          project ? '다음 발표' : (lastProject ? '이어서 진행' : '발표 시작'), icon('arrowRight')),
        project && h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => setCurrent(null) }, '대기 화면으로')));
    replace(list, ctx.projects.map((p) => h('li', { class: 'host__row', dataset: { live: String(p.id === current) } },
      h('span', { class: 'host__row-no' }, pad2(p.id)),
      h('span', { class: 'host__row-title' }, h('b', null, p.presenter), p.title),
      rowCounts.get(p.id),
      h('button', { class: 'btn btn--ghost btn--xs', type: 'button', disabled: p.id === current, onClick: () => setCurrent(p.id) },
        p.id === current ? '발표 중' : '이 발표로'))));
  }));

  // 건수는 숫자만 바꾼다.
  unsubs.push(ctx.store.select((s) => [s.live?.currentProjectId ?? null, s.live?.evalCounts ?? {}], ([current, counts]) => {
    nowCount.textContent = String(counts[current] ?? 0);
    rowCounts.forEach((el, id) => { el.textContent = `평가 ${counts[id] ?? 0}`; });
  }));

  unsubs.push(ctx.store.select((s) => s.live?.resultsOpen ?? false, (open) => {
    resultsBtn.className = `btn ${open ? 'btn--ghost' : 'btn--accent'}`;
    resultsBtn.textContent = open ? '결과 다시 숨기기' : '🏆 결과 공개하기';
    resultsBtn.onclick = () => run(() => ctx.repo.admin.setResultsOpen(admin(), !open),
      open ? '결과를 다시 숨겼어요.' : '결과를 공개했어요! 모두의 대시보드에 표시됩니다.');
  }));

  unsubs.push(ctx.onTick((nowMs) => {
    const left = remainingMs(ctx.store.getState().live?.timerEndsAt ?? null, nowMs);
    timer.textContent = left === null ? '타이머 꺼짐' : formatClock(left);
    timer.classList.toggle('is-over', left === 0);
  }));

  const timerBtn = (seconds) => h('button', {
    class: 'btn btn--ghost btn--sm', type: 'button', onClick: () => run(() => ctx.repo.admin.setTimer(admin(), seconds)),
  }, `${seconds / 60}분`);

  return h('section', { class: 'panel' },
    h('div', { class: 'panel__head' },
      h('h2', { class: 'panel__title' }, '발표 진행'),
      // rel=opener: 새 탭이 이 탭의 sessionStorage(진행자 코드)를 물려받아 무대 화면 QR에 입장 코드를 넣을 수 있다.
      h('a', { class: 'btn btn--ghost btn--sm', href: href('stage'), target: '_blank', rel: 'opener' }, icon('screen', 16), '무대 화면 열기')),
    now,
    h('div', { class: 'host__tools' },
      h('div', { class: 'host__tool' }, h('span', { class: 'host__tool-label' }, '발표 타이머'), timer,
        ctx.config.timerPresets.map(timerBtn),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onClick: () => run(() => ctx.repo.admin.setTimer(admin(), null)) }, '끄기')),
      h('div', { class: 'host__tool' }, h('span', { class: 'host__tool-label' }, '결과 공개'), resultsBtn),
      joinCodeTool(ctx, run)),
    h('details', { class: 'host__all' }, h('summary', null, '전체 순서에서 고르기'), list));
}

export function renderHost(ctx) {
  let unsubs = [];
  const body = h('div', { class: 'host' });

  /** 진행자 조작 실행: 성공하면 현장 상태를 바로 새로 받고, 코드가 틀렸으면 다시 입력받는다. */
  const run = async (action, okMessage = null) => {
    try {
      const result = await action();
      if (okMessage) ctx.toast.show(okMessage, { tone: 'ok' });
      await ctx.actions.refreshLive();
      return result;
    } catch (error) {
      console.error('진행자 조작 실패', error);
      ctx.toast.show(messageFor(error), { tone: 'error' });
      if (error.code === 'VC_ADMIN_DENIED') ctx.actions.setAdminCode(null);
      return null;
    }
  };

  const off = ctx.store.select((s) => Boolean(s.adminCode), (authed) => {
    unsubs.forEach((fn) => fn());
    unsubs = [];
    if (!authed) { replace(body, gate(ctx)); return; }
    replace(body,
      h('header', { class: 'page-head page-head--row' },
        h('div', null, h('p', { class: 'eyebrow' }, 'HOST'), h('h1', { class: 'page-title' }, '진행자 화면')),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onClick: () => ctx.actions.setAdminCode(null) }, '진행자 모드 끝내기')),
      controlPanel(ctx, run, unsubs),
      hostDataPanel(ctx, run, unsubs));
  });

  return { el: body, destroy: () => { off(); unsubs.forEach((fn) => fn()); } };
}
