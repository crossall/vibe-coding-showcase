import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  remainingMs, formatClock, diffReactions, clockOffsetMs, lineupStatus, presentedCount,
} from '../js/domain/live.js';

test('remainingMs: 서버 시계 기준 남은 시간, 0 아래로 내려가지 않는다', () => {
  const ends = '2026-12-12T10:05:00.000Z';
  assert.equal(remainingMs(ends, Date.parse('2026-12-12T10:03:30.000Z')), 90_000);
  assert.equal(remainingMs(ends, Date.parse('2026-12-12T10:06:00.000Z')), 0);
  assert.equal(remainingMs(null, 0), null);
});

test('clockOffsetMs: 서버 시각과 내 시각의 차이', () => {
  assert.equal(clockOffsetMs('2026-12-12T10:00:05.000Z', Date.parse('2026-12-12T10:00:00.000Z')), 5000);
  assert.equal(clockOffsetMs(undefined, 123), 0);
});

test('formatClock: mm:ss', () => {
  assert.equal(formatClock(90_000), '01:30');
  assert.equal(formatClock(999), '00:01', '남은 시간은 올림한다');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(null), '--:--');
});

test('diffReactions: 늘어난 만큼만 돌려주고 상한을 둔다', () => {
  assert.deepEqual(diffReactions({ '👏': 2 }, { '👏': 4, '🔥': 1 }), ['👏', '👏', '🔥']);
  assert.deepEqual(diffReactions({ '👏': 5 }, { '👏': 3 }), [], '줄어든 경우(초기화)는 무시');
  assert.equal(diffReactions({}, { '👏': 500 }, 12).length, 12);
  assert.deepEqual(diffReactions(null, { '👏': 3 }), [], '첫 수신은 기준값으로만 쓴다');
});

test('lineupStatus: 현재 발표 기준으로 완료/진행/대기를 나눈다', () => {
  const ids = [1, 2, 3, 4];
  assert.deepEqual(ids.map((id) => lineupStatus(id, 3, ids)), ['done', 'done', 'live', 'upcoming']);
  assert.deepEqual(ids.map((id) => lineupStatus(id, null, ids)), ['upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(ids.map((id) => lineupStatus(id, null, ids, 3)), ['done', 'done', 'done', 'upcoming'], '대기 화면에서도 완료 유지');
  assert.deepEqual(ids.map((id) => lineupStatus(id, 2, ids, 4)), ['done', 'live', 'upcoming', 'upcoming'], '지금 발표가 우선');
});

test('presentedCount: 진행 중이거나 끝난 발표 수', () => {
  const ids = [1, 2, 3, 4];
  assert.equal(presentedCount(null, ids, null), 0);
  assert.equal(presentedCount(2, ids, 4), 2);
  assert.equal(presentedCount(null, ids, 4), 4);
});
