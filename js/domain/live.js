// 현장 진행 상태 계산 (순수 함수)

const DEFAULT_REACTION_BURST = 12;

/** 서버 시각 - 내 시각. 기기 시계가 틀려도 타이머가 맞도록 보정하는 데 쓴다. */
export const clockOffsetMs = (serverNowIso, localNowMs) => {
  const server = Date.parse(serverNowIso);
  return Number.isNaN(server) ? 0 : server - localNowMs;
};

/** 타이머 남은 시간(ms). 타이머가 없으면 null. */
export const remainingMs = (endsAtIso, nowMs) => {
  if (!endsAtIso) return null;
  const ends = Date.parse(endsAtIso);
  return Number.isNaN(ends) ? null : Math.max(0, ends - nowMs);
};

export const formatClock = (ms) => {
  if (ms === null || ms === undefined) return '--:--';
  const total = Math.ceil(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

/** 직전 집계와 비교해 새로 들어온 리액션 이모지 목록을 만든다. */
export function diffReactions(prev, next, limit = DEFAULT_REACTION_BURST) {
  if (!prev || !next) return [];
  return Object.entries(next)
    .flatMap(([emoji, count]) => Array(Math.max(0, count - (prev[emoji] ?? 0))).fill(emoji))
    .slice(0, limit);
}

/**
 * 발표 순서에서의 상태: 'done' | 'live' | 'upcoming'
 * 지금 발표가 없으면(대기 화면) 마지막으로 발표한 순서까지를 완료로 본다.
 */
export function lineupStatus(projectId, currentProjectId, orderedIds, lastProjectId = null) {
  const index = orderedIds.indexOf(projectId);
  if (currentProjectId !== null && currentProjectId !== undefined) {
    if (projectId === currentProjectId) return 'live';
    return index < orderedIds.indexOf(currentProjectId) ? 'done' : 'upcoming';
  }
  const lastIndex = lastProjectId === null || lastProjectId === undefined ? -1 : orderedIds.indexOf(lastProjectId);
  return index <= lastIndex ? 'done' : 'upcoming';
}

/** 지금까지 발표가 끝났거나 진행 중인 개수 */
export function presentedCount(currentProjectId, orderedIds, lastProjectId = null) {
  const target = currentProjectId ?? lastProjectId;
  return target === null || target === undefined ? 0 : orderedIds.indexOf(target) + 1;
}
