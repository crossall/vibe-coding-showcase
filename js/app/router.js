// 해시 라우터: '#/p/3' → { name: 'project', params: { id: 3 } }
const int = (key) => ({ key, parse: Number });
const str = (key) => ({ key, parse: String });

const ROUTES = Object.freeze([
  { name: 'home', pattern: /^$/ },
  { name: 'project', pattern: /^p\/(\d{1,3})$/, params: [int('id')] },
  { name: 'dashboard', pattern: /^dashboard$/ },
  { name: 'report', pattern: /^report$/ },
  { name: 'adminReport', pattern: /^report\/(\d{1,3})$/, params: [int('id')] },
  { name: 'adminReports', pattern: /^reports$/ },
  { name: 'stage', pattern: /^stage$/ },
  { name: 'host', pattern: /^host$/ },
  { name: 'join', pattern: /^join\/(\d{6})$/, params: [str('code')] }, // 무대 화면 QR: 입장 코드가 담긴 주소
]);

export function parseRoute(hash) {
  const path = String(hash ?? '').replace(/^#\/?/, '').replace(/\/+$/, '');
  for (const route of ROUTES) {
    const match = path.match(route.pattern);
    if (match) {
      const params = Object.fromEntries((route.params ?? []).map(({ key, parse }, i) => [key, parse(match[i + 1])]));
      return { name: route.name, params };
    }
  }
  return { name: 'notFound', params: {} };
}

export const href = (path = '') => `#/${path}`;
