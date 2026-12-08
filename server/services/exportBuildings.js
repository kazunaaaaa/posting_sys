// 建物（棟）単位の配布リスト Excel
//   シート「建物配布リスト」: 中心・円の範囲ごとの集計・全棟の一覧（配布する棟に○）・地図
//   シート「参考地点」: 競合・参考地点
import ExcelJS from 'exceljs';
import { fixDrawingAnchors } from './exportArea.js';

const FONT = { name: 'ＭＳ Ｐゴシック', size: 11 };
const THIN = { style: 'thin' };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const HEAD = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
const SELF = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1E6' } };
const fmtD = (m) => (m == null ? '' : m < 1000 ? `${m}m` : `${(m / 1000).toFixed(2)}km`);

/**
 * @param {object} p
 * @param {string} [p.projectName]
 * @param {{name?:string, address?:string, lat?:number, lng?:number}} [p.center]
 * @param {number[]} [p.radii] メートル
 * @param {{header:string[], rows:any[][]}} p.table  buildingTable(..., {all:true}) の結果（1列目が「配布」）
 * @param {Array<{radius,count,copies,selected,selectedCopies}>} [p.byRadius]
 * @param {Array<{kind,name,address,distance}>} [p.refs]
 */
export async function buildBuildingWorkbook(p) {
  const table = p.table || { header: [], rows: [] };
  if (!table.rows.length) throw new Error('建物がありません');
  const iCopies = table.header.indexOf('部数');
  const selRows = table.rows.filter((r) => r[0] === '○');
  const selCopies = selRows.reduce((s, r) => s + (Number(r[iCopies]) || 0), 0);
  const parts = ['【建物配布】'];
  if (p.projectName) parts.push(p.projectName);
  parts.push(`${selRows.length}棟${selCopies}部`);
  const title = parts.join('_');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'posting-sys';
  wb.created = new Date();
  const HEAD_ROW = 6;
  const ws = wb.addWorksheet('建物配布リスト', {
    views: [{ state: 'frozen', ySplit: HEAD_ROW }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const widths = { 配布: 6, 棟名: 28, 住所: 30, 部数: 9, '中心からの距離(m)': 12, 備考: 22, 位置: 16, 緯度: 11, 経度: 11 };
  ws.columns = [{ width: 2 }, ...table.header.map((h) => ({ width: widths[h] || 12 }))];
  const L = (i) => String.fromCharCode(66 + i); // B, C, ...
  const set = (addr, value, st = {}) => {
    const c = ws.getCell(addr);
    c.value = value;
    c.font = { ...FONT, ...(st.font || {}) };
    c.alignment = { vertical: 'middle', ...(st.alignment || {}) };
    if (st.numFmt) c.numFmt = st.numFmt;
    if (st.border) c.border = BORDER;
    if (st.fill) c.fill = st.fill;
    return c;
  };
  set('B1', `建物配布リスト${p.projectName ? `　${p.projectName}` : ''}`, { font: { bold: true, size: 14 } });
  ws.getRow(1).height = 24;
  const c = p.center || {};
  set('B2', `中心：${[c.name, c.address].filter(Boolean).join('　') || (c.lat != null ? `緯度 ${(+c.lat).toFixed(5)} / 経度 ${(+c.lng).toFixed(5)}` : '未設定')}`);
  set('B3', `配布する棟：${selRows.length}棟・${selCopies.toLocaleString()}部（リスト全体 ${table.rows.length}棟）`, { font: { bold: true, color: { argb: 'FFC2410C' } } });
  if (p.byRadius?.length) {
    set('B4', p.byRadius.map((x) => `${fmtD(x.radius)}以内: ${x.count}棟・${x.copies.toLocaleString()}部（うち配布 ${x.selected}棟・${x.selectedCopies.toLocaleString()}部）`).join('　／　'));
  }
  ws.getRow(HEAD_ROW).height = 30;
  table.header.forEach((h, i) => set(`${L(i)}${HEAD_ROW}`, h, { border: true, fill: HEAD, alignment: { horizontal: 'center', wrapText: true } }));
  table.rows.forEach((r, k) => {
    const n = HEAD_ROW + 1 + k;
    r.forEach((v, i) => {
      const h = table.header[i];
      const isNum = ['部数', '中心からの距離(m)', '緯度', '経度'].includes(h) && v !== '' && v != null;
      set(`${L(i)}${n}`, isNum ? Number(v) : v, {
        border: true,
        fill: r[0] === '○' ? SELF : undefined,
        numFmt: h === '部数' || h === '中心からの距離(m)' ? '#,##0' : undefined,
        alignment: { horizontal: h === '配布' ? 'center' : isNum ? 'right' : 'left', wrapText: h === '備考' },
      });
    });
  });
  const last = HEAD_ROW + table.rows.length, tot = last + 1;
  if (iCopies >= 0) {
    set(`${L(iCopies - 1)}${tot}`, '配布する棟の合計', { alignment: { horizontal: 'right' }, font: { bold: true } });
    set(`${L(iCopies)}${tot}`, { formula: `SUMIF(B${HEAD_ROW + 1}:B${last},"○",${L(iCopies)}${HEAD_ROW + 1}:${L(iCopies)}${last})`, result: selCopies }, { numFmt: '#,##0', font: { bold: true } });
  }
  ws.autoFilter = `B${HEAD_ROW}:${L(table.header.length - 1)}${last}`;
  ws.pageSetup.printArea = `A1:${L(table.header.length - 1)}${tot}`;

  // 地図（一覧の右）
  const m = String(p.mapImage || '').match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (m) {
    const id = wb.addImage({ base64: m[2], extension: m[1] === 'jpeg' ? 'jpeg' : 'png' });
    const ratio = p.mapSize?.width ? p.mapSize.height / p.mapSize.width : 809 / 1001;
    ws.addImage(id, { tl: { col: table.header.length + 1.3, row: HEAD_ROW - 1 }, ext: { width: 900, height: Math.round(900 * ratio) } });
  }

  // 参考地点
  if (p.refs?.length) {
    const wr = wb.addWorksheet('参考地点');
    wr.columns = [{ width: 2 }, { width: 8 }, { width: 28 }, { width: 32 }, { width: 14 }];
    const KIND = { competitor: '競合', reference: '参考' };
    [['B1', '区分'], ['C1', '名称'], ['D1', '住所'], ['E1', '中心からの距離']].forEach(([a, v]) => {
      const cl = wr.getCell(a); cl.value = v; cl.font = FONT; cl.border = BORDER; cl.fill = HEAD; cl.alignment = { horizontal: 'center' };
    });
    p.refs.forEach((r, k) => {
      const n = k + 2;
      [['B', KIND[r.kind] || '参考'], ['C', r.name], ['D', r.address || ''], ['E', fmtD(r.distance)]].forEach(([col, v]) => {
        const cl = wr.getCell(`${col}${n}`); cl.value = v; cl.font = FONT; cl.border = BORDER;
      });
    });
  }

  const buffer = fixDrawingAnchors(Buffer.from(await wb.xlsx.writeBuffer()));
  return { buffer, title, selected: selRows.length, selectedCopies: selCopies };
}

/** Excel（.xlsx）の最初の表 → 2次元配列（文字列） */
export async function xlsxToRows(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
  if (!ws) return { rows: [], sheet: null };
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const out = [];
    for (let i = 1; i <= row.cellCount; i++) {
      const cell = row.getCell(i);
      let v = cell.value;
      if (v && typeof v === 'object') v = v.result ?? v.text ?? (v.richText ? v.richText.map((t) => t.text).join('') : cell.text);
      out.push(v == null ? '' : String(v));
    }
    if (out.some((x) => x.trim() !== '')) rows.push(out);
  });
  return { rows, sheet: ws.name };
}
