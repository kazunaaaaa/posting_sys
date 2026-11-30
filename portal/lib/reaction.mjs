// 反響データCSV（案件ごとの配布部数・QR反響数・費用など）の読み取り
import { parseCsv, toNumber, toDate, findCol, norm } from './csv.mjs';

export const REACTION_TEMPLATE_HEADER = ['案件名', '顧客名', '業種', '媒体', '配布開始日', '配布部数', '反響数(QR)', '問合せ・来店数', '費用(税抜)'];

export function parseReactions(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('データ行がありません');
  const h = rows[0];
  const used = [];
  const col = (res) => { const i = findCol(h, res, used); if (i >= 0) used.push(i); return i; };
  const c = {
    copies: col([/部数/, /配布数/, /枚数/]),
    qr: col([/QR/i, /^反響(数)?/, /アクセス/]),
    conv: col([/問合せ|問い合わせ|来店|予約|成約|CV/i]),
    cost: col([/費用|金額|コスト|売上/]),
    date: col([/配布(開始)?日/, /開始日/, /日付/, /^日$/, /実施日/]),
    project: col([/案件/, /タイトル/, /^名前$/]),
    client: col([/顧客|クライアント|取引先|店舗/]),
    industry: col([/業種|業態/]),
    media: col([/媒体|手法|種別/]),
  };
  if (c.copies < 0 || c.qr < 0) throw new Error('「配布部数」と「反響数(QR)」の列が必要です。テンプレートCSVの見出しを使ってください');

  const items = [];
  for (const r of rows.slice(1)) {
    const get = (i) => (i >= 0 ? r[i] : '');
    const copies = toNumber(get(c.copies));
    if (!copies) continue;
    if (/合計|小計/.test(norm(get(c.project)) + norm(get(c.client)))) continue;
    const qr = toNumber(get(c.qr));
    const conv = toNumber(get(c.conv));
    const cost = toNumber(get(c.cost));
    items.push({
      project: String(get(c.project)).trim(),
      client: String(get(c.client)).trim(),
      industry: String(get(c.industry)).trim(),
      media: String(get(c.media)).trim(),
      date: toDate(get(c.date)),
      copies, qr, conv, cost,
    });
  }
  if (!items.length) throw new Error('読み取れる行がありません（配布部数が空の行は飛ばします）');
  return { items, columns: c };
}

/** 反響率（QR÷部数）・1反響あたり費用などを計算 */
export function enrichReactions(items) {
  return items.map((x) => ({
    ...x,
    rate: x.qr != null && x.copies ? x.qr / x.copies : null,
    cpr: x.cost && x.qr ? x.cost / x.qr : null,
    cpa: x.cost && x.conv ? x.cost / x.conv : null,
  })).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

export function reactionTotals(items) {
  const sum = (f) => items.reduce((s, x) => s + (x[f] || 0), 0);
  const copies = sum('copies'), qr = sum('qr'), cost = sum('cost'), conv = sum('conv');
  // 業種別の平均反響率（部数で加重）
  const byInd = {};
  for (const x of items) {
    const k = x.industry || '（未設定）';
    byInd[k] ??= { industry: k, copies: 0, qr: 0, n: 0 };
    byInd[k].copies += x.copies || 0; byInd[k].qr += x.qr || 0; byInd[k].n++;
  }
  return {
    count: items.length, copies, qr, conv, cost,
    rate: copies ? qr / copies : null,
    cpr: qr ? cost / qr : null,
    byIndustry: Object.values(byInd).map((g) => ({ ...g, rate: g.copies ? g.qr / g.copies : null })).sort((a, b) => b.copies - a.copies),
  };
}
