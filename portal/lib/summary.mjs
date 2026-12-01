// 各データをまとめて、ポータルの画面に出す数字（KPI）を作る
import { STAGE_ORDER } from './notion.mjs';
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
  const active = projects.filter((p) => !p.done && !p.lost);
  const rank = (s) => { const i = STAGE_ORDER.indexOf(s); return i < 0 ? 50 : i; };
  const stages = [...new Set(active.map((p) => p.status))].sort((a, b) => rank(a) - rank(b));
  const group = (label, rows, kind) => ({ status: label, count: rows.length, amount: rows.reduce((t, p) => t + (p.amount || 0), 0), kind });
  const byStatus = [
    ...stages.map((s) => group(s, active.filter((p) => p.status === s), 'active')),
    ...(projects.some((p) => p.done) ? [group('完了', projects.filter((p) => p.done), 'done')] : []),
    ...(projects.some((p) => p.lost) ? [group('失注・中止', projects.filter((p) => p.lost), 'lost')] : []),
  ];
  const thisMonth = ymd(today).slice(0, 7);
  const monthRows = projects.filter((p) => (p.date || '').startsWith(thisMonth) && !p.lost);
  const clients = {};
  for (const p of projects) {
    if (p.lost) continue;
    const k = p.client || '（未設定）';
    clients[k] ??= { client: k, count: 0, amount: 0, active: 0 };
    clients[k].count++; clients[k].amount += p.amount || 0; if (!p.done) clients[k].active++;
  }
  return {
    total: projects.length,
    activeCount: active.length,
    pipelineAmount: active.reduce((t, p) => t + (p.amount || 0), 0),
    amountFilled: active.filter((p) => p.amount != null).length,
    thisMonth: { month: thisMonth, count: monthRows.length, amount: monthRows.reduce((t, p) => t + (p.amount || 0), 0), amountFilled: monthRows.filter((p) => p.amount != null).length },
    byStatus,
    active: active.sort((a, b) => rank(b.status) - rank(a.status) || String(a.date || '9999').localeCompare(String(b.date || '9999'))).slice(0, 40),
    clients: Object.values(clients).sort((a, b) => b.amount - a.amount || b.count - a.count).slice(0, 10),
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
