// Re:Orna ポータルの画面
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = (n) => (n == null ? '—' : '¥' + Math.round(n).toLocaleString('ja-JP'));
const man = (n) => (n == null ? '—' : (n / 10000).toLocaleString('ja-JP', { maximumFractionDigits: n >= 1e7 ? 0 : 1 }));
const pct = (n, d = 1) => (n == null || !Number.isFinite(n) ? '—' : (n * 100).toFixed(d) + '%');
const num = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
const ym = (s) => (s ? `${s.slice(0, 4)}年${+s.slice(5, 7)}月` : '');
const md = (s) => (s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : '');
const change = (cur, base) => {
  if (cur == null || !base) return '';
  const r = cur / base - 1;
  return `<span class="${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '▲' : '▼'}${Math.abs(r * 100).toFixed(1)}%</span>`;
};
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } },
};

let sample = false;
let data = null;
let showTable = false;

async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...opts });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401 && j.needPin) { showLock(); throw new Error('locked'); }
  if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

// ---------- 金額を隠す ----------
function setMask(on) {
  document.body.classList.toggle('masked', on);
  $('#btnMask').classList.toggle('on', on);
  $('#btnMask').firstChild.textContent = on ? '金額を表示 ' : '金額を隠す ';
  if (on) $('#tip').hidden = true;
  store.set('portal.masked', on);
}
$('#btnMask').onclick = () => setMask(!document.body.classList.contains('masked'));
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === 'h' || e.key === 'H') setMask(!document.body.classList.contains('masked'));
  if (e.key === 'Escape') setMask(true);
});
setMask(store.get('portal.masked', false));

// ---------- ロック ----------
function showLock() { $('#lock').hidden = false; $('#pin').focus(); }
$('#lockForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: $('#pin').value }) });
    $('#pin').value = ''; $('#lock').hidden = true; $('#lockMsg').textContent = '';
    load();
  } catch (err) { if (err.message !== 'locked') $('#lockMsg').textContent = err.message; }
};
$('#btnLock').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); data = null; $('#main').innerHTML = ''; showLock(); };

$('#btnSample').onclick = () => { sample = !sample; $('#btnSample').classList.toggle('on', sample); load(); };
$('#btnRefresh').onclick = () => load(true);

