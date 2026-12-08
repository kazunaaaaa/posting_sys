// 建物（棟）単位の配布: 物件リストの読み取り・距離・集計（画面とテストの両方で使う純粋な関数）

const nfkc = (s) => String(s ?? '').normalize('NFKC').trim();
const num = (s) => {
  const n = Number(nfkc(s).replace(/[,，部戸世帯件\s]/g, ''));
  return Number.isFinite(n) && nfkc(s) !== '' ? n : null;
};
const find = (header, res) => {
  for (const re of res) { const i = header.findIndex((h) => re.test(nfkc(h))); if (i >= 0) return i; }
  return -1;
};

/** 見出しから列を判定 */
export function detectBuildingColumns(header) {
  const h = header.map(nfkc);
  const cols = {
    name: find(h, [/^(棟名|物件名|建物名|マンション名|施設名|店舗名|名称|地点名)$/, /棟名|物件名|建物名|マンション|名称/, /^物件$/]),
    address: find(h, [/^(住所|所在地|所在)$/, /住所|所在地/]),
    copies: find(h, [/^(部数|配布部数|配布数|投函数)$/, /部数|配布数/, /^(戸数|総戸数|世帯数)$/, /戸数|世帯数/]),
    lat: find(h, [/^(緯度|lat|latitude)$/i]),
    lng: find(h, [/^(経度|lng|lon|long|longitude)$/i]),
    kind: find(h, [/^(区分|種別|種類|分類)$/]),
    note: find(h, [/^(備考|メモ|注記|コメント)$/, /備考|メモ/]),
  };
  cols.ok = cols.name >= 0 || cols.address >= 0;
  return cols;
}

/** 区分の値 → building / competitor / reference */
export function kindOf(v) {
  const s = nfkc(v);
  if (/競合|ライバル|competitor/i.test(s)) return 'competitor';
  if (/参考|目印|ランドマーク|店舗|reference/i.test(s)) return 'reference';
  return 'building';
}

let seq = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * 2次元配列（1行目が見出し）→ { buildings, refs, cols, skipped }
 * 見出しが無い表は「名称・住所・部数」の順とみなす
 */
export function rowsToBuildings(rows) {
  if (!rows?.length) return { buildings: [], refs: [], cols: null, skipped: 0 };
  let cols = detectBuildingColumns(rows[0]);
  let body = rows.slice(1);
  if (!cols.ok) { // 見出しなし
    cols = { name: 0, address: 1, copies: 2, lat: -1, lng: -1, kind: -1, note: -1, ok: true, noHeader: true };
    body = rows;
  }
  const get = (r, i) => (i >= 0 ? nfkc(r[i]) : '');
  const buildings = [], refs = [];
  let skipped = 0;
  for (const r of body) {
    const name = get(r, cols.name), address = get(r, cols.address);
    if (!name && !address) { skipped++; continue; }
    if (/^(合計|計|小計|総計)$/.test(name) || (!name && /合計$/.test(address)) || /の合計$/.test(name)) { skipped++; continue; }
    const lat = num(get(r, cols.lat)), lng = num(get(r, cols.lng));
    const hasLL = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
    const kind = cols.kind >= 0 ? kindOf(get(r, cols.kind)) : 'building';
    const base = { name: name || address, address, note: get(r, cols.note), lat: hasLL ? lat : null, lng: hasLL ? lng : null, source: hasLL ? 'latlng' : null };
    if (kind === 'building') buildings.push({ id: newId('b'), ...base, copies: num(get(r, cols.copies)) });
    else refs.push({ id: newId('r'), ...base, kind });
  }
  return { buildings, refs, cols, skipped };
}

/** 2点間の距離（メートル） */
export function distM(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

/** 「600, 1km, 1500m」→ [600, 1000, 1500]（メートル・小さい順） */
export function parseRadii(text) {
  const out = [];
  for (const part of nfkc(text).split(/[,、\s/]+/)) {
    const m = part.match(/^(\d+(?:\.\d+)?)(km|m)?$/i);
    if (!m) continue;
    const v = m[2]?.toLowerCase() === 'km' || (!m[2] && Number(m[1]) < 20) ? Number(m[1]) * 1000 : Number(m[1]);
    if (v > 0 && v <= 50000) out.push(Math.round(v));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

export const fmtDist = (m) => (m == null ? '—' : m < 1000 ? `${m}m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)}km`);

/** 選択した棟の集計と、半径ごとの棟数・部数 */
export function summarize(buildings, selectedIds, center, radii = []) {
  const sel = new Set(selectedIds);
  const withD = buildings.map((b) => ({ ...b, distance: distM(center, b) }));
  const chosen = withD.filter((b) => sel.has(b.id));
  const sum = (list) => list.reduce((s, b) => s + (b.copies || 0), 0);
  return {
    total: buildings.length, totalCopies: sum(buildings),
    selected: chosen.length, selectedCopies: sum(chosen),
    unplaced: buildings.filter((b) => b.lat == null).length,
    approx: buildings.filter((b) => b.source === 'town').length,
    byRadius: center ? radii.map((r) => {
      const inR = withD.filter((b) => b.distance != null && b.distance <= r);
      const inRSel = inR.filter((b) => sel.has(b.id));
      return { radius: r, count: inR.length, copies: sum(inR), selected: inRSel.length, selectedCopies: sum(inRSel) };
    }) : [],
  };
}

/** 一覧（CSV・コピー・Excel 共通）: all=true で全棟（配布する棟に○）、false で選択した棟だけ */
export function buildingTable(buildings, selectedIds, center, { all = false } = {}) {
  const sel = new Set(selectedIds);
  const SOURCE = { geocode: '住所から', latlng: '緯度経度', town: '概略（町丁目の中心）', manual: '手動', null: '未配置' };
  const list = buildings
    .filter((b) => all || sel.has(b.id))
    .map((b) => ({ b, d: distM(center, b) }))
    .sort((x, y) => (x.d ?? Infinity) - (y.d ?? Infinity));
  const header = [...(all ? ['配布'] : []), '棟名', '住所', '部数', '中心からの距離(m)', '備考', '位置', '緯度', '経度'];
  const rows = list.map(({ b, d }) => [
    ...(all ? [sel.has(b.id) ? '○' : ''] : []),
    b.name, b.address || '', b.copies ?? '', d ?? '', b.note || '', SOURCE[b.source] || SOURCE.null,
    b.lat != null ? +b.lat.toFixed(6) : '', b.lng != null ? +b.lng.toFixed(6) : '',
  ]);
  return { header, rows };
}

/** 案件ファイル（保存・読み込み用） */
export function projectToJson(p) {
  return JSON.stringify({ app: 'posting-sys', type: 'buildings', version: 1, savedAt: new Date().toISOString(), ...p }, null, 2);
}
export function projectFromJson(text) {
  const j = JSON.parse(text);
  if (j?.type !== 'buildings' || !Array.isArray(j.buildings)) throw new Error('建物配布の案件ファイルではありません');
  return {
    name: j.name || '', center: j.center || null, centerName: j.centerName || '', centerAddress: j.centerAddress || '',
    radii: j.radii || '600,1000', buildings: j.buildings, refs: j.refs || [], selected: j.selected || [],
  };
}
