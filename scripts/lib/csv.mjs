// CSV 파싱과 발표 목록 변환 (순수 함수)

const REQUIRED_COLUMNS = Object.freeze(['번호', '이름', '결과물', '주소', '비고']);

/** RFC 4180 스타일 CSV를 행 배열로 파싱한다. 빈 줄은 건너뛴다. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const pushRow = () => {
    row = [...row, field];
    field = '';
    if (row.some((cell) => cell !== '')) rows.push(row);
    row = [];
  };
  const src = String(text).replace(/^﻿/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row = [...row, field]; field = ''; }
    else if (ch === '\n') pushRow();
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}

const isHttpUrl = (value) => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
};

/** 헤더가 있는 행 배열을 검증된 발표 목록(번호순)으로 바꾼다. */
export function toProjects(rows) {
  const [header = [], ...body] = rows;
  const index = Object.fromEntries(REQUIRED_COLUMNS.map((name) => [name, header.indexOf(name)]));
  const missing = REQUIRED_COLUMNS.filter((name) => index[name] < 0);
  if (missing.length > 0) throw new Error(`CSV에 필요한 열이 없습니다: ${missing.join(', ')}`);

  const projects = body.map((cells, i) => {
    const line = i + 2;
    const get = (name) => (cells[index[name]] ?? '').trim();
    const id = Number(get('번호'));
    if (!Number.isInteger(id) || id < 1 || id > 999) throw new Error(`${line}행: 번호가 올바르지 않습니다`);
    if (!get('이름')) throw new Error(`${line}행: 이름이 비어 있습니다`);
    if (!get('결과물')) throw new Error(`${line}행: 결과물 이름이 비어 있습니다`);
    if (!isHttpUrl(get('주소'))) throw new Error(`${line}행: 주소가 올바른 http(s) 주소가 아닙니다`);
    return { id, presenter: get('이름'), title: get('결과물'), url: get('주소'), note: get('비고') };
  });

  const dup = (key) => projects.find((p, i) => projects.findIndex((q) => q[key] === p[key]) !== i);
  if (dup('id')) throw new Error(`번호가 중복되었습니다: ${dup('id').id}`);
  if (dup('presenter')) throw new Error(`이름이 중복되었습니다: ${dup('presenter').presenter}`);

  return [...projects].sort((a, b) => a.id - b.id);
}
