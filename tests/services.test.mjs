import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError, messageFor, isAuthError } from '../js/services/errors.js';
import { createSupabaseRepo } from '../js/services/supabaseRepo.js';
import { createLocalRepo, DEMO_ADMIN_CODE, DEMO_JOIN_CODE } from '../js/services/localRepo.js';
import { createSessionStore } from '../js/services/session.js';
import { renderProjectsModule, renderSeedSql, renderSetupSql } from '../scripts/lib/render.mjs';

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
};
const brokenStorage = {
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('denied'); },
  removeItem() { throw new Error('denied'); },
};
const PROJECTS = [1, 2, 3, 4].map((id) => ({ id, presenter: `발표자${id}`, title: `작품${id}`, url: `https://p${id}.example`, note: '' }));
const rejectsWith = (promise, code) => assert.rejects(promise, (e) => e instanceof AppError && e.code === code);

// ---------- errors ----------
test('messageFor: 코드별 문구와 기본 문구', () => {
  assert.match(messageFor('VC_WRONG_PIN'), /PIN/);
  assert.match(messageFor(new AppError('NETWORK')), /네트워크/);
  assert.match(messageFor('UNKNOWN_CODE'), /문제가 생겼어요/);
  assert.equal(isAuthError(new AppError('VC_AUTH')), true);
  assert.equal(isAuthError(new Error('x')), false);
});

// ---------- supabaseRepo ----------
const fakeFetch = (handler) => {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return handler(url, init);
  };
  return { impl, calls };
};
const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300, status, json: async () => data, text: async () => JSON.stringify(data),
});

test('supabaseRepo: RPC 주소·헤더·인자를 맞게 보낸다', async () => {
  const { impl, calls } = fakeFetch(() => jsonResponse({ ok: true, updated: false }));
  const repo = createSupabaseRepo({ url: 'https://x.supabase.co/', key: 'anon-key', fetchImpl: impl });
  const result = await repo.submitEvaluation('tok', { projectId: 3, scores: [5, 4, 3, 2, 1], comment: '굿' });
  assert.deepEqual(result, { ok: true, updated: false });
  assert.equal(calls[0].url, 'https://x.supabase.co/rest/v1/rpc/vc_submit_evaluation');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.apikey, 'anon-key');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer anon-key');
  assert.deepEqual(calls[0].body, { p_token: 'tok', p_project_id: 3, p_scores: [5, 4, 3, 2, 1], p_comment: '굿' });
});

test('supabaseRepo: 모든 메서드가 대응하는 함수를 호출한다', async () => {
  const { impl, calls } = fakeFetch(() => jsonResponse([]));
  const repo = createSupabaseRepo({ url: 'https://x.supabase.co', key: 'k', fetchImpl: impl });
  await repo.getState();
  await repo.join({ name: '가', pin: '1234', joinCode: '123456' });
  await repo.join({ name: '나', pin: '1234' });
  await repo.me('t');
  await repo.myEvaluations('t');
  await repo.sendReaction('t', { projectId: 1, emoji: '👏' });
  await repo.myReport('t');
  await repo.dashboard();
  await repo.admin.verify('c');
  await repo.admin.setJoinCode('c', true);
  await repo.admin.setCurrent('c', 2);
  await repo.admin.setTimer('c', 180);
  await repo.admin.setResultsOpen('c', true);
  await repo.admin.getAll('c');
  await repo.admin.resetPin('c', 2);
  await repo.admin.removeGuest('c', 1001);
  await repo.admin.resetData('c', 'all');
  assert.deepEqual(calls.map((c) => c.url.split('/rpc/')[1]), [
    'vc_get_state', 'vc_join', 'vc_join', 'vc_me', 'vc_my_evaluations', 'vc_send_reaction', 'vc_my_report', 'vc_dashboard',
    'vc_admin_verify', 'vc_admin_set_join_code', 'vc_admin_set_current', 'vc_admin_set_timer', 'vc_admin_set_results_open',
    'vc_admin_get_all', 'vc_admin_reset_pin', 'vc_admin_remove_guest', 'vc_admin_reset_data',
  ]);
  assert.deepEqual(calls[1].body, { p_name: '가', p_pin: '1234', p_guest: false, p_join_code: '123456' });
  assert.deepEqual(calls[2].body, { p_name: '나', p_pin: '1234', p_guest: false, p_join_code: null });
});

