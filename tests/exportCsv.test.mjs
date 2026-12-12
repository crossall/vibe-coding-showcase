import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, evaluationsToCsv } from '../js/domain/exportCsv.js';
import { parseRoute, href } from '../js/app/router.js';
import { createStore } from '../js/app/store.js';

test('csvCell: 쉼표·따옴표·줄바꿈을 감싸고 수식 주입을 막는다', () => {
  assert.equal(csvCell('안녕'), '안녕');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('그는 "좋다"고'), '"그는 ""좋다""고"');
  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvCell('+82'), "'+82");
  assert.equal(csvCell(-3), '-3', '숫자는 그대로');
  assert.equal(csvCell(null), '');
});

test('evaluationsToCsv: 머리글과 행을 만든다', () => {
  const csv = evaluationsToCsv({
    evaluations: [{ evaluatorId: 2, projectId: 1, scores: [5, 4, 3, 4, 5], comment: '좋아요, 정말', updatedAt: '2026-12-12T01:00:00Z' },
      { evaluatorId: 99, projectId: 7, scores: [1, 1, 1, 1, 1], comment: '' }],
    participants: [{ id: 1, name: '가영' }, { id: 2, name: '나영' }],
    projects: [{ id: 1, presenter: '가영', title: '게임' }],
  });
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '발표번호,발표자,결과물,평가자,문제 정의,완성도,사용성·디자인,창의성,활용 가능성,평균,한줄평,수정시각');
  assert.equal(lines[1], '1,가영,게임,나영,5,4,3,4,5,4.20,"좋아요, 정말",2026-12-12T01:00:00Z');
  assert.equal(lines[2], '7,,,#99,1,1,1,1,1,1.00,,');
});

test('parseRoute: 해시를 화면 이름과 인자로 바꾼다', () => {
  assert.deepEqual(parseRoute(''), { name: 'home', params: {} });
  assert.deepEqual(parseRoute('#/'), { name: 'home', params: {} });
  assert.deepEqual(parseRoute('#/p/7'), { name: 'project', params: { id: 7 } });
  assert.deepEqual(parseRoute('#/report/12/'), { name: 'adminReport', params: { id: 12 } });
  assert.equal(parseRoute('#/dashboard').name, 'dashboard');
  assert.equal(parseRoute('#/reports').name, 'adminReports');
  assert.equal(parseRoute('#/stage').name, 'stage');
  assert.equal(parseRoute('#/host').name, 'host');
  assert.deepEqual(parseRoute('#/join/012345'), { name: 'join', params: { code: '012345' } }, '앞자리 0을 지키는 문자열');
  assert.equal(parseRoute('#/join/12345').name, 'notFound');
  assert.equal(parseRoute('#view').name, 'notFound');
  assert.equal(parseRoute('#/p/abc').name, 'notFound');
  assert.equal(parseRoute('#/nope').name, 'notFound');
  assert.equal(href('p/3'), '#/p/3');
});

test('store: 불변 갱신과 선택 구독', () => {
  const store = createStore({ a: 1, b: { n: 1 } });
  const first = store.getState();
  const seen = [];
  const off = store.select((s) => s.b.n, (value) => seen.push(value));
  store.setState({ a: 2 });
  store.setState({ b: { n: 1 } });
  store.setState({ b: { n: 2 } });
  off();
  store.setState({ b: { n: 3 } });
  assert.deepEqual(seen, [1, 2], '값이 실제로 바뀔 때만 알린다');
  assert.equal(first.a, 1, '이전 상태는 바뀌지 않는다');
  assert.throws(() => { 'use strict'; store.getState().a = 9; }, TypeError);
  assert.equal(store.getState().b.n, 3);
});
