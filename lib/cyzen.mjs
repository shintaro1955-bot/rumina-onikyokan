/* ============================================================
   cyzen アダプタ（依存ゼロ）
   cyzenのCSV書き出し（ユーザーマスター／報告書／行動履歴）を読み、
   「担当者×日」の行動量インデックスを作る。
   → 鬼教官の分母（総ピンポン数＝cyzenの「本日の訪問件数（不在も含む）」）
     とアポ数を"確定値"として供給する。量=cyzen／質=鬼教官。

   置き場所：CYZEN_DATA_DIR（未設定ならcyzen連携オフ）
     user-master.csv               … ユーザーマスター(utf-8-sig)
     action-history.csv            … 行動履歴(Shift_JIS・任意・大容量)
     report/*.csv                  … 報告書各種(Shift_JIS)
   本番はAPI連携に差し替え予定。まずはCSVでPoC。
   ============================================================ */
import { readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './store.mjs';
import { isExcludedCompany } from './exclude.mjs';

// 既定は永続領域配下（Railway Volume）。CSVは管理画面からアップロードできる。
export const DIR = process.env.CYZEN_DATA_DIR || join(DATA_DIR, 'cyzen');
const SKIP_HISTORY = /^(1|true|yes|on)$/i.test(process.env.CYZEN_SKIP_HISTORY || '');

let DB = null;   // { users:Map, day:Map, meta }

function readText(path, sjis) {
  const buf = readFileSync(path);
  if (sjis) { try { return new TextDecoder('shift_jis').decode(buf); } catch { return buf.toString('binary'); } }
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);   // BOM
  return s;
}

// RFC4180風CSVパーサ（引用符・改行・二重引用符に対応）
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c === '\r') { /* skip */ }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const nfc = s => (s || '').normalize('NFC');
function toObjects(text) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const hdr = rows[0].map(nfc);
  return rows.slice(1).filter(r => r.length > 1).map(r => {
    const o = {}; hdr.forEach((h, i) => { o[h] = r[i] ?? ''; }); return o;
  });
}
const D = s => (s || '').slice(0, 10);              // "2026-07-17 16:.." → "2026-07-17"
const num = s => { const m = String(s || '').match(/-?\d+/); return m ? parseInt(m[0], 10) : null; };
const key = (code, date) => `${code}|${date}`;

// 「2026/09/07 17:32」「2026-09-07T17:32:00」などから時（0-23）だけ取り出す。取れなければ null
export function hourOf(v) { const m = String(v || '').match(/(?:^|[ T])(\d{1,2}):(\d{2})/); if (!m) return null; const h = +m[1]; return (h >= 0 && h <= 23) ? h : null; }
function emptyDay() { return { visitsSelf: 0, apo: 0, shodan: 0, seiyaku: 0, haisen: 0, visitStamp: 0, gpsStamp: 0, workStart: null, workEnd: null, endReport: false }; }

function build() {
  const users = new Map();     // code -> {name, attr, group}
  const day = new Map();       // "code|date" -> dayRecord
  const getDay = (code, date) => { const k = key(code, date); let d = day.get(k); if (!d) { d = emptyDay(); d.code = code; d.date = date; day.set(k, d); } return d; };

  // ① ユーザーマスター
  const umPath = join(DIR, 'user-master.csv');
  let userCount = 0;
  if (existsSync(umPath)) {
    for (const r of toObjects(readText(umPath, false))) {
      const code = r['ユーザーコード']; if (!code) continue;
      users.set(code, {
        name: r['名前'] || '', attr: (r['メンバー属性'] || '').replace(/\s+/g, '/'),
        group: (r['グループ'] || '').split('\n')[0] || '',
        suspended: String(r['利用停止'] || '').trim() === '1',      // 除外条件：利用停止
        lastUse: D((r['最終利用日'] || '').replace(/年|月/g, '-').replace(/日/g, '')),  // 休職の近似判定用
      });
      userCount++;
    }
  }

  // ② 報告書（report/*.csv）— 報告書名でバケット分け
  const repDir = join(DIR, 'report');
  let reportRows = 0;
  if (existsSync(repDir)) {
    for (const fn of readdirSync(repDir).filter(f => f.toLowerCase().endsWith('.csv'))) {
      for (const r of toObjects(readText(join(repDir, fn), true))) {
        const code = r['ユーザーコード']; const date = D(r['報告日時'] || r['訪問日時']); if (!code || !date) continue;
        const name = nfc(r['報告書名'] || '');
        const d = getDay(code, date); reportRows++;
        if (name.includes('勤務終了')) { const v = num(r['本日の訪問件数（不在も含む）']); if (v != null) d.visitsSelf = Math.max(d.visitsSelf, v); d.workEnd = r['報告日時'] || d.workEnd; d.endReport = true; }
        else if (name.includes('アポ獲得')) { d.apo++; const h = hourOf(r['報告日時'] || r['訪問日時']); if (h != null) (d.apoAt || (d.apoAt = [])).push(h); }
        else if (name.includes('出勤')) d.workStart = r['報告日時'] || d.workStart;
        else if (name.includes('成約') || name.includes('獲得（成約）')) d.seiyaku++;
        else if (name.includes('敗戦')) d.haisen++;
        else if (name.includes('提案中') || name.includes('新規商談')) d.shodan++;
      }
    }
  }

  // ③ 行動履歴（GPS打刻）— 任意。ステータスに「訪問」を含む打刻数＝打刻ベース訪問
  const ahPath = join(DIR, 'action-history.csv');
  let historyRows = 0, historyLoaded = false;
  if (!SKIP_HISTORY && existsSync(ahPath)) {
    try {
      const rows = parseCsv(readText(ahPath, true));
      const hdr = rows[0].map(nfc);
      const ci = name => hdr.findIndex(h => h.includes(name));
      const iCode = ci('ユーザーコード'), iStat = ci('ステータス'), iDate = 0;
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r]; if (!row || row.length <= iCode) continue;
        const code = row[iCode], date = D(row[iDate]); if (!code || !date) continue;
        const d = getDay(code, date); d.gpsStamp++; historyRows++;
        const st = nfc(row[iStat] || '');
        if (st.includes('訪問')) d.visitStamp++;
      }
      historyLoaded = true;
    } catch (e) { console.error('[cyzen] 行動履歴の読み込みに失敗:', e.message); }
  }

  DB = withExclusion({ users, day, meta: { userCount, reportRows, historyRows, historyLoaded, days: day.size } });
  console.log(`✓ cyzen: 担当者${userCount}名 / 報告${reportRows}件 / 行動履歴${historyRows}打刻 / 稼働レコード${day.size}`);
  return DB;
}