async function load(refresh = false) {
  try {
    data = await api(`/api/summary?${sample ? 'sample=1' : ''}${refresh ? '&refresh=1' : ''}`);
    $('#btnLock').hidden = !data.pinEnabled;
    render();
  } catch (e) {
    if (e.message !== 'locked') $('#main').innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

// ---------- 描画 ----------
function render() {
  const d = data;
  $('#today').textContent = new Date(d.today).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
  $('#banner').hidden = !d.sample;
  $('#banner').textContent = 'サンプル表示中：すべて架空の数字です。「サンプル表示」をもう一度押すと実データに戻ります。';
  $('#main').innerHTML = [kpis(d), financeCard(d.finance), `<div class="grid2">${projectsCard(d.projects)}${tasksCard(d.tasks)}</div>`,
    `<div class="grid2">${reactionsCard(d.reactions)}${clientsCard(d.projects)}</div>`, ideasCard(d.ideas), importsCard(d)].join('');
  bindChart();
  bindImports();
}

function kpi(label, value, sub = '', cls = '') {
  return `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
}

function kpis(d) {
  const f = d.finance, p = d.projects, t = d.tasks, r = d.reactions;
  const tiles = [];
  if (f) {
    tiles.push(kpi(`${ym(f.latest.month)}の売上`, `<span class="money">${man(f.latest.sales)}<small>万円</small></span>`,
      `前月比 ${change(f.latest.sales, f.prev?.sales) || '—'}　前年同月比 ${change(f.latest.sales, f.yoy?.sales) || '—'}`));
    tiles.push(kpi(`今期累計の売上（${+f.ytd.from.slice(5)}月〜）`, `<span class="money">${man(f.ytd.sales)}<small>万円</small></span>`,
      `前年同期比 ${f.lastYtd ? change(f.ytd.sales, f.lastYtd.sales) : '—'}　${f.ytd.months}か月分`));
    tiles.push(kpi('粗利率', pct(f.grossMargin), `今期累計 ${pct(f.ytdGrossMargin)}　粗利 <span class="money">${man(f.latest.gross)}万円</span>`));
  } else tiles.push(kpi('売上（MF）', '—', '下の「データの取り込み」から損益推移表CSVを入れてください'));
  if (p) {
    const filled = (n, of) => (n < of ? `（金額入力 ${n}/${of}件）` : '');
    tiles.push(kpi('進行中の案件', `${p.activeCount}<small>件</small>`, p.amountFilled ? `見込み金額 <span class="money">${man(p.pipelineAmount)}万円</span>${filled(p.amountFilled, p.activeCount)}` : 'Notionの「金額(税抜)」が未入力です'));
    tiles.push(kpi(`今月配布の案件（${+p.thisMonth.month.slice(5)}月）`, p.thisMonth.amountFilled ? `<span class="money">${man(p.thisMonth.amount)}<small>万円</small></span>` : `${p.thisMonth.count}<small>件</small>`, `${p.thisMonth.count}件${filled(p.thisMonth.amountFilled, p.thisMonth.count)}`));
  } else tiles.push(kpi('案件（Notion）', '—', 'Notionが未接続です'));
  if (t) {
    const over = t.overdue.length;
    tiles.push(kpi('期限切れのタスク', `${over}<small>件</small>`, `今日 ${t.today.length}件　7日以内 ${t.week.length}件`, over ? 'alert' : ''));
  }
  if (r) tiles.push(kpi('平均の反響率（QR）', pct(r.totals.rate, 2), `${num(r.totals.copies)}部 → ${num(r.totals.qr)}件　1反響 <span class="money">${yen(r.totals.cpr)}</span>`));
  return `<section class="kpis">${tiles.join('')}</section>`;
}

// 月次の売上・粗利（棒グラフ。同じ単位なので軸は1本）
function financeCard(f) {
  if (!f) return `<section class="card"><h2>月次の売上・粗利</h2><p class="empty">MoneyForward の「損益推移表」をCSVで出力し、下の「データの取り込み」から入れると表示されます。</p></section>`;
  const ms = f.months.slice(-18);
  const rows = ms.map((m) => `<tr><td>${ym(m.month)}</td><td class="num money">${yen(m.sales)}</td><td class="num money">${yen(m.gross)}</td><td class="num">${pct(m.sales ? m.gross / m.sales : null)}</td><td class="num money">${yen(m.op)}</td></tr>`).join('');
  return `<section class="card"><h2>月次の売上・粗利 <span class="meta">MoneyForward 損益推移表より</span></h2>
    <div class="legend"><span><i style="background:var(--series-1)"></i>売上</span><span><i style="background:var(--series-2)"></i>粗利</span>
      <button class="toggle" id="tblToggle">${showTable ? 'グラフで見る' : '表で見る'}</button></div>
    ${showTable ? `<div class="scroll"><table><thead><tr><th>月</th><th class="num">売上</th><th class="num">粗利</th><th class="num">粗利率</th><th class="num">営業利益</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="chart" id="chart">${barChart(ms)}</div>`}</section>`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v);
}

function barChart(ms) {
  const W = 960, H = 280, L = 56, R = 8, T = 10, B = 28;
  const max = niceMax(Math.max(...ms.map((m) => Math.max(m.sales || 0, m.gross || 0))));
  const min = Math.min(0, ...ms.map((m) => m.gross || 0));
  const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min));
  const gw = (W - L - R) / ms.length;
  const bw = Math.min(22, (gw - 10) / 2);
  const ticks = [0, .25, .5, .75, 1].map((k) => min + (max - min) * k);
  const bar = (x, v, color) => {
    const y0 = y(0), y1 = y(v), h = Math.abs(y0 - y1);
    if (h < 0.5) return '';
    const top = Math.min(y0, y1), r = Math.min(4, h, bw / 2);
    // 先端だけ角丸（基線側は直角）
    return v >= 0
      ? `<path d="M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y0} Z" fill="${color}"/>`
      : `<path d="M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 - r} V${y0} Z" fill="${color}"/>`;
  };
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="月次の売上と粗利の棒グラフ">`;
  s += `<g class="grid">${ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/>`).join('')}</g>`;
  s += `<g class="axis">${ticks.map((t) => `<text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${man(t)}万</text>`).join('')}</g>`;
  ms.forEach((m, i) => {
    const x0 = L + gw * i + (gw - bw * 2 - 2) / 2;
    s += bar(x0, m.sales || 0, 'var(--series-1)') + bar(x0 + bw + 2, m.gross || 0, 'var(--series-2)');
    const showLabel = ms.length <= 12 || i % 2 === ms.length % 2 || m.month.endsWith('-01');
    if (showLabel) s += `<g class="axis"><text x="${L + gw * i + gw / 2}" y="${H - 8}" text-anchor="middle">${m.month.endsWith('-01') || i === 0 ? m.month.slice(2, 4) + '/' : ''}${+m.month.slice(5)}月</text></g>`;
    s += `<rect class="hit" data-i="${i}" x="${L + gw * i}" y="${T}" width="${gw}" height="${H - T - B}"/>`;
  });
  s += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--text-2)" stroke-width="1"/>`;
  return s + '</svg>';
}

