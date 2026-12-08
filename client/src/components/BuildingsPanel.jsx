// 🏢 建物（棟）単位の配布（タワーマンションなど）
//   物件リストの読み込み → 地図にピン（部数つき）→ 中心からの距離の円・各棟の距離 → 競合・参考地点 → 配布する棟を選ぶ → 一覧の書き出し
//   案件ごとにファイルへ保存・読み込みでき、ブラウザにも自動で保存する（物件情報のみ。個人情報は扱わない）
import { useState } from 'react';
import { api } from '../lib/api.js';
import { decodeText, parseCsv } from '../lib/customers.js';
import { rowsToBuildings, distM, parseRadii, fmtDist, summarize, buildingTable, projectToJson, projectFromJson } from '../lib/buildings.js';
import { toCsv, toTsv, downloadBlob, copyText } from '../lib/listExport.js';
import { buildMapImage } from '../lib/mapImage.js';

export const EMPTY_BLD = { open: false, name: '', centerName: '', centerAddress: '', radii: '600,1000', buildings: [], refs: [], selected: [], draggable: false };
const STORE_KEY = 'posting-sys:buildings';
export function loadBldState() {
  try { const j = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); if (j?.buildings) return { ...EMPTY_BLD, ...j }; } catch { /* なし */ }
  return EMPTY_BLD;
}
export function saveBldState(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* 保存できない環境 */ }
}

