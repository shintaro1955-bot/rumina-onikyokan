/* ============================================================
   UNIVA FIT 行動量チェック（毎朝、前日の訪問・アポを基準と全体平均に照らす）

   依頼（2026-12-20 オーナー）：
   「UnivaFitのメンバーのケツを叩きたい」。前日の行動量が基準に届いているか、
   全体平均からどれだけずれているかを、オーナーのSlackから各営業マンを
   メンションして毎朝知らせる。文面は「全員メンション＋今日の目標」型（パターンB）。

   ※既存の営業教育部_RULE（グループで低い数字を名指ししない）とは逆の運用。
     オーナーがパターンBを選んだ（2026-12-20）。この経路だけの例外。

   決めごと：
   ・基準は**データから出す**（オーナー指示）。前月のアポインター全体で
     1日あたりアポが多い上位20%の、1日あたり訪問・アポの平均。
     前月に5日以上動いた人だけで見る（当たり日で基準が動かないように）。
     出せない時だけ UNIVAFIT_STD_VISITS / UNIVAFIT_STD_APO（既定 35 / 1.5）。
   ・訪問は「自己申告(visitsSelf)」と「訪問打刻(visitStamp)」の大きいほう。
     どちらか片方しか入っていない日が実在するため。
   ・アポは1日だと0か1になってぶれるので、基準とは**直近7日の稼働日平均**で比べる。
   ・全体平均は「前日に動いたアポインター（クローザー除外）」の平均。
   ・記録が無い人は「少ない」ではなく「入力のお願い」に分ける。
   ・クローザー属性の人は物差しが違うので外す。

   送り先（UNIVAFIT_CHECK）：
     off     … 送らない
     owner   … 既定。オーナー本人にだけミオからDM（試作。メンションは飾り）
     channel … オーナー名義でチャンネルに投稿し、本物のメンションを付ける
               （ミオに「オーナー名義で投稿する口」と、user tokenの chat:write が要る）
   ============================================================ */
import * as cyzen from './cyzen.mjs';
import * as slackpush from './slackpush.mjs';
import { jstDate, jstHour } from './sendlog.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './store.mjs';

const MODE = String(process.env.UNIVAFIT_CHECK || 'owner').toLowerCase();
const AT = process.env.UNIVAFIT_AT || '08:30';                        // JST この時刻を過ぎたら1日1回
const HOUR = Number(AT.slice(0, 2));
const OWNER = process.env.UNIVAFIT_OWNER_NAME || '八賀晋太朗';
const CHANNEL = process.env.UNIVAFIT_CHANNEL || 'C0BAQQHJQ85';        // #02_sh_univa-fit_全体
const CORP = new RegExp(process.env.UNIVAFIT_CORP || 'UNIVA', 'i');
const FALLBACK = {
  visits: Number(process.env.UNIVAFIT_STD_VISITS || 35),
  apo: Number(process.env.UNIVAFIT_STD_APO || 1.5),
};
/* Slackの人（氏名 → ユーザーID）。Slack Connectの外部メンバーなので名寄せに頼らず明示する。
   UNIVAFIT_SLACK_IDS="安冨龍治:U0BAZ91KZQC,後藤晃祐:U0BAZRYMCVB" で上書きできる。 */
const DEFAULT_IDS = { '安冨龍治': 'U0BAZ91KZQC', '後藤晃祐': 'U0BAZRYMCVB', '辻坂修太朗': 'U0BCC71CKPD' };
function slackIds() {
  const raw = process.env.UNIVAFIT_SLACK_IDS;
  if (!raw) return DEFAULT_IDS;
  const m = {};
  for (const pair of raw.split(',')) { const [n, id] = pair.split(':').map(s => (s || '').trim()); if (n && id) m[n] = id; }
  return m;
}
const STATE_FILE = join(DATA_DIR, 'univafit.json');

/** 前日に基準へ届かなかった人（記録なしも含む）。 */
export function asksOf(res) {
  return res.people.filter(p => !p.met).map(p => ({ id: p.slackId, name: p.name }));
}

const norm = (s) => String(s || '').replace(/\s+/g, '');
const r1 = (v) => (v == null ? null : +(+v).toFixed(1));
const visitsOf = (rec) => Math.max(rec.visitsSelf || 0, rec.visitStamp || 0);
const isCloser = (u) => /クローザー/.test(u.attr || '');
const moving = (rec) => (rec.visitsSelf > 0) || (rec.visitStamp > 0) || !!rec.workStart || !!rec.workEnd;
const addDays = (ymd, n) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const md = (ymd) => `${+ymd.slice(5, 7)}/${+ymd.slice(8, 10)}(${WD[new Date(ymd + 'T00:00:00Z').getUTCDay()]})`;

