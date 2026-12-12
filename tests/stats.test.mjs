import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mean, round1, summarize, summarizeByProject, classAverages,
  rankProjects, topByCriterion, strengths, commentsOf, RANK_MIN_COUNT,
} from '../js/domain/stats.js';

const ev = (evaluatorId, projectId, scores, comment = '') => ({ evaluatorId, projectId, scores, comment });

const SAMPLE = Object.freeze([
  ev(2, 1, [5, 5, 5, 5, 5], '최고'),
  ev(3, 1, [4, 4, 4, 4, 4], ''),
  ev(1, 2, [3, 3, 3, 3, 3], '무난'),
  ev(3, 2, [5, 3, 1, 3, 3], '  '),
  ev(1, 3, [2, 2, 2, 2, 2], '아쉬움'),
]);

test('mean / round1', () => {
  assert.equal(mean([1, 2, 3]), 2);
  assert.equal(mean([]), null);
  assert.equal(round1(4.25), 4.3);
  assert.equal(round1(null), null);
});

test('summarize: 문항별 평균과 종합 평균을 구한다', () => {
  const s = summarize(SAMPLE.filter((e) => e.projectId === 1));
  assert.equal(s.count, 2);
  assert.deepEqual(s.criteria, [4.5, 4.5, 4.5, 4.5, 4.5]);
  assert.equal(s.overall, 4.5);
});

test('summarize: 평가가 없으면 평균은 null이다', () => {
  assert.deepEqual(summarize([]), { count: 0, criteria: [null, null, null, null, null], overall: null });
});

test('summarizeByProject: 평가가 없는 발표도 포함한다', () => {
  const byProject = summarizeByProject(SAMPLE, [1, 2, 3, 4]);
  assert.equal(byProject.get(1).overall, 4.5);
  assert.equal(byProject.get(2).criteria[0], 4);
  assert.equal(byProject.get(4).count, 0);
});

test('classAverages: 전체 평가의 문항별 평균', () => {
  const avg = classAverages(SAMPLE);
  assert.equal(avg.count, 5);
  assert.equal(avg.criteria[0], 3.8);
  assert.equal(round1(avg.overall), 3.4);
});

test('RANK_MIN_COUNT: 순위 기준은 항상 3건', () => {
  assert.equal(RANK_MIN_COUNT, 3);
});

test('rankProjects: 종합 평균 내림차순, 동점은 같은 순위', () => {
  const byProject = new Map([
    [1, { count: 3, criteria: [5, 5, 5, 5, 5], overall: 5 }],
    [2, { count: 3, criteria: [4, 4, 4, 4, 4], overall: 4 }],
    [3, { count: 4, criteria: [4, 4, 4, 4, 4], overall: 4 }],
    [4, { count: 1, criteria: [5, 5, 5, 5, 5], overall: 5 }],
    [5, { count: 0, criteria: [null, null, null, null, null], overall: null }],
  ]);
  const ranked = rankProjects(byProject, { minCount: 3 });
  assert.deepEqual(ranked.map((r) => [r.projectId, r.rank]), [[1, 1], [3, 2], [2, 2]]);
  assert.deepEqual(rankProjects(byProject, { minCount: 3, limit: 1 }).map((r) => r.projectId), [1]);
});

test('topByCriterion: 문항별 상위 발표', () => {
  const byProject = summarizeByProject(SAMPLE, [1, 2, 3]);
  const tops = topByCriterion(byProject, { minCount: 1, limit: 2 });
  assert.equal(tops.length, 5);
  assert.deepEqual(tops[0].map((t) => t.projectId), [1, 2]);
  assert.equal(tops[0][0].value, 4.5);
});

test('strengths: 가장 높은 문항과 가장 낮은 문항', () => {
  assert.deepEqual(strengths({ count: 2, criteria: [4, 3, 1, 3, 3], overall: 2.8 }), { best: 0, worst: 2 });
  assert.equal(strengths({ count: 0, criteria: [null, null, null, null, null], overall: null }), null);
  assert.equal(strengths({ count: 1, criteria: [4, 4, 4, 4, 4], overall: 4 }), null, '모두 같으면 강약점을 꼽지 않는다');
});

test('commentsOf: 빈 한줄평은 제외한다', () => {
  assert.deepEqual(commentsOf(SAMPLE.filter((e) => e.projectId === 2)), ['무난']);
});