const SOURCE_BADGE = { town: '概略', manual: '手動' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function BuildingsPanel({ bld, setBld, pin, setPin, mapApiRef, circles, storeName, setStoreName }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [appendMode, setAppendMode] = useState(false);
  const [ref, setRef] = useState({ kind: 'competitor', name: '', address: '' });
  const [selKm, setSelKm] = useState('');
  const [outAll, setOutAll] = useState(false);
  const up = (patch) => setBld((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));

  const radii = parseRadii(bld.radii);
  const sum = summarize(bld.buildings, bld.selected, pin, radii);
  const sel = new Set(bld.selected);
  const sorted = [...bld.buildings].map((b) => ({ ...b, d: distM(pin, b) })).sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));

  // ---- 住所 → 位置（Googleの住所検索。使えない・見つからないときは町丁目の中心で概略位置）----
  async function locateMany(items) {
    const out = new Map();
    const geocode = mapApiRef.current?.geocode;
    const rest = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (!it.address) continue;
      if (geocode) {
        setMsg(`住所から位置を検索中… ${k + 1}/${items.length}`);
        try { const r = await geocode(it.address); out.set(it.id, { lat: r.lat, lng: r.lng, source: 'geocode' }); await wait(120); continue; } catch { /* 下で概略 */ }
      }
      rest.push(it);
    }
    if (rest.length) {
      setMsg(`町丁目の中心で概略位置を求めています…（${rest.length}件）`);
      try {
        const r = await api.matchCustomers(rest.map((it, i) => ({ i, pref: '', address: it.address })));
        for (const x of r.results) {
          const pts = (x.codes || []).map((c) => r.towns[c]).filter(Boolean);
          if (!pts.length) continue;
          out.set(rest[x.i].id, { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length, source: 'town' });
        }
      } catch { /* 位置なしのまま */ }
    }
    return out;
  }

  async function importRows(rows) {
    const r = rowsToBuildings(rows);
    if (!r.buildings.length && !r.refs.length) throw new Error('棟名か住所の列が見つかりません（1行目の見出しに「棟名」「住所」「部数」などを入れてください）');
    const todo = [...r.buildings, ...r.refs].filter((b) => b.lat == null);
    setBusy(true);
    const loc = todo.length ? await locateMany(todo) : new Map();
    const place = (b) => (loc.has(b.id) ? { ...b, ...loc.get(b.id) } : b);
    const buildings = r.buildings.map(place), refs = r.refs.map(place);
    up((s) => ({
      buildings: appendMode ? [...s.buildings, ...buildings] : buildings,
      // 参考地点: ファイルに無ければ手で追加した分を残す
      refs: appendMode || !refs.length ? [...s.refs, ...refs] : refs,
      selected: appendMode ? s.selected : [],
    }));
    const unplaced = [...buildings, ...refs].filter((b) => b.lat == null).length;
    const approx = [...buildings, ...refs].filter((b) => b.source === 'town').length;
    setMsg(`✅ ${buildings.length}棟${refs.length ? `・参考地点${refs.length}件` : ''}を読み込みました`
      + (approx ? `\n※ ${approx}件は住所の位置が見つからず、町丁目の中心に置きました（灰色の枠。「ピンを動かして位置を直す」で修正できます）` : '')
      + (unplaced ? `\n※ ${unplaced}件は位置が分かりません（一覧の「📍に置く」で中心に置いてから動かしてください）` : ''));
  }

  async function onFile(file) {
    if (!file) return;
    try {
      setMsg('読み込み中…');
      let rows;
      if (/\.xlsx$/i.test(file.name)) rows = (await api.buildingsXlsxRows(file)).rows;
      else if (/\.xls$/i.test(file.name)) throw new Error('古い形式（.xls）は読めません。Excelで「名前を付けて保存」→ .xlsx にしてください');
      else rows = parseCsv(decodeText(await file.arrayBuffer()));
      // 先頭の空の列（Excelの余白）を除く
      while (rows.length && rows.every((r) => !String(r[0] ?? '').trim())) rows = rows.map((r) => r.slice(1));
      // 見出し行（棟名・住所を含む行）より上は捨てる
      const hi = rows.findIndex((r) => r.some((c) => /棟名|物件名|建物名|マンション|名称|住所|所在地/.test(String(c))));
      await importRows(hi > 0 ? rows.slice(hi) : rows);
    } catch (e) { setMsg(`読み込めませんでした: ${e.message}`); } finally { setBusy(false); }
  }

  async function onPaste() {
    try { await importRows(parseCsv(paste)); setPaste(''); setShowPaste(false); } catch (e) { setMsg(`読み込めませんでした: ${e.message}`); } finally { setBusy(false); }
  }

  async function setCenter() {
    if (!bld.centerAddress.trim()) return;
    setBusy(true);
    try {
      const loc = await locateMany([{ id: 'c', address: bld.centerAddress.trim() }]);
      const c = loc.get('c');
      if (!c) { setMsg('中心の住所が見つかりませんでした'); return; }
      setPin({ lat: c.lat, lng: c.lng });
      mapApiRef.current?.panTo?.({ lat: c.lat, lng: c.lng }, 15);
      if (bld.centerName && !storeName) setStoreName(bld.centerName);
      setMsg(`📍 中心を設定しました${c.source === 'town' ? '（概略位置: 町丁目の中心。ピンをドラッグして直せます）' : ''}`);
    } finally { setBusy(false); }
  }

  async function addRef() {
    if (!ref.name.trim() && !ref.address.trim()) return;
    setBusy(true);
    try {
      const item = { id: `r${Date.now().toString(36)}`, kind: ref.kind, name: ref.name.trim() || ref.address.trim(), address: ref.address.trim(), lat: null, lng: null, source: null };
      const loc = ref.address.trim() ? await locateMany([item]) : new Map();
      const placed = loc.has(item.id) ? { ...item, ...loc.get(item.id) } : pin ? { ...item, lat: pin.lat, lng: pin.lng, source: 'manual' } : item;
      up((s) => ({ refs: [...s.refs, placed] }));
      setRef((r) => ({ ...r, name: '', address: '' }));
      setMsg(placed.lat == null ? '位置が分からないため、地図に出せませんでした' : `✅ ${placed.kind === 'competitor' ? '競合' : '参考地点'}「${placed.name}」を追加しました${placed.source === 'town' ? '（概略位置）' : placed.source === 'manual' ? '（📍の位置に置きました）' : ''}`);
    } finally { setBusy(false); }
  }

  const toggle = (id) => up((s) => ({ selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] }));
  const selectWithin = (m) => up((s) => ({ selected: s.buildings.filter((b) => { const d = distM(pin, b); return d != null && d <= m; }).map((b) => b.id) }));
  const placeAtPin = (id) => pin && up((s) => ({ buildings: s.buildings.map((b) => (b.id === id ? { ...b, lat: pin.lat, lng: pin.lng, source: 'manual' } : b)), draggable: true }));
  const removeBuilding = (id) => up((s) => ({ buildings: s.buildings.filter((b) => b.id !== id), selected: s.selected.filter((x) => x !== id) }));

  // ---- 書き出し ----
  const fileBase = () => {
    const d = new Date();
    return ['建物配布', bld.name, `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`]
      .filter(Boolean).join('_').replace(/[\\/:*?"<>|]/g, '_');
  };
  const table = () => buildingTable(bld.buildings, bld.selected, pin, { all: outAll });
  function exportCsv() {
    const t = table();
    if (!t.rows.length) { setMsg('配布する棟が選ばれていません'); return; }
    downloadBlob(new Blob([toCsv(t)], { type: 'text/csv;charset=utf-8' }), `${fileBase()}.csv`);
    setMsg(`✅ ${t.rows.length}棟のCSVをダウンロードしました`);
  }
  async function exportCopy() {
    const t = table();
    if (!t.rows.length) { setMsg('配布する棟が選ばれていません'); return; }
    setMsg((await copyText(toTsv(t))) ? `✅ ${t.rows.length}棟をコピーしました（Excel・スプレッドシート・メールに貼れます）` : 'コピーできませんでした');
  }
  async function mapImage() {
    const items = [
      ...bld.buildings.map((b) => ({ ...b, kind: 'building', selected: sel.has(b.id) })),
      ...bld.refs,
    ];
    return buildMapImage({ areas: [], buildings: items, circles: circles.filter((c) => c.tag === '距離'), pin, pinLabel: bld.centerName || storeName, fitPoints: pin ? [pin] : [] });
  }
  async function exportPng() {
    try {
      setMsg('地図画像を作成中…');
      const m = await mapImage();
      downloadBlob(await (await fetch(m.dataUrl)).blob(), `${fileBase()}_地図.png`);
      setMsg(`✅ 地図画像をダウンロードしました${m.baseMap ? '' : '（背景の地図なし: Maps Static API を確認）'}`);
    } catch (e) { setMsg(`地図画像を作れませんでした: ${e.message}`); }
  }
  async function exportXlsx() {
    setBusy(true);
    try {
      setMsg('地図画像を作成中…');
      let m = null;
      try { m = await mapImage(); } catch { /* 地図なしで出力 */ }
      setMsg('Excelを作成中…');
      const all = buildingTable(bld.buildings, bld.selected, pin, { all: true });
      const { blob, filename } = await api.exportBuildingsXlsx({
        projectName: bld.name,
        center: { name: bld.centerName, address: bld.centerAddress, ...(pin || {}) },
        radii, table: all, byRadius: sum.byRadius,
        refs: bld.refs.map((r) => ({ kind: r.kind, name: r.name, address: r.address, distance: distM(pin, r) })),
        mapImage: m?.dataUrl, mapSize: m ? { width: m.width, height: m.height } : undefined,
      });
      downloadBlob(blob, filename);
      setMsg(`✅ ${filename} をダウンロードしました`);
    } catch (e) { setMsg(`Excelを作れませんでした: ${e.message}`); } finally { setBusy(false); }
  }

  // ---- 案件の保存・読み込み ----
  function saveProject() {
    const json = projectToJson({ name: bld.name, center: pin, centerName: bld.centerName, centerAddress: bld.centerAddress, radii: bld.radii, buildings: bld.buildings, refs: bld.refs, selected: bld.selected });
    downloadBlob(new Blob([json], { type: 'application/json' }), `${fileBase()}.json`);
    setMsg('✅ 案件ファイルを保存しました（「案件を開く」で読み込めます）');
  }
  async function openProject(file) {
    if (!file) return;
    try {
      const p = projectFromJson(await file.text());
      setBld({ ...EMPTY_BLD, open: true, ...p, center: undefined });
      if (p.center) { setPin(p.center); mapApiRef.current?.panTo?.(p.center, 15); }
      setMsg(`✅ 案件「${p.name || file.name}」を開きました（${p.buildings.length}棟）`);
    } catch (e) { setMsg(`開けませんでした: ${e.message}`); }
  }
  function newProject() {
    if (bld.buildings.length && !window.confirm('今の建物リストを消して、新しい案件を始めますか？（必要なら先に「案件を保存」してください）')) return;
    setBld({ ...EMPTY_BLD, open: true });
    setMsg('');
  }

  if (!bld.open) {
    return (
      <section className="section">
        <h3>🏢 建物（棟）単位の配布</h3>
        <button className="btn ghost" onClick={() => up({ open: true })}>タワーマンションなど、棟ごとに検討する</button>
      </section>
    );
  }

  return (
    <section className="section bldpanel">
      <h3>🏢 建物（棟）単位の配布 <button className="linkbtn" onClick={() => up({ open: false })}>閉じる</button></h3>
      <div className="bldrow">
        <input placeholder="案件名（例: 豊洲タワマン 2026/12）" value={bld.name} onChange={(e) => up({ name: e.target.value })} />
      </div>
      <div className="bldbtns">
        <button className="chip" onClick={saveProject}>案件を保存</button>
        <label className="chip">案件を開く<input type="file" accept=".json" hidden onChange={(e) => { openProject(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <button className="chip" onClick={newProject}>新しい案件</button>
      </div>

      <h4 className="subhead">① 中心地点</h4>
      <div className="bldrow"><input placeholder="名称（例: プラウドタワー東雲キャナルコート）" value={bld.centerName} onChange={(e) => up({ centerName: e.target.value })} /></div>
      <div className="bldrow">
        <input placeholder="住所（例: 江東区東雲1-9-50）" value={bld.centerAddress} onChange={(e) => up({ centerAddress: e.target.value })} />
        <button className="chip solid" disabled={busy} onClick={setCenter}>中心に設定</button>
      </div>
      <div className="bldrow">
        距離の円
        <input className="short" value={bld.radii} onChange={(e) => up({ radii: e.target.value })} placeholder="600,1000" />
        <span className="hint">m（例: 600,1000 ／ 1km も可）</span>
      </div>
      {!pin && <div className="hint">中心を設定すると、距離の円と各棟の距離が出ます（地図の📍をドラッグしても動かせます）。</div>}

      <h4 className="subhead">② 物件リスト</h4>
      <div className="bldbtns">
        <label className="btn ghost filebtn">Excel・CSVを読み込む
          <input type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button className="chip" onClick={() => setShowPaste((v) => !v)}>貼り付け</button>
      </div>
      <label className="checkline"><input type="checkbox" checked={appendMode} onChange={(e) => setAppendMode(e.target.checked)} />今のリストに追加する（外すと置き換え）</label>
      {showPaste && (
        <>
          <textarea className="pastebox" rows={5} value={paste} onChange={(e) => setPaste(e.target.value)}
            placeholder={'Excelで「棟名・住所・部数」などの範囲をコピーして貼り付け\n棟名\t住所\t部数\nABCタワー\t江東区豊洲1-2-3\t420'} />
          <button className="btn primary" disabled={!paste.trim() || busy} onClick={onPaste}>地図に反映</button>
        </>
      )}
      <div className="hint">見出しで列を判定します: 棟名（物件名・建物名）・住所・部数（配布部数・戸数）、任意で 緯度・経度・備考・区分（「競合」「参考」の行は参考地点に）。</div>

      <h4 className="subhead">③ 競合・参考地点</h4>
      <div className="bldrow">
        <select value={ref.kind} onChange={(e) => setRef((r) => ({ ...r, kind: e.target.value }))}>
          <option value="competitor">競合</option>
          <option value="reference">参考</option>
        </select>
        <input placeholder="名称（例: イオン東雲店）" value={ref.name} onChange={(e) => setRef((r) => ({ ...r, name: e.target.value }))} />
      </div>
      <div className="bldrow">
        <input placeholder="住所（空欄なら📍の位置に置く）" value={ref.address} onChange={(e) => setRef((r) => ({ ...r, address: e.target.value }))} />
        <button className="chip" disabled={busy} onClick={addRef}>追加</button>
      </div>
      {bld.refs.length > 0 && (
        <div className="bldlist small">
          {bld.refs.map((r) => (
            <div key={r.id} className="blditem">
              <span className={`refdot ${r.kind}`}>{r.kind === 'competitor' ? '競合' : '参考'}</span>
              <span className="bldname">{r.name}</span>
              <span className="blddist">{pin ? fmtDist(distM(pin, r)) : ''}</span>
              <button className="ngx" onClick={() => up((s) => ({ refs: s.refs.filter((x) => x.id !== r.id) }))}>×</button>
            </div>
          ))}
        </div>
      )}

      {msg && <div className="hint bldmsg">{msg}</div>}

      {bld.buildings.length > 0 && (
        <>
          <h4 className="subhead">④ 配布する棟を選ぶ<span>地図のピンをクリックでも選べます</span></h4>
          <div className="bldsum">
            配布する棟 <b>{sum.selected}</b>棟・<b>{sum.selectedCopies.toLocaleString()}</b>部
            <span>（リスト {sum.total}棟・{sum.totalCopies.toLocaleString()}部）</span>
          </div>
          {sum.byRadius.length > 0 && (
            <table className="ranktable">
              <thead><tr><th>範囲</th><th>棟</th><th>部数</th><th>うち配布</th><th></th></tr></thead>
              <tbody>
                {sum.byRadius.map((x) => (
                  <tr key={x.radius}><td>{fmtDist(x.radius)}以内</td><td>{x.count}</td><td>{x.copies.toLocaleString()}</td><td>{x.selected}棟・{x.selectedCopies.toLocaleString()}</td>
                    <td><button className="linkbtn" onClick={() => selectWithin(x.radius)}>この範囲を選ぶ</button></td></tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="bldbtns">
            <button className="chip" onClick={() => up((s) => ({ selected: s.buildings.map((b) => b.id) }))}>すべて選択</button>
            <button className="chip" onClick={() => up({ selected: [] })}>すべて解除</button>
            <span className="bldrow inline">
              <input className="short" value={selKm} placeholder="800" onChange={(e) => setSelKm(e.target.value)} />m以内を
              <button className="chip" disabled={!pin || !(parseRadii(selKm)[0] > 0)} onClick={() => selectWithin(parseRadii(selKm)[0])}>選ぶ</button>
            </span>
          </div>
          <label className="checkline"><input type="checkbox" checked={!!bld.draggable} onChange={(e) => up({ draggable: e.target.checked })} />ピンを動かして位置を直す（Googleマップ表示時）</label>
          {(sum.approx > 0 || sum.unplaced > 0) && (
            <div className="hint warn">{sum.approx ? `概略位置 ${sum.approx}件（灰色の枠）` : ''}{sum.approx && sum.unplaced ? '・' : ''}{sum.unplaced ? `位置不明 ${sum.unplaced}件` : ''}。位置を確かめて直してください。</div>
          )}
          <div className="bldlist">
            {sorted.map((b) => (
              <div key={b.id} className={`blditem ${sel.has(b.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={sel.has(b.id)} onChange={() => toggle(b.id)} />
                <span className="bldname" title={`${b.address || ''}${b.note ? `／${b.note}` : ''}`}>{b.name}</span>
                <span className="bldcopies">{b.copies != null ? `${b.copies.toLocaleString()}部` : '—'}</span>
                <span className="blddist">{b.d != null ? fmtDist(b.d) : b.lat == null ? <button className="linkbtn" disabled={!pin} onClick={() => placeAtPin(b.id)}>📍に置く</button> : ''}</span>
                {SOURCE_BADGE[b.source] && <span className="bldbadge">{SOURCE_BADGE[b.source]}</span>}
                <button className="ngx" title="リストから外す" onClick={() => removeBuilding(b.id)}>×</button>
              </div>
            ))}
          </div>

          <h4 className="subhead">⑤ 書き出し</h4>
          <div className="segmented">
            <button className={!outAll ? 'on' : ''} onClick={() => setOutAll(false)}>配布する棟だけ</button>
            <button className={outAll ? 'on' : ''} onClick={() => setOutAll(true)}>全棟（配布に○）</button>
          </div>
          <div className="pastebtns">
            <button className="btn ghost" onClick={exportCsv}>CSV</button>
            <button className="btn ghost" onClick={exportCopy}>コピー</button>
            <button className="btn ghost" onClick={exportPng}>地図画像</button>
          </div>
          <button className="btn primary" disabled={busy} onClick={exportXlsx}>Excel（一覧＋地図＋参考地点）</button>
          <div className="hint">項目: 棟名・住所・部数・中心からの距離(m)・備考・位置（住所から／概略／手動）・緯度・経度。Excelは全棟を載せ、配布する棟に○と色を付けます。書き出したExcel・CSVはそのまま「Excel・CSVを読み込む」で読み戻せます。</div>
        </>
      )}
    </section>
  );
}
