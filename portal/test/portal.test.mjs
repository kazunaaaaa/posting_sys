// ポータルの読み取り・集計のテスト（node test/portal.test.mjs）
import { parseProfitLoss } from '../lib/mf.mjs';
import { parseReactions, enrichReactions, reactionTotals } from '../lib/reaction.mjs';
import { mapProjects, mapTasks, normalizePage } from '../lib/notion.mjs';
import { buildSummary } from '../lib/summary.mjs';
import { toNumber, toDate } from '../lib/csv.mjs';

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`✓ ${name}`); } else { fail++; console.log(`✗ ${name}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
}

eq('数値: カンマ', toNumber('1,234'), 1234);
eq('数値: △はマイナス', toNumber('△1,000'), -1000);
eq('数値: 全角', toNumber('１２３'), 123);
eq('数値: 空', toNumber(''), null);
eq('日付: スラッシュ', toDate('2026/4/1'), '2026-04-01');
eq('日付: 年月日', toDate('2026年10月5日'), '2026-10-05');

// MF 損益推移表（年つきの見出し）
const mf1 = [
  '損益推移表,,,,',
  '勘定科目,2026/01,2026/02,2026/03,合計',
  '売上高,"1,000,000","1,200,000","900,000","3,100,000"',
  '売上高合計,"1,000,000","1,200,000","900,000","3,100,000"',
  '売上原価合計,"600,000","700,000","500,000","1,800,000"',
  '売上総利益,"400,000","500,000","400,000","1,300,000"',
  '販売費及び一般管理費合計,"200,000","210,000","190,000","600,000"',
  '営業利益,"200,000","290,000","210,000","700,000"',
].join('\r\n');
const r1 = parseProfitLoss(mf1);
eq('MF: 月数（合計列は除く）', r1.months.map((m) => m.month), ['2026-01', '2026-02', '2026-03']);
eq('MF: 売上', r1.months.map((m) => m.sales), [1000000, 1200000, 900000]);
eq('MF: 粗利', r1.months[1].gross, 500000);
eq('MF: 営業利益', r1.months[2].op, 210000);

// 年なしの見出し（4月〜翌3月）、粗利の行が無い → 売上−原価で計算
const mf2 = ['勘定科目\t4月\t5月\t12月\t1月\t2月\t3月', '売上高\t100\t200\t300\t400\t500\t600', '売上原価\t50\t50\t50\t50\t50\t50'].join('\n');
const r2 = parseProfitLoss(mf2, { fiscalStartYear: 2025 });
eq('MF: 年の補完（年をまたぐ）', r2.months.map((m) => m.month), ['2025-04', '2025-05', '2025-12', '2026-01', '2026-02', '2026-03']);
eq('MF: 粗利を計算', r2.months[0].gross, 50);

// MF個人（確定申告）の科目名（数字は架空）
const mf3 = ['勘定科目,1,2,3', '売上高合計,"100,000","200,000","300,000"', '売上原価,0,0,0', '売上総利益,"100,000","200,000","300,000"', '経費合計,"10,000","20,000","30,000"', '控除前所得金額,"90,000","180,000","270,000"'].join('\n');
const r3 = parseProfitLoss(mf3, { fiscalStartYear: 2026 });
eq('MF個人: 月と売上', [r3.months[0].month, r3.months[0].sales], ['2026-01', 100000]);
eq('MF個人: 控除前所得金額を利益として', r3.months[2].op, 270000);

let err = '';
try { parseProfitLoss('a,b\n1,2'); } catch (e) { err = e.message; }
eq('MF: 形式違いはエラー', /月の列/.test(err), true);

// 反響CSV
const re = [
  '案件名,顧客名,業種,媒体,配布開始日,配布部数,反響数(QR),問合せ・来店数,費用(税抜)',
  'A店 秋,A店,飲食,ポスティング,2026/10/01,"10,000",35,12,"60,000"',
  'B店 夏,B店,買取,折込,2026/07/15,5000,10,,30000',
  ',,,,,,,,',
  '合計,,,,,15000,45,,90000',
].join('\r\n');
const pr = parseReactions(re);
eq('反響: 行数（空・合計は除く）', pr.items.length, 2);
const en = enrichReactions(pr.items);
eq('反響: 反響率', en[0].rate, 0.0035);
eq('反響: 1反響あたり', Math.round(en[0].cpr), 1714);
eq('反響: 新しい順', en.map((x) => x.project), ['A店 秋', 'B店 夏']);
const tot = reactionTotals(en);
eq('反響: 合計の反響率', tot.rate, 45 / 15000);
eq('反響: 業種別', tot.byIndustry.map((g) => g.industry), ['飲食', '買取']);

// Notion のプロパティ判定
const page = (props) => normalizePage({ id: 'x', url: 'u', properties: props, last_edited_time: '2026-11-01' });
const P = [
  page({ 案件名: { type: 'title', title: [{ plain_text: 'A社 折込' }] }, ステータス: { type: 'status', status: { name: '制作中' } }, 金額: { type: 'number', number: 300000 }, 顧客: { type: 'select', select: { name: 'A社' } }, 配布日: { type: 'date', date: { start: '2026-11-20' } } }),
  page({ 案件名: { type: 'title', title: [{ plain_text: 'B社' }] }, ステータス: { type: 'status', status: { name: '完了' } }, 金額: { type: 'number', number: 100000 }, 顧客: { type: 'select', select: { name: 'B社' } }, 配布日: { type: 'date', date: { start: '2026-10-01' } } }),
  page({ 案件名: { type: 'title', title: [{ plain_text: 'C社' }] }, ステータス: { type: 'status', status: { name: '失注' } }, 金額: { type: 'number', number: 500000 }, 顧客: { type: 'select', select: { name: 'C社' } }, 配布日: { type: 'date', date: null } }),
];
const projects = mapProjects(P);
eq('Notion: 案件の列判定', [projects[0].title, projects[0].status, projects[0].amount, projects[0].client, projects[0].date], ['A社 折込', '制作中', 300000, 'A社', '2026-11-20']);
const T = [
  page({ 名前: { type: 'title', title: [{ plain_text: '報告書' }] }, 期限: { type: 'date', date: { start: '2026-11-28' } }, 完了: { type: 'checkbox', checkbox: false } }),
  page({ 名前: { type: 'title', title: [{ plain_text: '発注' }] }, 期限: { type: 'date', date: { start: '2026-12-03' } }, 完了: { type: 'checkbox', checkbox: false } }),
  page({ 名前: { type: 'title', title: [{ plain_text: '済み' }] }, 期限: { type: 'date', date: { start: '2026-11-01' } }, 完了: { type: 'checkbox', checkbox: true } }),
];
const tasks = mapTasks(T);

const s = buildSummary({ finance: r1.months, projects, tasks, reactions: pr.items }, { today: new Date(2026, 10, 30) });
eq('集計: 進行中の案件（完了・失注を除く）', s.projects.activeCount, 1);
eq('集計: 見込み金額', s.projects.pipelineAmount, 300000);
eq('集計: 今月の予定', s.projects.thisMonth.amount, 300000);
eq('集計: 顧客別は失注を除く', s.projects.clients.map((c) => c.client), ['A社', 'B社']);
// 実際のNotion構成（案件とタスクが同じDB、種別・工程・分類・配布期間）
const R = [
  page({ タスク名: { type: 'title', title: [{ plain_text: 'ビート水戸' }] }, 種別: { type: 'select', select: { name: '案件' } }, 工程: { type: 'select', select: { name: '印刷手配' } }, ステータス: { type: 'status', status: { name: '進行中' } }, 分類: { type: 'select', select: { name: 'ビート' } }, '金額(税抜)': { type: 'number', number: 200000 }, 期限: { type: 'date', date: { start: '2026-12-02' } }, 配布期間: { type: 'date', date: { start: '2026-12-07', end: '2026-12-14' } }, ネクストアクション: { type: 'rich_text', rich_text: [{ plain_text: '入稿データ確認' }] }, ボール: { type: 'multi_select', multi_select: [{ name: '外注' }] } }),
  page({ タスク名: { type: 'title', title: [{ plain_text: '＆VIGO神楽坂' }] }, 種別: { type: 'select', select: { name: '案件' } }, 工程: { type: 'select', select: { name: '請求' } }, ステータス: { type: 'status', status: { name: '完了' } }, 分類: { type: 'select', select: { name: '＆VIGO' } }, '金額(税抜)': { type: 'number', number: null }, 期限: { type: 'date', date: null }, 配布期間: { type: 'date', date: null } }),
  page({ タスク名: { type: 'title', title: [{ plain_text: '請求書発行' }] }, 種別: { type: 'select', select: { name: 'タスク' } }, 工程: { type: 'select', select: { name: '請求' } }, ステータス: { type: 'status', status: { name: '未着手' } }, 分類: { type: 'select', select: { name: '経理' } }, 期限: { type: 'date', date: { start: '2026-11-29' } } }),
];
const rp = mapProjects(R);
eq('実DB: 種別＝案件だけが案件', rp.map((x) => x.title), ['ビート水戸', '＆VIGO神楽坂']);
eq('実DB: 工程を段階として表示', rp[0].status, '印刷手配');
eq('実DB: 完了の判定', [rp[0].done, rp[1].done], [false, true]);
eq('実DB: 日付は配布期間を優先', rp[0].date, '2026-12-07');
eq('実DB: 分類を顧客の代わりに', rp[0].client, 'ビート');
const rt = mapTasks(R);
eq('実DB: タスクは案件の行も含む', rt.filter((t) => !t.done).map((t) => t.title), ['ビート水戸', '請求書発行']);
eq('実DB: ネクストアクションとボール', [rt[0].next, rt[0].ball], ['入稿データ確認', '外注']);
const rs = buildSummary({ projects: rp, tasks: rt }, { today: new Date(2026, 10, 30) });
eq('実DB: 金額入力の件数', [rs.projects.activeCount, rs.projects.amountFilled], [1, 1]);
eq('実DB: 工程別チップ', rs.projects.byStatus.map((s) => s.status), ['印刷手配', '完了']);

eq('集計: 期限切れタスク', s.tasks.overdue.map((t) => t.title), ['報告書']);
eq('集計: 7日以内', s.tasks.week.map((t) => t.title), ['発注']);
eq('集計: 最新月', s.finance.latest.month, '2026-03');
eq('集計: 今期累計（1月〜）', s.finance.ytd.sales, 3100000);
eq('集計: 粗利率', +s.finance.grossMargin.toFixed(4), 0.4444);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