// 同梱スナップショット（PIIなしの集計）。本番でCSV未取り込み(Volume無し等)でも
// これを読めば行動量・KPI・ランキングが動く。CSVを入れればそちらが優先。
const SNAPSHOT = process.env.CYZEN_SNAPSHOT || new URL('../cyzen-snapshot/snapshot.json', import.meta.url).pathname;   // 上書きはテスト用
function hasCsv() {
  if (!DIR || !existsSync(DIR)) return false;
  if (existsSync(join(DIR, 'user-master.csv'))) return true;
  const rep = join(DIR, 'report');
  return existsSync(rep) && readdirSync(rep).some(f => f.toLowerCase().endsWith('.csv'));
}
function hasSnapshot() { return existsSync(SNAPSHOT); }
function buildFromSnapshot() {
  const snap = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  const users = new Map(Object.entries(snap.users || {}));
  const day = new Map();
  let historyRows = 0;
  for (const rec of (snap.days || [])) { day.set(key(rec.code, rec.date), rec); historyRows += rec.gpsStamp || 0; }
  DB = withExclusion({ users, day, meta: { userCount: users.size, reportRows: null, historyRows, historyLoaded: historyRows > 0, days: day.size, source: 'snapshot' } });
  console.log(`✓ cyzen（同梱スナップショット）：担当者${users.size}名 / 稼働レコード${day.size}`);
  return DB;
}

/* ---- 取引終了の会社の人を名簿から外す（判定の正本は lib/exclude.mjs） ----
   読み込んだ直後に users と日次レコードの両方から外すので、ここから先の
   ランキング・KPI・アポコーチ・催促・配信はすべて自動的に対象外になる。
   CSV・スナップショットのファイル自体は書き換えない（記録は残す）。
   ライブ取り込みで属性が空のまま来た人は、前回の読み込み／同梱スナップショットで
   除外と分かっていたコードなら引き続き外す（属性が取れない日に戻ってこないように）。 */
const EXCLUDED = new Map();      // code -> { name, attr }（一度でも除外と判定した人）
let SNAP_ATTR = null;            // 同梱スナップショットの code -> attr（属性が空のときの補い）
let LAST_EXCLUDED = -1;          // ログを件数が変わった時だけ出すため
function snapshotAttr(code) {
  if (!SNAP_ATTR) {
    SNAP_ATTR = new Map();
    try { if (hasSnapshot()) for (const [c, u] of Object.entries(JSON.parse(readFileSync(SNAPSHOT, 'utf8')).users || {})) SNAP_ATTR.set(c, (u && u.attr) || ''); } catch (e) {}
  }
  return SNAP_ATTR.get(code) || '';
}
function withExclusion(d) {
  const users = new Map(), out = new Set();
  for (const [code, u] of d.users) {
    const attr = (u && u.attr) || '';
    const hit = attr ? isExcludedCompany(attr) : (EXCLUDED.has(code) || isExcludedCompany(snapshotAttr(code)));
    if (hit) { out.add(code); EXCLUDED.set(code, { name: (u && u.name) || '', attr: attr || snapshotAttr(code) }); }
    else { users.set(code, u); EXCLUDED.delete(code); }   // 別の会社に移った人は戻す
  }
  // 名簿に載っていないコードの日次も、除外済みと分かっている人なら外す
  for (const code of EXCLUDED.keys()) if (!users.has(code)) out.add(code);
  const day = new Map();
  for (const [k, rec] of d.day) if (!out.has(rec.code)) day.set(k, rec);
  const excluded = [...d.users.keys()].filter(c => out.has(c)).length;
  if (excluded && excluded !== LAST_EXCLUDED) console.log(`✓ cyzen: 取引終了の会社の${excluded}名を名簿から外しました`);
  LAST_EXCLUDED = excluded;
  return { users, day, meta: { ...d.meta, excluded } };
}
/** 除外した人の一覧（管理画面・確認用）。 */
export function excludedPeople() { db(); return [...EXCLUDED].map(([code, v]) => ({ code, name: v.name, attr: v.attr })); }
const nameKey = s => String(s || '').replace(/[\s\u3000]+/g, '').normalize('NFKC');
/**
 * この人を名簿・配信の対象から外すか。cyzenの外から来た名前（アプリのアカウント・
 * 録音の提出者・GPS集計・寺子屋の対象者CSV・LINE宛先）にもこれ1本で当てる。
 * 氏名だけで当てるのは、残っている名簿に同じ名前の人がいないときだけ（同姓同名の巻き込み防止）。
 */
