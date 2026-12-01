// 画面の確認用サンプル（すべて架空の数字・名前）。実データが無い項目だけをこれで埋めることはしない。
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return ymd(x); };

export function sampleData(today = new Date()) {
  const finance = [];
  for (let i = 17; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - 1 - i, 1);
    const base = 900000 + (17 - i) * 28000;
    const sales = Math.round((base + Math.sin(i) * 160000) / 1000) * 1000;
    const cogs = Math.round(sales * (0.58 + (i % 3) * 0.02));
    const sga = 180000 + (i % 4) * 12000;
    finance.push({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, sales, cogs, gross: sales - cogs, sga, op: sales - cogs - sga, ordinary: null, net: null });
  }
  const projects = [
    ['A社 本部 年末セール 折込', 'A社（飲食FC本部）', '配布中', 680000, 0],
    ['B店 新規オープン ポスティング', 'B店（買取FC）', '制作中', 240000, 6],
    ['C社 冬季キャンペーン', 'C社（サロン）', '受注', 410000, 12],
    ['D教室 春の生徒募集', 'D教室（習い事FC）', '見積提出', 520000, 40],
    ['E店 リピート配布', 'E店（買取FC）', '見込み', 180000, 25],
    ['A社 1月 全店折込', 'A社（飲食FC本部）', '見込み', 900000, 45],
    ['F店 秋の配布', 'F店（サロン）', '完了', 210000, -20],
    ['G店 ポスティング', 'G店（飲食）', '失注', 150000, -10],
  ].map(([title, client, status, amount, dd], i) => ({ id: `p${i}`, url: null, title, client, status, done: status === '完了', lost: status === '失注', amount, cost: Math.round(amount * 0.6), date: add(today, dd), industry: '' }));
  const tasks = [
    ['A社 配布報告書の作成', -2, '高'], ['B店 チラシ初稿の確認依頼', 0, '高'], ['C社 配布会社へ発注', 1, '中'],
    ['D教室 見積の追客', 3, '中'], ['MF 11月分の仕訳確認', 5, '低'], ['E店 前回反響の振り返り資料', 6, '中'], ['新サービスの価格表を作る', null, '低'],
  ].map(([title, dd, priority], i) => ({ id: `t${i}`, url: null, title, kind: 'タスク', next: '', ball: i % 3 === 1 ? '先方' : '自分', status: '未着手', done: false, due: dd === null ? null : add(today, dd), priority, group: '' }));
  const ideas = [
    ['反響レポートの有料オプション化', '検証中', '既存客の単価アップ。月額での提供を想定'],
    ['FC本部向け 全店一括の配布パッケージ', '検証中', '本部の決裁1回で複数店を受注'],
    ['商圏分析の単体販売', 'アイデア', '配布を伴わない相談への対応'],
    ['自社チラシで新規開拓', '実行中', '買取業種に絞ってテスト'],
  ].map(([title, status, memo], i) => ({ id: `i${i}`, url: null, title, status, category: '', memo, next: '', impact: i < 2 ? '大' : '中', review: null, edited: null }));
  const reactions = [
    ['A社 秋の折込', 'A社（飲食FC本部）', '飲食', '折込', -40, 30000, 96, 31, 165000],
    ['B店 オープン告知', 'B店（買取FC）', '買取', 'ポスティング', -55, 8000, 41, 12, 52000],
    ['C社 秋キャンペーン', 'C社（サロン）', 'サロン', 'ポスティング', -70, 10000, 22, 6, 61000],
    ['D教室 夏期講習', 'D教室（習い事FC）', '習い事', '折込', -120, 20000, 58, 19, 108000],
    ['E店 夏の配布', 'E店（買取FC）', '買取', 'ポスティング', -95, 12000, 53, 15, 74000],
  ].map(([project, client, industry, media, dd, copies, qr, conv, cost]) => ({ project, client, industry, media, date: add(today, dd), copies, qr, conv, cost }));
  return { finance, projects, tasks, ideas, reactions };
}
