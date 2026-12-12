// 평가 집계 (순수 함수). 평가 한 건: { evaluatorId, projectId, scores: number[5], comment }
import { CRITERIA } from './criteria.js';

const N = CRITERIA.length;

/** 순위에 넣을 최소 평가 수. 한 사람의 점수가 그대로 드러나지 않도록 항상 3건 이상. */
export const RANK_MIN_COUNT = 3;

export const mean = (nums) => (nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0) / nums.length);

export const round1 = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10);

/** 평가 묶음의 문항별 평균과 종합 평균. */
export function summarize(evaluations) {
  const criteria = Array.from({ length: N }, (_, i) => mean(evaluations.map((e) => e.scores[i])));
  const overall = mean(evaluations.map((e) => mean(e.scores)));
  return { count: evaluations.length, criteria, overall };
}

/** 발표 번호별 요약. 평가가 없는 발표도 빈 요약으로 포함한다. */
export function summarizeByProject(evaluations, projectIds) {
  return new Map(projectIds.map((id) => [id, summarize(evaluations.filter((e) => e.projectId === id))]));
}

export const classAverages = (evaluations) => summarize(evaluations);

const byValueThenCount = (a, b) => b.value - a.value || b.count - a.count || a.projectId - b.projectId;

const withRanks = (sorted) => sorted.reduce((acc, item, i) => {
  const prev = acc[i - 1];
  const rank = prev && prev.value === item.value ? prev.rank : i + 1;
  return [...acc, { ...item, rank }];
}, []);

/** 종합 평균 순위. 동점은 같은 순위, 평가 수가 많은 쪽을 먼저 보여준다. */
export function rankProjects(byProject, { minCount = 1, limit = Infinity } = {}) {
  const rows = [...byProject.entries()]
    .filter(([, s]) => s.count >= minCount && s.overall !== null)
    .map(([projectId, s]) => ({ projectId, value: s.overall, count: s.count }))
    .sort(byValueThenCount);
  return withRanks(rows).slice(0, limit);
}

/** 문항별 상위 발표 목록 (문항 순서대로). */
export function topByCriterion(byProject, { minCount = 1, limit = 3 } = {}) {
  return CRITERIA.map((_, i) => {
    const rows = [...byProject.entries()]
      .filter(([, s]) => s.count >= minCount && s.criteria[i] !== null)
      .map(([projectId, s]) => ({ projectId, value: s.criteria[i], count: s.count }))
      .sort(byValueThenCount);
    return withRanks(rows).slice(0, limit);
  });
}

/** 가장 높은/낮은 문항의 인덱스. 평가가 없거나 모두 같으면 null. */
export function strengths(summary) {
  if (!summary || summary.count === 0) return null;
  const max = Math.max(...summary.criteria);
  const min = Math.min(...summary.criteria);
  if (max === min) return null;
  return { best: summary.criteria.indexOf(max), worst: summary.criteria.indexOf(min) };
}

export const commentsOf = (evaluations) => evaluations
  .map((e) => String(e.comment ?? '').trim())
  .filter((c) => c.length > 0);
