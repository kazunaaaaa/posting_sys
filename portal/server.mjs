// Re:Orna ポータル（社内専用）。posting_sys とは別のアプリ・別のポートで動く。
// 追加のライブラリは使わない（Node.js 18 以上だけで動く）。既定では このMacの中（127.0.0.1）からしか開けない。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseProfitLoss } from './lib/mf.mjs';
import { parseReactions, REACTION_TEMPLATE_HEADER } from './lib/reaction.mjs';
import { queryDatabase, mapProjects, mapTasks, mapIdeas } from './lib/notion.mjs';
import { buildSummary } from './lib/summary.mjs';
import { sampleData } from './lib/sample.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));

// ---- .env を読む ----
// Notion・PIN・期首月の設定は、.env を保存し直せば再起動しなくても次の画面更新で反映する
const ENV_FILE = path.join(DIR, '.env');
const SHELL_ENV = { ...process.env };
function parseEnvFile(file) {
  const out = {};
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n|\r/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*[=＝]\s*(.*?)\s*$/);
    if (!m) continue;
    // テキストエディットが「“ ”」に変えた引用符や、見えない空白も取り除く
    out[m[1]] = m[2].replace(/^(['"“”‘’])(.*)(['"“”‘’])$/, '$2').replace(/[\u200B-\u200D\u2060\u3000]/g, '').trim();
  }
  return out;
}
let envMtime = null, fileEnv = {}, envFound = false;
let PIN = '', FISCAL_START_MONTH = 1, NOTION = {};
function refreshEnv() {
  let m = -1;
  try { m = fs.statSync(ENV_FILE).mtimeMs; } catch { /* なし */ }
  if (m === envMtime) return;
  envMtime = m; envFound = m >= 0;
  try { fileEnv = envFound ? parseEnvFile(ENV_FILE) : {}; } catch { fileEnv = {}; }
  const get = (k) => SHELL_ENV[k] || fileEnv[k] || '';
  PIN = get('PORTAL_PIN');
  FISCAL_START_MONTH = Math.min(12, Math.max(1, +get('PORTAL_FISCAL_START_MONTH') || 1));
  NOTION = {
    token: get('NOTION_TOKEN'),
    version: get('NOTION_VERSION') || '2022-06-28',
    projects: get('NOTION_DB_PROJECTS'),
    tasks: get('NOTION_DB_TASKS'),
    ideas: get('NOTION_DB_IDEAS'),
  };
  notionCache = { at: 0, data: null };
}
let notionCache = { at: 0, data: null };
refreshEnv();

const env = { ...SHELL_ENV, ...fileEnv };
const PORT = +env.PORTAL_PORT || 4100;
const HOST = env.PORTAL_HOST || '127.0.0.1';
const DATA_DIR = env.PORTAL_DATA_DIR || path.join(DIR, 'data');
const STORE = path.join(DATA_DIR, 'store.json');

// ---- 保存（取り込んだCSVの結果だけ。元ファイルは保存しない） ----
function readStore() {
  try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { return {}; }
}
function writeStore(s) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STORE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, STORE);
}

// ---- Notion（5分キャッシュ） ----
async function loadNotion(force) {
  if (!NOTION.token) return { projects: null, tasks: null, ideas: null, errors: {} };
  if (!force && notionCache.data && Date.now() - notionCache.at < 5 * 60 * 1000) return notionCache.data;
  const errors = {};
  // 案件とタスクが同じDBのときは1回だけ読む
  const raw = new Map();
  const get = (id) => { if (!raw.has(id)) raw.set(id, queryDatabase(id, { token: NOTION.token, version: NOTION.version })); return raw.get(id); };
  const one = async (key, id, map) => {
    if (!id) return null;
    try { return map(await get(id)); } catch (e) { errors[key] = e.message; return null; }
  };
  const [projects, tasks, ideas] = await Promise.all([
    one('projects', NOTION.projects, mapProjects), one('tasks', NOTION.tasks, mapTasks), one('ideas', NOTION.ideas, mapIdeas),
  ]);
  const data = { projects, tasks, ideas, errors };
  notionCache = { at: Date.now(), data };
  return data;
}

// ---- ログイン（PORTAL_PIN を設定したときだけ） ----
const sessions = new Set();
let fails = 0, lockedUntil = 0;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
const cookieToken = (req) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === 'portal_session')?.[1];
const authed = (req) => !PIN || sessions.has(cookieToken(req));