export function isExcludedPerson({ code = '', name = '', corp = '' } = {}) {
  if (corp && isExcludedCompany(corp)) return true;
  const d = db();
  if (code && EXCLUDED.has(String(code))) return true;
  if (code && d && d.users.has(String(code))) return false;
  const n = nameKey(name);
  if (!n) return false;
  let gone = false;
  for (const v of EXCLUDED.values()) if (nameKey(v.name) === n) { gone = true; break; }
  if (!gone) return false;
  if (d) for (const u of d.users.values()) if (nameKey(u.name) === n) return false;
  return true;
}

function db() { if (DB) return DB; if (hasCsv()) return build(); if (hasSnapshot()) return buildFromSnapshot(); return null; }

/** 日次の稼働レコード一覧（期間の絞り込みは呼び出し側で行う）。 */
export function records() { const d = db(); return d ? [...d.day.values()] : []; }
/** 名簿（code -> {name, attr, group, suspended, lastUse}）。 */
export function usersMap() { const d = db(); return d ? d.users : new Map(); }
/** データ内で最も新しい稼働日（スナップショット基準日）。 */
export function latestDate() {
  const rs = records(); let m = null;
  for (const r of rs) if (r.date && (!m || r.date > m)) m = r.date;
  return m;
}

export function ensureDir() { try { mkdirSync(join(DIR, 'report'), { recursive: true }); } catch {} return DIR; }
export function reload() { DB = null; return status(); }
// ライブ取り込み（cyzen API）で集計を差し替える。安全弁は呼び出し側で担保する。
export function applyLive(users, day, meta) {
  DB = withExclusion({ users, day, meta: { ...meta, source: 'api' } });
  return DB;
}
export function currentSource() { const d = db(); return d ? (d.meta.source || 'csv') : 'none'; }
// データが実際に入っているか（CSV取り込み or 同梱スナップショット）
export function ready() { return hasCsv() || hasSnapshot(); }
export function status() {
  if (!ready()) return { ready: false, dir: DIR };
  const d = db();
  return { ready: true, dir: DIR, ...d.meta, bench: standard() };
}

/* ---- 「あるべき姿」＝いま一番アポを取っている人の1日 ----
   2026-09-28 オーナー決定「トップ基準に揃えて」。それまでは訪問31件/日・アポ率5.5%という
   層から引いた固定値を使っていたが、Today と Momentum は既にトップ実績（訪問18.4件・
   アポ率7.6%）を基準にしており、**同じアプリの中に物差しが2本ある**状態だった。
   全営業KPIのS/A/B/C/D判定もトップ実績に寄せ、物差しを1本にする。

   FALLBACK は cyzen が繋がっていない／稼働5日以上の人が誰もいない時だけ使う保険。
   稼働時間と成約率はトップ実績を引く元データが無いので、従来の水準を残している。 */
const FALLBACK = {
  visitsPerDay: 31,        // 旧・上位25%
  apoRate: 5.5,            // 旧・上位10%
};
export const BENCH = {
  workHours: 9,            // あるべき稼働時間/日（上位25%）
  activeDaysRatio: 0.6,    // 期間営業日に対する稼働率の下限
  closeRate: 67,           // あるべき成約率%（上位クローザー）
};

/* 直近N日で一番アポを取っている人。追いかける先を実名で見せるための1人。
   営業教育部_RULE「示す数字はトップの実績と全体の傾向」に沿う（低調な人の名前は出さない）。
   ※稼働が少ない人の"当たり日"で基準が動かないよう、5日以上出ている人だけを見る。 */
