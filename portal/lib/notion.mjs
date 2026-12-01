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

/** 名前の正規表現（優先順）→ 種類 の順で、使うプロパティ名を決める */
// fallback: 名前で見つからないとき、その種類の最初の列を使う（タイトル・日付など取り違えにくいものだけ）
function pickProp(props, nameRes, types, fallback) {
  const names = Object.keys(props);
  const okType = (k) => !types || types.some((t) => props[k].type.startsWith(t));
  for (const re of nameRes) {
    const n = names.find((k) => re.test(norm(k)) && okType(k));
    if (n) return n;
  }
  if (fallback) return names.find((k) => fallback.includes(props[k].type)) || null;
  return null;
}

const val = (pg, name) => (name ? pg.props[name]?.value ?? null : null);
const str = (pg, name) => (name ? String(val(pg, name) ?? '') : '');

export const DONE_RE = /完了|済|done|complete|closed|クローズ|アーカイブ/i;
export const LOST_RE = /失注|中止|見送|キャンセル|ボツ|不採用/i;
/** 工程の既定の並び（Notionの選択肢の順が取れないため） */
export const STAGE_ORDER = ['見込み', 'ヒアリング', '見積', '仕様確定', '受注', 'デザイン', '制作', '校了', '印刷手配', '配布中', '報告', '請求', '入金'];

function fieldsOf(pages, spec) {
  // 1件目に無いプロパティもあるので、全ページのプロパティ名を合わせて判定する
  const all = {};
  for (const pg of pages) for (const [k, v] of Object.entries(pg.props)) if (!all[k] || all[k].type === 'none') all[k] = v;
  const f = {};
  for (const [key, [res, types, fb]] of Object.entries(spec)) f[key] = pickProp(all, res, types, fb);
  return f;
}

/** 案件。「種別」列があれば 種別＝案件 の行だけを案件として扱う（タスクと同じDBでもよい） */
export function mapProjects(pages) {
  if (!pages.length) return [];
  const f = fieldsOf(pages, {
    title: [[], ['title'], ['title']],
    kind: [[/^種別$|^区分$|^タイプ$/], ['select']],
    stage: [[/工程|フェーズ|段階/], ['select', 'status']],
    status: [[/ステータス|状態|進捗$/], ['status', 'select'], ['status']],
    client: [[/顧客|クライアント|取引先|お客様|本部|店舗/, /分類|ブランド|グループ/], ['select', 'rich_text', 'multi_select', 'formula_string']],
    amount: [[/金額|売上|見積額|受注額|請求額|税抜/], ['number', 'formula_number', 'rollup_number']],
    cost: [[/原価|外注費|仕入/], ['number', 'formula_number', 'rollup_number']],
    date: [[/配布/, /納品|納期/, /期限|期日/, /開始|実施|日付/], ['date'], ['date']],
    industry: [[/業種|業態/]],
  });
  const rows = f.kind ? pages.filter((pg) => /案件|project/i.test(str(pg, f.kind))) : pages;
  return rows.map((pg) => {
    const status = str(pg, f.status), stage = str(pg, f.stage);
    const done = DONE_RE.test(status) || (!f.status && DONE_RE.test(stage));
    const lost = LOST_RE.test(status) || LOST_RE.test(stage);
    const amount = val(pg, f.amount);
    return {
      id: pg.id, url: pg.url,
      title: val(pg, f.title) || '（無題）',
      status: lost ? (LOST_RE.test(status) ? status : stage) : done ? (status || '完了') : (stage || status || '未設定'),
      done, lost,
      client: str(pg, f.client),
      amount: typeof amount === 'number' ? amount : null,
      cost: typeof val(pg, f.cost) === 'number' ? val(pg, f.cost) : null,
      date: val(pg, f.date),
      industry: str(pg, f.industry),
    };
  });
}

