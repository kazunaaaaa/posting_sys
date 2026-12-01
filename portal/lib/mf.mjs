// MoneyForward の「損益推移表」CSV（月が列・勘定科目が行）を読み取り、月次の売上・粗利などにする。
// MFの法人向け（クラウド会計）／個人向け（クラウド確定申告）で科目名が少し違うため、名前は幅広く拾う。
import { parseCsv, norm, toNumber } from './csv.mjs';

const MONTH_RE = /^(?:(\d{4})[年/\-.])?(\d{1,2})月?$/;

function monthKey(label, fallbackYear) {
  const s = norm(label).replace(/(度|分)$/, '');
  const m = s.match(MONTH_RE) || s.match(/^(\d{4})[年/\-.](\d{1,2})/);
  if (!m) return null;
  const mon = +m[2];
  if (mon < 1 || mon > 12) return null;
  const y = m[1] ? +m[1] : fallbackYear;
  return y ? `${y}-${String(mon).padStart(2, '0')}` : `M${String(mon).padStart(2, '0')}`;
}

const ROWS = {
  sales: [/^売上高(合計)?$/, /^売上(\(収入\))?(金額)?(合計)?$/, /^売上高計$/, /^純売上高$/],
  cogs: [/^売上原価(合計)?$/, /^売上原価計$/, /^原価(合計)?$/],
  gross: [/^売上総(利益|損益)(金額)?$/, /^粗利(益)?$/, /^差引原価$/],
  sga: [/^販売費(及び|および)?一般管理費(合計|計)?$/, /^経費(合計|計)$/],
  op: [/^営業(利益|損益)(金額)?$/, /^差引金額$/, /^控除前所得金額$/],
  ordinary: [/^経常(利益|損益)(金額)?$/],
  net: [/^(税引後)?当期純(利益|損益)(金額)?$/, /^所得金額$/, /^青色申告特別控除前の所得金額$/],
};

/**
 * @param {string} text CSVの中身
 * @param {{fiscalStartYear?: number, fiscalStartMonth?: number}} opt 列見出しに年が無いとき（「4月」など）の補完用
 * @returns {{months: Array<{month:string, sales, cogs, gross, sga, op, ordinary, net}>, found: string[]}}
 */
export function parseProfitLoss(text, opt = {}) {
  const rows = parseCsv(text);
  // 月の列が3つ以上ある最初の行を見出しとみなす
  let hi = -1, monthCols = [];
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const cols = rows[r].map((c, i) => ({ i, label: c })).filter(({ label }) => monthKey(label, 2000));
    if (cols.length >= 3) { hi = r; monthCols = cols; break; }
  }
  if (hi < 0) throw new Error('月の列（例: 2026/04, 4月）が見つかりません。MFの「損益推移表」をCSVで出力したファイルを選んでください');

  // 年が書かれていない見出し（4月, 5月…）は、期首の年から順に補う
  let year = opt.fiscalStartYear || new Date().getFullYear();
  let prevMon = null;
  const keys = monthCols.map(({ i, label }) => {
    const k = monthKey(label, null);
    if (k && !k.startsWith('M')) { year = +k.slice(0, 4); prevMon = +k.slice(5); return { i, key: k }; }
    const mon = +k.slice(1);
    if (prevMon !== null && mon < prevMon) year += 1;
    prevMon = mon;
    return { i, key: `${year}-${String(mon).padStart(2, '0')}` };
  });

  // 勘定科目の列（見出し行で月以外の最初の列。通常は0列目）
  const nameCol = rows[hi].findIndex((c, i) => !monthCols.some((m) => m.i === i));
  const pick = {};
  for (const row of rows.slice(hi + 1)) {
    const name = norm(row[nameCol >= 0 ? nameCol : 0]).replace(/^[【\[]|[】\]]$/g, '');
    for (const [field, res] of Object.entries(ROWS)) {
      if (pick[field]) continue;
      if (res.some((re) => re.test(name))) pick[field] = row;
    }
  }
  if (!pick.sales) throw new Error('「売上高」の行が見つかりません。損益推移表のCSVか確認してください');

  const months = keys.map(({ i, key }) => {
    const v = (f) => (pick[f] ? toNumber(pick[f][i]) : null);
    const m = { month: key, sales: v('sales'), cogs: v('cogs'), gross: v('gross'), sga: v('sga'), op: v('op'), ordinary: v('ordinary'), net: v('net') };
    if (m.gross === null && m.sales !== null) m.gross = m.sales - (m.cogs || 0);
    return m;
  }).filter((m) => m.sales !== null);

  return { months, found: Object.keys(pick) };
}