/** 基準：前月（無ければ直近30日）の上位20%。 */
export function standard(day, { records = cyzen.records(), users = cyzen.usersMap() } = {}) {
  const first = day.slice(0, 8) + '01';
  const prevEnd = addDays(first, -1);
  const prevStart = prevEnd.slice(0, 8) + '01';
  const tryRange = (from, to, label) => {
    const per = new Map();
    for (const rec of records) {
      if (rec.date < from || rec.date > to || !moving(rec)) continue;
      const u = users.get(rec.code) || {};
      if (isCloser(u)) continue;
      let p = per.get(rec.code); if (!p) { p = { d: 0, v: 0, a: 0 }; per.set(rec.code, p); }
      p.d++; p.v += visitsOf(rec); p.a += (rec.apo || 0);
    }
    const pool = [...per.values()].filter(p => p.d >= 5).map(p => ({ v: p.v / p.d, a: p.a / p.d }));
    if (pool.length < 10) return null;
    pool.sort((x, y) => y.a - x.a || y.v - x.v);
    const top = pool.slice(0, Math.max(3, Math.round(pool.length * 0.2)));
    const mean = (k) => top.reduce((s, x) => s + x[k], 0) / top.length;
    return { visits: Math.round(mean('v')), apo: r1(mean('a')), source: label, people: pool.length, top: top.length };
  };
  return tryRange(prevStart, prevEnd, `${+prevStart.slice(5, 7)}月の上位20%`)
    || tryRange(addDays(day, -29), day, '直近30日の上位20%')
    || { ...FALLBACK, source: '既定値', people: 0, top: 0 };
}

/** 前日（day）の判定。 */
export function check(day, { records = cyzen.records(), users = cyzen.usersMap() } = {}) {
  const std = standard(day, { records, users });
  const byKey = new Map(records.map(r => [r.code + '|' + r.date, r]));

  // 全体平均：その日に動いたアポインター
  const actives = [];
  for (const rec of records) {
    if (rec.date !== day || !moving(rec)) continue;
    const u = users.get(rec.code) || {};
    if (isCloser(u)) continue;
    actives.push(rec);
  }
  const team = actives.length ? {
    people: actives.length,
    visits: r1(actives.reduce((s, r) => s + visitsOf(r), 0) / actives.length),
    apo: r1(actives.reduce((s, r) => s + (r.apo || 0), 0) / actives.length),
  } : null;

  // UNIVA FIT の人：在籍中で、直近14日に何か記録がある人。Slackを登録したメンバーは記録が無くても必ず載せる（Cyzen未入力を見落とさない）
  const ids = slackIds();
  const from14 = addDays(day, -13);
  const people = [];
  for (const [code, u] of users) {
    if (!CORP.test(u.attr || '') || u.suspended || isCloser(u)) continue;
    let recent = false;
    for (let i = 0; i < 14 && !recent; i++) { const r = byKey.get(code + '|' + addDays(from14, i)); if (r && moving(r)) recent = true; }
    const known = !!(ids[norm(u.name)] || ids[u.name]);
    if (!recent && !known) continue;
    const rec = byKey.get(code + '|' + day) || null;
    // アポ：直近7日の稼働日平均
    let d7 = 0, a7 = 0;
    for (let i = 0; i < 7; i++) { const r = byKey.get(code + '|' + addDays(day, -i)); if (r && moving(r)) { d7++; a7 += (r.apo || 0); } }
    const worked = !!rec && moving(rec);
    const visits = rec ? visitsOf(rec) : 0;
    people.push({
      code, name: u.name, slackId: ids[norm(u.name)] || ids[u.name] || null,
      worked, recorded: worked && visits > 0,
      visits, apo: rec ? (rec.apo || 0) : 0,
      apo7: d7 ? r1(a7 / d7) : null, days7: d7,
      visitShort: Math.max(0, std.visits - visits),
      visitVsTeam: team ? r1(visits - team.visits) : null,
      met: worked && visits >= std.visits && (d7 ? a7 / d7 : 0) >= std.apo,
    });
  }
  people.sort((a, b) => (b.met - a.met) || (b.visits - a.visits));
  return { day, std, team, people };
}

const sign = (v) => (v > 0 ? `+${v}` : `${v}`);

