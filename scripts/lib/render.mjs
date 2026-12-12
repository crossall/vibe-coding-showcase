// 발표 목록을 프런트엔드 데이터 모듈과 SQL 시드로 렌더링한다 (순수 함수)

const SEED_MARKER = '-- @@SEED@@';

const pad2 = (n) => String(n).padStart(2, '0');
const sqlString = (value) => `'${String(value).replace(/'/g, "''")}'`;

export const thumbPath = (id) => `assets/thumbs/${pad2(id)}.jpg`;

/** hasThumb(id)가 false인 발표는 thumb를 null로 둔다(화면에서는 번호 포스터로 대체). */
export function renderProjectsModule(projects, { hasThumb = () => true } = {}) {
  const items = projects.map((p) => ({ ...p, thumb: hasThumb(p.id) ? thumbPath(p.id) : null }));
  return [
    '// 자동 생성 파일 — 직접 고치지 말고 data/projects.csv를 고친 뒤 `npm run build:data`를 실행하세요.',
    `export const PROJECTS = Object.freeze(${JSON.stringify(items, null, 2)}.map(Object.freeze));`,
    '',
  ].join('\n');
}

export function renderSeedSql(projects) {
  const values = projects.map((p) => `  (${p.id}, ${sqlString(p.presenter)}, 'presenter')`).join(',\n');
  const ids = projects.map((p) => p.id).join(', ');
  return [
    'insert into vc_participants (id, name, role) values',
    `${values}`,
    'on conflict (id) do update set name = excluded.name, role = excluded.role;',
    '',
    '-- 명단에서 빠진 발표자는 지운다 (그 사람이 주고받은 평가도 함께 지워진다).',
    `delete from vc_participants where role = 'presenter' and id not in (${ids});`,
  ].join('\n');
}

export function renderSetupSql(template, projects) {
  if (!template.includes(SEED_MARKER)) throw new Error('SQL 템플릿에 시드 위치 표시가 없습니다');
  return template.replace(SEED_MARKER, () => renderSeedSql(projects));
}
