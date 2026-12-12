// supabase/setup.sql을 실제 Postgres 엔진(PGlite)에 올려 RPC 함수들을 검증한다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { parseCsv, toProjects } from '../scripts/lib/csv.mjs';
import { renderSetupSql } from '../scripts/lib/render.mjs';
import { summarizeByProject, rankProjects, topByCriterion, RANK_MIN_COUNT, round1 } from '../js/domain/stats.js';

const ADMIN = 'host-code-2026';
const CSV = '번호,이름,결과물,주소,비고\n1,가영,A,https://a.example,\n2,나영,B,https://b.example,\n3,다영,C,https://c.example,\n4,라영,D,https://d.example,\n';

let db;
let template;
let joinCode;
const projects = toProjects(parseCsv(CSV));
const setupSql = (code = ADMIN) => renderSetupSql(template, projects).replace("'여기에-진행자-코드'", `'${code}'`);

const call = async (fn, args = [], casts = []) => {
  const params = args.map((_, i) => `$${i + 1}${casts[i] ? `::${casts[i]}` : ''}`).join(', ');
  const { rows } = await db.query(`select ${fn}(${params}) as r`, args);
  return rows[0].r;
};
const join = (name, pin = '1234', guest = false, code = joinCode) => call('vc_join', [name, pin, guest, code]);
const submit = (token, projectId, scores, comment = '') => call(
  'vc_submit_evaluation', [token, projectId, `{${scores.join(',')}}`, comment], [null, null, 'integer[]', null],
);

before(async () => {
  template = await readFile(new URL('../supabase/schema.template.sql', import.meta.url), 'utf8');
  db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  await db.exec(setupSql());
  joinCode = (await call('vc_admin_verify', [ADMIN])).joinCode;
});

test('진행자 코드를 바꾸지 않거나 10자보다 짧으면 설정 스크립트가 실패한다', async () => {
  const fresh = new PGlite();
  await fresh.exec('create role anon; create role authenticated;');
  await assert.rejects(fresh.exec(renderSetupSql(template, projects)), /진행자 코드/);
  await assert.rejects(fresh.exec(setupSql('short-123')), /10자 이상/);
  await fresh.close();
});

test('설정 스크립트는 다시 실행해도 안전하고 입장 코드를 유지한다', async () => {
  assert.match(joinCode, /^[0-9]{6}$/);
  await db.exec(setupSql());
  const { rows } = await db.query("select count(*)::int as n from vc_participants where role = 'presenter'");
  assert.equal(rows[0].n, 4);
  assert.equal((await call('vc_admin_verify', [ADMIN])).joinCode, joinCode);
});

test('입장: 처음에는 입장 코드가 필요하고, 이후에는 PIN만 확인한다', async () => {
  assert.deepEqual(await join('가영', '1111', false, null), { error: 'VC_JOIN_CODE' });
  assert.deepEqual(await join('가영', '1111', false, '000000' === joinCode ? '111111' : '000000'), { error: 'VC_JOIN_CODE' });
  const first = await join(' 가영 ', '1111');
  assert.equal(first.participant.id, 1);
  assert.equal(first.participant.role, 'presenter');
  assert.ok(first.token.length >= 32);

  const again = await join('가영', '1111', false, null);
  assert.equal(again.token, first.token, '다른 기기에서는 이름 + PIN만으로 이어진다');
  assert.deepEqual(await join('가영', '9999'), { error: 'VC_WRONG_PIN' });
  assert.deepEqual(await call('vc_me', [first.token]), { id: 1, name: '가영', role: 'presenter' });
  assert.deepEqual(await call('vc_me', ['nope']), { error: 'VC_AUTH' });
  assert.deepEqual(await call('vc_me', [null]), { error: 'VC_AUTH' });
});

test('입장: 형식 오류, 명단에 없는 이름, 게스트', async () => {
  assert.deepEqual(await join('가영', '12'), { error: 'VC_INVALID_PIN_FORMAT' });
  assert.deepEqual(await join('   ', '1234'), { error: 'VC_INVALID_NAME' });
  assert.deepEqual(await join('없는사람', '1234'), { error: 'VC_UNKNOWN_NAME' });
  assert.deepEqual(await join('김교수', '4321', true, 'wrong'), { error: 'VC_JOIN_CODE' });
  const guest = await join('김교수', '4321', true);
  assert.equal(guest.participant.role, 'guest');
  assert.ok(guest.participant.id > 1000);
});

