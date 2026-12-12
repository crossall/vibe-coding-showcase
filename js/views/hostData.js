// 진행자 화면의 데이터 영역: 발표별 집계 · 참가자 · 내보내기 · 초기화
import { h, replace, pad2, fmt1, icon } from '../ui/dom.js';
import { CRITERIA } from '../domain/criteria.js';
import { summarizeByProject } from '../domain/stats.js';
import { evaluationsToCsv } from '../domain/exportCsv.js';
import { messageFor } from '../services/errors.js';
import { href } from '../app/router.js';

const RESET_WORD = '초기화';
const CONFIRM_WINDOW_MS = 4000;
const RETRY_MS = 5000;

/** 한 번 누르면 "한 번 더 누르면 삭제"로 바뀌고, 4초 안에 다시 눌러야 실행되는 버튼 */
function confirmButton(label, confirmLabel, onConfirm) {
  let armedUntil = 0;
  let timer = null;
  const button = h('button', { class: 'btn btn--danger-ghost btn--xs', type: 'button' }, label);
  const disarm = () => { armedUntil = 0; button.textContent = label; delete button.dataset.armed; };
  button.addEventListener('click', () => {
    if (Date.now() < armedUntil) {
      clearTimeout(timer);
      disarm();
      button.disabled = true;
      onConfirm();
      return;
    }
    armedUntil = Date.now() + CONFIRM_WINDOW_MS;
    button.textContent = confirmLabel;
    button.dataset.armed = 'true';
    timer = setTimeout(disarm, CONFIRM_WINDOW_MS);
  });
  return button;
}

function downloadCsv(ctx, all) {
  const csv = evaluationsToCsv({ evaluations: all.evaluations, participants: all.participants, projects: ctx.projects });
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  const link = h('a', { href: url, download: 'vibe-coding-evaluations.csv' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function scoreTable(ctx, all) {
  const byProject = summarizeByProject(all.evaluations, ctx.projects.map((p) => p.id));
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', null, h('tr', null,
      h('th', null, '번호'), h('th', null, '발표자 · 결과물'), h('th', { class: 'num' }, '평가 수'),
      CRITERIA.map((c) => h('th', { class: 'num' }, c.label)), h('th', { class: 'num' }, '종합'), h('th', null, '리포트'))),
    h('tbody', null, ctx.projects.map((p) => {
      const s = byProject.get(p.id);
      return h('tr', null,
        h('td', null, pad2(p.id)),
        h('td', null, h('b', null, p.presenter), ' ', p.title),
        h('td', { class: 'num' }, s.count),
        s.criteria.map((v) => h('td', { class: 'num' }, fmt1(v))),
        h('td', { class: 'num' }, h('b', null, fmt1(s.overall))),
        h('td', null, h('a', { href: href(`report/${p.id}`) }, '보기')));
    }))));
}

function participantTable(ctx, all, run, reload) {
  const admin = () => ctx.store.getState().adminCode;
  const submitted = all.evaluations.reduce((acc, e) => ({ ...acc, [e.evaluatorId]: (acc[e.evaluatorId] ?? 0) + 1 }), {});
  const resetPin = async (p) => {
    const result = await run(() => ctx.repo.admin.resetPin(admin(), p.id), `${p.name}님의 PIN을 초기화했어요. 다시 입장하면 새 PIN을 정합니다.`);
    if (result) reload({ force: true });
  };
  const removeGuest = async (p) => {
    await run(() => ctx.repo.admin.removeGuest(admin(), p.id), `게스트 ${p.name}님과 그 평가를 지웠어요.`);
    reload({ force: true });
  };
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', null, h('tr', null, h('th', null, '이름'), h('th', null, '구분'), h('th', null, '입장'), h('th', { class: 'num' }, '제출한 평가'), h('th', null, '관리'))),
    h('tbody', null, all.participants.map((p) => h('tr', null,
      h('td', null, p.role === 'presenter' ? `${pad2(p.id)} ${p.name}` : p.name),
      h('td', null, p.role === 'presenter' ? '발표자' : '게스트'),
      h('td', null, p.joined ? '✓ 입장' : '–'),
      h('td', { class: 'num' }, submitted[p.id] ?? 0),
      h('td', { class: 'table__actions' },
        p.joined && h('button', { class: 'btn btn--ghost btn--xs', type: 'button', onClick: () => resetPin(p) }, 'PIN 초기화'),
        p.role === 'guest' && confirmButton('삭제', '한 번 더 누르면 삭제', () => removeGuest(p))))))));
}