test('supabaseRepo: 오류 응답을 AppError로 바꾼다', async () => {
  const make = (handler) => createSupabaseRepo({ url: 'https://x.supabase.co', key: 'k', fetchImpl: fakeFetch(handler).impl });
  await rejectsWith(make(() => jsonResponse({ error: 'VC_WRONG_PIN' })).join({ name: '가', pin: '0000' }), 'VC_WRONG_PIN');
  await rejectsWith(make(() => jsonResponse({ message: 'boom' }, 500)).getState(), 'SERVER');
  await rejectsWith(make(() => { throw new TypeError('failed to fetch'); }).getState(), 'NETWORK');
  await rejectsWith(make(() => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } })).getState(), 'SERVER');
  assert.throws(() => createSupabaseRepo({ url: '', key: '' }), (e) => e.code === 'SERVER');
});

// ---------- localRepo ----------
const makeLocal = (overrides = {}) => {
  let clock = Date.parse('2026-12-12T01:00:00.000Z');
  const repo = createLocalRepo({ projects: PROJECTS, storage: memoryStorage(), now: () => clock, ...overrides });
  return { repo, tick: (ms) => { clock += ms; } };
};

const JC = DEMO_JOIN_CODE;

test('localRepo: 입장 규칙은 서버와 같다 (처음에는 입장 코드 필요)', async () => {
  const { repo } = makeLocal();
  await rejectsWith(repo.join({ name: '발표자1', pin: '1111' }), 'VC_JOIN_CODE');
  const first = await repo.join({ name: ' 발표자1 ', pin: '1111', joinCode: JC });
  assert.deepEqual(first.participant, { id: 1, name: '발표자1', role: 'presenter' });
  assert.equal((await repo.join({ name: '발표자1', pin: '1111' })).token, first.token);
  await rejectsWith(repo.join({ name: '발표자1', pin: '2222' }), 'VC_WRONG_PIN');
  await rejectsWith(repo.join({ name: '발표자1', pin: '12' }), 'VC_INVALID_PIN_FORMAT');
  await rejectsWith(repo.join({ name: '', pin: '1234' }), 'VC_INVALID_NAME');
  await rejectsWith(repo.join({ name: '외부인', pin: '1234' }), 'VC_UNKNOWN_NAME');
  await rejectsWith(repo.join({ name: '외부인', pin: '1234', guest: true, joinCode: '999999' }), 'VC_JOIN_CODE');
  const guest = await repo.join({ name: '외부인', pin: '1234', guest: true, joinCode: JC });
  assert.deepEqual(guest.participant, { id: 1001, name: '외부인', role: 'guest' });
  assert.equal((await repo.join({ name: '둘째손님', pin: '1234', guest: true, joinCode: JC })).participant.id, 1002);
  assert.deepEqual(await repo.me(first.token), first.participant);
  await rejectsWith(repo.me('nope'), 'VC_AUTH');
  await rejectsWith(repo.me(null), 'VC_AUTH');
});

test('localRepo: 평가 저장·수정·검증', async () => {
  const { repo } = makeLocal();
  const { token } = await repo.join({ name: '발표자1', pin: '1111', joinCode: JC });
  await rejectsWith(repo.submitEvaluation(token, { projectId: 1, scores: [5, 5, 5, 5, 5], comment: '' }), 'VC_SELF_EVALUATION');
  await rejectsWith(repo.submitEvaluation(token, { projectId: 9, scores: [5, 5, 5, 5, 5], comment: '' }), 'VC_UNKNOWN_PROJECT');
  await rejectsWith(repo.submitEvaluation(token, { projectId: 2, scores: [5, 5, 0, 5, 5], comment: '' }), 'VC_INVALID_SCORES');
  await rejectsWith(repo.submitEvaluation(token, { projectId: 2, scores: [5, 5, 5, 5, 5], comment: '가'.repeat(101) }), 'VC_COMMENT_TOO_LONG');
  await rejectsWith(repo.submitEvaluation('x', { projectId: 2, scores: [5, 5, 5, 5, 5], comment: '' }), 'VC_AUTH');
  assert.deepEqual(await repo.submitEvaluation(token, { projectId: 2, scores: [5, 4, 3, 4, 5], comment: ' 좋아요 ' }), { ok: true, updated: false });
  assert.deepEqual(await repo.submitEvaluation(token, { projectId: 2, scores: [4, 4, 4, 4, 4], comment: '수정' }), { ok: true, updated: true });
  const mine = await repo.myEvaluations(token);
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].scores, [4, 4, 4, 4, 4]);
  assert.equal((await repo.getState()).evalCounts[2], 1);
});

