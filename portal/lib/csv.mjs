// CSV / タブ区切りの読み取り（引用符・セル内改行に対応）と数値・日付の正規化

export function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const nl = text.indexOf('\n');
  const firstLine = nl >= 0 ? text.slice(0, nl) : text;
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

export const norm = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').trim();

/** 「1,234」「△1,234」「▲1,234」「(1,234)」「¥1,234」「12.5%」 → 数値。空・不正は null */
export function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = norm(v).replace(/[¥円,％%]/g, '');
  if (!s || s === '-' || s === '―' || s === 'ー') return null;
  let neg = false;
  if (/^[△▲]/.test(s)) { neg = true; s = s.slice(1); }
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** 「2026/4/1」「2026-04-01」「2026年4月1日」 → 'YYYY-MM-DD'。年月だけなら 'YYYY-MM-01' */
export function toDate(v) {
  const s = norm(v);
  let m = s.match(/(\d{4})[/.\-年](\d{1,2})(?:[/.\-月](\d{1,2}))?/);
  if (!m) return null;
  const mm = String(+m[2]).padStart(2, '0');
  const dd = String(+(m[3] || 1)).padStart(2, '0');
  if (+mm < 1 || +mm > 12) return null;
  return `${m[1]}-${mm}-${dd}`;
}

/** 見出し配列から、正規表現の優先順で列番号を探す（なければ -1） */
export function findCol(header, res, used = []) {
  for (const re of res) {
    const i = header.findIndex((h, idx) => !used.includes(idx) && re.test(norm(h)));
    if (i >= 0) return i;
  }
  return -1;
}
