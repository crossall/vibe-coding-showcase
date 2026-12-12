// 평가 폼: 5문항(1~5점) + 한줄평. 작성 중인 내용은 이 기기에 임시 저장한다.
import { h, icon } from './dom.js';
import { CRITERIA, SCORE_LABELS, COMMENT_MAX, SCORE_MIN, SCORE_MAX } from '../domain/criteria.js';
import { validateEvaluation } from '../domain/validation.js';
import { messageFor } from '../services/errors.js';

const SCORES = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);
const draftKey = (evaluatorId, projectId) => `vc.draft.v1.${evaluatorId}.${projectId}`;
/** 글자(코드 포인트) 기준으로 자른다. maxLength는 이모지를 2자로 세서 서버 기준과 어긋난다. */
const clampChars = (text, max) => {
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join('') : text;
};

const readDraft = (key) => {
  try {
    const draft = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return draft && Array.isArray(draft.scores) && draft.scores.length === CRITERIA.length ? draft : null;
  } catch {
    return null; // 임시 저장은 편의 기능: 못 읽으면 빈 폼으로 시작한다
  }
};
const writeDraft = (key, value) => {
  try {
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // 저장소를 못 쓰는 환경에서는 임시 저장 없이 동작한다
  }
};

/**
 * 이미 제출한 평가를 고칠 때(initial이 있을 때)는 예전 임시 저장을 버리고 제출한 값에서 시작한다.
 * @param {{ evaluatorId:number, projectId:number, initial?:{scores:number[],comment:string},
 *           onSubmit:(value)=>Promise<void>, onCancel?:()=>void }} options
 */
export function evalForm({ evaluatorId, projectId, initial = null, onSubmit, onCancel = null }) {
  const key = draftKey(evaluatorId, projectId);
  if (initial) writeDraft(key, null);
  const start = (initial ? null : readDraft(key)) ?? initial ?? { scores: CRITERIA.map(() => null), comment: '' };
  let scores = [...start.scores];
  let busy = false;

  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const submitBtn = h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' });
  const counter = h('span', { class: 'field__count' });
  const comment = h('input', {
    class: 'input', id: `comment-${projectId}`, type: 'text', autocomplete: 'off',
    placeholder: '예: 바로 수업에 써 보고 싶어요!', value: clampChars(start.comment ?? '', COMMENT_MAX),
  });

  const sync = () => {
    const answered = scores.filter((s) => s !== null).length;
    submitBtn.disabled = busy || answered < CRITERIA.length;
    submitBtn.textContent = answered < CRITERIA.length
      ? `${CRITERIA.length - answered}문항 남았어요`
      : (initial ? '수정한 평가 저장하기' : '평가 제출하기');
    counter.textContent = `${[...comment.value].length}/${COMMENT_MAX}`;
  };
  const saveDraft = () => writeDraft(key, { scores, comment: comment.value });

  const rows = CRITERIA.map((criterion, index) => {
    const picked = h('span', { class: 'q__picked' });
    const buttons = SCORES.map((score) => h('button', {
      class: 'score', type: 'button', role: 'radio', 'aria-label': `${score}점 · ${SCORE_LABELS[score - 1]}`,
      onClick: () => choose(score),
    }, score));
    const paint = () => {
      buttons.forEach((btn, i) => {
        const selected = scores[index] === SCORES[i];
        btn.setAttribute('aria-checked', String(selected));
        btn.classList.toggle('is-below', scores[index] !== null && SCORES[i] < scores[index]);
        btn.tabIndex = selected || (scores[index] === null && i === 0) ? 0 : -1;
      });
      picked.textContent = scores[index] === null ? '' : SCORE_LABELS[scores[index] - 1];
    };
    function choose(score) {
      scores = scores.map((s, i) => (i === index ? score : s));
      paint();
      sync();
      saveDraft();
    }
    const onKeydown = (event) => {
      const delta = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!delta) return;
      event.preventDefault();
      const next = Math.min(SCORE_MAX, Math.max(SCORE_MIN, (scores[index] ?? SCORE_MIN - (delta > 0 ? 1 : 0)) + delta));
      choose(next);
      buttons[next - SCORE_MIN].focus();
    };
    paint();
    return h('div', { class: 'q' },
      h('div', { class: 'q__head' },
        h('span', { class: 'q__no' }, `Q${index + 1}`),
        h('div', null,
          h('div', { class: 'q__label', id: `q-${projectId}-${index}` }, criterion.label, picked),
          h('div', { class: 'q__text' }, criterion.question))),
      h('div', { class: 'q__scores', role: 'radiogroup', 'aria-labelledby': `q-${projectId}-${index}`, onKeydown }, buttons));
  });

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const result = validateEvaluation({ scores, comment: comment.value });
    if (!result.ok) {
      errorBox.textContent = messageFor(result.error);
      errorBox.hidden = false;
      return;
    }
    errorBox.hidden = true;
    busy = true;
    sync();
    try {
      await onSubmit(result.value);
      writeDraft(key, null);
    } catch (error) {
      console.error('평가 제출 실패', error);
      errorBox.textContent = messageFor(error);
      errorBox.hidden = false;
    } finally {
      busy = false;
      sync();
    }
  };

  // 한글 조합 중에는 자르지 않는다(글자가 깨짐). 조합이 끝나면 자른다.
  const clampComment = () => {
    const clamped = clampChars(comment.value, COMMENT_MAX);
    if (clamped === comment.value) return;
    const caret = Math.min(comment.selectionStart ?? clamped.length, clamped.length);
    comment.value = clamped;
    comment.setSelectionRange(caret, caret);
  };
  comment.addEventListener('input', (event) => {
    if (!event.isComposing) clampComment();
    sync();
    saveDraft();
  });
  comment.addEventListener('compositionend', () => { clampComment(); sync(); saveDraft(); });
  sync();

  return h('form', { class: 'evalform', onSubmit: handleSubmit, noValidate: true },
    h('div', { class: 'evalform__scale', 'aria-hidden': 'true' }, h('span', null, '1 아쉬워요'), h('span', null, '5 최고예요')),
    rows,
    h('label', { class: 'field', for: `comment-${projectId}` },
      h('span', { class: 'field__label' }, '한줄평 ', h('span', { class: 'field__optional' }, '(선택 · 발표자에게 익명으로 전달)'), counter),
      comment),
    errorBox,
    submitBtn,
    onCancel && h('button', { class: 'btn btn--ghost btn--block', type: 'button', onClick: onCancel }, '취소'),
    h('p', { class: 'evalform__note' }, icon('lock', 14), '점수와 한줄평은 발표자에게 익명으로 전달됩니다.'));
}