// ---- HTTP ----
const send = (res, code, body, headers = {}) => {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string';
  res.writeHead(code, { 'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(isBuf ? body : JSON.stringify(body));
};
async function readJson(req, limit = 5 * 1024 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('ファイルが大きすぎます（5MBまで）'), { code: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('送信データが読めません'), { code: 400 }); }
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

async function handle(req, res) {
  refreshEnv();
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  // 別のサイトからこのポータルを操作されないよう、POST/DELETE は同じ画面からだけ受け付ける
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'forbidden' });
  }

  if (p === '/api/login' && req.method === 'POST') {
    if (!PIN) return send(res, 200, { ok: true });
    if (Date.now() < lockedUntil) return send(res, 429, { error: '続けて間違えたため、30秒お待ちください' });
    const { pin } = await readJson(req, 10_000);
    if (crypto.timingSafeEqual(hash(pin), hash(PIN))) {
      fails = 0;
      const t = crypto.randomBytes(24).toString('hex');
      sessions.add(t);
      return send(res, 200, { ok: true }, { 'Set-Cookie': `portal_session=${t}; HttpOnly; SameSite=Strict; Path=/` });
    }
    if (++fails >= 5) { lockedUntil = Date.now() + 30_000; fails = 0; }
    return send(res, 401, { error: 'PINが違います' });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    sessions.delete(cookieToken(req));
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'portal_session=; Max-Age=0; Path=/' });
  }

  if (p === '/api/health') return send(res, 200, { ok: true });
  if (p.startsWith('/api/')) {
    if (!authed(req)) return send(res, 401, { error: 'locked', needPin: true });

    if (p === '/api/summary' && req.method === 'GET') {
      if (url.searchParams.get('sample') === '1') {
        return send(res, 200, { ...buildSummary(sampleData(), { fiscalStartMonth: FISCAL_START_MONTH }), sample: true, pinEnabled: Boolean(PIN), sources: {} });
      }
      const store = readStore();
      const notion = await loadNotion(url.searchParams.get('refresh') === '1');
      const summary = buildSummary({
        finance: store.finance?.months, reactions: store.reactions?.items,
        projects: notion.projects, tasks: notion.tasks, ideas: notion.ideas,
      }, { fiscalStartMonth: FISCAL_START_MONTH });
      return send(res, 200, {
        ...summary, sample: false, pinEnabled: Boolean(PIN),
        sources: {
          mf: store.finance ? { importedAt: store.finance.importedAt, file: store.finance.file, range: [store.finance.months[0]?.month, store.finance.months.at(-1)?.month] } : null,
          reactions: store.reactions ? { importedAt: store.reactions.importedAt, file: store.reactions.file, count: store.reactions.items.length } : null,
          notion: { envFound, envFile: ENV_FILE, configured: Boolean(NOTION.token), projects: Boolean(NOTION.projects), tasks: Boolean(NOTION.tasks), ideas: Boolean(NOTION.ideas), errors: notion.errors, fetchedAt: notionCache.at ? new Date(notionCache.at).toISOString() : null },
        },
      });
    }

    if (p === '/api/import/mf' && req.method === 'POST') {
      const { text, file, fiscalStartYear } = await readJson(req);
      try {
        const r = parseProfitLoss(text, { fiscalStartYear: +fiscalStartYear || undefined, fiscalStartMonth: FISCAL_START_MONTH });
        const store = readStore();
        // 既にある月は新しいCSVの値で上書き（別の期のCSVを足していける）
        const merged = new Map((store.finance?.months || []).map((m) => [m.month, m]));
        for (const m of r.months) merged.set(m.month, m);
        store.finance = { months: [...merged.values()].sort((a, b) => a.month.localeCompare(b.month)), importedAt: new Date().toISOString(), file: String(file || '').slice(0, 200), found: r.found };
        writeStore(store);
        return send(res, 200, { ok: true, months: r.months.length, found: r.found, range: [r.months[0]?.month, r.months.at(-1)?.month] });
      } catch (e) { return send(res, 400, { error: e.message }); }
    }

    if (p === '/api/import/reactions' && req.method === 'POST') {
      const { text, file } = await readJson(req);
      try {
        const r = parseReactions(text);
        const store = readStore();
        store.reactions = { items: r.items, importedAt: new Date().toISOString(), file: String(file || '').slice(0, 200) };
        writeStore(store);
        return send(res, 200, { ok: true, count: r.items.length });
      } catch (e) { return send(res, 400, { error: e.message }); }
    }

    const del = p.match(/^\/api\/data\/(finance|reactions)$/);
    if (del && req.method === 'DELETE') {
      const store = readStore(); delete store[del[1]]; writeStore(store);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/template/reactions.csv') {
      const csv = '﻿' + REACTION_TEMPLATE_HEADER.join(',') + '\r\n' + 'A店 秋の配布,A店,飲食,ポスティング,2026/10/01,10000,35,12,60000\r\n';
      return send(res, 200, csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('反響データ_テンプレート.csv') });
    }
    return send(res, 404, { error: 'not found' });
  }

  // 画面（public/）
  const file = path.join(DIR, 'public', p === '/' ? 'index.html' : path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(path.join(DIR, 'public')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => send(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }));
});
server.listen(PORT, HOST, () => {
  console.log(`Re:Orna ポータル: http://localhost:${PORT}  (待ち受け ${HOST})${PIN ? '  PINロック: 有効' : ''}`);
});