/** パターンB：全員メンション＋今日の目標。mention=true で本物のメンション。 */
export function format(res, { mention = false } = {}) {
  const { day, std, team, people } = res;
  const tag = (p) => (mention && p.slackId ? `<@${p.slackId}>` : `@${p.name}`);
  const today = md(addDays(day, 1));
  const L = [];
  L.push(`📣 *UNIVA FIT 今日の目標（${today}）*`);
  L.push(`基準：訪問${std.visits}件／アポ${std.apo}件（7日平均）※${std.source}`);
  if (team) L.push(`全体平均（${md(day)}に動いた${team.people}名）：訪問${team.visits}件・アポ${team.apo}件`);
  L.push('');
  for (const p of people) {
    const a7 = p.apo7 == null ? '—' : `${p.apo7}件`;
    if (!p.recorded && p.apo > 0) { L.push(`${tag(p)}　🔴 Cyzen未入力：アポ${p.apo}件あるのに訪問件数の記録なし。勤務終了報告を必ず入力 → 今日は訪問${std.visits}件・アポ1件`); continue; }
    if (!p.worked) { L.push(`${tag(p)}　${md(day)}は稼働の記録なし → 今日は訪問${std.visits}件・アポ1件`); continue; }
    if (!p.recorded) { L.push(`${tag(p)}　🔴 Cyzen未入力：出勤はあるが訪問件数の記録なし。勤務終了報告を必ず入力 → 今日は訪問${std.visits}件・アポ1件`); continue; }
    if (p.met) { L.push(`${tag(p)}　訪問${p.visits}件・アポ${p.apo}件（7日平均${a7}）✅ 基準クリア。今日も同じ数を。`); continue; }
    const parts = [];
    if (p.visitShort > 0) parts.push(`訪問あと${p.visitShort}件`);
    if (p.apo7 == null || p.apo7 < std.apo) parts.push(`アポ7日平均${a7}で基準${std.apo}件に届かず`);
    if (p.visitVsTeam != null) parts.push(`全体平均${sign(p.visitVsTeam)}件`);
    const goal = p.visitShort > 0 ? `今日は訪問${std.visits}件・アポ1件` : '今日はアポ1件を必ず';
    L.push(`${tag(p)}　訪問${p.visits}件・アポ${p.apo}件（${parts.join('・')}）→ ${goal}`);
  }
  if (!people.length) L.push('（前日にUNIVA FITの記録がありません）');
  L.push('');
  L.push('言い訳なし。今日で取り返そう。');
  return L.join('\n');
}


function loadState() { try { if (existsSync(STATE_FILE)) return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch {} return {}; }
function saveState(s) { try { writeFileSync(STATE_FILE, JSON.stringify(s)); } catch (e) { console.error('[univafit] 保存失敗:', e.message); } }

export function config() { return { mode: MODE, at: AT, owner: OWNER, channel: CHANNEL, lastRun: loadState().lastRun || null }; }

/** 1回分。前日と前々日の判定を秘書アプリ（ミオ）に渡し、日次PDF＋朝の文面を出してもらう。
    送り先（オーナーだけか、チャンネルか）はミオ側の UNIVAFIT_DAILY_MODE で決まる。live=false は中身を返すだけ。 */
export async function runOnce({ live = false, day = '' } = {}) {
  if (!cyzen.ready()) return { ok: false, why: 'cyzenのデータがありません' };
  const target = day || addDays(jstDate(), -1);
  const res = check(target);
  const prev = check(addDays(target, -1));
  const cur = { ...res, prev: { day: prev.day, team: prev.team, people: prev.people } };
  const text = format(res, { mention: true });
  const textPlain = format(res);
  if (!live || MODE === 'off') return { ok: true, live: false, mode: MODE, text: textPlain, cur };
  const out = await slackpush.univafitDaily({ cur, text, textPlain });
  if (out.ok) return { ...out, live, mode: MODE };
  // ミオがまだ日次PDFの口を持っていない（古い版）・失敗したときは、オーナーに文面だけDMで届ける
  const fb = await slackpush.push([{ name: OWNER, reason: 'univafit', message: `（日次PDFを作れなかったため文面だけ届けます：${out.why}）\n\n${textPlain}` }], { live: true });
  return { ...fb, fallback: true, why: out.why, live, mode: MODE };
}

let timer = null;
export function startScheduler() {
  if (timer || MODE === 'off') return;
  const tick = async () => {
    try {
      const today = jstDate();
      const nowJ = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(11, 16);
      if (nowJ < AT || jstHour() > HOUR + 2 || loadState().lastRun === today) return;
      const r = await runOnce({ live: true });
      const s = loadState(); s.lastRun = today; s.last = { at: new Date().toISOString(), ok: !!r.ok, why: r.why || null }; saveState(s);
      console.log(`[univafit] ${MODE} ${r.ok ? '送信' : '失敗: ' + (r.why || '')}`);
    } catch (e) { console.error('[univafit]', e.message); }
  };
  timer = setInterval(tick, 10 * 60 * 1000);
  setTimeout(tick, 60 * 1000);
  console.log(`✓ UNIVA FIT 行動量チェック 起動（JST ${AT}・${MODE}）`);
}
