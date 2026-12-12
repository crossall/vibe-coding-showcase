// 데모 모드 저장소: 이 브라우저의 localStorage에만 저장한다 (다른 기기와 공유되지 않음).
// Supabase 설정 전 미리보기·리허설용이며, 규칙과 오류 코드는 supabase/setup.sql과 같게 맞췄다.
// 데모 전용이라 PIN을 해시하지 않고 그대로 저장한다.
import { AppError } from './errors.js';
import { REACTIONS, COMMENT_MAX, NAME_MAX } from '../domain/criteria.js';
import { normalizeText } from '../domain/validation.js';
import {
  summarize, summarizeByProject, rankProjects, topByCriterion, round1, RANK_MIN_COUNT,
} from '../domain/stats.js';

export const DEMO_ADMIN_CODE = 'demo';
export const DEMO_JOIN_CODE = '000000';
const STORAGE_KEY = 'vc.demo.db.v1';
const GUEST_ID_START = 1001;
const GUEST_LIMIT = 60;
const RX_WINDOW_MS = 10_000;
const RX_WINDOW_MAX = 40;
const TIMER_MAX_SECONDS = 3600;

const EMPTY_STATE = Object.freeze({
  currentProjectId: null, lastProjectId: null, timerEndsAt: null, timerSeconds: null, resultsOpen: false,
  joinCode: DEMO_JOIN_CODE,
});

const emptyDb = (projects) => ({
  participants: projects.map((p) => ({ id: p.id, name: p.presenter, role: 'presenter', pin: null, token: null })),
  evaluations: [],
  reactions: {},
  rate: {},
  state: EMPTY_STATE,
});

