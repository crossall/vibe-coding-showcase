// 이 기기에 저장하는 입장 정보(토큰)와 진행자 코드
const SESSION_KEY = 'vc.session.v1';
const ADMIN_KEY = 'vc.admin.v1';

const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback; // 사생활 보호 모드 등으로 저장소를 못 쓰는 경우: 저장 없이 계속 동작한다
  }
};

export function createSessionStore({ local, session }) {
  return Object.freeze({
    load() {
      const parsed = safe(() => JSON.parse(local.getItem(SESSION_KEY) ?? 'null'), null);
      const valid = parsed && typeof parsed.token === 'string' && parsed.participant
        && Number.isInteger(parsed.participant.id);
      return valid ? parsed : null;
    },
    save(value) {
      safe(() => local.setItem(SESSION_KEY, JSON.stringify(value)), null);
    },
    clear() {
      safe(() => local.removeItem(SESSION_KEY), null);
    },
    loadAdminCode: () => safe(() => session.getItem(ADMIN_KEY), null),
    saveAdminCode(code) {
      safe(() => session.setItem(ADMIN_KEY, code), null);
    },
    clearAdminCode() {
      safe(() => session.removeItem(ADMIN_KEY), null);
    },
  });
}
