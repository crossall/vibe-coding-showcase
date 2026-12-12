import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITERIA, COMMENT_MAX } from '../js/domain/criteria.js';
import {
  normalizeText, validateEvaluation, validatePin, validateName, validateJoinCode,
} from '../js/domain/validation.js';

test('평가 기준은 5문항이다', () => {
  assert.equal(CRITERIA.length, 5);
  assert.ok(CRITERIA.every((c) => c.key && c.label && c.question));
});

test('normalizeText: 앞뒤 공백과 연속 공백을 정리한다', () => {
  assert.equal(normalizeText('  아이디어가\n\n  좋아요  '), '아이디어가 좋아요');
  assert.equal(normalizeText(null), '');
});

test('validateEvaluation: 올바른 입력은 정리된 값을 돌려준다', () => {
  const input = { scores: [5, 4, 3, 4, 5], comment: '  바로 쓰고 싶어요 ' };
  const result = validateEvaluation(input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { scores: [5, 4, 3, 4, 5], comment: '바로 쓰고 싶어요' });
  assert.notEqual(result.value.scores, input.scores, '입력 배열을 그대로 돌려주지 않는다');
});

test('validateEvaluation: 한줄평은 비워도 된다', () => {
  assert.equal(validateEvaluation({ scores: [1, 1, 1, 1, 1], comment: '' }).ok, true);
});

test('validateEvaluation: 빠진 문항, 범위 밖 점수, 긴 한줄평을 거부한다', () => {
  assert.equal(validateEvaluation({ scores: [5, 4, null, 4, 5], comment: '' }).error, 'SCORES_INCOMPLETE');
  assert.equal(validateEvaluation({ scores: [5, 4, 4, 5], comment: '' }).error, 'SCORES_INCOMPLETE');
  assert.equal(validateEvaluation({ scores: [5, 4, 6, 4, 5], comment: '' }).error, 'SCORES_RANGE');
  assert.equal(validateEvaluation({ scores: [5, 4, 2.5, 4, 5], comment: '' }).error, 'SCORES_RANGE');
  assert.equal(validateEvaluation({ scores: [5, 4, 3, 4, 5], comment: '가'.repeat(COMMENT_MAX + 1) }).error, 'COMMENT_TOO_LONG');
  assert.equal(validateEvaluation(null).error, 'SCORES_INCOMPLETE');
});

test('validatePin: 숫자 4자리만 허용한다', () => {
  assert.equal(validatePin('0421').ok, true);
  assert.equal(validatePin('421').ok, false);
  assert.equal(validatePin('12a4').ok, false);
  assert.equal(validatePin(1234).ok, false);
});

test('validateJoinCode: 비우거나 숫자 6자리', () => {
  assert.deepEqual(validateJoinCode(''), { ok: true, value: '' });
  assert.deepEqual(validateJoinCode(' 012 345 '), { ok: true, value: '012345' });
  assert.equal(validateJoinCode('12345').ok, false);
  assert.equal(validateJoinCode('12a456').ok, false);
  assert.equal(validateJoinCode(null).ok, true);
});

test('validateName: 1~20자 이름을 정리해서 돌려준다', () => {
  assert.deepEqual(validateName('  홍  길동 '), { ok: true, value: '홍 길동' });
  assert.equal(validateName('   ').ok, false);
  assert.equal(validateName('가'.repeat(21)).ok, false);
});
