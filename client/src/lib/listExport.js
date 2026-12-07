// 町丁目の一覧（新聞折込／ポスティング／両方）を CSV・タブ区切り（コピー用）にする
import { townLabel } from './labels.js';
import { distanceMeters } from './geo.js';

const floor10 = (h, r) => (h == null || !(r > 0) ? null : Math.floor((h * r) / 10 + 1e-9) * 10);
const cityName = (c) => String(c || '').replace(/\s+/g, '');

/**
 * @param {'ng'|'post'|'all'} kind
 * @returns {{ header: string[], rows: Array<Array<string|number>> , count:number, households:number }}
 */
export function buildList({ kind, towns, selected, ngCodes, ngNotes = {}, pin, coverRate, subscriptionRate }) {
  const byCode = new Map(towns.map((t) => [t.code, t]));
  const dist = (t) => (pin && t.center ? +(distanceMeters(pin.lat, pin.lng, t.center.lat, t.center.lng) / 1000).toFixed(1) : '');
  const pick = (codes) => codes.map((c) => byCode.get(c)).filter(Boolean).sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const ng = pick(ngCodes), post = pick(selected.filter((c) => !ngCodes.includes(c)));
  const base = (t) => [t.pref || '', cityName(t.city), townLabel(t.name), String(t.code), t.households ?? ''];
  let header, rows, list;
  if (kind === 'ng') {
    header = ['都道府県', '市区町村', '町丁目名', '町丁目コード', '世帯数', '新聞折込目安部数', '会場からの距離(km)', '理由メモ'];
    list = ng;
    rows = ng.map((t) => [...base(t), floor10(t.households, subscriptionRate) ?? '', dist(t), ngNotes[t.code] || '']);
  } else if (kind === 'post') {
    header = ['都道府県', '市区町村', '町丁目名', '町丁目コード', '世帯数', '配布予定数', '会場からの距離(km)'];
    list = post;
    rows = post.map((t) => [...base(t), floor10(t.households, coverRate) ?? '', dist(t)]);
  } else {
    header = ['区分', '都道府県', '市区町村', '町丁目名', '町丁目コード', '世帯数', 'ポスティング配布予定数', '新聞折込目安部数', '会場からの距離(km)', '理由メモ'];
    list = [...ng, ...post];
    rows = [
      ...ng.map((t) => ['新聞折込', ...base(t), '', floor10(t.households, subscriptionRate) ?? '', dist(t), ngNotes[t.code] || '']),
      ...post.map((t) => ['ポスティング', ...base(t), floor10(t.households, coverRate) ?? '', '', dist(t), '']),
    ];
  }
  return { header, rows, count: list.length, households: list.reduce((s, t) => s + (t.households || 0), 0) };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Excel で文字化けしないよう BOM 付き UTF-8 */
export function toCsv({ header, rows }) {
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
/** Excel・スプレッドシートに貼り付け用（タブ区切り） */
export function toTsv({ header, rows }) {
  return [header, ...rows].map((r) => r.map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 下の方法で */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}
