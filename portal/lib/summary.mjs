// 各データをまとめて、ポータルの画面に出す数字（KPI）を作る
import { DONE_RE, LOST_RE } from './notion.mjs';
import { enrichReactions, reactionTotals } from './reaction.mjs';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function financeSummary(months = [], { fiscalStartMonth = 1 } = {}) {
  const ms = [...months].sort((a, b) => a.month.localeCompare(b.month));
  if (!ms.length) return null;
  const latest = ms[ms.length - 1];
  const prev = ms[ms.length - 2] || null;
  const [ly, lm] = latest.month.split('-').map(Number);
  const yoy = ms.find((m) => m.month === `${ly - 1}-${String(lm).padStart(2, '0')}`) || null;
  // 今期（期首月から最新月まで）
  const fy = lm >= fiscalStartMonth ? ly : ly - 1;
  const fyStart = `${fy}-${String(fiscalStartMonth).padStart(2, '0')}`;
  const ytdRows = ms.filter((m) => m.month >= fyStart && m.month <= latest.month);
  const lastFyStart = `${fy - 1}-${String(fiscalStartMonth).padStart(2, '0')}`;
  const lastYtdEnd = `${ly - 1}-${String(lm).padStart(2, '0')}`;
  const lastYtdRows = ms.filter((m) => m.month >= lastFyStart && m.month <= lastYtdEnd);
  const sum = (rows, f) => rows.reduce((s, m) => s + (m[f] || 0), 0);
  const ytd = { from: fyStart, to: latest.month, sales: sum(ytdRows, 'sales'), gross: sum(ytdRows, 'gross'), op: sum(ytdRows, 'op'), months: ytdRows.length };
  const lastYtd = lastYtdRows.length === ytdRows.length && lastYtdRows.length ? { sales: sum(lastYtdRows, 'sales'), gross: sum(lastYtdRows, 'gross') } : null;
  return {
    months: ms.slice(-24),
    latest, prev, yoy, ytd, lastYtd,
    grossMargin: latest.sales ? latest.gross / latest.sales : null,
    ytdGrossMargin: ytd.sales ? ytd.gross / ytd.sales : null,
    avgSales3: ms.slice(-3).reduce((s, m) => s + (m.sales || 0), 0) / Math.min(3, ms.length),
  };
}

export function projectSummary(projects = [], today = new Date()) {
  if (!projects.length) return null;
  const isActive = (p) => !DONE_RE.test(p.status) && !LOST_RE.test(p.status);
  const active = projects.filter(isActive);
  const order = [];
  for (const p of projects) if (!order.includes(p.status)) order.push(p.status);
  const byStatus = order.map((s) => {
    const rows = projects.filter((p) => p.status === s);
    return { status: s, count: rows.length, amount: rows.reduce((t, p) => t + (p.amount || 0), 0), kind: DONE_RE.test(s) ? 'done' : LOST_RE.test(s) ? 'lost' : 'active' };
  });
  const thisMonth = ymd(today).slice(0, 7);
  const monthRows = projects.filter((p) => (p.date || '').startsWith(thisMonth) && !LOST_RE.test(p.status));
  const clients = {};
  for (const p of projects) {
    if (LOST_RE.test(p.status)) continue;
    const k = p.client || '（顧客未設定）';
    clients[k] ??= { client: k, count: 0, amount: 0 };
    clients[k].count++; clients[k].amount += p.amount || 0;
  }
  return {
    total: projects.length,
    activeCount: active.length,
    pipelineAmount: active.reduce((t, p) => t + (p.amount || 0), 0),
    thisMonth: { month: thisMonth, count: monthRows.length, amount: monthRows.reduce((t, p) => t + (p.amount || 0), 0) },
    byStatus,
    active: active.sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999'))).slice(0, 30),
    clients: Object.values(clients).sort((a, b) => b.amount - a.amount).slice(0, 10),
  };
}

export function taskSummary(tasks = [], today = new Date()) {
  if (!tasks.length) return null;
  const t0 = ymd(today), t7 = ymd(addDays(today, 7));
  const open = tasks.filter((t) => !t.done);
  const d = (t) => (t.due || '').slice(0, 10);
  const byDue = (a, b) => String(d(a) || '9999').localeCompare(String(d(b) || '9999'));
  return {
    openCount: open.length,
    overdue: open.filter((t) => d(t) && d(t) < t0).sort(byDue),
    today: open.filter((t) => d(t) === t0),
    week: open.filter((t) => d(t) > t0 && d(t) <= t7).sort(byDue),
    noDue: open.filter((t) => !d(t)).slice(0, 20),
  };
}

export function ideaSummary(ideas = []) {
  if (!ideas.length) return null;
  const order = [];
  for (const i of ideas) if (!order.includes(i.status)) order.push(i.status);
  return { total: ideas.length, groups: order.map((s) => ({ status: s, items: ideas.filter((i) => i.status === s) })) };
}

export function buildSummary({ finance, projects, tasks, ideas, reactions }, opt = {}) {
  const today = opt.today || new Date();
  const r = reactions?.length ? enrichReactions(reactions) : null;
  return {
    generatedAt: new Date().toISOString(),
    today: ymd(today),
    finance: financeSummary(finance || [], opt),
    projects: projectSummary(projects || [], today),
    tasks: taskSummary(tasks || [], today),
    ideas: ideaSummary(ideas || []),
    reactions: r ? { items: r.slice(0, 50), totals: reactionTotals(r) } : null,
  };
}