export function topPerformer(days = 30) {
  const d = db(); if (!d) return null;
  const latest = latestDate(); if (!latest) return null;
  const t = new Date(latest + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - (days - 1));
  const from = t.toISOString().slice(0, 10);
  const per = new Map();
  for (const rec of d.day.values()) {
    if (rec.date < from || rec.date > latest) continue;
    const moving = (rec.visitsSelf > 0) || (rec.visitStamp > 0) || !!rec.workStart || !!rec.workEnd;
    if (!moving) continue;
    const u = d.users.get(rec.code) || {};
    if (/クローザー/.test(u.attr || '')) continue;   // 物差しが違う
    let p = per.get(rec.code);
    if (!p) { p = { code: rec.code, name: u.name || null, days: 0, visits: 0, apo: 0 }; per.set(rec.code, p); }
    p.days++; p.visits += (rec.visitsSelf || 0); p.apo += (rec.apo || 0);
  }
  const pool = [...per.values()].filter(p => p.name && p.days >= 5);
  if (!pool.length) return null;
  pool.sort((a, b) => b.apo - a.apo || b.visits - a.visits);
  const w = pool[0];
  return {
    name: w.name, days: w.days, apo: w.apo, visits: w.visits,
    visitsPerDay: +(w.visits / w.days).toFixed(1),
    apoPerDay: +(w.apo / w.days).toFixed(1),
    apoRate: w.visits ? +(w.apo / w.visits * 100).toFixed(1) : null,
  };
}

/** 判定に使う物差し。アプリ全体でここだけを見る。 */
export function standard(days = 30) {
  const b = topPerformer(days);
  if (b && b.visitsPerDay > 0 && b.apoRate != null && b.apoRate > 0) {
    return { source: 'top', name: b.name, days: b.days, visitsPerDay: b.visitsPerDay, apoRate: b.apoRate, workHours: BENCH.workHours, closeRate: BENCH.closeRate, activeDaysRatio: BENCH.activeDaysRatio };
  }
  return { source: 'fallback', name: null, days: null, visitsPerDay: FALLBACK.visitsPerDay, apoRate: FALLBACK.apoRate, workHours: BENCH.workHours, closeRate: BENCH.closeRate, activeDaysRatio: BENCH.activeDaysRatio };
}

/* ---- 全営業のKPI一覧＋教育セグメント判定 ---- */
// E:記録なし(評価不能) / D:稼働低下 / A:活動量不足 / B:商談化不足 / C:クロージング不足 / S:良好
/* ym（'YYYY-MM'）を渡すとその月の日次だけで集計する（GRAND PRIXの「今月」に合わせるため）。
   省略時は取り込んである全期間（直近31日）＝従来どおり。 */
export function roster({ ym = '' } = {}) {
  const d = db(); if (!d) return { ready: false, rows: [], summary: {} };
  const per = new Map();
  const dates = new Set();
  for (const rec of d.day.values()) {
    if (ym && String(rec.date || '').slice(0, 7) !== ym) continue;   // 月指定：その月の日次だけ
    dates.add(rec.date);
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.workStart || rec.workEnd;
    if (!active) continue;
    let p = per.get(rec.code);
    if (!p) { p = { code: rec.code, days: 0, visits: 0, apo: 0, seiyaku: 0, haisen: 0, shodan: 0, hours: [], stamps: 0 }; per.set(rec.code, p); }
    p.days++; p.visits += rec.visitsSelf; p.apo += rec.apo; p.seiyaku += rec.seiyaku; p.haisen += rec.haisen; p.shodan += (rec.shodan || 0); p.stamps += rec.visitStamp;
    if (rec.workStart && rec.workEnd) {
      const h = (Date.parse(rec.workEnd.replace(' ', 'T')) - Date.parse(rec.workStart.replace(' ', 'T'))) / 3600000;
      if (h > 0 && h < 20) p.hours.push(h);
    }
  }
  const periodDays = dates.size || 1;
  const B = standard();          // ＝トップの1日。A/B判定はこの1本だけで行う
  // 追いかける先は実名で出す（社内で現に出ている数字だと分かるように）
  const who = B.source === 'top' ? `${B.name}さん` : 'あるべき水準';
  const rows = [];
  for (const [code, u] of d.users) {
    if (u.suspended) continue;   // 辞めた人（利用停止）は一覧に出さない
    const p = per.get(code);
    const days = p ? p.days : 0, visits = p ? p.visits : 0, apo = p ? p.apo : 0;
    const vpd = days ? +(visits / days).toFixed(1) : 0;
    const apoRate = visits ? +(apo / visits * 100).toFixed(1) : 0;
    const closed = p ? p.seiyaku + p.haisen : 0;
    const closeRate = closed ? Math.round(p.seiyaku / closed * 100) : null;
    const hours = p && p.hours.length ? +(p.hours.reduce((a, b) => a + b, 0) / p.hours.length).toFixed(1) : null;
    const isCloser = /クローザー/.test(u.attr || '');
    let seg, why;
    if (!days) { seg = 'E'; why = '期間中の報告書なし＝評価不能（まず記録を上げる）'; }
    else if (days < periodDays * B.activeDaysRatio * 0.5) { seg = 'D'; why = `稼働${days}日/${periodDays}日＝稼働そのものが低い`; }
    else if (closed >= 3 && closeRate != null && closeRate < 50) { seg = 'C'; why = `成約率${closeRate}%（あるべき${B.closeRate}%）＝クロージング力`; }
    else if (vpd < B.visitsPerDay) { seg = 'A'; why = `訪問${vpd}件/日（${who}は${B.visitsPerDay}件）＝活動量不足`; }
    else if (apoRate < B.apoRate) { seg = 'B'; why = `訪問は足りているがアポ率${apoRate}%（${who}は${B.apoRate}%）＝トークの質`; }
    else { seg = 'S'; why = `訪問・アポ率とも${who}の水準にある`; }
    // 断られ数（アポインター＝訪問のうちアポにならなかった数の近似）。負にはしない。
    const rejects = Math.max(0, visits - apo);
    rows.push({ code, name: u.name, attr: u.attr, group: u.group, isCloser, days, visits, vpd, apo, apoRate, seiyaku: p ? p.seiyaku : 0, haisen: p ? p.haisen : 0, shodan: p ? p.shodan : 0, rejects, closeRate, hours, stamps: p ? p.stamps : 0, seg, why });
  }
  rows.sort((a, z) => (z.apo - a.apo) || (z.visits - a.visits));
  const summary = { periodDays, total: rows.length };
  for (const s of ['S', 'A', 'B', 'C', 'D', 'E']) summary[s] = rows.filter(r => r.seg === s).length;
  summary.evaluable = rows.filter(r => r.seg !== 'E').length;
  return { ready: true, rows, summary, bench: B, ym: ym || null };
}

