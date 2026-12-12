import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toProjects } from '../scripts/lib/csv.mjs';

test('parseCsv: 따옴표 안의 쉼표와 줄바꿈(CRLF)을 처리한다', () => {
  const rows = parseCsv('a,b,c\r\n1,"x, y",z\r\n2,"he said ""hi""",\r\n');
  assert.deepEqual(rows, [
    ['a', 'b', 'c'],
    ['1', 'x, y', 'z'],
    ['2', 'he said "hi"', ''],
  ]);
});

test('parseCsv: 빈 줄은 건너뛴다', () => {
  assert.deepEqual(parseCsv('a,b\n\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('toProjects: 헤더를 기준으로 발표 목록을 만든다', () => {
  const rows = parseCsv('번호,이름,결과물,주소,비고\n2,박미리,가계부,https://b.example,\n1,장기영,게임,https://a.example/,수정본\n');
  const projects = toProjects(rows);
  assert.deepEqual(projects, [
    { id: 1, presenter: '장기영', title: '게임', url: 'https://a.example/', note: '수정본' },
    { id: 2, presenter: '박미리', title: '가계부', url: 'https://b.example', note: '' },
  ]);
});

test('toProjects: 잘못된 행은 이유와 함께 거부한다', () => {
  const head = '번호,이름,결과물,주소,비고\n';
  assert.throws(() => toProjects(parseCsv(`${head}x,이름,제목,https://a.example,`)), /번호/);
  assert.throws(() => toProjects(parseCsv(`${head}1,,제목,https://a.example,`)), /이름/);
  assert.throws(() => toProjects(parseCsv(`${head}1,이름,제목,javascript:alert(1),`)), /주소/);
  assert.throws(() => toProjects(parseCsv(`${head}1,가,제목,https://a.example,\n1,나,제목,https://b.example,`)), /중복/);
  assert.throws(() => toProjects(parseCsv(`${head}1,가,제목,https://a.example,\n2,가,제목,https://b.example,`)), /중복/);
  assert.throws(() => toProjects(parseCsv('번호,이름\n1,가')), /열/);
});