test('입장 코드: 새로 만들면 이전 코드는 안 되고, 끄면 코드 없이 들어온다', async () => {
  assert.deepEqual(await call('vc_admin_set_join_code', ['nope', true]), { error: 'VC_ADMIN_DENIED' });
  const renewed = await call('vc_admin_set_join_code', [ADMIN, true]);
  assert.match(renewed.joinCode, /^[0-9]{6}$/);
  if (renewed.joinCode !== joinCode) {
    assert.deepEqual(await join('손님하나', '1234', true, joinCode), { error: 'VC_JOIN_CODE' });
  }
  joinCode = renewed.joinCode;

  assert.deepEqual(await call('vc_admin_set_join_code', [ADMIN, false]), { ok: true, joinCode: null });
  const open = await join('손님둘', '1234', true, null);
  assert.equal(open.participant.role, 'guest');
  joinCode = (await call('vc_admin_set_join_code', [ADMIN, true])).joinCode;
  assert.deepEqual(await join('손님셋', '1234', true, null), { error: 'VC_JOIN_CODE' });
});

test('입장: PIN을 5번 틀리면 잠기고, 진행자가 초기화할 수 있다', async () => {
  await join('라영', '0000');
  for (let i = 0; i < 4; i += 1) assert.deepEqual(await join('라영', '9999'), { error: 'VC_WRONG_PIN' });
  assert.deepEqual(await join('라영', '9999'), { error: 'VC_WRONG_PIN' });
  assert.deepEqual(await join('라영', '0000'), { error: 'VC_LOCKED' });

  assert.deepEqual(await call('vc_admin_reset_pin', ['wrong-code', 4]), { error: 'VC_ADMIN_DENIED' });
  assert.deepEqual(await call('vc_admin_reset_pin', [ADMIN, 4]), { ok: true });
  assert.deepEqual(await call('vc_admin_reset_pin', [ADMIN, 777]), { error: 'VC_UNKNOWN_PARTICIPANT' });
  const fresh = await join('라영', '5555');
  assert.equal(fresh.participant.id, 4);
});

test('평가: 검증, 저장, 수정', async () => {
  const { token } = await join('가영', '1111');
  assert.deepEqual(await submit('bad-token', 2, [5, 5, 5, 5, 5]), { error: 'VC_AUTH' });
  assert.deepEqual(await submit(token, 1, [5, 5, 5, 5, 5]), { error: 'VC_SELF_EVALUATION' });
  assert.deepEqual(await submit(token, 99, [5, 5, 5, 5, 5]), { error: 'VC_UNKNOWN_PROJECT' });
  assert.deepEqual(await submit(token, 2, [5, 5, 5, 5]), { error: 'VC_INVALID_SCORES' });
  assert.deepEqual(await submit(token, 2, [5, 5, 6, 5, 5]), { error: 'VC_INVALID_SCORES' });
  assert.deepEqual(await submit(token, 2, [5, 5, 5, 5, 5], '가'.repeat(101)), { error: 'VC_COMMENT_TOO_LONG' });
  assert.deepEqual(await submit(token, 2, [5, 5, 5, 5, 5], '가'.repeat(5000)), { error: 'VC_COMMENT_TOO_LONG' });

  assert.deepEqual(await submit(token, 2, [5, 4, 3, 4, 5], '  좋아요   정말 '), { ok: true, updated: false });
  assert.deepEqual(await submit(token, 2, [4, 4, 4, 4, 4], '수정'), { ok: true, updated: true });
  const mine = await call('vc_my_evaluations', [token]);
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].scores, [4, 4, 4, 4, 4]);
  assert.equal(mine[0].comment, '수정');
  assert.deepEqual(await call('vc_my_evaluations', ['x']), { error: 'VC_AUTH' });
});

test('현장 상태: 진행자 조작과 집계가 반영되고, 마지막 발표를 기억한다', async () => {
  assert.deepEqual(await call('vc_admin_verify', ['nope']), { error: 'VC_ADMIN_DENIED' });
  assert.equal((await call('vc_admin_verify', [ADMIN])).ok, true);
  assert.deepEqual(await call('vc_admin_set_current', [ADMIN, 99]), { error: 'VC_UNKNOWN_PROJECT' });
  assert.deepEqual(await call('vc_admin_set_current', [ADMIN, 2]), { ok: true });
  assert.deepEqual(await call('vc_admin_set_timer', [ADMIN, 5000]), { error: 'VC_INVALID_TIMER' });
  assert.deepEqual(await call('vc_admin_set_timer', [ADMIN, 180]), { ok: true });

  const state = await call('vc_get_state');
  assert.equal(state.currentProjectId, 2);
  assert.equal(state.lastProjectId, 2);
  assert.equal(state.timerSeconds, 180);
  assert.equal(state.resultsOpen, false);
  assert.equal(state.evalCounts['2'], 1);
  assert.ok(!('joinCode' in state), '입장 코드는 공개 상태에 들어가지 않는다');
  const left = Date.parse(state.timerEndsAt) - Date.parse(state.serverNow);
  assert.ok(left > 170_000 && left <= 180_000, `타이머 남은 시간: ${left}`);

  await call('vc_admin_set_timer', [ADMIN, 0]);
  assert.equal((await call('vc_get_state')).timerEndsAt, null);
  await call('vc_admin_set_current', [ADMIN, null]);
  const idle = await call('vc_get_state');
  assert.equal(idle.currentProjectId, null);
  assert.equal(idle.lastProjectId, 2, '대기 화면으로 돌려도 마지막 발표는 남는다');
  await call('vc_admin_set_current', [ADMIN, 2]);
});