/* ---- 伸びているスタッフ：直近◯日 vs その前◯日 で行動量の伸びを測る ----
   「今これぐらいオペっている（＝到達水準）」＋「先週比の伸び」を返す。
   基準日はデータの最新日。recentDays日ずつ2窓に割って比較する。 */
export function trends({ recentDays = 7 } = {}) {
  const d = db(); if (!d) return { ready: false, rows: [] };
  const latest = latestDate(); if (!latest) return { ready: false, rows: [] };
  const dayMs = 86400000, end = Date.parse(latest + 'T00:00:00Z');
  const recFrom = end - (recentDays - 1) * dayMs;       // 直近窓の開始
  const priFrom = end - (recentDays * 2 - 1) * dayMs;   // その前の窓の開始
  const inRange = (ymd, from, to) => { const t = Date.parse(ymd + 'T00:00:00Z'); return t >= from && t <= to; };
  const per = new Map();
  const G = code => { let p = per.get(code); if (!p) { p = { rd: 0, rv: 0, ra: 0, pd: 0, pv: 0, pa: 0 }; per.set(code, p); } return p; };
  for (const rec of d.day.values()) {
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.workStart || rec.workEnd;
    if (!active) continue;
    if (inRange(rec.date, recFrom, end)) { const p = G(rec.code); p.rd++; p.rv += rec.visitsSelf; p.ra += rec.apo; }
    else if (inRange(rec.date, priFrom, recFrom - dayMs)) { const p = G(rec.code); p.pd++; p.pv += rec.visitsSelf; p.pa += rec.apo; }
  }
  const rows = [];
  for (const [code, p] of per) {
    if (p.rd < 2) continue;                               // 直近に2日以上稼働した人だけ
    const u = d.users.get(code) || {};
    if (u.suspended) continue;   // 辞めた人（利用停止）は伸びの一覧にも出さない
    const recVpd = +(p.rv / p.rd).toFixed(1);
    const priVpd = p.pd ? +(p.pv / p.pd).toFixed(1) : 0;
    const deltaVpd = +(recVpd - priVpd).toFixed(1);
    const growth = priVpd > 0 ? Math.round((recVpd / priVpd - 1) * 100) : (recVpd > 0 ? null : 0); // null=新規/前週ゼロ
    const recApoRate = p.rv ? +(p.ra / p.rv * 100).toFixed(1) : 0;
    const priApoRate = p.pv ? +(p.pa / p.pv * 100).toFixed(1) : 0;
    rows.push({
      code, name: u.name, attr: u.attr,
      recDays: p.rd, recVisits: p.rv, recApo: p.ra, recVpd, recApoRate,
      priDays: p.pd, priVisits: p.pv, priApo: p.pa,   // 前週の実数（底上げ一覧の先週比で使う）
      priVpd, priApoRate, deltaVpd, growth,
      apoDelta: p.ra - p.pa,
    });
  }
  // 伸び順（訪問/日の増分）。前週ゼロからの新規は下駄を履かせず deltaVpd で評価。
  rows.sort((a, z) => z.deltaVpd - a.deltaVpd || z.recVpd - a.recVpd);
  return { ready: true, recentDays, anchor: latest, rows };
}

/* ---- 入力コンプライアンス：GPSで動いているのに勤務終了報告を出していない人 ----
   行動履歴(GPS)はアプリが自動記録＝稼働の物証。勤務終了報告は手入力＝サボれる。
   「稼働日(GPS) > 報告日」のギャップで“入力していない人”をフェアに名指しする。
   対象は利用停止でない現場職(アポインター/クローザー)・稼働3日以上のみ。 */
