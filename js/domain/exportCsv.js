// 전체 평가를 CSV 문자열로 만든다 (순수 함수). 엑셀에서 수식으로 실행되지 않도록 위험한 첫 글자는 막는다.
import { CRITERIA } from './criteria.js';

const FORMULA_START = /^[=+\-@\t\r]/;

export const csvCell = (value) => {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = typeof value === 'string' && FORMULA_START.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function evaluationsToCsv({ evaluations, participants, projects }) {
  const nameOf = new Map(participants.map((p) => [p.id, p.name]));
  const projectOf = new Map(projects.map((p) => [p.id, p]));
  const header = ['발표번호', '발표자', '결과물', '평가자', ...CRITERIA.map((c) => c.label), '평균', '한줄평', '수정시각'];
  const rows = evaluations.map((e) => {
    const project = projectOf.get(e.projectId);
    const avg = e.scores.reduce((a, b) => a + b, 0) / e.scores.length;
    return [e.projectId, project?.presenter ?? '', project?.title ?? '', nameOf.get(e.evaluatorId) ?? `#${e.evaluatorId}`,
      ...e.scores, avg.toFixed(2), e.comment ?? '', e.updatedAt ?? ''];
  });
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}