test('리액션: 집계되고, 10초에 40번을 넘으면 막힌다', async () => {
  const { token } = await join('가영', '1111');
  assert.deepEqual(await call('vc_send_reaction', [token, 2, '💩']), { error: 'VC_INVALID_REACTION' });
  assert.deepEqual(await call('vc_send_reaction', ['x', 2, '👏']), { error: 'VC_AUTH' });
  for (let i = 0; i < 40; i += 1) assert.deepEqual(await call('vc_send_reaction', [token, 2, '👏']), { ok: true });
  assert.deepEqual(await call('vc_send_reaction', [token, 2, '👏']), { error: 'VC_RATE_LIMITED' });
  assert.equal((await call('vc_get_state')).reactions['👏'], 40);
});

test('리포트·대시보드: 본인만, 익명으로, 공개 전에는 점수·평균이 나가지 않는다', async () => {
  const tokens = Object.fromEntries(await Promise.all(
    [['가영', '1111'], ['나영', '2222'], ['다영', '3333'], ['라영', '5555']]
      .map(async ([name, pin]) => [name, (await join(name, pin)).token]),
  ));
  const guest = (await join('김교수', '4321', true)).token;
  const plan = [
    ['가영', 2, [4, 4, 4, 4, 4], '수정'], ['가영', 3, [5, 5, 5, 5, 5], '완벽'], ['가영', 4, [2, 3, 2, 3, 2], ''],
    ['나영', 1, [3, 4, 5, 4, 3], '재밌어요'], ['나영', 3, [5, 4, 5, 4, 5], ''], ['나영', 4, [3, 3, 3, 3, 3], ''],
    ['다영', 1, [4, 4, 4, 5, 5], ''], ['다영', 2, [2, 2, 3, 2, 2], '아쉬워요'], ['다영', 4, [4, 3, 4, 3, 4], ''],
    ['라영', 1, [5, 5, 4, 4, 4], '가나다'], ['라영', 2, [3, 3, 3, 3, 3], ''], ['라영', 3, [4, 5, 5, 5, 4], '최고'],
  ];
  for (const [name, pid, scores, comment] of plan) assert.equal((await submit(tokens[name], pid, scores, comment)).ok, true);
  assert.equal((await submit(guest, 1, [5, 5, 5, 5, 5], '교수 의견')).ok, true);

  const report = await call('vc_my_report', [tokens['가영']]);
  assert.equal(report.projectId, 1);
  assert.equal(report.received.length, 4);
  assert.ok(report.received.every((r) => !('evaluatorId' in r) && r.scores.length === 5), '평가자는 드러나지 않는다');
  assert.deepEqual(report.received.map((r) => r.comment), ['', '가나다', '교수 의견', '재밌어요'], '내용 기준으로 정렬된다');
  assert.equal(report.classAvg, null, '결과 공개 전에는 전체 평균을 주지 않는다');
  assert.ok(!('classCount' in report));
  assert.deepEqual(await call('vc_my_report', [guest]), { error: 'VC_NO_PROJECT' });
  assert.deepEqual(await call('vc_my_report', ['x']), { error: 'VC_AUTH' });

  const closed = await call('vc_dashboard');
  assert.equal(closed.resultsOpen, false);
  assert.equal(closed.evaluationCount, 13);
  assert.equal(closed.evaluatorCount, 5);
  assert.equal(closed.projectCount, 4);
  assert.ok(!('topOverall' in closed) && !('classAvg' in closed));

  await call('vc_admin_set_results_open', [ADMIN, true]);
  const open = await call('vc_dashboard');
  assert.equal(open.resultsOpen, true);
  assert.equal(open.minCount, RANK_MIN_COUNT);
  assert.ok(open.classAvg.every((v) => Number(v) === round1(Number(v))), '전체 평균은 소수 1자리');
  const reportAfter = await call('vc_my_report', [tokens['가영']]);
  assert.deepEqual(reportAfter.classAvg, open.classAvg);

  // SQL 집계가 화면에서 쓰는 JS 집계와 같은 결과를 내는지 교차 검증
  const all = await call('vc_admin_get_all', [ADMIN]);
  assert.equal(all.evaluations.length, 13);
  assert.equal(all.participants.find((p) => p.name === '김교수').joined, true);
  const byProject = summarizeByProject(all.evaluations, [1, 2, 3, 4]);
  const simplify = (rows) => rows.map((r) => [r.projectId, round1(Number(r.value)), Number(r.rank)]);
  assert.deepEqual(simplify(open.topOverall), simplify(rankProjects(byProject, { minCount: RANK_MIN_COUNT, limit: 5 })));
  const jsTops = topByCriterion(byProject, { minCount: RANK_MIN_COUNT, limit: 3 });
  assert.equal(open.topByCriterion.length, 5);
  open.topByCriterion.forEach((rows, i) => assert.deepEqual(simplify(rows), simplify(jsTops[i]), `문항 ${i + 1}`));
  assert.deepEqual(await call('vc_admin_get_all', ['nope']), { error: 'VC_ADMIN_DENIED' });
});