function complianceMessage(name, worked, reported, periodDays, level) {
  const head = `${name}さん、お疲れさまです。`;
  const ev = `直近${periodDays}日で、現場の稼働はGPSに${worked}日ぶん記録が残っています。`;
  if (level === 'none') return `${head}${ev}ただ、勤務終了報告（訪問件数）が1日も入っていません。動けているのに数字が残らないと、あなたの頑張りが評価にも改善にも一切つながりません。今日から1日1回、訪問件数だけでも入力をお願いします。まずは今日ぶんから。― Rumina`;
  if (level === 'low') return `${head}${ev}一方で報告が入っているのは${reported}日ぶんだけです。動いた日はしっかり記録に残しましょう。入力は1日1回・訪問件数だけでも大丈夫です。― Rumina`;
  return `${head}${ev}報告は${reported}日ぶん入っていて、あと一歩です。稼働した日は漏らさず入力しきりましょう。― Rumina`;
}
export function compliance(opts = {}) {
  const d = db(); if (!d) return { ready: false, rows: [], summary: {} };
  if (!d.meta.historyLoaded) return { ready: false, needHistory: true, rows: [], summary: {} };
  const GPS_MIN = opts.gpsMin ?? 5;
  const per = new Map(); const dates = new Set();
  for (const rec of d.day.values()) {
    dates.add(rec.date);
    const worked = rec.gpsStamp >= GPS_MIN;
    if (!worked && !rec.endReport) continue;
    let p = per.get(rec.code); if (!p) { p = { worked: 0, reported: 0, miss: 0, lastReported: null }; per.set(rec.code, p); }
    if (worked) p.worked++;
    if (rec.endReport) { p.reported++; if (!p.lastReported || rec.date > p.lastReported) p.lastReported = rec.date; }
    if (worked && !rec.endReport) p.miss++;
  }
  const periodDays = dates.size || 1;
  const rows = [];
  for (const [code, u] of d.users) {
    if (u.suspended) continue;
    if (!/アポインター|クローザー/.test(u.attr || '')) continue;
    const p = per.get(code); if (!p || p.worked < 3) continue;
    const rate = Math.round(p.reported / p.worked * 100);
    let level;
    if (p.reported === 0) level = 'none';
    else if (rate < 50) level = 'low';
    else if (rate < 80) level = 'warn';
    else continue;
    rows.push({ code, name: u.name, attr: (u.attr || '').split('/')[0], group: u.group,
      worked: p.worked, reported: p.reported, miss: p.miss, rate, level, lastReported: p.lastReported,
      message: complianceMessage(u.name, p.worked, p.reported, periodDays, level) });
  }
  rows.sort((a, z) => (z.miss - a.miss) || (a.rate - z.rate));
  const summary = { periodDays, target: rows.length,
    none: rows.filter(r => r.level === 'none').length,
    low: rows.filter(r => r.level === 'low').length,
    warn: rows.filter(r => r.level === 'warn').length };
  return { ready: true, rows, summary };
}

// 指定担当者・日の行動量（無ければ null）
export function dayActivity(code, date) {
  const d = db(); if (!d || !code) return null;
  const rec = d.day.get(key(code, date));
  if (!rec) return null;
  return { ...rec, name: (d.users.get(code) || {}).name || null, attr: (d.users.get(code) || {}).attr || null };
}
// その担当者の最も稼働した日（デモ/フォールバック用）
export function bestDay(code) {
  const d = db(); if (!d || !code) return null;
  let best = null;
  for (const rec of d.day.values()) {
    if (rec.code !== code) continue;
    if (!best || rec.visitsSelf > best.visitsSelf) best = rec;
  }
  if (!best) return null;
  return { ...best, name: (d.users.get(code) || {}).name || null, attr: (d.users.get(code) || {}).attr || null };
}
export function userName(code) { const d = db(); return d ? (d.users.get(code) || {}).name || null : null; }

// 連続稼働日数（最新の稼働日から遡って途切れないアクティブ日数）。継続性/ストリーク用。
export function personStreak(code, minVisits = 1) {
  const d = db(); if (!d || !code) return 0;
  const days = [];
  for (const rec of d.day.values()) {
    if (rec.code !== code) continue;
    const active = rec.visitsSelf >= minVisits || rec.apo > 0 || rec.workStart || rec.workEnd;
    if (active) days.push(rec.date);
  }
  if (!days.length) return 0;
  days.sort((a, b) => b.localeCompare(a));   // 新しい順
  let streak = 1;
  for (let i = 1; i < days.length; i++) {
    const prev = Date.parse(days[i - 1] + 'T00:00:00Z'), cur = Date.parse(days[i] + 'T00:00:00Z');
    const gap = Math.round((prev - cur) / 86400000);
    if (gap === 1) streak++;
    else if (gap === 0) continue;   // 同日重複は無視
    else break;
  }
  return streak;
}

