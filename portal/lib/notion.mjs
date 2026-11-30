// Notion のデータベース（案件・タスク・事業構想）を読む。書き込みはしない。
// 列（プロパティ）名は決め打ちせず、名前と種類から自動で判定する。
import { norm } from './csv.mjs';

const API = 'https://api.notion.com/v1';

/** Notionのプロパティ値 → {type, value}（value は文字列・数値・日付・真偽値） */
export function plainProp(p) {
  if (!p) return { type: 'none', value: null };
  const t = p.type;
  const text = (arr) => (arr || []).map((x) => x.plain_text ?? x.text?.content ?? '').join('');
  switch (t) {
    case 'title': return { type: t, value: text(p.title) };
    case 'rich_text': return { type: t, value: text(p.rich_text) };
    case 'number': return { type: t, value: p.number };
    case 'select': return { type: t, value: p.select?.name ?? null };
    case 'status': return { type: t, value: p.status?.name ?? null };
    case 'multi_select': return { type: t, value: (p.multi_select || []).map((x) => x.name).join(', ') };
    case 'date': return { type: t, value: p.date?.start ?? null, end: p.date?.end ?? null };
    case 'checkbox': return { type: t, value: p.checkbox };
    case 'people': return { type: t, value: (p.people || []).map((x) => x.name).filter(Boolean).join(', ') };
    case 'url': case 'email': case 'phone_number': return { type: t, value: p[t] };
    case 'formula': {
      const f = p.formula || {};
      return { type: `formula_${f.type}`, value: f[f.type] ?? (f.type === 'date' ? f.date?.start : null) };
    }
    case 'rollup': {
      const r = p.rollup || {};
      return { type: `rollup_${r.type}`, value: r.type === 'number' ? r.number : null };
    }
    case 'relation': return { type: t, value: (p.relation || []).length };
    case 'created_time': case 'last_edited_time': return { type: 'date', value: p[t] };
    default: return { type: t, value: null };
  }
}

export function normalizePage(page) {
  const props = {};
  for (const [name, p] of Object.entries(page.properties || {})) props[name] = plainProp(p);
  return { id: page.id, url: page.url, props, edited: page.last_edited_time };
}

/** 名前の正規表現 → 種類 の順で、使うプロパティ名を決める */
function pickProp(props, nameRes, types) {
  const names = Object.keys(props);
  for (const re of nameRes) {
    const n = names.find((k) => re.test(norm(k)) && (!types || types.some((t) => props[k].type.startsWith(t))));
    if (n) return n;
  }
  if (types) return names.find((k) => types.includes(props[k].type)) || null;
  return null;
}

const val = (pg, name) => (name ? pg.props[name]?.value ?? null : null);

export const DONE_RE = /完了|済|done|complete|closed|クローズ|納品済|請求済|入金済/i;
export const LOST_RE = /失注|中止|見送|キャンセル|保留|ボツ|不採用/i;

export function mapProjects(pages) {
  if (!pages.length) return [];
  const p = pages[0].props;
  const f = {
    title: pickProp(p, [], ['title']),
    status: pickProp(p, [/ステータス|状態|フェーズ|進捗|段階/], ['status', 'select']),
    client: pickProp(p, [/顧客|クライアント|取引先|お客様|本部|店舗/]),
    amount: pickProp(p, [/金額|売上|見積|受注額|請求額|税抜/], ['number', 'formula_number', 'rollup_number']),
    cost: pickProp(p, [/原価|外注費|仕入/], ['number', 'formula_number', 'rollup_number']),
    date: pickProp(p, [/配布|納期|期限|開始|実施|日付/], ['date']),
    industry: pickProp(p, [/業種|業態/]),
  };
  return pages.map((pg) => ({
    id: pg.id, url: pg.url,
    title: val(pg, f.title) || '（無題）',
    status: val(pg, f.status) || '未設定',
    client: f.client ? String(val(pg, f.client) ?? '') : '',
    amount: typeof val(pg, f.amount) === 'number' ? val(pg, f.amount) : null,
    cost: typeof val(pg, f.cost) === 'number' ? val(pg, f.cost) : null,
    date: val(pg, f.date),
    industry: f.industry ? String(val(pg, f.industry) ?? '') : '',
  }));
}

export function mapTasks(pages) {
  if (!pages.length) return [];
  const p = pages[0].props;
  const f = {
    title: pickProp(p, [], ['title']),
    status: pickProp(p, [/ステータス|状態|進捗/], ['status', 'select']),
    done: pickProp(p, [/完了|済|done/i], ['checkbox']),
    due: pickProp(p, [/期限|期日|締切|due|予定日|日付/i], ['date']),
    priority: pickProp(p, [/優先|重要|priority/i]),
    project: pickProp(p, [/案件|プロジェクト|顧客/]),
  };
  return pages.map((pg) => {
    const status = val(pg, f.status) || '';
    const done = val(pg, f.done) === true || DONE_RE.test(status);
    return {
      id: pg.id, url: pg.url,
      title: val(pg, f.title) || '（無題）',
      status, done,
      due: val(pg, f.due),
      priority: f.priority ? String(val(pg, f.priority) ?? '') : '',
      project: f.project && pg.props[f.project]?.type !== 'relation' ? String(val(pg, f.project) ?? '') : '',
    };
  });
}

export function mapIdeas(pages) {
  if (!pages.length) return [];
  const p = pages[0].props;
  const f = {
    title: pickProp(p, [], ['title']),
    status: pickProp(p, [/ステータス|状態|フェーズ|段階/], ['status', 'select']),
    category: pickProp(p, [/分類|カテゴリ|種類|領域/], ['select', 'multi_select']),
    memo: pickProp(p, [/メモ|概要|説明|仮説|狙い/], ['rich_text']),
    impact: pickProp(p, [/インパクト|見込|期待|効果|優先/]),
  };
  return pages.map((pg) => ({
    id: pg.id, url: pg.url,
    title: val(pg, f.title) || '（無題）',
    status: val(pg, f.status) || '未設定',
    category: f.category ? String(val(pg, f.category) ?? '') : '',
    memo: f.memo ? String(val(pg, f.memo) ?? '') : '',
    impact: f.impact ? String(val(pg, f.impact) ?? '') : '',
    edited: pg.edited,
  }));
}

/** データベースの全ページを取得（最大 maxPages×100 件） */
export async function queryDatabase(dbId, { token, version = '2022-06-28', maxPages = 10 } = {}) {
  const id = String(dbId).replace(/^.*?([0-9a-f]{32}).*$/i, '$1');
  const out = [];
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    const res = await fetch(`${API}/databases/${id}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': version, 'Content-Type': 'application/json' },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const hint = res.status === 404 ? '（データベースのIDが違うか、Notionのそのデータベースで「接続」にこのインテグレーションを追加していません）'
        : res.status === 401 ? '（NOTION_TOKEN が正しくありません）' : '';
      throw new Error(`Notion ${res.status}: ${j.message || res.statusText}${hint}`);
    }
    out.push(...(j.results || []).map(normalizePage));
    if (!j.has_more) break;
    cursor = j.next_cursor;
  }
  return out;
}