function bindChart() {
  $('#tblToggle')?.addEventListener('click', () => { showTable = !showTable; render(); });
  const tip = $('#tip');
  const ms = data.finance?.months.slice(-18) || [];
  document.querySelectorAll('#chart .hit').forEach((el) => {
    el.addEventListener('mousemove', (e) => {
      if (document.body.classList.contains('masked')) return;
      const m = ms[+el.dataset.i];
      tip.innerHTML = `<b>${ym(m.month)}</b><div><i style="background:var(--series-1)"></i>売上 ${yen(m.sales)}</div><div><i style="background:var(--series-2)"></i>粗利 ${yen(m.gross)}（${pct(m.sales ? m.gross / m.sales : null)}）</div>${m.op != null ? `<div>営業利益 ${yen(m.op)}</div>` : ''}`;
      tip.hidden = false;
      const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    });
    el.addEventListener('mouseleave', () => { tip.hidden = true; });
  });
}

const link = (x, text) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

function projectsCard(p) {
  if (!p) return `<section class="card"><h2>案件</h2>${notionEmpty('案件', 'NOTION_DB_PROJECTS')}</section>`;
  const chips = p.byStatus.map((s) => `<span class="chipx ${s.kind}">${esc(s.status)}<b>${s.count}</b> <span class="money">${man(s.amount)}万</span></span>`).join('');
  const rows = p.active.map((x) => `<tr><td>${md(x.date) || '—'}</td><td class="conf">${link(x, x.title)}</td><td class="conf">${esc(x.client)}</td><td><span class="tag">${esc(x.status)}</span></td><td class="num money">${x.amount == null ? '<span class="tag">未入力</span>' : yen(x.amount)}</td></tr>`).join('');
  return `<section class="card"><h2>案件 <span class="meta">進行中 ${p.activeCount}件 ／ 全${p.total}件</span></h2>
    <div class="chips">${chips}</div>
    <h3>進行中（工程が先のもの順）</h3>
    <div class="scroll"><table><thead><tr><th>日付</th><th>案件</th><th>分類</th><th>工程</th><th class="num">金額</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="empty">進行中の案件はありません</td></tr>'}</tbody></table></div></section>`;
}

function tasksCard(t) {
  if (!t) return `<section class="card"><h2>タスク</h2>${notionEmpty('タスク', 'NOTION_DB_TASKS')}</section>`;
  const li = (x, over) => `<li class="${over ? 'over' : ''}"><span class="due">${x.due ? md(x.due) : '期限なし'}</span><span style="flex:1"><span class="conf">${link(x, x.title)}</span>${x.next ? `<br><small class="nexta conf">→ ${esc(x.next)}</small>` : ''}</span>${x.ball ? x.ball.split(', ').map((b) => `<span class="tag ball-${esc(b)}">${esc(b)}</span>`).join('') : ''}${x.priority ? `<span class="tag">${esc(x.priority)}</span>` : ''}</li>`;
  const block = (title, arr, over) => (arr.length ? `<h3>${title}（${arr.length}）</h3><ul class="tasks">${arr.map((x) => li(x, over)).join('')}</ul>` : '');
  const body = block('⚠ 期限切れ', t.overdue, true) + block('今日', t.today) + block('7日以内', t.week) + block('期限なし', t.noDue);
  return `<section class="card"><h2>タスク <span class="meta">未完了 ${t.openCount}件</span></h2>${body || '<p class="empty">未完了のタスクはありません</p>'}</section>`;
}