// 本人の最新稼働日1件（Today Hero用）。稼働のある最も新しい日を返す。
export function personToday(code) {
  const d = db(); if (!d || !code) return null;
  let best = null;
  for (const rec of d.day.values()) {
    if (rec.code !== code) continue;
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.workStart || rec.workEnd;
    if (!active) continue;
    if (!best || rec.date > best.date) best = rec;
  }
  if (!best) return null;
  return { date: best.date, visits: best.visitsSelf, apo: best.apo, seiyaku: best.seiyaku, workStart: best.workStart, workEnd: best.workEnd };
}

// 氏名 → cyzenユーザーコード（SSOで来た本人のrepIdを補完するのに使う）
const normName = s => String(s || '').replace(/\s+/g, '').normalize('NFKC');
export function codeByName(name) {
  const d = db(); if (!d || !name) return null;
  const t = normName(name);
  for (const [code, u] of d.users) if (normName(u.name) === t) return code;
  return null;
}

// 個人の行動量サマリー（読み込み期間の合計。マイページ表示用）
export function personSummary(code) {
  const d = db(); if (!d || !code) return null;
  const u = d.users.get(code); if (!u) return null;
  let days = 0, visits = 0, apo = 0, seiyaku = 0, gpsStamp = 0, reported = 0, lastDate = null;
  const dates = new Set();
  for (const rec of d.day.values()) {
    if (rec.code !== code) continue;
    dates.add(rec.date);
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.workStart || rec.workEnd || rec.gpsStamp >= 5;
    if (active) { days++; if (!lastDate || rec.date > lastDate) lastDate = rec.date; }
    visits += rec.visitsSelf; apo += rec.apo; seiyaku += rec.seiyaku; gpsStamp += rec.gpsStamp;
    if (rec.endReport) reported++;
  }
  if (!days) return { code, name: u.name, attr: u.attr, days: 0, visits: 0, apo: 0, empty: true };
  return {
    code, name: u.name, attr: u.attr, group: u.group,
    days, visits, apo, seiyaku, gpsStamp, reported, lastDate,
    visitsPerDay: +(visits / days).toFixed(1),
    apoRate: visits ? +(apo / visits * 100).toFixed(1) : 0,
    reportRate: days ? +(reported / days).toFixed(2) : 0,   // 報告品質＝勤務終了報告を出した日の割合
    periodDays: dates.size, empty: false,
  };
}


// ===== 1日の実績（ポータルの朝ミッション／夕方の追い込み用） =====
// その日に稼働のあった人だけ返す（visits/apo/shodan/seiyaku と出勤・勤務終了の有無）。
export function dayFacts(date) {
  const d = db(); if (!d || !date) return [];
  const out = [];
  for (const rec of d.day.values()) {
    if (rec.date !== date) continue;
    const u = d.users.get(rec.code) || {};
    if (u.suspended) continue;
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.seiyaku > 0 || rec.shodan > 0 || rec.workStart || rec.workEnd;
    if (!active) continue;
    out.push({ code: rec.code, name: u.name || '', visits: rec.visitsSelf || 0, apo: rec.apo || 0, shodan: rec.shodan || 0, seiyaku: rec.seiyaku || 0, started: !!rec.workStart, ended: !!rec.workEnd });
  }
  return out.sort((a, z) => z.apo - a.apo || z.visits - a.visits);
}

// ===== アポ報告の時間帯（直近N日・全員） =====
// 報告書の「報告日時」の時刻ベース。アポを取った瞬間と報告時刻はずれることがあるので「報告時刻」と明示して使う。
export function apoHours(days = 30) {
  const d = db(); if (!d) return { total: 0, hist: new Array(24).fill(0), days };
  const from = new Date(Date.now() + 9 * 3600 * 1000 - Math.max(1, days) * 86400000).toISOString().slice(0, 10);
  const hist = new Array(24).fill(0); let total = 0;
  for (const rec of d.day.values()) {
    if (!rec.date || rec.date < from || !Array.isArray(rec.apoAt)) continue;
    for (const h of rec.apoAt) { if (h >= 0 && h <= 23) { hist[h]++; total++; } }
  }
  return { total, hist, days, from };
}

