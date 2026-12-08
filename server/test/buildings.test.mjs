// 建物（棟）単位の配布: 物件リストの読み取り・距離・集計
import { detectBuildingColumns, rowsToBuildings, distM, parseRadii, summarize, buildingTable, projectToJson, projectFromJson, kindOf } from '../../client/src/lib/buildings.js';

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`✓ ${name}`); } else { fail++; console.log(`✗ ${name}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
}

const c = detectBuildingColumns(['No', '物件名', '所在地', '総戸数', '備考', '区分']);
eq('列の判定', [c.name, c.address, c.copies, c.note, c.kind, c.ok], [1, 2, 3, 4, 5, true]);
eq('部数の列は「配布部数」を戸数より優先', detectBuildingColumns(['棟名', '住所', '総戸数', '配布部数']).copies, 3);
eq('区分', ['競合', 'イオン（参考）', '', 'タワー'].map(kindOf), ['competitor', 'reference', 'building', 'building']);

const r = rowsToBuildings([
  ['棟名', '住所', '部数', '緯度', '経度', '区分'],
  ['テストタワーA', '江東区東雲1-1-1', '1,200部', '', '', ''],
  ['テストタワーB', '江東区豊洲2-2-2', '850', '35.6550', '139.7960', ''],
  ['イオン（仮）', '江東区東雲1-9-10', '', '', '', '参考'],
  ['合計', '', '2050', '', '', ''],
  ['', '', '', '', '', ''],
]);
eq('棟と参考地点を分ける', [r.buildings.length, r.refs.length, r.skipped], [2, 1, 2]);
eq('部数の「,」「部」を除く', r.buildings[0].copies, 1200);
eq('緯度経度があればそのまま使う', [r.buildings[1].lat, r.buildings[1].lng, r.buildings[1].source], [35.655, 139.796, 'latlng']);
eq('住所だけなら未配置', [r.buildings[0].lat, r.buildings[0].source], [null, null]);
eq('参考地点の区分', r.refs[0].kind, 'reference');
const nh = rowsToBuildings([['ABCタワー', '江東区東雲1-2-3', '300']]);
eq('見出しなし: 名称・住所・部数の順', [nh.buildings[0].name, nh.buildings[0].copies, nh.cols.noHeader], ['ABCタワー', 300, true]);

eq('距離（東京駅→約1km東）', Math.abs(distM({ lat: 35.681, lng: 139.767 }, { lat: 35.681, lng: 139.778 }) - 994) < 5, true);
eq('半径の入力', parseRadii('600, 1km、1500m 2'), [600, 1000, 1500, 2000]);

const center = { lat: 35.65, lng: 139.79 };
const bs = [
  { id: 'a', name: 'A', copies: 100, lat: 35.65, lng: 139.795, source: 'geocode' },   // 約450m
  { id: 'b', name: 'B', copies: 200, lat: 35.65, lng: 139.80, source: 'town' },       // 約900m
  { id: 'c', name: 'C', copies: 300, lat: 35.65, lng: 139.81, source: 'geocode' },    // 約1.8km
  { id: 'd', name: 'D', copies: 50, lat: null, lng: null, source: null },
];
const s = summarize(bs, ['a', 'c'], center, [600, 1000]);
eq('選択の集計', [s.selected, s.selectedCopies, s.total, s.totalCopies, s.unplaced, s.approx], [2, 400, 4, 650, 1, 1]);
eq('半径ごと（600m・1km）', s.byRadius.map((x) => [x.radius, x.count, x.copies, x.selected, x.selectedCopies]), [[600, 1, 100, 1, 100], [1000, 2, 300, 1, 100]]);
const tSel = buildingTable(bs, ['a', 'c'], center);
eq('一覧（選択した棟・距離順）', tSel.rows.map((x) => [x[0], x[2]]), [['A', 100], ['C', 300]]);
const tAll = buildingTable(bs, ['a'], center, { all: true });
eq('一覧（全棟・配布に○・未配置は最後）', tAll.rows.map((x) => [x[0], x[1], x[6]]), [['○', 'A', '住所から'], ['', 'B', '概略（町丁目の中心）'], ['', 'C', '住所から'], ['', 'D', '未配置']]);
eq('一覧の見出し', tAll.header, ['配布', '棟名', '住所', '部数', '中心からの距離(m)', '備考', '位置', '緯度', '経度']);

const pj = projectFromJson(projectToJson({ name: 'テスト案件', center, radii: '600,1000', buildings: bs, refs: [], selected: ['a'] }));
eq('案件ファイルの保存→読み込み', [pj.name, pj.buildings.length, pj.selected, pj.radii], ['テスト案件', 4, ['a'], '600,1000']);
let err = null; try { projectFromJson('{"type":"other"}'); } catch (e) { err = e.message; }
eq('別のファイルは読み込まない', !!err, true);

// Excel: 書き出し・読み込み
const { buildBuildingWorkbook, xlsxToRows } = await import('../services/exportBuildings.js');
const { default: ExcelJS } = await import('exceljs');
const out = await buildBuildingWorkbook({
  projectName: 'テスト案件', center: { name: 'テスト中心', address: '江東区東雲1-1-1', ...center },
  table: tAll, byRadius: s.byRadius, refs: [{ kind: 'reference', name: 'イオン（仮）', address: '江東区東雲1-9-10', distance: 320 }],
});
eq('ファイル名', out.title, '【建物配布】_テスト案件_1棟100部');
const wbx = new ExcelJS.Workbook(); await wbx.xlsx.load(out.buffer);
const wsx = wbx.getWorksheet('建物配布リスト');
eq('シート', wbx.worksheets.map((w) => w.name), ['建物配布リスト', '参考地点']);
eq('見出し・1行目', [wsx.getCell('B6').value, wsx.getCell('C6').value, wsx.getCell('B7').value, wsx.getCell('C7').value, wsx.getCell('E7').value, wsx.getCell('F7').value], ['配布', '棟名', '○', 'A', 100, 452]);
eq('配布する棟の部数合計（SUMIF）', [wsx.getCell('E11').formula, wsx.getCell('E11').result], ['SUMIF(B7:B10,"○",E7:E10)', 100]);
eq('円の範囲ごとの集計', /600m以内: 1棟・100部（うち配布 1棟・100部）/.test(wsx.getCell('B4').value), true);
eq('参考地点', [wbx.getWorksheet('参考地点').getCell('B2').value, wbx.getWorksheet('参考地点').getCell('E2').value], ['参考', '320m']);
const back = await xlsxToRows(out.buffer);
const hi = back.rows.findIndex((r) => r.includes('棟名'));
eq('Excelから表を読み込む（最初のシート）', [back.sheet, back.rows[hi + 1][back.rows[hi].indexOf('棟名')]], ['建物配布リスト', 'A']);
const again = rowsToBuildings(back.rows.slice(hi));
eq('書き出したExcelをそのまま読み込み直せる', [again.buildings.length, again.buildings[0].name, again.buildings[0].lat], [4, 'A', 35.65]);

console.log(`\n${fail === 0 ? '✅ ALL PASS' : '❌ FAIL'}  (${pass} passed, ${fail} failed)`);
process.exit(fail === 0 ? 0 : 1);