function reactionsCard(r) {
  if (!r) return `<section class="card"><h2>反響</h2><p class="empty">配布報告書の数字を「反響データCSV」にまとめて取り込むと、案件ごとの反響率と1反響あたりの費用が出ます。テンプレートは下の「データの取り込み」にあります。</p></section>`;
  const rows = r.items.slice(0, 15).map((x) => `<tr><td>${md(x.date) || '—'}</td><td class="conf">${esc(x.project || x.client)}</td><td>${esc(x.industry)}</td><td class="num">${num(x.copies)}</td><td class="num">${num(x.qr)}</td><td class="num">${pct(x.rate, 2)}</td><td class="num money">${yen(x.cpr)}</td></tr>`).join('');
  const ind = r.totals.byIndustry.map((g) => `<span class="chipx">${esc(g.industry)} <b>${pct(g.rate, 2)}</b>（${g.n}件）</span>`).join('');
  return `<section class="card"><h2>反響 <span class="meta">${r.totals.count}案件の合計 ${num(r.totals.copies)}部 → QR ${num(r.totals.qr)}件</span></h2>
    <h3>業種別の反響率（部数で加重）</h3><div class="chips">${ind}</div>
    <h3>案件別（新しい順）</h3>
    <div class="scroll"><table><thead><tr><th>配布日</th><th>案件</th><th>業種</th><th class="num">部数</th><th class="num">QR</th><th class="num">反響率</th><th class="num">1反響</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function clientsCard(p) {
  if (!p) return `<section class="card"><h2>分類・顧客別</h2><p class="empty">Notionの案件データベースをつなぐと表示されます。</p></section>`;
  const max = Math.max(...p.clients.map((c) => c.amount), 1);
  const rows = p.clients.map((c) => `<tr><td class="conf">${esc(c.client)}</td><td class="num">${c.count}件<br><small>進行中 ${c.active}</small></td><td class="num money">${yen(c.amount)}</td><td style="width:35%"><div style="height:8px;border-radius:0 4px 4px 0;background:var(--series-1);width:${(c.amount / max) * 100}%"></div></td></tr>`).join('');
  return `<section class="card"><h2>分類・顧客別 <span class="meta">失注・中止を除く</span></h2><div class="scroll"><table><tbody>${rows}</tbody></table></div></section>`;
}

function ideasCard(i) {
  if (!i) return `<section class="card"><h2>事業構想</h2>${notionEmpty('事業構想', 'NOTION_DB_IDEAS')}</section>`;
  const cols = i.groups.map((g) => `<div class="ideacol"><h4>${esc(g.status)}（${g.items.length}）</h4>${g.items.map((x) => `<div class="idea"><b>${link(x, x.title)}</b>${x.impact ? ` <span class="tag">インパクト ${esc(x.impact)}</span>` : ''}${x.memo ? `<p>${esc(x.memo)}</p>` : ''}${x.next ? `<p>次の一手：${esc(x.next)}</p>` : ''}</div>`).join('')}</div>`).join('');
  return `<section class="card"><h2>事業構想 <span class="meta">${i.total}件</span></h2><div class="ideas">${cols}</div></section>`;
}

function notionEmpty(name, envName) {
  const n = data.sources?.notion;
  const key = { NOTION_DB_PROJECTS: 'projects', NOTION_DB_TASKS: 'tasks', NOTION_DB_IDEAS: 'ideas' }[envName];
  if (n?.errors?.[key]) return `<p class="err">Notionの読み込みに失敗しました：${esc(n.errors[key])}</p>`;
  if (!n?.envFound) return `<p class="err">設定ファイル（.env）が見つかりません：${esc(n?.envFile || '')}<br>ターミナルで <code>bash ~/Desktop/Re:Orna\\ ポータル.command --env</code> を実行すると作成して開きます。</p>`;
  if (!n.configured) return `<p class="empty">Notionが未接続です。設定ファイル（${esc(n.envFile)}）の <code>NOTION_TOKEN=</code> が空です。トークンを貼って保存すると、この画面の「更新」で反映されます。</p>`;
  if (!n[key]) return `<p class="empty"><code>${envName}</code> に${name}のデータベースIDを設定すると表示されます。</p>`;
  return `<p class="empty">${name}のデータがありません。</p>`;
}

function importsCard(d) {
  const s = d.sources || {};
  const when = (iso) => (iso ? new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const n = s.notion || {};
  return `<section class="card"><h2>データの取り込み・接続 <span class="meta">データはこのMacの中にだけ保存されます</span></h2>
  <div class="imports">
    <div class="imp"><h4>① 売上・利益（MoneyForward）</h4>
      <p>MFの「レポート → 推移表 → 損益」をCSVで出力して選んでください。同じ月はあとから入れた値で上書きします。</p>
      <p class="ok">${s.mf ? `取り込み済み：${ym(s.mf.range[0])}〜${ym(s.mf.range[1])}（${when(s.mf.importedAt)}）` : ''}</p>
      <div class="row"><label class="file">CSVを選ぶ<input type="file" id="fMf" accept=".csv,.txt,text/csv" /></label>
        <span>見出しに年が無いときの期首の年 <input type="number" id="fyYear" value="${new Date().getFullYear()}" /></span>
        ${s.mf ? '<button data-del="finance">削除</button>' : ''}</div>
      <p class="err" id="mfMsg"></p></div>
    <div class="imp"><h4>② 反響（配布報告書のまとめ）</h4>
      <p>案件ごとに「配布部数・QR反響数・費用」を1行にしたCSVです。スプレッドシートで作り、CSVでダウンロードして選んでください。入れ直すと全部置き換わります。</p>
      <p class="ok">${s.reactions ? `取り込み済み：${s.reactions.count}件（${when(s.reactions.importedAt)}）` : ''}</p>
      <div class="row"><label class="file">CSVを選ぶ<input type="file" id="fRe" accept=".csv,.txt,text/csv" /></label>
        <a href="/api/template/reactions.csv"><button type="button">テンプレートCSV</button></a>
        ${s.reactions ? '<button data-del="reactions">削除</button>' : ''}</div>
      <p class="err" id="reMsg"></p></div>
    <div class="imp"><h4>③ 案件・タスク・事業構想（Notion）</h4>
      <p>${n.configured ? '接続済み' : '未接続'}　案件 ${n.projects ? '✓' : '—'}　タスク ${n.tasks ? '✓' : '—'}　構想 ${n.ideas ? '✓' : '—'}</p>
      <p>${n.fetchedAt ? `最終読み込み ${when(n.fetchedAt)}（5分ごとに自動で読み直し。すぐ反映するには「更新」）` : `設定ファイル：${esc(n.envFile || '')}${n.envFound === false ? '（見つかりません）' : ''}`}</p>
      ${Object.entries(n.errors || {}).map(([k, v]) => `<p class="err">${esc(k)}: ${esc(v)}</p>`).join('')}</div>
  </div></section>`;
}

function decode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('shift_jis').decode(buf); }
}

function bindImports() {
  const up = (input, url, msg, extra = () => ({})) => {
    const el = $(input); if (!el) return;
    el.onchange = async () => {
      const f = el.files[0]; if (!f) return;
      $(msg).textContent = '読み込み中…';
      try {
        const text = decode(await f.arrayBuffer());
        await api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, file: f.name, ...extra() }) });
        sample = false; $('#btnSample').classList.remove('on');
        await load();
      } catch (e) { $(msg).textContent = e.message; }
    };
  };
  up('#fMf', '/api/import/mf', '#mfMsg', () => ({ fiscalStartYear: $('#fyYear').value }));
  up('#fRe', '/api/import/reactions', '#reMsg');
  document.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('取り込んだデータを削除しますか？（元のCSVやMFのデータは消えません）')) return;
      await api('/api/data/' + b.dataset.del, { method: 'DELETE' });
      load();
    };
  });
}

load();