test('localRepo: 진행 상태·타이머·리액션·입장 코드', async () => {
  const { repo, tick } = makeLocal({ random: () => 0.123456 });
  const { token } = await repo.join({ name: '발표자1', pin: '1111', joinCode: JC });
  await rejectsWith(repo.admin.verify('wrong'), 'VC_ADMIN_DENIED');
  assert.deepEqual(await repo.admin.verify(DEMO_ADMIN_CODE), { ok: true, joinCode: JC });
  assert.deepEqual(await repo.admin.setJoinCode(DEMO_ADMIN_CODE, true), { ok: true, joinCode: '123456' });
  await rejectsWith(repo.join({ name: '손님', pin: '1234', guest: true, joinCode: JC }), 'VC_JOIN_CODE');
  await repo.admin.setJoinCode(DEMO_ADMIN_CODE, false);
  assert.equal((await repo.join({ name: '손님', pin: '1234', guest: true })).participant.role, 'guest');
  assert.ok(!('joinCode' in (await repo.getState())), '입장 코드는 공개 상태에 들어가지 않는다');
  await rejectsWith(repo.admin.setCurrent(DEMO_ADMIN_CODE, 99), 'VC_UNKNOWN_PROJECT');
  await repo.admin.setCurrent(DEMO_ADMIN_CODE, 2);
  await rejectsWith(repo.admin.setTimer(DEMO_ADMIN_CODE, 4000), 'VC_INVALID_TIMER');
  await repo.admin.setTimer(DEMO_ADMIN_CODE, 180);
  const state = await repo.getState();
  assert.equal(state.currentProjectId, 2);
  assert.equal(state.lastProjectId, 2);
  assert.equal(Date.parse(state.timerEndsAt) - Date.parse(state.serverNow), 180_000);
  await repo.admin.setTimer(DEMO_ADMIN_CODE, null);
  assert.equal((await repo.getState()).timerEndsAt, null);
  await repo.admin.setCurrent(DEMO_ADMIN_CODE, null);
  assert.equal((await repo.getState()).lastProjectId, 2, '대기 화면으로 돌려도 마지막 발표는 남는다');
  await repo.admin.setCurrent(DEMO_ADMIN_CODE, 2);

  await rejectsWith(repo.sendReaction(token, { projectId: 2, emoji: '💩' }), 'VC_INVALID_REACTION');
  await rejectsWith(repo.sendReaction(token, { projectId: 77, emoji: '👏' }), 'VC_UNKNOWN_PROJECT');
  for (let i = 0; i < 40; i += 1) await repo.sendReaction(token, { projectId: 2, emoji: '👏' });
  await rejectsWith(repo.sendReaction(token, { projectId: 2, emoji: '👏' }), 'VC_RATE_LIMITED');
  tick(11_000);
  await repo.sendReaction(token, { projectId: 2, emoji: '🔥' });
  assert.deepEqual((await repo.getState()).reactions, { '👏': 40, '🔥': 1 });
});

test('localRepo: 리포트·대시보드·진행자 기능', async () => {
  const { repo } = makeLocal({ random: () => 0.5 });
  const seeded = await repo.admin.seedDemo(DEMO_ADMIN_CODE);
  assert.equal(seeded.count, 12, '4명이 서로를 모두 평가');
  const { token } = await repo.join({ name: '발표자1', pin: '0000' });
  const guest = await repo.join({ name: '손님', pin: '1234', guest: true, joinCode: JC });
  await repo.submitEvaluation(guest.token, { projectId: 1, scores: [1, 1, 1, 1, 1], comment: '가나다' });

  const report = await repo.myReport(token);
  assert.equal(report.projectId, 1);
  assert.equal(report.received.length, 4);
  assert.ok(report.received.every((r) => !('evaluatorId' in r)));
  const sorted = [...report.received].sort((a, b) => (a.comment < b.comment ? -1 : a.comment > b.comment ? 1 : 0));
  assert.deepEqual(report.received.map((r) => r.comment), sorted.map((r) => r.comment), '내용 기준으로 정렬된다');
  assert.equal(report.classAvg, null, '결과 공개 전에는 전체 평균을 주지 않는다');
  await rejectsWith(repo.myReport(guest.token), 'VC_NO_PROJECT');

  const closed = await repo.dashboard();
  assert.equal(closed.resultsOpen, false);
  assert.ok(!('topOverall' in closed));
  await repo.admin.setResultsOpen(DEMO_ADMIN_CODE, true);
  const open = await repo.dashboard();
  assert.equal(open.minCount, 3);
  assert.equal(open.topOverall.length, 4);
  assert.equal(open.topByCriterion.length, 5);
  assert.equal(open.classAvg.length, 5);
  assert.deepEqual((await repo.myReport(token)).classAvg, open.classAvg, '공개 뒤에는 같은 전체 평균');

  const all = await repo.admin.getAll(DEMO_ADMIN_CODE);
  assert.equal(all.evaluations.length, 13);
  assert.equal(all.participants.length, 5);
  await rejectsWith(repo.admin.getAll('x'), 'VC_ADMIN_DENIED');

  await rejectsWith(repo.admin.removeGuest(DEMO_ADMIN_CODE, 1), 'VC_UNKNOWN_PARTICIPANT');
  await repo.admin.removeGuest(DEMO_ADMIN_CODE, guest.participant.id);
  const afterRemove = await repo.admin.getAll(DEMO_ADMIN_CODE);
  assert.equal(afterRemove.participants.length, 4);
  assert.equal(afterRemove.evaluations.length, 12, '게스트가 남긴 평가도 지워진다');

  await repo.admin.resetPin(DEMO_ADMIN_CODE, 1);
  await rejectsWith(repo.me(token), 'VC_AUTH');
  await rejectsWith(repo.admin.resetPin(DEMO_ADMIN_CODE, 555), 'VC_UNKNOWN_PARTICIPANT');

  await rejectsWith(repo.admin.resetData(DEMO_ADMIN_CODE, 'nope'), 'VC_INVALID_SCOPE');
  await repo.admin.resetData(DEMO_ADMIN_CODE, 'evaluations');
  const afterSoft = await repo.getState();
  assert.equal(afterSoft.evaluationCount, 0);
  assert.ok(afterSoft.joinedCount > 0);
  await repo.admin.resetData(DEMO_ADMIN_CODE, 'all');
  assert.equal((await repo.getState()).joinedCount, 0);
  assert.equal((await repo.admin.verify(DEMO_ADMIN_CODE)).joinCode, JC, '초기화해도 입장 코드는 유지');
});