function resetDialog(ctx, scope, onConfirm) {
  const input = h('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: RESET_WORD, 'aria-label': `확인을 위해 ${RESET_WORD} 입력` });
  const confirmBtn = h('button', { class: 'btn btn--danger', type: 'submit', disabled: true }, '지우기');
  input.addEventListener('input', () => { confirmBtn.disabled = input.value.trim() !== RESET_WORD; });
  const dialog = h('dialog', { class: 'modal', onClose: () => dialog.remove() },
    h('form', { class: 'modal__body', method: 'dialog', onSubmit: (event) => {
      event.preventDefault();
      if (input.value.trim() !== RESET_WORD) return;
      dialog.close();
      onConfirm();
    } },
      h('h2', { class: 'modal__title' }, scope === 'all' ? '전부 초기화할까요?' : '평가를 모두 지울까요?'),
      h('p', { class: 'modal__lead' }, scope === 'all'
        ? '평가·리액션·진행 상태에 더해 모든 사람의 입장 정보(PIN)와 게스트까지 지웁니다. 되돌릴 수 없어요.'
        : '모든 평가·리액션·진행 상태를 지웁니다. 입장 정보(PIN)는 남습니다. 되돌릴 수 없어요.'),
      h('label', { class: 'field' }, h('span', { class: 'field__label' }, `계속하려면 "${RESET_WORD}"라고 입력하세요`), input),
      h('div', { class: 'modal__actions' },
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, '취소'), confirmBtn)));
  ctx.modalRoot.append(dialog);
  dialog.showModal();
}

export function hostDataPanel(ctx, run, unsubs) {
  let alive = true;
  const admin = () => ctx.store.getState().adminCode;
  const slot = h('div', null, h('p', { class: 'empty empty--inline' }, '불러오는 중…'));

  let seq = 0;
  let retryTimer = null;
  const errorLine = h('p', { class: 'form-error', role: 'status' });
  let shownSig = null;
  // 진행자가 표 안의 버튼을 쓰는 중이면(포커스가 있거나 "한 번 더 누르면 삭제" 대기 중) 배경 새로고침은 잠시 미룬다.
  const busyInSlot = () => (slot.contains(document.activeElement) && document.activeElement !== slot)
    || Boolean(slot.querySelector('[data-armed]'));

  // 배경 새로고침: 실패해도 토스트를 띄우지 않고 표 위에 한 줄로만 알린다. 늦게 온 응답은 버린다.
  // 진행자가 직접 누른 조작 뒤에는 force로 바로 다시 그린다.
  const reload = async ({ force = false } = {}) => {
    clearTimeout(retryTimer);
    const mine = ++seq;
    let all;
    try {
      all = await ctx.repo.admin.getAll(admin());
    } catch (error) {
      console.error('진행자 데이터 불러오기 실패', error);
      if (!alive || mine !== seq) return;
      if (error.code === 'VC_ADMIN_DENIED') { ctx.actions.setAdminCode(null); return; }
      errorLine.textContent = `${messageFor(error)} 잠시 뒤 다시 시도합니다.`;
      slot.prepend(errorLine);
      retryTimer = setTimeout(reload, RETRY_MS);
      return;
    }
    if (!alive || mine !== seq) return;
    const sig = JSON.stringify(all);
    if (!force && sig === shownSig) { errorLine.remove(); return; }
    if (!force && busyInSlot()) { retryTimer = setTimeout(reload, RETRY_MS); return; }
    shownSig = sig;
    replace(slot,
      h('div', { class: 'host__exports' },
        h('a', { class: 'btn btn--primary', href: href('reports') }, icon('printer'), '전체 리포트 인쇄 · PDF'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => downloadCsv(ctx, all) }, '전체 평가 CSV 내려받기'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => reload({ force: true }) }, '새로고침')),
      h('h3', { class: 'sub-title' }, `발표별 집계 · 평가 ${all.evaluations.length}건`),
      scoreTable(ctx, all),
      h('h3', { class: 'sub-title' }, `참가자 ${all.participants.filter((p) => p.joined).length}명 입장`),
      participantTable(ctx, all, run, reload));
  };

  const reset = (scope) => resetDialog(ctx, scope, async () => {
    const result = await run(() => ctx.repo.admin.resetData(admin(), scope), '초기화했어요.');
    if (result) reload({ force: true });
  });

  const seed = async () => {
    const result = await run(() => ctx.repo.admin.seedDemo(admin()), '가짜 평가를 채웠어요. 발표자 PIN은 모두 0000입니다.');
    if (result) reload({ force: true });
  };

  unsubs.push(() => { alive = false; clearTimeout(retryTimer); });
  unsubs.push(ctx.store.select((s) => [s.live?.evaluationCount ?? null, s.live?.joinedCount ?? null], () => { reload(); }));

  return h('section', { class: 'panel' },
    h('h2', { class: 'panel__title' }, '평가 데이터'),
    slot,
    h('div', { class: 'danger-zone' },
      h('h3', { class: 'sub-title' }, '리허설 뒤 정리'),
      h('div', { class: 'host__exports' },
        ctx.repo.isDemo && h('button', { class: 'btn btn--accent', type: 'button', onClick: seed }, '데모: 가짜 평가 채우기'),
        h('button', { class: 'btn btn--danger-ghost', type: 'button', onClick: () => reset('evaluations') }, '평가만 지우기'),
        h('button', { class: 'btn btn--danger-ghost', type: 'button', onClick: () => reset('all') }, '전부 초기화'))));
}