// ===== 本人の1か月（ポータルのマイページ：セクター・スティント用） =====
// セクター＝アポ獲得報告の「報告時刻」を 朝〜13時／13〜17時／17時〜 の3区間に分けた件数。
// 取った瞬間ではなく報告した時刻なので、画面でも「報告時刻」と明示して使うこと。
// best＝その月の全員の中での区間ごとの最多件数（名前は返さない）。prev＝本人の前月。
export function driverMonth(name, ym) {
  const d = db(); if (!d || !name || !/^\d{4}-\d{2}$/.test(String(ym || ''))) return null;
  const nz = (x) => String(x == null ? '' : x).normalize('NFKC').replace(/[\s\u3000]/g, '');
  const target = nz(name);
  let code = null, uname = '';
  for (const [c, u] of d.users) { if (u && !u.suspended && nz(u.name) === target) { code = c; uname = u.name; break; } }
  if (!code) return null;
  const secOf = (h) => (h < 13 ? 0 : (h < 17 ? 1 : 2));
  const [y, m] = ym.split('-').map(Number); const pd = new Date(Date.UTC(y, m - 2, 1)); const pym = pd.toISOString().slice(0, 7);
  const mine = [0, 0, 0], prev = [0, 0, 0], all = new Map(), days = [];
  for (const rec of d.day.values()) {
    if (!rec || !rec.date) continue;
    const inM = rec.date.startsWith(ym), inP = rec.date.startsWith(pym);
    if (!inM && !inP) continue;
    const u = d.users.get(rec.code) || {}; if (u.suspended) continue;
    const hrs = Array.isArray(rec.apoAt) ? rec.apoAt.filter((h) => h >= 0 && h <= 23) : [];
    if (inM && hrs.length) { const a = all.get(rec.code) || all.set(rec.code, [0, 0, 0]).get(rec.code); for (const h of hrs) a[secOf(h)]++; }
    if (rec.code !== code) continue;
    if (inP) { for (const h of hrs) prev[secOf(h)]++; continue; }
    for (const h of hrs) mine[secOf(h)]++;
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.seiyaku > 0 || rec.shodan > 0 || !!rec.workStart || !!rec.workEnd;
    days.push({ date: rec.date, active: !!active, visits: rec.visitsSelf || 0, apo: rec.apo || 0 });
  }
  const best = [0, 0, 0]; for (const a of all.values()) for (let i = 0; i < 3; i++) if (a[i] > best[i]) best[i] = a[i];
  days.sort((a, z) => a.date.localeCompare(z.date));
  return { name: uname, ym, days, sectors: mine, prevSectors: prev, bestSectors: best, activeDays: days.filter((x) => x.active).length };
}

// ===== 連続アポ記録（稼働した日を数える。休みの日は飛ばし、稼働してアポ0の日で途切れる） =====
export function apoStreaks() {
  const d = db(); if (!d) return [];
  const byCode = new Map();
  for (const rec of d.day.values()) {
    const active = rec.visitsSelf > 0 || rec.apo > 0 || rec.workStart || rec.workEnd;
    if (!active) continue;
    (byCode.get(rec.code) || byCode.set(rec.code, []).get(rec.code)).push(rec);
  }
  const out = [];
  for (const [code, recs] of byCode) {
    const u = d.users.get(code) || {}; if (u.suspended) continue;
    recs.sort((a, z) => z.date.localeCompare(a.date));      // 新しい順
    let cur = 0, lastDate = null, brokeAt = null;
    for (const r of recs) { if (r.apo > 0) { cur++; if (!lastDate) lastDate = r.date; } else { brokeAt = r.date; break; } }
    // 最長記録（古い順に走査）
    let best = 0, run = 0; for (const r of recs.slice().reverse()) { if (r.apo > 0) { run++; if (run > best) best = run; } else run = 0; }
    if (cur > 0 || best > 0) out.push({ code, name: u.name || '', streak: cur, lastDate, brokeAt, best });
  }
  return out.sort((a, z) => z.streak - a.streak || z.best - a.best || String(a.name).localeCompare(String(z.name)));
}

// ===== 連続成約記録（クローザー用。商談のあった日を数える） =====
// 数える日＝成約・敗戦・商談（提案中／新規商談）のどれかの報告があった日。商談の無い日・休みの日は飛ばす。
// その日に成約が1件でもあれば続き、商談があって成約0の日で途切れる（アポの連続記録と同じ考え方）。
// 返り: [{code,name,group,attr,streak,lastDate,brokeAt,best,deals}]（deals＝続いている間の成約件数）
export function closeStreaks() {
  const d = db(); if (!d) return [];
  const byCode = new Map();
  for (const rec of d.day.values()) {
    const met = (rec.seiyaku || 0) > 0 || (rec.haisen || 0) > 0 || (rec.shodan || 0) > 0;
    if (!met) continue;
    (byCode.get(rec.code) || byCode.set(rec.code, []).get(rec.code)).push(rec);
  }
  const out = [];
  for (const [code, recs] of byCode) {
    const u = d.users.get(code) || {}; if (u.suspended) continue;
    recs.sort((a, z) => z.date.localeCompare(a.date));      // 新しい順
    let cur = 0, deals = 0, lastDate = null, brokeAt = null;
    for (const r of recs) { if ((r.seiyaku || 0) > 0) { cur++; deals += r.seiyaku; if (!lastDate) lastDate = r.date; } else { brokeAt = r.date; break; } }
    let best = 0, run = 0; for (const r of recs.slice().reverse()) { if ((r.seiyaku || 0) > 0) { run++; if (run > best) best = run; } else run = 0; }
    if (cur > 0 || best > 0) out.push({ code, name: u.name || '', group: u.group || '', attr: u.attr || '', streak: cur, lastDate, brokeAt, best, deals });
  }
  return out.sort((a, z) => z.streak - a.streak || z.deals - a.deals || z.best - a.best || String(a.name).localeCompare(String(z.name)));
}
