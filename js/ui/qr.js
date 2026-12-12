// QR 코드 (vendor/qrcode.js — qrcode-generator, MIT). 라이브러리를 못 불러오면 null을 돌려준다.
import { h } from './dom.js';

const QUIET_ZONE = 2;

export function qrSvg(text, { label = 'QR 코드' } = {}) {
  const factory = globalThis.qrcode;
  if (typeof factory !== 'function') return null;
  try {
    const qr = factory(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const size = count + QUIET_ZONE * 2;
    const cells = [];
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) cells.push(`M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
      }
    }
    return h('svg', { class: 'qr', viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' },
      h('rect', { width: size, height: size, fill: '#ffffff' }),
      h('path', { d: cells.join(''), fill: '#0a0a0f' }));
  } catch {
    return null; // 주소가 너무 길어 QR로 만들 수 없는 경우: 호출한 쪽에서 주소 글자를 대신 보여준다
  }
}
