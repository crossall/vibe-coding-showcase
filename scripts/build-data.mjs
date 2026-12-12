// data/projects.csv → js/data/projects.js + supabase/setup.sql
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCsv, toProjects } from './lib/csv.mjs';
import { renderProjectsModule, renderSetupSql, thumbPath } from './lib/render.mjs';

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

try {
  const projects = toProjects(parseCsv(await readFile(root('data/projects.csv'), 'utf8')));
  const template = await readFile(root('supabase/schema.template.sql'), 'utf8');
  const hasThumb = (id) => existsSync(root(thumbPath(id)));
  await writeFile(root('js/data/projects.js'), renderProjectsModule(projects, { hasThumb }));
  await writeFile(root('supabase/setup.sql'), renderSetupSql(template, projects));
  const missing = projects.filter((p) => !hasThumb(p.id)).map((p) => p.id);
  process.stdout.write(`발표 ${projects.length}건 → js/data/projects.js, supabase/setup.sql 생성 완료\n`);
  if (missing.length > 0) process.stdout.write(`썸네일 없음(번호 포스터로 표시): ${missing.join(', ')}\n`);
} catch (error) {
  process.stderr.write(`데이터 생성 실패: ${error.message}\n`);
  process.exitCode = 1;
}