test('게스트 삭제: 게스트와 그 평가만 지우고 발표자는 지우지 않는다', async () => {
  const all = await call('vc_admin_get_all', [ADMIN]);
  const guest = all.participants.find((p) => p.name === '김교수');
  assert.deepEqual(await call('vc_admin_remove_guest', ['nope', guest.id]), { error: 'VC_ADMIN_DENIED' });
  assert.deepEqual(await call('vc_admin_remove_guest', [ADMIN, 1]), { error: 'VC_UNKNOWN_PARTICIPANT' });
  assert.deepEqual(await call('vc_admin_remove_guest', [ADMIN, guest.id]), { ok: true });
  const after = await call('vc_admin_get_all', [ADMIN]);
  assert.equal(after.participants.some((p) => p.id === guest.id), false);
  assert.equal(after.evaluations.length, all.evaluations.length - 1);
});

test('권한: 익명 사용자는 테이블과 내부 함수에 접근할 수 없고 공개 RPC만 쓸 수 있다', async () => {
  await db.exec('set role anon');
  try {
    for (const sql of [
      'select * from vc_participants', 'select * from vc_evaluations', 'select * from vc_app_state',
      "select vc_set_admin_code('hacked-code-123')", "select vc_admin_ok('x')", "select vc_hash('1234', 'salt')",
      'select vc_new_join_code()', "select vc_join_code_ok('000000')",
    ]) {
      await assert.rejects(db.query(sql), /permission denied/, sql);
    }
    const state = await call('vc_get_state');
    assert.equal(typeof state.evaluationCount, 'number');
    assert.equal((await join('나영', '2222')).participant.id, 2);
    assert.deepEqual(await call('vc_admin_verify', ['wrong']), { error: 'VC_ADMIN_DENIED' });
  } finally {
    await db.exec('reset role');
  }
});

test('진행자 코드를 여러 번 틀려도 올바른 코드는 막히지 않는다', async () => {
  for (let i = 0; i < 30; i += 1) assert.deepEqual(await call('vc_admin_verify', ['wrong']), { error: 'VC_ADMIN_DENIED' });
  assert.equal((await call('vc_admin_verify', [ADMIN])).ok, true);
});

test('초기화: 평가만 지우기 / 전체 지우기', async () => {
  assert.deepEqual(await call('vc_admin_reset_data', [ADMIN, 'everything']), { error: 'VC_INVALID_SCOPE' });
  assert.deepEqual(await call('vc_admin_reset_data', ['nope', 'all']), { error: 'VC_ADMIN_DENIED' });

  assert.deepEqual(await call('vc_admin_reset_data', [ADMIN, 'evaluations']), { ok: true });
  const state = await call('vc_get_state');
  assert.equal(state.evaluationCount, 0);
  assert.equal(state.currentProjectId, null);
  assert.equal(state.lastProjectId, null);
  assert.equal(state.resultsOpen, false);
  assert.ok(state.joinedCount >= 4, '입장 정보는 남는다');

  assert.deepEqual(await call('vc_admin_reset_data', [ADMIN, 'all']), { ok: true });
  assert.equal((await call('vc_get_state')).joinedCount, 0);
  const { rows } = await db.query("select count(*)::int as n from vc_participants where role = 'guest'");
  assert.equal(rows[0].n, 0);
});