test('localRepo: 예전 버전 데이터도 빠진 필드를 채워 읽는다', async () => {
  const old = { participants: [], evaluations: [], reactions: {}, rate: {}, state: { currentProjectId: null, resultsOpen: false } };
  const repo = createLocalRepo({ projects: PROJECTS, storage: memoryStorage({ 'vc.demo.db.v1': JSON.stringify(old) }) });
  assert.equal((await repo.getState()).lastProjectId, null);
  assert.equal((await repo.admin.verify(DEMO_ADMIN_CODE)).joinCode, JC);
});

test('localRepo: 저장소가 깨져 있거나 쓸 수 없어도 원인을 알 수 있게 실패한다', async () => {
  const corrupted = createLocalRepo({ projects: PROJECTS, storage: memoryStorage({ 'vc.demo.db.v1': '{not json' }) });
  assert.equal((await corrupted.getState()).evaluationCount, 0);
  const readOnly = createLocalRepo({ projects: PROJECTS, storage: brokenStorage });
  await rejectsWith(readOnly.join({ name: '발표자1', pin: '1111', joinCode: JC }), 'SERVER');
});

// ---------- session ----------
test('sessionStore: 저장·복원·삭제, 깨진 값은 무시한다', () => {
  const store = createSessionStore({ local: memoryStorage(), session: memoryStorage() });
  assert.equal(store.load(), null);
  const value = { token: 't', participant: { id: 1, name: '가', role: 'presenter' } };
  store.save(value);
  assert.deepEqual(store.load(), value);
  store.clear();
  assert.equal(store.load(), null);
  store.saveAdminCode('code');
  assert.equal(store.loadAdminCode(), 'code');
  store.clearAdminCode();
  assert.equal(store.loadAdminCode(), null);

  const bad = createSessionStore({ local: memoryStorage({ 'vc.session.v1': '{"token":1}' }), session: memoryStorage() });
  assert.equal(bad.load(), null);
  const broken = createSessionStore({ local: brokenStorage, session: brokenStorage });
  assert.equal(broken.load(), null);
  assert.doesNotThrow(() => { broken.save(value); broken.clear(); broken.saveAdminCode('x'); broken.clearAdminCode(); });
  assert.equal(broken.loadAdminCode(), null);
});

// ---------- render ----------
test('render: 데이터 모듈과 SQL 시드를 만든다 (따옴표 이스케이프 포함)', () => {
  const projects = [{ id: 7, presenter: "O'Neil", title: 't', url: 'https://a.example', note: '' }];
  assert.match(renderProjectsModule(projects), /"thumb": "assets\/thumbs\/07\.jpg"/);
  assert.match(renderProjectsModule(projects, { hasThumb: () => false }), /"thumb": null/);
  assert.match(renderSeedSql(projects), /\(7, 'O''Neil', 'presenter'\)/);
  assert.match(renderSeedSql(projects), /id not in \(7\)/);
  assert.match(renderSetupSql('a\n-- @@SEED@@\nb', projects), /^a\ninsert into[\s\S]*\nb$/);
  assert.throws(() => renderSetupSql('no marker', projects), /시드 위치/);
});