/** タスク。案件の行も「ネクストアクション＋期限」があればタスクとして並べる */
export function mapTasks(pages) {
  if (!pages.length) return [];
  const f = fieldsOf(pages, {
    title: [[], ['title'], ['title']],
    kind: [[/^種別$|^区分$|^タイプ$/], ['select']],
    status: [[/ステータス|状態|進捗$/], ['status', 'select'], ['status']],
    done: [[/完了|済|done/i], ['checkbox']],
    due: [[/期限|期日|締切|due/i, /予定日|日付/], ['date'], ['date']],
    next: [[/ネクスト|次にやる|次の/], ['rich_text']],
    ball: [[/ボール|待ち/], ['multi_select', 'select']],
    priority: [[/優先|重要|priority/i], ['select', 'status']],
    group: [[/分類|カテゴリ/], ['select']],
  });
  return pages.map((pg) => {
    const status = str(pg, f.status);
    const done = val(pg, f.done) === true || DONE_RE.test(status) || LOST_RE.test(status);
    return {
      id: pg.id, url: pg.url,
      title: val(pg, f.title) || '（無題）',
      kind: str(pg, f.kind),
      next: str(pg, f.next),
      ball: str(pg, f.ball),
      status, done,
      due: val(pg, f.due),
      priority: str(pg, f.priority),
      group: str(pg, f.group),
    };
  });
}

export function mapIdeas(pages) {
  if (!pages.length) return [];
  const f = fieldsOf(pages, {
    title: [[], ['title'], ['title']],
    status: [[/ステータス|状態|フェーズ|段階/], ['status', 'select'], ['status']],
    category: [[/分類|カテゴリ|種類|領域/], ['select', 'multi_select']],
    memo: [[/メモ|概要|説明|仮説|狙い/], ['rich_text']],
    next: [[/次の一手|ネクスト|次に/], ['rich_text']],
    impact: [[/インパクト|見込|期待|効果|優先/], ['select', 'number', 'rich_text']],
    review: [[/見直し|期限|レビュー/], ['date']],
  });
  return pages.map((pg) => ({
    id: pg.id, url: pg.url,
    title: val(pg, f.title) || '（無題）',
    status: str(pg, f.status) || '未設定',
    category: str(pg, f.category),
    memo: str(pg, f.memo),
    next: str(pg, f.next),
    impact: str(pg, f.impact),
    review: val(pg, f.review),
    edited: pg.edited,
  }));
}

const idOf = (v) => String(v).replace(/^.*?([0-9a-f]{32}|[0-9a-f-]{36}).*$/i, '$1').replace(/-/g, '');

async function call(url, { token, version, method = 'GET', body }) {
  let res;
  try {
    res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': version, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(`Notionに接続できません（インターネット接続を確認してください：${e.cause?.code || e.message}）`);
  }
  const j = await res.json().catch(() => ({}));
  return { res, j };
}

function notionError(res, j) {
  const hint = res.status === 404 ? '（IDが違うか、Notionのそのデータベースの「…」→「接続」にこのインテグレーションを追加していません）'
    : res.status === 401 ? '（NOTION_TOKEN が正しくありません）' : '';
  return new Error(`Notion ${res.status}: ${j.message || res.statusText}${hint}`);
}

/** データベースの全ページを取得（最大 maxPages×100 件）。
 *  旧API（databases/query）で読めない新しいDBは、データソースAPI（2025-09-03）で読み直す */
export async function queryDatabase(dbId, { token, version = '2022-06-28', maxPages = 10 } = {}) {
  const id = idOf(dbId);
  const pull = async (url, ver) => {
    const out = [];
    let cursor;
    for (let i = 0; i < maxPages; i++) {
      const { res, j } = await call(url, { token, version: ver, method: 'POST', body: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } });
      if (!res.ok) throw Object.assign(notionError(res, j), { status: res.status });
      out.push(...(j.results || []).filter((r) => r.object === 'page').map(normalizePage));
      if (!j.has_more) break;
      cursor = j.next_cursor;
    }
    return out;
  };
  try {
    return await pull(`${API}/databases/${id}/query`, version);
  } catch (e) {
    if (e.status !== 400 && e.status !== 404) throw e;
    const NEW = '2025-09-03';
    const { res, j } = await call(`${API}/databases/${id}`, { token, version: NEW });
    const ds = res.ok ? j.data_sources?.[0]?.id : null;
    if (!ds) throw e;
    return pull(`${API}/data_sources/${ds}/query`, NEW);
  }
}
