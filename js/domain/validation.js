// 입력 검증 (순수 함수). 서버(SQL)에서도 같은 규칙을 다시 확인한다.
import { CRITERIA, SCORE_MIN, SCORE_MAX, COMMENT_MAX, NAME_MAX } from './criteria.js';

const fail = (error) => Object.freeze({ ok: false, error });
const pass = (value) => Object.freeze({ ok: true, value });

export const normalizeText = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

export function validateEvaluation(input) {
  const scores = Array.isArray(input?.scores) ? input.scores : [];
  if (scores.length !== CRITERIA.length || scores.some((s) => s === null || s === undefined)) {
    return fail('SCORES_INCOMPLETE');
  }
  if (scores.some((s) => !Number.isInteger(s) || s < SCORE_MIN || s > SCORE_MAX)) {
    return fail('SCORES_RANGE');
  }
  const comment = normalizeText(input.comment);
  if ([...comment].length > COMMENT_MAX) return fail('COMMENT_TOO_LONG');
  return pass({ scores: [...scores], comment });
}

export function validatePin(pin) {
  return typeof pin === 'string' && /^[0-9]{4}$/.test(pin) ? pass(pin) : fail('PIN_FORMAT');
}

/** 입장 코드: 비워 두거나(이미 입장한 적이 있는 경우) 숫자 6자리 */
export function validateJoinCode(code) {
  const value = String(code ?? '').replace(/\s+/g, '');
  return value === '' || /^[0-9]{6}$/.test(value) ? pass(value) : fail('JOIN_CODE_FORMAT');
}

export function validateName(name) {
  const value = normalizeText(name);
  const length = [...value].length;
  return length >= 1 && length <= NAME_MAX ? pass(value) : fail('NAME_INVALID');
}