const fail = (code) => { throw new AppError(code); };
const newToken = () => `demo-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
const publicParticipant = ({ id, name, role }) => ({ id, name, role });
const byContent = (a, b) => (a.comment < b.comment ? -1 : a.comment > b.comment ? 1 : 0)
  || a.scores.reduce((d, s, i) => d || s - b.scores[i], 0);

export function createLocalRepo({ projects, storage, now = () => Date.now(), random = Math.random }) {
  const load = () => {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      const db = raw ? JSON.parse(raw) : emptyDb(projects);
      return { ...db, state: { ...EMPTY_STATE, ...db.state } }; // 예전 버전 데이터에 없는 필드를 채운다
    } catch {
      return emptyDb(projects);
    }
  };
  const save = (db) => {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (cause) {
      throw new AppError('SERVER', { cause, detail: '브라우저 저장소에 쓸 수 없습니다' });
    }
    return db;
  };

  const auth = (db, token) => db.participants.find((p) => token && p.token === token) ?? fail('VC_AUTH');
  const requireAdmin = (code) => { if (code !== DEMO_ADMIN_CODE) fail('VC_ADMIN_DENIED'); };
  const isPresenter = (db, id) => db.participants.some((p) => p.id === id && p.role === 'presenter');
  const presenterIds = (db) => db.participants.filter((p) => p.role === 'presenter').map((p) => p.id);
  const joinCodeOk = (db, code) => db.state.joinCode === null || db.state.joinCode === String(code ?? '').trim();
  const roundedClassAvg = (db) => summarize(db.evaluations).criteria.map(round1);

  const countsByProject = (db) => db.evaluations.reduce(
    (acc, e) => ({ ...acc, [e.projectId]: (acc[e.projectId] ?? 0) + 1 }), {},
  );

  const api = {
    isDemo: true,

    async getState() {
      const db = load();
      const { joinCode, ...publicState } = db.state;
      return {
        ...publicState,
        serverNow: new Date(now()).toISOString(),
        evalCounts: countsByProject(db),
        reactions: { ...(db.reactions[db.state.currentProjectId] ?? {}) },
        joinedCount: db.participants.filter((p) => p.pin !== null).length,
        evaluationCount: db.evaluations.length,
      };
    },

    async join({ name, pin, guest = false, joinCode = '' }) {
      const cleanName = normalizeText(name);
      if (cleanName.length < 1 || [...cleanName].length > NAME_MAX) fail('VC_INVALID_NAME');
      if (typeof pin !== 'string' || !/^[0-9]{4}$/.test(pin)) fail('VC_INVALID_PIN_FORMAT');
      const db = load();
      const found = db.participants.find((p) => p.name === cleanName);
      if (!found) {
        if (!guest) fail('VC_UNKNOWN_NAME');
        if (!joinCodeOk(db, joinCode)) fail('VC_JOIN_CODE');
        const guests = db.participants.filter((p) => p.role === 'guest');
        if (guests.length >= GUEST_LIMIT) fail('VC_GUEST_LIMIT');
        const id = Math.max(GUEST_ID_START - 1, ...guests.map((g) => g.id)) + 1;
        const created = { id, name: cleanName, role: 'guest', pin, token: newToken() };
        save({ ...db, participants: [...db.participants, created] });
        return { token: created.token, participant: publicParticipant(created) };
      }
      if (found.pin === null) {
        if (!joinCodeOk(db, joinCode)) fail('VC_JOIN_CODE');
        const joined = { ...found, pin, token: newToken() };
        save({ ...db, participants: db.participants.map((p) => (p.id === found.id ? joined : p)) });
        return { token: joined.token, participant: publicParticipant(joined) };
      }
      if (found.pin !== pin) fail('VC_WRONG_PIN');
      return { token: found.token, participant: publicParticipant(found) };
    },

    async me(token) {
      return publicParticipant(auth(load(), token));
    },

    async submitEvaluation(token, { projectId, scores, comment }) {
      const db = load();
      const me = auth(db, token);
      if (!isPresenter(db, projectId)) fail('VC_UNKNOWN_PROJECT');
      if (me.id === projectId) fail('VC_SELF_EVALUATION');
      const validScores = Array.isArray(scores) && scores.length === 5
        && scores.every((s) => Number.isInteger(s) && s >= 1 && s <= 5);
      if (!validScores) fail('VC_INVALID_SCORES');
      const cleanComment = normalizeText(comment);
      if ([...cleanComment].length > COMMENT_MAX) fail('VC_COMMENT_TOO_LONG');
      const isSame = (e) => e.evaluatorId === me.id && e.projectId === projectId;
      const updated = db.evaluations.some(isSame);
      const entry = {
        evaluatorId: me.id, projectId, scores: [...scores], comment: cleanComment,
        updatedAt: new Date(now()).toISOString(),
      };
      save({ ...db, evaluations: [...db.evaluations.filter((e) => !isSame(e)), entry] });
      return { ok: true, updated };
    },

    async myEvaluations(token) {
      const db = load();
      const me = auth(db, token);
      return db.evaluations
        .filter((e) => e.evaluatorId === me.id)
        .map(({ projectId, scores, comment, updatedAt }) => ({ projectId, scores, comment, updatedAt }))
        .sort((a, b) => a.projectId - b.projectId);
    },

    async sendReaction(token, { projectId, emoji }) {
      const db = load();
      const me = auth(db, token);
      if (!REACTIONS.includes(emoji)) fail('VC_INVALID_REACTION');
      if (!isPresenter(db, projectId)) fail('VC_UNKNOWN_PROJECT');
      const t = now();
      const prev = db.rate[me.id];
      const fresh = !prev || prev.start < t - RX_WINDOW_MS;
      if (!fresh && prev.count >= RX_WINDOW_MAX) fail('VC_RATE_LIMITED');
      const rate = { ...db.rate, [me.id]: fresh ? { start: t, count: 1 } : { ...prev, count: prev.count + 1 } };
      const forProject = db.reactions[projectId] ?? {};
      const reactions = { ...db.reactions, [projectId]: { ...forProject, [emoji]: (forProject[emoji] ?? 0) + 1 } };
      save({ ...db, rate, reactions });
      return { ok: true };
    },

    /** 평가자를 추측할 수 없도록 내용 기준으로 정렬하고, 전체 평균은 결과 공개 뒤에만 준다. */
    async myReport(token) {
      const db = load();
      const me = auth(db, token);
      if (me.role !== 'presenter') fail('VC_NO_PROJECT');
      const received = db.evaluations
        .filter((e) => e.projectId === me.id)
        .map(({ scores, comment }) => ({ scores, comment }))
        .sort(byContent);
      return { projectId: me.id, received, classAvg: db.state.resultsOpen ? roundedClassAvg(db) : null };
    },

    async dashboard() {
      const db = load();
      const base = {
        resultsOpen: db.state.resultsOpen,
        evaluationCount: db.evaluations.length,
        evaluatorCount: new Set(db.evaluations.map((e) => e.evaluatorId)).size,
        joinedCount: db.participants.filter((p) => p.pin !== null).length,
        projectCount: presenterIds(db).length,
      };
      if (!db.state.resultsOpen) return base;
      const byProject = summarizeByProject(db.evaluations, presenterIds(db));
      return {
        ...base,
        minCount: RANK_MIN_COUNT,
        classAvg: roundedClassAvg(db),
        topOverall: rankProjects(byProject, { minCount: RANK_MIN_COUNT, limit: 5 }),
        topByCriterion: topByCriterion(byProject, { minCount: RANK_MIN_COUNT, limit: 3 }),
      };
    },

    admin: {
      async verify(code) {
        requireAdmin(code);
        return { ok: true, joinCode: load().state.joinCode };
      },
      async setJoinCode(code, enabled) {
        requireAdmin(code);
        const db = load();
        const joinCode = enabled ? String(Math.floor(random() * 1_000_000)).padStart(6, '0') : null;
        save({ ...db, state: { ...db.state, joinCode } });
        return { ok: true, joinCode };
      },
      async setCurrent(code, projectId) {
        requireAdmin(code);
        const db = load();
        if (projectId !== null && !isPresenter(db, projectId)) fail('VC_UNKNOWN_PROJECT');
        const state = {
          ...db.state, currentProjectId: projectId, lastProjectId: projectId ?? db.state.lastProjectId,
          timerEndsAt: null, timerSeconds: null,
        };
        save({ ...db, state });
        return { ok: true };
      },
      async setTimer(code, seconds) {
        requireAdmin(code);
        const db = load();
        if (seconds !== null && seconds > TIMER_MAX_SECONDS) fail('VC_INVALID_TIMER');
        const timer = seconds === null || seconds <= 0
          ? { timerEndsAt: null, timerSeconds: null }
          : { timerEndsAt: new Date(now() + seconds * 1000).toISOString(), timerSeconds: seconds };
        save({ ...db, state: { ...db.state, ...timer } });
        return { ok: true };
      },
      async setResultsOpen(code, open) {
        requireAdmin(code);
        const db = load();
        save({ ...db, state: { ...db.state, resultsOpen: Boolean(open) } });
        return { ok: true };
      },
      async getAll(code) {
        requireAdmin(code);
        const db = load();
        return {
          participants: db.participants.map((p) => ({ ...publicParticipant(p), joined: p.pin !== null })),
          evaluations: [...db.evaluations].sort((a, b) => a.projectId - b.projectId || a.evaluatorId - b.evaluatorId),
        };
      },
      async resetPin(code, participantId) {
        requireAdmin(code);
        const db = load();
        if (!db.participants.some((p) => p.id === participantId)) fail('VC_UNKNOWN_PARTICIPANT');
        save({
          ...db,
          participants: db.participants.map((p) => (p.id === participantId ? { ...p, pin: null, token: null } : p)),
        });
        return { ok: true };
      },
      async removeGuest(code, participantId) {
        requireAdmin(code);
        const db = load();
        if (!db.participants.some((p) => p.id === participantId && p.role === 'guest')) fail('VC_UNKNOWN_PARTICIPANT');
        save({
          ...db,
          participants: db.participants.filter((p) => p.id !== participantId),
          evaluations: db.evaluations.filter((e) => e.evaluatorId !== participantId),
        });
        return { ok: true };
      },
      async resetData(code, scope) {
        requireAdmin(code);
        if (scope !== 'evaluations' && scope !== 'all') fail('VC_INVALID_SCOPE');
        const db = load();
        const state = { ...EMPTY_STATE, joinCode: db.state.joinCode };
        const cleared = { ...db, evaluations: [], reactions: {}, rate: {}, state };
        save(scope === 'all' ? { ...emptyDb(projects), state } : cleared);
        return { ok: true };
      },
      /** 데모 전용: 모든 발표자가 서로를 평가한 것처럼 가짜 데이터를 채운다. */
      async seedDemo(code) {
        requireAdmin(code);
        const db = load();
        const comments = ['바로 수업에 써 보고 싶어요', '아이디어가 신선해요', '디자인이 깔끔해요', '', '완성도가 높네요',
          '설명이 조금 더 있으면 좋겠어요', '', '현장 고민이 잘 담겼어요', '모바일에서도 잘 되면 좋겠어요', ''];
        const pick = (list) => list[Math.floor(random() * list.length)];
        const ids = presenterIds(db);
        const bias = Object.fromEntries(ids.map((id) => [id, 2.6 + random() * 1.9]));
        const score = (id) => Math.min(5, Math.max(1, Math.round(bias[id] + (random() - 0.5) * 2.2)));
        const evaluations = ids.flatMap((evaluatorId) => ids
          .filter((projectId) => projectId !== evaluatorId && random() < 0.85)
          .map((projectId) => ({
            evaluatorId, projectId, scores: Array.from({ length: 5 }, () => score(projectId)),
            comment: pick(comments), updatedAt: new Date(now()).toISOString(),
          })));
        const participants = db.participants.map((p) => (p.pin === null ? { ...p, pin: '0000', token: newToken() } : p));
        save({ ...db, participants, evaluations });
        return { ok: true, count: evaluations.length };
      },
    },
  };

  return Object.freeze({ ...api, admin: Object.freeze(api.admin) });
}
