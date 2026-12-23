/* ============================================================
   Rumina 鬼教官 — Phase 1 サーバー
   静的SPA配信 ＋ 実Whisper解析API。依存パッケージゼロ（Node 18+）。
   環境変数：OPENAI_API_KEY（必須）, PORT, WHISPER_MODEL, VISIT_GAP_SEC ...
   ============================================================ */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { join, extname } from 'node:path';
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { pipeline as streamPipeline } from 'node:stream/promises';

import * as whisper from './lib/whisper.mjs';
import { toChunks, probeDuration } from './lib/audio.mjs';
import { analyze, computeModelProfile, DOMAIN_PROMPT } from './lib/pipeline.mjs';
import { parsePlaud } from './lib/import-plaud.mjs';
import { fetchAppointments } from './lib/crm.mjs';
import { getDb, save, saveReport, getReport, deleteReport, UPLOAD_DIR, getTerakoya, setTerakoyaSession, markAttendance, listAttendance, saveDiary, getDiary, listDiaries } from './lib/store.mjs';
import * as cyzen from './lib/cyzen.mjs';
import * as cyzenApi from './lib/cyzen-api.mjs';
import * as walk from './lib/walk.mjs';
import * as reminders from './lib/reminders.mjs';
import * as cyzenIngest from './lib/cyzen-ingest.mjs';
import * as fieldos from './lib/fieldos.mjs';
import { flags } from './lib/flags.mjs';
import * as providers from './lib/providers.mjs';
import { hashPassword, verifyPassword, signSession, verifySession, randomPassword } from './lib/auth.mjs';
import { generateCritique, critiqueReady } from './lib/critique.mjs';
import * as deepgram from './lib/deepgram.mjs';
import { scoreTalk, ready as scoreReady } from './lib/score.mjs';
import * as persona from './lib/persona.mjs';
import { roleplayFeedback, feedbackByDict } from './lib/rpfeedback.mjs';
import * as daycoach from './lib/daycoach.mjs';
import * as recmind from './lib/recmind.mjs';
import { buildup, teamStats } from './lib/buildup.mjs';
import * as weekly from './lib/weekly.mjs';
import * as training from './lib/training.mjs';
import * as lessons from './lib/lessons.mjs';
import * as oral from './lib/oral.mjs';
import * as sensei from './lib/sensei.mjs';
import * as dispatch from './lib/dispatch.mjs';
import * as slackpush from './lib/slackpush.mjs';
import * as univafit from './lib/univafit.mjs';
import * as invite from './lib/invite.mjs';
import * as fieldcheck from './lib/fieldcheck.mjs';
import * as sendlog from './lib/sendlog.mjs';
import { todayGap, topPerformer } from './lib/todaygap.mjs';
import { normalizeSegments } from './lib/janorm.mjs';
import { buildMessage as buildDigest, buildFacts as digestFacts } from './lib/digest.mjs';
import { buildPersonalMessages } from './lib/coachdm.mjs';
import { buildApoMessages } from './lib/coachapo.mjs';
import * as terakoya from './lib/terakoya.mjs';
import { DATA_DIR as DATA_DIR_PATH } from './lib/store.mjs';
import * as walkIngest from './lib/walk-ingest.mjs';
import * as store from './lib/store.mjs';

/* 文字起こしエンジン：DEEPGRAM_API_KEY があれば話者分離つきのDeepgramを既定に。
   TRANSCRIBE_PROVIDER=whisper|deepgram で明示指定もできる。 */
const STT = (process.env.TRANSCRIBE_PROVIDER || (deepgram.ready() ? 'deepgram' : 'whisper')).toLowerCase();

const ROOT = new URL('.', import.meta.url).pathname;
const PORT = process.env.PORT || 4180;
const API_KEY = process.env.OPENAI_API_KEY || '';
const MODEL = process.env.WHISPER_MODEL || 'whisper-1';

/* AIロープレの暖機。外部への接続は「久しぶりの1回目」だけ確立に時間がかかり、
   会話の1言目だけ遅く感じる。会話開始の合図が来たら裏で小さく叩いて温めておく。
   投げっぱなし（結果は使わない）。連打・常時稼働で無駄打ちしないよう間隔を空ける。 */
let warmAt = 0;
function warmUpVoice() {
  const now = Date.now();
  if (now - warmAt < 45000) return;
  warmAt = now;
  const dg = process.env.DEEPGRAM_API_KEY || '', an = process.env.ANTHROPIC_API_KEY || '';
  if (dg) fetch('https://api.deepgram.com/v1/speak?model=aura-2-izanami-ja&encoding=linear16&sample_rate=24000&container=none',
    { method: 'POST', headers: { Authorization: `Token ${dg}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'あ' }) })
    .then(r => r.arrayBuffer()).catch(() => {});
  if (an) fetch('https://api.anthropic.com/v1/messages',
    { method: 'POST', headers: { 'x-api-key': an, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: persona.model(), max_tokens: 1, messages: [{ role: 'user', content: 'a' }] }) })
    .then(r => r.text()).catch(() => {});
}

// 録音・解析への同意（版）。文言を更新したら版を上げると全員に再同意を求められる。
const CONSENT_VERSION = process.env.CONSENT_VERSION || '2026-07-15';
// 文字起こし後に音声ファイルを自動削除するか（既定=保持）。個人情報を残さない運用に。
const PURGE_AUDIO = /^(1|true|yes|on)$/i.test(process.env.PURGE_AUDIO_AFTER_ANALYZE || '');
// LINE bot 個別コーチング連携：この共有シークレット付きでのみ /api/coach-context を許可
const BOT_API_SECRET = process.env.BOT_API_SECRET || '';
// GAS等からのサーバー間 録音取り込み（/api/audio/import）を許可する共有シークレット。
// 未設定なら BOT_API_SECRET を流用。ログインCookieが無い自動取り込みはこの合言葉が必須。
const INGEST_SECRET = process.env.INGEST_SECRET || BOT_API_SECRET;

// LINEログイン（LINE Developers の「LINEログイン」チャネル）
const LINE_ID = process.env.LINE_LOGIN_CHANNEL_ID || '';
const LINE_SECRET = process.env.LINE_LOGIN_CHANNEL_SECRET || '';
const LINE_CALLBACK = process.env.LINE_CALLBACK_URL || '';   // 未設定ならリクエストのホストから自動生成
const OWNER_LINE_ID = process.env.OWNER_LINE_ID || '';       // このLINEユーザーIDは管理者(owner)にする
const LINE_READY = !!(LINE_ID && LINE_SECRET);
/* 研修を通していない人にAPIを返さない（既定：有効）。
   既に現場で働いている人がまだ研修を受けていない段階でこれを入れると、
   その人たちがアプリを使えなくなる。すぐ外せるように環境変数で切れるようにしておく。
   TRAINING_GATE_API=off で解除。 */
const GATE_API = !/^(0|off|false|no)$/i.test(process.env.TRAINING_GATE_API || '');

// Fit Founderポータルからの本人引き継ぎ（?rk=）の共有秘密。ポータル側と同じ値にすること。
const SSO_SECRET = process.env.RUMINA_SSO_SECRET || '';
// Fit Founderポータルの基底URL（マイページの本人情報・KPIをサーバ間で引くため。BOT_API_SECRET共有）。
const PORTAL_URL = (process.env.PORTAL_URL || '').replace(/\/$/, '');

// Rumina Coach 連携（任意）。Coachの測定依頼リンク（?staff=&iv=）経由でアクセスした
// セッションのみ、測定完了時に解析結果をCoachのwebhookへ送る。未設定なら何も送らない。
const COACH_WEBHOOK_URL = (process.env.COACH_WEBHOOK_URL || '').replace(/\/$/, '');
const COACH_WEBHOOK_SECRET = process.env.COACH_WEBHOOK_SECRET || '';

/** 測定完了をCoachへ通知する（fire-and-forget。失敗しても鬼教官側の処理は止めない）。 */
async function notifyCoach(interventionId, analysis) {
  if (!COACH_WEBHOOK_URL || !interventionId) return;
  try {
    const url = `${COACH_WEBHOOK_URL}/webhook/oni?secret=${encodeURIComponent(COACH_WEBHOOK_SECRET)}&iv=${encodeURIComponent(interventionId)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ analysis }),
    });
    if (!res.ok) console.error(`[coach] webhook failed ${res.status}: ${await res.text().catch(() => '')}`);
  } catch (e) {
    console.error(`[coach] webhook error: ${e.message}`);
  }
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm' };

// トップ営業ベンチマーク（本番はチームのトップN平均を日次更新。SPEC §7）
const BENCHMARK = { targetPings: 100, homeResponseRate: 35, conversationRate: 20, averageConversationSeconds: 55, averageRebuttalCount: 1.8, appointmentRate: 3.5, openingQuestionRate: 80 };

// Phase 1：セッションはメモリ保持（本番はDB/オブジェクトストレージへ）
const SESSIONS = new Map();

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((r, j) => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); req.on('error', j); });

/* ---------- 認証ヘルパー ---------- */
const COOKIE = 'rk_session';
function parseCookies(req) {
  const out = {}; (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); });
  return out;
}
function setSessionCookie(req, res, token) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? ' Secure;' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/;${secure} Max-Age=${7 * 86400}`);
}
function clearSessionCookie(res) { res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`); }
/** リクエストのJSON本文を読む（既存の読み方に合わせた小さなヘルパー） */
async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return null; }
}
function currentUser(req) {
  const s = verifySession(parseCookies(req)[COOKIE]);
  if (!s) return null;
  const u = getDb().users[s.username];
  return u ? { username: u.username, name: u.name, role: u.role, repId: u.repId, corp: u.corp || null, viaPortal: !!u.viaPortal, trainKind: u.trainKind || 'new' } : null;
}
// LINEコールバックURL（未設定ならリクエストのホストから組み立て）
function lineCallback(req) {
  if (LINE_CALLBACK) return LINE_CALLBACK;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}/api/line/callback`;
}
// 取引終了の会社の人か（判定の正本は lib/exclude.mjs・lib/cyzen.mjs）。配信・連携の宛先から外すのに使う。
const isGoneUser = (u) => !!u && cyzen.isExcludedPerson({ code: u.repId, name: u.name, corp: u.corp });
// repId または氏名から該当ユーザー(rep)を探す。サーバー間の自動取り込みで本人のマイページに紐付けるため。
function findRepUser(repId, name) {
  const users = getDb().users || {};
  const norm = (s) => String(s || '').replace(/\s+/g, '').normalize('NFKC');
  for (const [username, u] of Object.entries(users)) {
    if (repId && u.repId && String(u.repId) === String(repId)) return { username, name: u.name };
    if (name && u.name && norm(u.name) === norm(name)) return { username, name: u.name };
  }
  return null;
}
// 重複しないユーザー名を作る（LINE表示名ベース）
function uniqueUsername(db, base) {
  let u = base || 'LINEユーザー', n = 1;
  while (db.users[u]) u = `${base}_${++n}`;
  return u;
}
/* ---------- Fit Founderポータルからの本人引き継ぎ（?rk=...） ----------
   ポータルでLINEログイン＋本人選択を終えた人がアプリを開くとURLに ?rk= が付く。
   共有秘密(RUMINA_SSO_SECRET)でHMAC検証し、通れば鬼教官側も本人としてログイン済みにする。
   ポータルの名簿を通っている＝実在の営業マンが確定しているので、承認待ちにはしない。 */
function verifyRkToken(token) {
  if (!token || !SSO_SECRET) return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const body = token.slice(0, i), sig = token.slice(i + 1);
  const expected = createHmac('sha256', SSO_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!payload.exp || new Date().getTime() > payload.exp) return null;   // 10分で失効
  if (!payload.lineId && !payload.driver) return null;
  return payload;
}
/** ポータルに「このLINE userIdは誰か」を聞く（本人選択まで済んだ人だけ返る）。
    LINEの表示名はニックネームのことが多く、それでアカウントを作ると
    cyzenの担当者とも名簿とも一生紐付かない。名寄せの正本はポータル側にある。 */
async function nameFromPortal(lineId) {
  if (!PORTAL_URL || !BOT_API_SECRET || !lineId) return null;
  try {
    const u = `${PORTAL_URL}/api/line/whoami?secret=${encodeURIComponent(BOT_API_SECRET)}&lineId=${encodeURIComponent(lineId)}`;
    const r = await fetch(u);
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.found && j.name ? { name: j.name, corp: j.corp || null } : null;
  } catch (e) { console.error('[line] ポータル照会に失敗:', e.message); return null; }
}

/** rkのlineId／氏名で既存ユーザーを探し、無ければ作る。見つかった場合はlineIdを補完する。 */
function userFromRk(rk) {
  const db = getDb();
  let user = rk.lineId ? Object.values(db.users).find(u => u.lineId === rk.lineId) : null;
  if (!user && rk.driver) {
    const norm = s => String(s || '').replace(/\s+/g, '').normalize('NFKC');
    // 氏名一致で拾うのは「まだ誰のLINEとも紐付いていないアカウント」だけ。
    // 既に別のlineIdが入っているアカウントは同姓同名の別人の可能性があるので触らない。
    user = Object.values(db.users).find(u => !u.lineId &&
      (norm(u.name) === norm(rk.driver) || norm(u.username) === norm(rk.driver)));
    if (user && rk.lineId) { user.lineId = rk.lineId; save(); }   // 既存アカウントに紐付け
  }
  if (!user) {
    const uname = uniqueUsername(db, (rk.driver || 'LINEユーザー').trim());
    user = { username: uname, name: (rk.driver || uname).trim(), role: 'rep', repId: null,
             lineId: rk.lineId || null, corp: rk.corp || null, isModel: false, pending: false, viaPortal: true };
    db.users[uname] = user; save();
  } else if (user.pending) { user.pending = false; save(); }   // ポータル経由なら承認待ちを解除
  if (rk.corp && user.corp !== rk.corp) { user.corp = rk.corp; save(); }   // 所属会社をポータル値で更新
  // 新人か、経験者の立て直しか。画面の言い回しだけが変わる（研修の中身と合否は同じ）
  if (rk.kind && user.trainKind !== rk.kind) { user.trainKind = rk.kind; save(); }
  // cyzen行動量を出せるよう、repId(=cyzenコード)を氏名から補完する
  if (!user.repId) { const code = cyzen.codeByName(user.name); if (code) { user.repId = code; save(); } }
  return user;
}

// 登録済みの「成功モデル」基準（未登録なら undefined → pipeline側の初期MODEL_TALK）
function modelTalk() {
  const m = getDb().model;
  return (m && Array.isArray(m.profile) && m.profile.length) ? m.profile : undefined;
}
/* cyzen照合：営業コード(repId=cyzenユーザーコード)と稼働日から、その日の行動量を引く。
   その日の記録が無ければ直近の最活動日にフォールバック（PoC表示用。exact=falseで明示）。 */
function cyzenForRep(repId, date) {
  if (!cyzen.ready() || !repId) return null;
  let rec = cyzen.dayActivity(repId, date), exact = true;
  if (!rec) { rec = cyzen.bestDay(repId); exact = false; }
  if (!rec) return null;
  return {
    matched: true, exact, code: repId, name: rec.name, attr: rec.attr,
    date: rec.date, requestedDate: date,
    visits: rec.visitsSelf, apo: rec.apo, shodan: rec.shodan, seiyaku: rec.seiyaku, haisen: rec.haisen,
    visitStamp: rec.visitStamp, gpsStamp: rec.gpsStamp,
    workStart: rec.workStart, workEnd: rec.workEnd,
  };
}
// 解析コンテキストにcyzenの確定値を足す（分母＝訪問件数、アポ数）
function withCyzen(ctx, repId, date) {
  const c = cyzenForRep(repId, date);
  if (!c) return ctx;
  return {
    ...ctx,
    cyzen: c,
    confirmedPings: c.visits > 0 ? c.visits : undefined,
    crmAppointmentCount: c.apo > 0 ? c.apo : ctx.crmAppointmentCount,
  };
}

// 録音・解析への同意が最新版で取得済みか
function hasConsent(me) {
  if (!me) return false;
  const c = getDb().consents[me.username];
  return !!(c && c.version === CONSENT_VERSION && c.agree !== false);
}
// LINE bot 個別コーチング用の要約（最新測定から伸びしろと一言処方を作る）
function coachContext(user, sub) {
  const a = (sub && sub.analysis) || {};
  const tf = a.talkFidelity || {};
  const w = tf.weakest || null;
  const grade = tf.overall != null ? (tf.overall >= 90 ? 'A' : tf.overall >= 70 ? 'B' : tf.overall >= 50 ? 'C' : 'D') : null;
  const message = w
    ? `${user.name}さんの直近の診断：総合再現率${tf.overall}%（判定${grade}）。いちばんの伸びしろは「${w.key}」（あなた${w.repRate}% / モデル${w.modelRate}%）。今日はここだけ意識：${w.tip}`
    : `${user.name}さんの直近スコアは${a.coachScore != null ? a.coachScore + '点' : '未測定'}。まずは会話が成立した訪問を増やしていきましょう。`;
  return {
    found: true, name: user.name, repId: user.repId || null, at: sub ? sub.at : null,
    latest: sub ? {
      date: a.date || null, coachScore: a.coachScore ?? null, overall: tf.overall ?? null, grade,
      weakest: w ? { key: w.key, repRate: w.repRate, modelRate: w.modelRate, tip: w.tip } : null,
      appointmentRate: a.appointmentRate ?? null, totalPings: a.totalPings ?? null,
    } : null,
    message,
  };
}
// 本人のcyzenコードを解決（repId＝cyzenコード、無ければ氏名から）
function myCyzenCode(user) {
  if (!user) return null;
  const u = getDb().users[user.username]; if (!u) return null;
  let code = u.repId;
  if (!code && cyzen.ready()) { code = cyzen.codeByName(u.name); if (code) { u.repId = code; save(); } }
  return code || null;
}
// Today/Me ダッシュボード一式（cyzen＋目標＋Momentum＋学習）を1回で返す
function myDashboard(user) {
  const code = myCyzenCode(user);
  const goal = fieldos.getGoal(user.username);
  const learnRate = fieldos.learnRate(user.username);
  const out = {
    name: user.name, role: user.role,
    goal: goal || { visits: 50, apo: null },
    cyzen: null, today: null, trend: null, streak: 0,
    momentum: null, xp: fieldos.totalXp(user.username), dueReviews: fieldos.dueReviews(user.username).length,
  };
  if (code && cyzen.ready()) {
    const cz = cyzen.personSummary(code);
    out.cyzen = cz && !cz.empty ? cz : null;
    out.today = cyzen.personToday(code);
    const tr = cyzen.trends({ recentDays: 7 });
    out.trend = tr.ready ? (tr.rows.find(r => r.code === code) || null) : null;
    out.streak = cyzen.personStreak(code, 1);
    // Momentumの基準もトップ画面と同じ「トップの1日」に揃える（個人の目標設定は廃止済み）
    let std = null;
    try { const b = topPerformer(30); if (b) std = { visits: b.visitsPerDay, apoRate: b.apoRate }; } catch (e) {}
    out.momentum = fieldos.momentum(out.cyzen, user.username, learnRate, std);
    // 自己ベスト（今週の伸び）を1日1回だけ通知
    if (out.trend && out.trend.deltaVpd >= 3 && fieldos.getNotifSettings(user.username).pace) {
      fieldos.pushNotif(user.username, { type: 'selfbest', title: '今週、伸びています', body: `訪問/日 ${out.trend.recVpd}件（先週比 ${out.trend.growth == null ? 'NEW' : '+' + out.trend.growth + '%'}）`, link: 'league' }, 'selfbest');
    }
  }
  return out;
}

// Next Best Action（最大3件・理由つき）と Today集約
async function todayPayload(user) {
  const d = myDashboard(user);
  const target = (d.goal && d.goal.visits) || 50;
  const tv = d.today ? d.today.visits : 0;
  const remain = Math.max(0, target - tv);
  // 達成予測（現在ペースの外挿・簡易）
  let forecast = null;
  if (d.today && d.today.workStart && tv > 0 && remain > 0) {
    const startH = +d.today.workStart.slice(11, 13) + (+d.today.workStart.slice(14, 16)) / 60;
    const nowH = new Date().getHours() + new Date().getMinutes() / 60;
    const rate = tv / Math.max(0.5, nowH - startH);   // 件/時
    if (rate > 0) { const eta = nowH + remain / rate; const eh = Math.floor(eta), em = Math.round((eta - eh) * 60); if (eh < 24) forecast = { etaText: `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}見込み`, rate: +rate.toFixed(1) }; }
  }
  // AIコーチは本人×日で1回だけ生成（キャッシュ）。Claude/Vertex呼び出しのコスト抑制。
  let coach = null;
  if (d.cyzen) {
    const today = new Date().toISOString().slice(0, 10);
    const cached = fieldos.getInsight(user.username);
    if (cached && cached.day === today && cached.coach) coach = cached.coach;
    else { coach = await providers.aiCoach.coach({ visitsPerDay: d.cyzen.visitsPerDay, apoRate: d.cyzen.apoRate, closeRate: d.cyzen.closeRate }); fieldos.setInsight(user.username, coach); }
  }
  return { date: new Date().toISOString().slice(0, 10), ...d, forecast, aiCoach: coach, syncStatus: { source: cyzen.currentSource(), lastIngest: lastIngest.at || null } };
}

// 診断ログを永続化（1録音=1レコード。文字起こし全文・訪問明細・KPIを保存）
function persistReport(id, result, userName) {
  const a = result.analysis || {};
  saveReport({
    id, at: new Date().toISOString(),
    salesRepName: a.salesRepName || null, date: a.date || null,
    source: result.source || 'whisper',
    coachScore: a.coachScore ?? null,
    overall: a.talkFidelity ? a.talkFidelity.overall : null,
    pingCount: Array.isArray(result.pings) ? result.pings.length : null,
    audio: result.source === 'plaud' ? 'none' : (result.audioRetained === false ? 'purged' : 'kept'),
    user: userName || null,
    analysis: a, pings: result.pings || [], transcript: result.transcript || [],
  });
}

// 研修の問題バンクを投入（既にある問題は触らない。全問 verifiedBy 未設定＝出題されない）
(function seedTraining() {
  // 何も変わらなかった時も件数は出す。出ないと「投入されたのか」を外から確かめられない。
  try { const r = training.seedQuestions(); console.log(`✓ 研修の問題：合計${r.total}問（新規${r.seeded}／更新${r.updated}／開放${r.opened || 0}）`); }
  catch (e) { console.error('研修seed失敗:', e.message); }
  try { const v = lessons.seedVideos(); if (v.added) console.log(`✓ 教材に動画を${v.added}本投入（公式チャンネルのみ）`); }
  catch (e) { console.error('研修seed失敗:', e.message); }
  // 社内の運用に依る記載18問は、2026-10-02 オーナー指示で現状のまま了承。一度だけ反映する。
  try {
    const db = store.getDb();
    db.training ||= {};
    if (!db.training.ownerAcceptedAt) {
      const r = training.acceptOwnerChecks('system', 'オーナー', '2026-10-02 指示：現状の記載のままで了承');
      db.training.ownerAcceptedAt = new Date().toISOString();
      store.save();
      console.log(`✓ 社内の運用に依る記載 ${r.count}問を「現状のまま了承」に（確認事項は履歴に残す）`);
    }
  } catch (e) { console.error('了承の反映に失敗:', e.message); }

  // AI先生がつながるかも1回だけ確かめる（未設定のときは画面に「設定が必要」と出す）
  sensei.selfTest().then(r => console.log(r.ok ? `✓ AI先生につながりました（${r.model}）` : `⚠ AI先生が使えません：${r.why}`))
    .catch(e => console.warn('[sensei] 自己確認で例外:', e.message));

  // 口頭試問の採点が本当につながるかを1回だけ確かめる（モデル名の間違いをここで出す）
  oral.selfTest().then(r => console.log(r.ok ? `✓ 口頭試問の採点につながりました（${r.model}）` : `⚠ 口頭試問の採点が使えません：${r.why}`))
    .catch(e => console.warn('[oral] 自己確認で例外:', e.message));
})();

/* 管理側の役割。教材を段で止めない範囲。lib/training.mjs の studyReach と同じ線。 */
const MANAGE_ROLES = ['owner', 'manager', 'trainer', 'admin'];

// 起動時：ownerが居なければ管理者アカウントを1つseed（＝モデル営業マン。既定は owner）
(function seedOwner() {
  const db = getDb();
  if (Object.keys(db.users).length) return;
  const username = process.env.OWNER_USER || 'owner';
  const pw = process.env.OWNER_PASSWORD || 'rumina2026';
  const { salt, hash } = hashPassword(pw);
  db.users[username] = { username, name: username, role: 'owner', repId: 'owner', salt, hash, isModel: true };
  save();
  console.log(`✓ 初期オーナー作成：ユーザー名「${username}」／初期パスワード「${pw}」（本番はOWNER_PASSWORDで指定・変更を）`);
})();

/* デモ/動作確認用アカウント test/test。DISABLE_TEST_USER=on で無効化。

   **role は rep（営業）にする。owner にしてはいけない。**
   このアプリは実在の営業マン464人の氏名・訪問数・アポ数・成約率・LINE名寄せ・
   録音の文字起こしを持っている。誰でも当てられる合言葉に管理者権限を付けると、
   URLを知っている人全員がそれを見られる状態になる。
   repなら研修の段しか開かないので、見えるのは研修画面だけ＝個人データは出ない。
   それでも管理画面を見せたい時だけ TEST_USER_ROLE=owner を明示的に立てる。 */
(function seedTest() {
  if (/^(1|true|yes|on)$/i.test(process.env.DISABLE_TEST_USER || '')) return;
  const db = getDb();
  const role = /^owner$/i.test(process.env.TEST_USER_ROLE || '') ? 'owner' : 'rep';
  const cur = db.users['test'];
  if (cur) {
    // 既に owner で作られている本番がある。権限だけ落とす（作り直さない＝履歴を消さない）。
    if (cur.role !== role) {
      cur.role = role; save();
      console.log(`✓ テストアカウントの権限を ${role} に変更（TEST_USER_ROLE で切替）`);
    }
    return;
  }
  const { salt, hash } = hashPassword('test');
  db.users['test'] = { username: 'test', name: 'テスト', role, repId: null, salt, hash, isModel: false };
  save();
  console.log(`✓ テストアカウント作成：test / test（役割 ${role}・本番運用前に無効化推奨 DISABLE_TEST_USER=on）`);
})();

/* 画面確認用のアカウント。CHECK_USER と CHECK_PASSWORD の両方を入れたときだけ作る。

   test/test は誰でも当てられる合言葉なので rep（研修の1段目だけ）に絞ってある。
   そのため本番の画面で全37章の図を見て確かめることができなかった。
   確認用はこれとは別に、推測できないパスワードで1つ作る。

   役割は trainer。owner にしない。
   このアプリは実在の営業マンの氏名・訪問数・アポ数・成約率・録音の文字起こしを持つ。
   画面を見て確かめるのに管理者権限は要らない。trainer なら教材と勉強コーナーは
   全部開くが、名簿や個人の数値の画面は開かない。

   isCheck を立てて、研修の名簿（roster）からは外す。受験していない人が
   「10日止まっている人」として管理画面に並ぶと、数え方が狂う。 */
(function seedCheckUser() {
  const uname = String(process.env.CHECK_USER || '').trim();
  const pw = String(process.env.CHECK_PASSWORD || '');
  if (!uname || !pw) return;
  if (pw.length < 12) { console.warn('⚠ CHECK_PASSWORD が短すぎます（12文字以上）。確認用アカウントは作りません。'); return; }
  const db = getDb();
  const role = MANAGE_ROLES.includes(process.env.CHECK_ROLE || '') ? process.env.CHECK_ROLE : 'trainer';
  const { salt, hash } = hashPassword(pw);
  const cur = db.users[uname];
  if (cur) {
    // 既にある。パスワードと役割だけ合わせる（作り直さない）
    cur.salt = salt; cur.hash = hash; cur.role = role; cur.isCheck = true; save();
    console.log(`✓ 確認用アカウントを更新：${uname}（役割 ${role}）`);
    return;
  }
  db.users[uname] = { username: uname, name: '画面確認用', role, repId: null, salt, hash, isModel: false, isCheck: true };
  save();
  console.log(`✓ 確認用アカウント作成：${uname}（役割 ${role}・パスワードは CHECK_PASSWORD）`);
})();

/* 歩行集計が「ファイルはあるが中身が空」なのかを、healthから一目で分かるようにする。
   walkReady は存在確認しかしていないので、実際に何名ぶん貯まっているかを添える。 */
// エリア別アポが貯まっているかを、エリア名を出さずに件数だけで示す
function hotAreaStat() {
  try { const h = walkIngest.hotAreas({ days: 30, top: 1 }); return { areas: h.count, apo30d: h.totalApo, topApo: h.rows[0] ? h.rows[0].apo : 0 }; }
  catch (e) { return null; }
}
function walkStat() {
  try {
    if (!walkIngest.ready()) return null;
    const jd = new Date(Date.now() + 9 * 3600 * 1000);
    const ym = jd.getUTCFullYear() + '-' + String(jd.getUTCMonth() + 1).padStart(2, '0');
    const m = walkIngest.monthStats(ym);
    const c = walkIngest.careerStats();
    return { ym, month: m.ready ? m.count : 0, monthKm: m.totalWalkKm || 0,
             career: c.ready ? c.count : 0, careerKm: c.totalWalkKm || 0,
             since: c.since || null, updatedAt: m.updatedAt || null };
  } catch (e) { return { error: String(e.message || e).slice(0, 80) }; }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = decodeURIComponent(url.pathname);

  try {
    // ---------- ポータルからの本人引き継ぎ ----------
    // URLに ?rk= が付いていたら本人として即ログインし、rkを外して同じ画面へ送り直す。
    // （rkはURL＝履歴やリファラに残るため、Cookieに移し替えて以後は使わない）
    if (url.searchParams.has('rk') && !path.startsWith('/api/')) {
      const rk = verifyRkToken(url.searchParams.get('rk'));
      url.searchParams.delete('rk');
      const clean = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams : '');
      if (rk) {
        const user = userFromRk(rk);
        setSessionCookie(req, res, signSession({ username: user.username, role: user.role }));
      }
      res.writeHead(302, { Location: clean || '/' });
      return res.end();
    }

    // ---------- API ----------
    if (path.startsWith('/api/')) {
      /* 研修を通していない人に、現場のデータを返さない。
         画面のナビを閉じるだけでは、APIを直接叩けば同じものが取れてしまう。
         「合格するまで現場に出さない」を、見た目ではなくデータの側で守る。
         ここを通ってよいのは、認証まわりと研修そのもの、本人の情報だけ。 */
      /* 止めるのは**他人の現場データ**だけ。画面の土台（自分の情報・通知・同意・教材）まで
         止めると、研修画面そのものが403だらけで動かなくなる（一度それで壊した）。 */
      const FIELD_ONLY = [
        '/api/cyzen/', '/api/today/', '/api/weekly/', '/api/rec/', '/api/coach/',
        '/api/buildup', '/api/team/', '/api/apocoach', '/api/walk', '/api/hot',
        '/api/dispatch/plan', '/api/dispatch/run', '/api/reps', '/api/issues',
      ];
      const meGate = GATE_API ? currentUser(req) : null;
      if (meGate && meGate.role !== 'owner' && FIELD_ONLY.some(p2 => path === p2 || path.startsWith(p2))) {
        let stage = 'start';
        try { stage = training.stageOf(meGate.username); } catch (e) {}
        if (stage !== 'field') {
          return json(res, 403, {
            error: '研修を通すまでは、この内容は見られません。',
            stage, gate: 'training',
          });
        }
      }
      // 健康チェック（APIキーの有無を返す。UIが実接続可否を判定）
      if (path === '/api/health') return json(res, 200, { ok: true, cyzenUserKeys: globalThis.__cyzenUserKeys || null, whisperReady: !!API_KEY, model: MODEL, lineLoginReady: LINE_READY, consentVersion: CONSENT_VERSION, audioPurge: PURGE_AUDIO, botApiReady: !!BOT_API_SECRET, cyzenReady: cyzen.ready(), cyzenApiReady: cyzenApi.ready(), walkReady: walk.ready() || walkIngest.ready(), walkSource: walkIngest.ready() ? 'api' : (walk.ready() ? 'csv' : 'none'), walkStat: walkStat(), walkLastRun: lastWalkRun, hotAreaStat: hotAreaStat(), ssoReady: !!SSO_SECRET, trainingQuestions: (() => { try { return training.questionStats().total; } catch (e) { return null; } })(), oral: (() => { try { return training.oralStatus(); } catch (e) { return null; } })(), dispatch: (() => { try { return dispatch.config(); } catch (e) { return null; } })(), univafit: (() => { try { return univafit.config(); } catch (e) { return null; } })(), slackPush: (() => { try { return slackpush.config(); } catch (e) { return null; } })(), invite: (() => { try { return invite.config(); } catch (e) { return null; } })(), sensei: (() => { try { return { ready: sensei.ready(), grader: sensei.selfTestResult(), sources: sensei.sourceList().length, ...sensei.stats() }; } catch (e) { return null; } })(),
        critiqueReady: critiqueReady(), ingestReady: !!INGEST_SECRET,
        cyzenSource: cyzen.currentSource(), cyzenLastIngest: lastIngest.at ? { at: lastIngest.at, ok: lastIngest.ok, note: lastIngest.note } : null,
        sttProvider: STT, deepgramReady: deepgram.ready(), diarizationReady: STT === 'deepgram' && deepgram.ready(), scoreReady: scoreReady(),
        roleplayReady: deepgram.ready() && persona.ready(), roleplayModel: persona.model(),
        // ポータルと同じ共有秘密かを、値を出さずに突き合わせるための指紋（固定文字列のHMAC先頭12桁）
        ssoFingerprint: SSO_SECRET ? createHmac('sha256', SSO_SECRET).update('rumina-sso-fingerprint-v1').digest('hex').slice(0, 12) : null });

      /* cyzen APIの疎通確認。グループ取得が通れば認証・company_idとも正しい。
         キーの値は返さない（設定できているかどうかだけ返す）。 */
      if (path === '/api/cyzen/api-test' && req.method === 'GET') {
        const meAt = currentUser(req);
        const okAt = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okAt && (!meAt || meAt.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (url.searchParams.get('probe') === '1') return json(res, 200, await cyzenApi.probe());
        return json(res, 200, { ...cyzenApi.info(), ping: await cyzenApi.ping() });
      }

      // cyzen連携の状態（ログインで閲覧可）。取り込み診断はowner専用で付ける。
      if (path === '/api/cyzen/status' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me) return json(res, 401, { error: 'ログインが必要です' });
        const st = cyzen.status();
        if (me.role === 'owner') st.lastIngest = lastIngest.at ? lastIngest : null;
        return json(res, 200, st);
      }

      // cyzen CSVアップロード（owner専用）：kind=user|history|report
      if (path === '/api/cyzen/upload' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const kind = url.searchParams.get('kind') || 'report';
        const raw = decodeURIComponent(req.headers['x-file-name'] || 'upload.csv');
        const safe = raw.replace(/[\/\\]/g, '_');
        const dir = cyzen.ensureDir();
        const dest = kind === 'user' ? join(dir, 'user-master.csv')
          : kind === 'history' ? join(dir, 'action-history.csv')
          : join(dir, 'report', safe.toLowerCase().endsWith('.csv') ? safe : safe + '.csv');
        await streamPipeline(req, createWriteStream(dest));
        const st = cyzen.reload();
        return json(res, 200, { ok: true, kind, saved: safe, status: st });
      }

      // cyzenデータの再読込（owner専用）
      if (path === '/api/cyzen/reload' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        return json(res, 200, cyzen.reload());
      }

      // cyzen APIから今すぐ取り込み（owner専用・手動確認用）。安全弁つき。
      if (path === '/api/cyzen/ingest' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const r = await runLiveIngest();
        return json(res, 200, r);
      }

      // 全営業KPI一覧＋教育セグメント（owner専用）
      /* 行動量ダイジェスト（LINE配信用）。LINE Botからサーバー間で叩く想定。
         ownerのログインでも取得可。dry=1 で文面だけ確認できる。 */
      if (path === '/api/cyzen/digest' && req.method === 'GET') {
        const meD = currentUser(req);
        const okSecret = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okSecret && (!meD || meD.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ok: false, error: 'cyzenのデータが未取込です' });
        const d = await buildDigest();
        return json(res, 200, d);
      }

      /* 個別コーチング文面（本人へのDM用）。owner または合言葉。
         ここでは**生成のみ**。送信は上長の確認を経てから行う（自動送信しない）。 */
      if (path === '/api/cyzen/coach-dm' && req.method === 'GET') {
        const meC = currentUser(req);
        const okS = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okS && (!meC || meC.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ok: false, error: 'cyzenのデータが未取込です' });
        return json(res, 200, buildPersonalMessages({ all: url.searchParams.get('all') === '1' }));
      }

      /* 個別コーチング文面：アポ版（訪問はあるのにアポが取れていない人向け）。owner または合言葉。
         ここでは**生成のみ**。送信は上長の確認を経てから行う（自動送信しない）。 */
      if (path === '/api/cyzen/coach-dm-apo' && req.method === 'GET') {
        const meA2 = currentUser(req);
        const okA2 = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okA2 && (!meA2 || meA2.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ok: false, error: 'cyzenのデータが未取込です' });
        return json(res, 200, buildApoMessages({ all: url.searchParams.get('all') === '1' }));
      }

      /* アポコーチ確認（owner専用）：kintone照合済みの最終リストをポータルから引いて返す。
         成約照合はkintoneを持つポータルが正本。鬼教官はそれを表示するだけ。 */
      if (path === '/api/cyzen/apo-coach-view' && req.method === 'GET') {
        const meAV = currentUser(req);
        if (!meAV || meAV.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        if (!PORTAL_URL || !BOT_API_SECRET) return json(res, 200, { ok: false, error: 'ポータル連携が未設定です' });
        try {
          const r = await fetch(`${PORTAL_URL}/api/cyzen/apo-coach?secret=${encodeURIComponent(BOT_API_SECRET)}`);
          if (!r.ok) return json(res, 200, { ok: false, error: 'ポータルから取得できませんでした（' + r.status + '）' });
          return json(res, 200, await r.json());
        } catch (e) {
          return json(res, 200, { ok: false, error: 'ポータルへの接続に失敗しました' });
        }
      }

      /* AIロープレ①：営業の1ターン音声を文字起こし（Deepgram）。ログイン必須。
         音声はその場で一時ファイルにし、返したら即削除する（保存しない＝本人の練習）。 */
      if (path === '/api/roleplay/stt' && req.method === 'POST') {
        const meR = currentUser(req);
        if (!meR) return json(res, 401, { error: 'ログインが必要です' });
        if (!deepgram.ready()) return json(res, 200, { ok: false, error: '音声認識が未設定です' });
        const body = await readJson(req);
        if (!body || !body.audio) return json(res, 400, { error: 'audio が必要です' });
        const ext = String(body.ext || 'webm').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'webm';
        const dir = join(UPLOAD_DIR, 'roleplay'); await mkdir(dir, { recursive: true });
        const p = join(dir, `rp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
        try {
          await writeFile(p, Buffer.from(body.audio, 'base64'));
          // ロープレは単一話者の短い一言。話者分離・発話まとめを外して速く＆短文の精度を上げる（用語ブーストは残す）。
          const segs = await deepgram.transcribe({ path: p, offsetSec: 0 }, { lang: 'ja', diarize: false, utterances: false });
          const text = (segs || []).map(s => s.text).join(' ').replace(/\s+/g, ' ').trim();
          return json(res, 200, { ok: true, text });
        } catch (e) {
          console.warn('[roleplay stt]', e.message);
          return json(res, 200, { ok: false, error: '文字起こしに失敗しました' });
        } finally { rm(p, { force: true }).catch(() => {}); }
      }

      /* AIロープレ②：お客様役（Claude）の返答。ログイン必須。採点は別（決定論）。 */
      if (path === '/api/roleplay/reply' && req.method === 'POST') {
        const meR2 = currentUser(req);
        if (!meR2) return json(res, 401, { error: 'ログインが必要です' });
        if (!persona.ready()) return json(res, 200, { ok: false, error: 'AIお客様が未設定です' });
        const body = await readJson(req) || {};
        const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
        const reply = await persona.customerReply({
          ctype: body.ctype || '警戒',
          persona: typeof body.persona === 'string' ? body.persona : undefined,
          difficulty: typeof body.difficulty === 'string' ? body.difficulty : undefined,
          product: typeof body.product === 'string' ? body.product : undefined,
          history, salesText: String(body.salesText || '').slice(0, 1000),
          drill: typeof body.drill === 'string' ? body.drill : undefined,
        }).catch(() => null);
        if (!reply) return json(res, 200, { ok: false, error: '返答の生成に失敗しました' });
        return json(res, 200, { ok: true, reply });
      }

      /* AIロープレ：返答生成と音声合成を1本のストリームで返す（会話のテンポ用）。
         返答を最後まで待たず、1文できた瞬間からその文の声を流し始める。往復も1回で済む。
         形式＝[1byte種別][4byte長さ(BE)][中身] の繰り返し。
           1=文字(JSON {sentence})  2=音声(PCM 16bit LE 24kHz mono)  3=異常(JSON {error})  4=終了(JSON {text,audio}) */
      if (path === '/api/roleplay/say' && req.method === 'POST') {
        const meSay = currentUser(req);
        if (!meSay) return json(res, 401, { error: 'ログインが必要です' });
        if (!persona.ready()) return json(res, 200, { ok: false, error: 'AIお客様が未設定です' });
        const b = await readJson(req) || {};
        const vqS = String(b.voice || '');
        const voiceS = /^[a-z0-9-]{2,40}$/i.test(vqS) ? vqS : 'aura-2-izanami-ja';
        const dgKeyS = process.env.DEEPGRAM_API_KEY || '';

        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        try { res.flushHeaders(); } catch (e) {}   // 本文を待たずに頭を出す（ブラウザが即この経路に確定できる）
        const writeBuf = async (buf) => { if (!res.write(buf)) await new Promise(rs => res.once('drain', rs)); };
        const frame = async (type, payload) => {
          const head = Buffer.alloc(5); head[0] = type; head.writeUInt32BE(payload.length, 1);
          await writeBuf(head); await writeBuf(payload);
        };
        const frameJson = (type, obj) => frame(type, Buffer.from(JSON.stringify(obj)));
        // 1文ぶんの声を作って、届いたそばから流す（PCMなのでブラウザ側の復号待ちが無い）。
        const speakPcm = async (text) => {
          if (!dgKeyS) return false;
          try {
            const r = await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voiceS)}&encoding=linear16&sample_rate=24000&container=none`, {
              method: 'POST', headers: { Authorization: `Token ${dgKeyS}`, 'content-type': 'application/json' }, body: JSON.stringify({ text }),
            });
            if (!r.ok || !r.body) { console.warn('[roleplay say] tts', r.status, (await r.text().catch(() => '')).slice(0, 120)); return false; }
            const rd = r.body.getReader();
            for (;;) { const { done, value } = await rd.read(); if (done) break; if (value && value.length) await frame(2, Buffer.from(value)); }
            return true;
          } catch (e) { console.warn('[roleplay say] tts', e.message); return false; }
        };

        // 生成（書けたそばから文に切り出す）と 読み上げ（順番に流す）を並行させる。
        const queue = []; let llmDone = false, wake = null, full = '';
        const push = (s) => { queue.push(s); if (wake) { wake(); wake = null; } };
        const gen = (async () => {
          let acc = '';
          try {
            for await (const d of persona.customerReplyStream({
              ctype: b.ctype || '警戒',
              persona: typeof b.persona === 'string' ? b.persona : undefined,
              difficulty: typeof b.difficulty === 'string' ? b.difficulty : undefined,
              product: typeof b.product === 'string' ? b.product : undefined,
              history: Array.isArray(b.history) ? b.history.slice(-20) : [],
              salesText: String(b.salesText || '').slice(0, 1000),
              drill: typeof b.drill === 'string' ? b.drill : undefined,
            })) {
              acc += d; full += d;
              let m;
              while ((m = acc.match(/^[\s\S]*?[。．！？!?…]+/))) { const s = m[0]; acc = acc.slice(s.length); if (s.trim()) push(s.trim()); }
            }
          } catch (e) { console.warn('[roleplay say] gen', e.message); }
          if (acc.trim()) push(acc.trim());
          llmDone = true; if (wake) { wake(); wake = null; }
        })();

        let first = true, audioOk = false, said = '';
        try {
          for (;;) {
            if (!queue.length) { if (llmDone) break; await new Promise(rs => { wake = rs; }); continue; }
            let s = queue.shift();
            // 先頭にラベルや(ト書き)が付くことがあるので落とす。customerReply と同じ後始末。
            if (first) { s = s.replace(/^(客|お客様|customer)\s*[:：]\s*/i, '').replace(/^（[^）]*）\s*/, '').trim(); first = false; }
            if (!s) continue;
            said += s;
            await frameJson(1, { sentence: s });
            if (await speakPcm(s)) audioOk = true;
          }
          await gen;
          if (!said.trim()) await frameJson(3, { error: '返答の生成に失敗しました' });
          await frameJson(4, { text: said.trim(), audio: audioOk });
        } catch (e) { console.warn('[roleplay say]', e.message); }
        res.end(); return;
      }

      /* AIロープレ：ストリーミング文字起こし用の短命トークン。
         ブラウザが直接 Deepgram の live WS に繋ぐための30秒トークンを発行（鍵は露出しない）。 */
      if (path === '/api/roleplay/stt-token' && (req.method === 'POST' || req.method === 'GET')) {
        const meST = currentUser(req);
        if (!meST) return json(res, 401, { error: 'ログインが必要です' });
        const dgKey = process.env.DEEPGRAM_API_KEY || '';
        if (!dgKey) return json(res, 200, { ok: false, error: '音声認識が未設定です' });
        warmUpVoice();   // 会話開始の合図。1言目が重くならないよう、裏で接続を温めておく。
        try {
          const r = await fetch('https://api.deepgram.com/v1/auth/grant', {
            method: 'POST', headers: { Authorization: `Token ${dgKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ ttl_seconds: 30 }),
          });
          if (!r.ok) { console.warn('[roleplay stt-token]', r.status); return json(res, 200, { ok: false, error: 'トークン発行に失敗しました' }); }
          const j = await r.json();
          return json(res, 200, { ok: true, access_token: j.access_token, expires_in: j.expires_in });
        } catch (e) { console.warn('[roleplay stt-token]', e.message); return json(res, 200, { ok: false, error: 'トークン発行に失敗しました' }); }
      }

      /* LINE未連携の内訳（owner）。名寄せで救える人と、本人の登録待ちの人を分ける。
         ポータル（名寄せの正本）に問い合わせて突き合わせる。判定はこちらで行う。 */
      if (path === '/api/line/unlinked-diag' && req.method === 'GET') {
        const meLD = currentUser(req);
        if (!meLD || meLD.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const t = await weekly.targets().catch(() => null);
        const names = t && t.ready ? (t.unreachable || []).map(x => x.name) : [];
        if (!PORTAL_URL || !BOT_API_SECRET) return json(res, 200, { ok: false, error: 'ポータル連携が未設定です', names });
        let portal = null;
        try {
          const r = await fetch(`${PORTAL_URL}/api/coach/unregistered-staff?secret=${encodeURIComponent(BOT_API_SECRET)}`);
          if (r.ok) portal = await r.json();
          else return json(res, 200, { ok: false, error: `ポータル応答 ${r.status}`, names });
        } catch (e) { return json(res, 200, { ok: false, error: e.message, names }); }
        // 空白と全半角の揺れを落として突き合わせる（ポータルの normName と同じ揃え方）
        const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, '').normalize('NFKC');
        const unregistered = new Set((portal.staff || []).map(x => norm(x.name)));
        const noLine = [], nameGap = [];
        for (const n of names) (unregistered.has(norm(n)) ? noLine : nameGap).push(n);
        return json(res, 200, {
          ok: true,
          portal: { roster: portal.total, registered: portal.registered, unregistered: portal.unregistered },
          total: names.length,
          noLine,      // 本人がまだLINEログイン／本人選択をしていない
          nameGap,     // ポータルには登録があるのに、名前で拾えていない＝名寄せで救える
        });
      }

      /* ---------- 初心者研修「営業解禁ゲート」 ---------- */
      /* 本人の研修ダッシュボード */
      if (path === '/api/training/overview' && req.method === 'GET') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, ...training.overview(meT.username) });
      }
      /* 受験開始。返す問題に正解は含まない。 */
      /* 必修教材（受験の前に読む）。確認が済んでいない問題は出さない。 */
      if (path === '/api/training/study' && req.method === 'GET') {
        const meS = currentUser(req); if (!meS) return json(res, 401, { error: 'ログインが必要です' });
        const st = Math.max(1, Math.min(4, +(url.searchParams.get('step') || 1)));
        // 自分が到達していない段の教材は出さない（順番に学ばせる）。
        // 管理側は止めない。1章だけ開く /api/training/lesson と同じ線にする。
        let un = 1; try { un = training.unlockedStep(meS.username); } catch (e) {}
        if (!MANAGE_ROLES.includes(meS.role) && st > un) return json(res, 403, { error: `STEP${un}を通すと開きます`, unlocked: un });
        return json(res, 200, training.study(st));
      }
      /* 教材の1章。到達していない段のものは出さない。 */
      if (path === '/api/training/lesson' && req.method === 'GET') {
        const meL = currentUser(req); if (!meL) return json(res, 401, { error: 'ログインが必要です' });
        const l = lessons.one(String(url.searchParams.get('code') || ''));
        if (!l) return json(res, 404, { error: '教材が見つかりません' });
        let un = 1; try { un = training.unlockedStep(meL.username); } catch (e) {}
        /* 管理側は段で止めない。誤り報告の調査と、教材そのものの確認に要る。
           以前は owner だけだったが、研修担当が新人の質問に答えるには
           自分がその段を合格していないと章を開けなかった。勉強コーナーの
           検索（studyReach）は既に管理側を通しているのに、章だけ開かないのは
           食い違い。ここも同じ線に揃える。 */
        if (!MANAGE_ROLES.includes(meL.role) && l.step > un) return json(res, 403, { error: `STEP${un}を通すと開きます` });
        // 参照資料は台帳から解決して返す（名前と更新日を画面に出すため）
        return json(res, 200, { ok: true, ...l, sources: sensei.sourcesOf(l.code) });
      }

      /* 章に動画を貼る・外す（owner専用）。どれを貼るかは会社が決めること。 */
      if (path === '/api/training/admin/lesson-video' && req.method === 'POST') {
        const meV = currentUser(req); if (!meV || meV.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readBody(req);
        let out;
        if (b.remove) out = lessons.removeVideo(String(b.code || ''), String(b.yt || ''));
        else {
          // 埋め込み禁止の動画があるので、貼る前に調べる。禁止ならリンク扱いで持つ。
          const id = lessons.videoId(String(b.url || ''));
          const emb = id ? await lessons.checkEmbeddable(id) : { embeddable: true };
          out = lessons.setVideo(String(b.code || ''), String(b.url || ''), b.title, { noEmbed: !emb.embeddable });
        }
        if (out.ok) training.audit(meV.username, null, b.remove ? 'lesson_video_remove' : 'lesson_video_add', { code: b.code });
        return json(res, 200, out);
      }
      /* 章の一覧（owner・動画を貼る画面用） */
      if (path === '/api/training/admin/lessons' && req.method === 'GET') {
        const meV = currentUser(req); if (!meV || meV.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const rows = [1, 2, 3].flatMap(st => lessons.forStep(st).map(l => ({
          code: l.code, step: st, title: l.title, videos: lessons.videosOf(l.code),
        })));
        return json(res, 200, { ok: true, rows });
      }

      /* 質問を出す／自分の質問を見る */
      if (path === '/api/training/ask' && req.method === 'POST') {
        const meA = currentUser(req); if (!meA) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readBody(req);
        return json(res, 200, training.ask(meA.username, b.kind, b.body));
      }
      if (path === '/api/training/ask' && req.method === 'GET') {
        const meA = currentUser(req); if (!meA) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, rows: training.myAsks(meA.username) });
      }
      if (path === '/api/training/admin/asks' && req.method === 'GET') {
        const meA = currentUser(req); if (!meA || meA.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, rows: training.askList({}) });
      }
      if (path === '/api/training/admin/asks' && req.method === 'POST') {
        const meA = currentUser(req); if (!meA || meA.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readBody(req);
        return json(res, 200, training.answerAsk(meA.username, b.id, b.answer));
      }

      if (path === '/api/training/start' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.start(meT.username, +b.step || 0));
      }
      /* 採点。合否・解説はここで初めて返す。 */
      if (path === '/api/training/grade' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.grade(meT.username, String(b.attemptId || ''), Array.isArray(b.answers) ? b.answers : []));
      }
      /* 社内の運用に依る記載を「現状のまま了承」にする（owner専用・あとから増えたとき用） */
      if (path === '/api/training/admin/accept-checks' && req.method === 'POST') {
        const meA = currentUser(req); if (!meA || meA.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        return json(res, 200, training.acceptOwnerChecks(meA.username, String(b.by || meA.name || 'オーナー'), String(b.note || '')));
      }
      /* 了承した記載の一覧（owner専用） */
      if (path === '/api/training/admin/accepted' && req.method === 'GET') {
        const meA = currentUser(req); if (!meA || meA.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { items: training.ownerAcceptedList() });
      }

      /* 章の確認問題（練習）。本試験の合否にも営業解禁にも効かない。 */
      /* 勉強コーナー：読める章を横断して探す */
      if (path === '/api/training/search' && req.method === 'GET') {
        const meX = currentUser(req); if (!meX) return json(res, 401, { error: 'ログインが必要です' });
        const q = String(url.searchParams.get('q') || '').slice(0, 120);
        return json(res, 200, { ok: true, q, rows: training.searchAll(meX.username, q, 12) });
      }
      /* 商材別カリキュラム */
      if (path === '/api/training/curricula' && req.method === 'GET') {
        const meC = currentUser(req); if (!meC) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, rows: training.curricula(meC.username) });
      }
      /* メーカーごとの特徴（早見）。中身は章と同じ段の縛りで出す */
      if (path === '/api/training/makers' && req.method === 'GET') {
        const meMk = currentUser(req); if (!meMk) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, rows: training.makers(meMk.username) });
      }
      /* 勉強コーナー：用語集 */
      if (path === '/api/training/glossary' && req.method === 'GET') {
        const meG = currentUser(req); if (!meG) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, rows: training.glossary(meG.username) });
      }
      if (path === '/api/training/lesson/quiz' && req.method === 'GET') {
        const meQ = currentUser(req); if (!meQ) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, training.lessonQuiz(meQ.username, String(url.searchParams.get('code') || '')));
      }
      if (path === '/api/training/lesson/quiz' && req.method === 'POST') {
        const meQ = currentUser(req); if (!meQ) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.gradeLessonQuiz(meQ.username, String(b.code || ''), Array.isArray(b.answers) ? b.answers : []));
      }
      /* 確認問題を1問だけ答え合わせ（練習・その場で解説を返す） */
      if (path === '/api/training/lesson/check' && req.method === 'POST') {
        const meC = currentUser(req); if (!meC) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.checkLessonAnswer(meC.username, String(b.code || ''), String(b.q || ''), String(b.choiceText || '')));
      }
      /* 章を読み終えた印 */
      if (path === '/api/training/lesson/read' && req.method === 'POST') {
        const meQ = currentUser(req); if (!meQ) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.markRead(meQ.username, String(b.code || '')));
      }

      /* AI先生。鍵はサーバーに置いたまま（画面には出さない）。
         失敗しても 200 で返す。教材の閲覧と確認問題を止めないため。 */
      if (path === '/api/training/sensei' && req.method === 'POST') {
        const meS = currentUser(req); if (!meS) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        // 到達していない段の章は使わせない（教材の閲覧と同じ線）
        const l = lessons.one(String(b.code || ''));
        if (!l) return json(res, 404, { error: '教材が見つかりません' });
        let un = 1; try { un = training.unlockedStep(meS.username); } catch (e) {}
        if (meS.role !== 'owner' && l.step > un) return json(res, 403, { error: 'この段の教材はまだ開いていません' });
        try {
          return json(res, 200, await sensei.run({ user: meS.username, code: String(b.code || ''), mode: String(b.mode || ''), question: String(b.question || '') }));
        } catch (e) {
          console.warn('[sensei]', e.message);
          return json(res, 200, { ok: false, why: 'AIにつながりませんでした。教材と確認問題はそのまま使えます。' });
        }
      }
      /* 理解チェックの採点（100点満点・練習）。正解はサーバにだけ置く。 */
      if (path === '/api/training/sensei/check' && req.method === 'POST') {
        const meK = currentUser(req); if (!meK) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, sensei.gradeCheck(meK.username, String(b.checkId || ''), Array.isArray(b.answers) ? b.answers : []));
      }
      /* AI先生の誤り報告。受け取るだけで返さない作りにしない（管理画面に出る）。 */
      if (path === '/api/training/sensei/report' && req.method === 'POST') {
        const meS = currentUser(req); if (!meS) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, sensei.report(meS.username, String(b.id || ''), String(b.why || '')));
      }
      /* 誤り報告の一覧・既読（owner専用） */
      /* AIがいま使えるかを、その場で確かめ直す（残高を足した直後など）。 */
      if (path === '/api/training/ai-recheck' && req.method === 'POST') {
        const meR = currentUser(req); if (!meR || meR.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const [a1, a2] = await Promise.all([sensei.recheck(), oral.recheck()]);
        return json(res, 200, { ok: true, sensei: a1, oral: a2, key: sensei.keyHint() });
      }
      if (path === '/api/training/sensei/reports' && req.method === 'GET') {
        const meS = currentUser(req); if (!meS || meS.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { items: sensei.reports(false) });
      }
      if (path === '/api/training/sensei/resolve' && req.method === 'POST') {
        const meS = currentUser(req); if (!meS || meS.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        return json(res, 200, sensei.resolveReport(String(b.at || '')));
      }

      /* STEP4：口頭試問を始める。選択肢は返らない（場面と問いだけ）。 */
      if (path === '/api/training/oral/start' && req.method === 'POST') {
        const meO = currentUser(req); if (!meO) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, training.startOral(meO.username));
      }
      /* STEP4：口頭試問の採点。辞書（決定論）＋AI。採点できなければ落とさず面談へ回す。 */
      if (path === '/api/training/oral/grade' && req.method === 'POST') {
        const meO = currentUser(req); if (!meO) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, await training.gradeOral(meO.username, String(b.attemptId || ''), Array.isArray(b.answers) ? b.answers : []));
      }

      /* 中断（タブを閉じた等）。回数にカウントする。 */
      if (path === '/api/training/abort' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.abort(meT.username, String(b.attemptId || '')));
      }
      /* 復習キュー */
      if (path === '/api/training/review' && req.method === 'GET') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, items: training.reviewQueue(meT.username) });
      }
      if (path === '/api/training/review' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req) || {};
        return json(res, 200, training.answerReview(meT.username, String(b.questionId || ''), b.choiceText));
      }
      /* 解禁状態（他システムからも参照できるようにしておく。owner は他人ぶんも引ける） */
      const mCert = path.match(/^\/api\/certification\/([^/]+)$/);
      if (mCert && req.method === 'GET') {
        const meT = currentUser(req);
        const okSec = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        const who = decodeURIComponent(mCert[1]);
        if (!okSec && (!meT || (meT.username !== who && meT.role !== 'owner'))) return json(res, 401, { error: '権限がありません' });
        return json(res, 200, { ok: true, user: who, ...training.certPublic(who) });
      }

      /* ---- 管理（owner） ---- */
      if (path === '/api/training/admin/roster' && req.method === 'GET') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, rows: training.roster(), questions: training.questionStats() });
      }
      if (path === '/api/training/admin/questions' && req.method === 'GET') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, items: training.listQuestions({ testType: url.searchParams.get('type') || '', onlyUnverified: url.searchParams.get('unverified') === '1' }) });
      }
      if (path === '/api/training/admin/verify' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        const codes = Array.isArray(b.codes) ? b.codes : (b.code ? [b.code] : []);
        const out = codes.map(c => training.verifyQuestion(meT.username, String(c), String(b.verifiedBy || ''), b.active !== false));
        return json(res, 200, { ok: true, results: out });
      }
      if (path === '/api/training/admin/approve' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        return json(res, 200, training.approve(meT.username, String(b.user || ''), String(b.comment || '')));
      }
      if (path === '/api/training/admin/suspend' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        return json(res, 200, training.suspend(meT.username, String(b.user || ''), String(b.reason || '')));
      }
      if (path === '/api/training/admin/law-alert' && req.method === 'POST') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        return json(res, 200, training.expireAllLaw(meT.username, String(b.reason || '')));
      }
      if (path === '/api/training/admin/audit' && req.method === 'GET') {
        const meT = currentUser(req); if (!meT || meT.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, rows: training.auditList({ limit: +(url.searchParams.get('limit') || 200), user: url.searchParams.get('user') || '' }) });
      }

      /* 今日の自分と、今日のみんな（トップ画面の指標）。訪問・アポ・歩いた距離と不足分。 */
      if (path === '/api/today/gap' && req.method === 'GET') {
        const meTG = currentUser(req);
        if (!meTG) return json(res, 401, { error: 'ログインが必要です' });
        const repCode = (getDb().users[meTG.username] || {}).repId || '';
        return json(res, 200, { ok: true, ...todayGap({ name: meTG.name || meTG.username, code: repCode }) });
      }

      /* 先週からの動き（本人ぶん）。マイページに出す。他人の数値は返さない。 */
      if (path === '/api/weekly/mine' && req.method === 'GET') {
        const meW = currentUser(req);
        if (!meW) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, ...weekly.mine({ name: meW.name || meW.username }) });
      }

      /* 先週からの動きの本人DM（owner）。既定はドライラン＝?live=1 の時だけ実送信。 */
      if (path === '/api/weekly/notify' && (req.method === 'POST' || req.method === 'GET')) {
        const meWN = currentUser(req);
        if (!meWN || meWN.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const live = /^(1|true|yes|on)$/i.test(url.searchParams.get('live') || '');
        const out = await weekly.runOnce({ live }).catch(e => ({ error: e.message }));
        return json(res, 200, { ok: !out.error, config: weekly.config(), ...out });
      }

      /* まとめて確認済みにする／仮確認を取り消す（owner専用） */
      if (path === '/api/training/admin/verify-all' && req.method === 'POST') {
        const meA = currentUser(req); if (!meA || meA.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readBody(req);
        if (b.undo) return json(res, 200, training.unverifyProvisional(meA.username));
        return json(res, 200, training.verifyAll(meA.username, b.verifiedBy, !!b.provisional));
      }

      /* 問題を作る・直す（owner専用）。作った問題も確認が入るまで出題されない。 */
      if (path === '/api/training/admin/question' && req.method === 'POST') {
        const meQ = currentUser(req);
        if (!meQ || meQ.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const body = await readBody(req);
        return json(res, 200, training.upsertQuestion(meQ.username, body));
      }

      /* 営業解禁の突合：合格していない人が現場に出ていないか（owner専用） */
      if (path === '/api/training/admin/field-check' && req.method === 'GET') {
        const meF = currentUser(req);
        if (!meF || meF.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const d = Math.max(1, Math.min(90, +(url.searchParams.get('days') || 14)));
        return json(res, 200, { ok: true, ...fieldcheck.fieldCheck({ days: d }) });
      }

      /* ---------- 毎日の配信管制（研修が要る人へ1通だけ） ---------- */
      /* 下書きの確認。実送信はしない。 */
      if (path === '/api/dispatch/plan' && req.method === 'GET') {
        const meD = currentUser(req);
        if (!meD || meD.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const out = await dispatch.plan().catch(e => ({ error: e.message }));
        return json(res, 200, { ok: !out.error, config: dispatch.config(), recent: sendlog.recent(7), ...out });
      }
      /* 実行。live=1 でも DISPATCH_ENABLED と LINEトークンが揃っていなければ送らない。 */
      /* 新人を1人ずつ招待する（owner専用）。
         cyzenに訪問実績が出るまで待てないので、名前を入れたらその場でリンクを出す。
         入ったばかりの新人を研修に乗せる導線はここだけ。 */
      if (path === '/api/training/invite' && req.method === 'POST') {
        const meN = currentUser(req); if (!meN || meN.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const b = await readJson(req) || {};
        const name = String(b.name || '').trim();
        if (!name) return json(res, 400, { error: '氏名が必要です' });
        const cfg = invite.config();
        if (!cfg.ready) return json(res, 200, { ok: false, why: '招待リンクを出せません。RUMINA_SSO_SECRET と PUBLIC_URL が要ります。' });
        const corp = String(b.corp || '').trim() || null;
        const url2 = invite.issue({ name, corp, kind: b.kind === 'review' ? 'review' : 'new' });
        invite.record(meN.username, [{ name, corp }]);
        training.audit(meN.username, null, 'invite', { name, corp });
        return json(res, 200, { ok: true, name, corp, url: url2, days: cfg.days });
      }
      /* 招待した人のその後（owner専用）。送ったのに来ない人を拾う。 */
      if (path === '/api/training/invited' && req.method === 'GET') {
        const meN = currentUser(req); if (!meN || meN.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, rows: invite.followUp(training), config: invite.config() });
      }

      /* 招待リンクの一覧（owner専用）。配信の対象ぶんをまとめて出す。
         会社ごとに固まるので、そのままパートナー各社へ渡せる。 */
      if (path === '/api/training/invites' && req.method === 'GET') {
        const meI = currentUser(req); if (!meI || meI.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const cfg = invite.config();
        if (!cfg.ready) return json(res, 200, { ok: false, config: cfg, why: '招待リンクを出せません。RUMINA_SSO_SECRET と PUBLIC_URL が要ります。' });
        const p = await dispatch.plan().catch(e => ({ error: e.message }));
        if (p.error) return json(res, 200, { ok: false, why: p.error });
        const rows = invite.withLinks(p.pick || []);
        if (/^(1|true|on)$/i.test(String(url.searchParams.get('record') || ''))) invite.record(meI.username, rows);
        // 会社ごとにまとめる（cyzenが会社名を持っている）
        const byCorp = {};
        for (const r of rows) (byCorp[r.corp || '所属不明'] ||= []).push({ name: r.name, seg: r.seg || null, reason: r.reason, url: r.inviteUrl });
        return json(res, 200, { ok: true, config: cfg, total: rows.length, byCorp, history: invite.history(30) });
      }

      /* Slack（ミオ）へ渡す。既定は下書きで、誰に届くかを返すだけ。
         live=1 を付けたときだけ実際に送る（owner専用）。 */
      if (path === '/api/dispatch/slack' && (req.method === 'POST' || req.method === 'GET')) {
        const meS = currentUser(req); if (!meS || meS.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const live = /^(1|true|on)$/i.test(String(url.searchParams.get('live') || ''));
        const p = await dispatch.plan().catch(e => ({ error: e.message }));
        if (p.error) return json(res, 200, { ok: false, why: p.error });
        const out = await slackpush.push(p.pick || [], { live });
        return json(res, 200, { ok: !!out.ok, live, config: slackpush.config(), planned: (p.pick || []).length, ...out });
      }
      /* UNIVA FIT 行動量チェック。既定は文面を返すだけ。live=1 で今の送り先へ送る（owner専用）。 */
      if (path === '/api/univafit/check' && (req.method === 'POST' || req.method === 'GET')) {
        const meU = currentUser(req); if (!meU || meU.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const live = /^(1|true|yes|on)$/i.test(url.searchParams.get('live') || '');
        const out = await univafit.runOnce({ live, day: url.searchParams.get('date') || '' }).catch(e => ({ ok: false, why: e.message }));
        return json(res, 200, { config: univafit.config(), ...out });
      }
      if (path === '/api/dispatch/run' && (req.method === 'POST' || req.method === 'GET')) {
        const meD = currentUser(req);
        if (!meD || meD.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const live = /^(1|true|yes|on)$/i.test(url.searchParams.get('live') || '');
        const out = await dispatch.runOnce({ live }).catch(e => ({ error: e.message }));
        return json(res, 200, { ok: !out.error, config: dispatch.config(), ...out });
      }
      /* 本人ぶん。自分に来た連絡だけを返す（他人のものは返さない）。 */
      if (path === '/api/dispatch/mine' && req.method === 'GET') {
        const meD = currentUser(req); if (!meD) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, rows: sendlog.historyOf(meD.name || meD.username) });
      }

      /* チームの物差し（全員が見てよい。個人の数字は含まない）。目標ページで自分との差を出すため。 */
      if (path === '/api/team/bench' && req.method === 'GET') {
        const meT2 = currentUser(req);
        if (!meT2) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, ...teamStats({ ym: url.searchParams.get('ym') || '' }) });
      }

      /* 底上げ一覧（owner）。チーム実データの中央値を基準に、誰がどの段で止まっているか。 */
      if (path === '/api/buildup' && req.method === 'GET') {
        const meB = currentUser(req);
        if (!meB || meB.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, ...buildup({ ym: url.searchParams.get('ym') || '' }) });
      }

      /* 本人の提出状況（トップ画面の問いかけ用）。全員が使うので軽い処理だけ。 */
      if (path === '/api/rec/mine' && req.method === 'GET') {
        const meRM = currentUser(req);
        if (!meRM) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, { ok: true, ...recmind.mine({ username: meRM.username, name: meRM.name || meRM.username, date: url.searchParams.get('date') || '' }) });
      }

      /* 録音の提出状況（owner）。誰が回って誰が録音を出したか＝決定論。
         一日のトークコーチは診断ログが無いと動かないので、その燃料切れを見張る画面用。 */
      if (path === '/api/rec/submissions' && req.method === 'GET') {
        const meRS = currentUser(req);
        if (!meRS || meRS.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        return json(res, 200, { ok: true, ...recmind.submissions({ date: url.searchParams.get('date') || '' }), config: recmind.config() });
      }

      /* 録音の提出リマインド（owner）。既定はドライラン＝?live=1 を付けた時だけ実送信。 */
      if (path === '/api/rec/remind' && (req.method === 'POST' || req.method === 'GET')) {
        const meRR = currentUser(req);
        if (!meRR || meRR.role !== 'owner') return json(res, 401, { error: '管理者のみ利用できます' });
        const live = /^(1|true|yes|on)$/i.test(url.searchParams.get('live') || '');
        const out = await recmind.runOnce({ date: url.searchParams.get('date') || '', live }).catch(e => ({ error: e.message }));
        return json(res, 200, { ok: !out.error, ...out });
      }

      /* 一日のトークコーチ：その日の診断ログを束ねて、判定＋修正指示を返す。
         数字と六局面の判定は決定論（daycoach.buildDayFacts）が正本。指導文はAI＝参考。
         本人は自分の分だけ。owner は ?user= / ?name= で他人の分も見られる。 */
      if (path === '/api/coach/day' && req.method === 'GET') {
        const meD = currentUser(req);
        if (!meD) return json(res, 401, { error: 'ログインが必要です' });
        const isOwner = meD.role === 'owner';
        const qUser = url.searchParams.get('user') || '';
        const qName = url.searchParams.get('name') || '';
        const wantUser = (isOwner && qUser) ? qUser : meD.username;
        const wantName = (isOwner && qName) ? qName : (meD.name || meD.username);
        const idx = (getDb().reports || []).filter(r => r.user === wantUser || (r.name && r.name === wantName));
        if (!idx.length) return json(res, 200, { ok: true, empty: true, days: [], error: 'あなたの録音の記録がまだありません。' });
        // 日付の一覧（新しい順）。date が無い記録は取り込み時刻の日付で代用する。
        const dayOf = r => r.date || String(r.at || '').slice(0, 10);
        const days = [...new Set(idx.map(dayOf).filter(Boolean))].sort().reverse();
        const date = url.searchParams.get('date') || days[0];
        const todays = idx.filter(r => dayOf(r) === date);
        const reports = todays.map(r => getReport(r.id)).filter(Boolean);
        if (!reports.length) return json(res, 200, { ok: true, empty: true, days, date, error: 'この日の記録が見つかりませんでした。' });
        const facts = daycoach.buildDayFacts(reports, { name: wantName, date });
        if (!facts.totalPings) return json(res, 200, { ok: true, empty: true, days, date, facts, error: 'この日は訪問の記録がありません。' });
        const drill = daycoach.buildDrill(facts);   // 明日ロープレで潰す課題（決定論）
        // light=1 は決定論の部分だけ返す（トップ画面用。AI生成は20秒前後かかるので待たせない）
        if (/^(1|true|yes|on)$/i.test(url.searchParams.get('light') || '')) {
          return json(res, 200, { ok: true, light: true, days, date, facts, drill });
        }
        const coach = await daycoach.buildDayCoach(facts).catch(() => null);
        return json(res, 200, { ok: true, days, date, facts, drill, coach, coachReady: daycoach.ready() });
      }

      /* AIロープレ：講評（録音の文字起こしから、できていない点/練習点/ヒアリング力を抜粋）。参考値。 */
      if (path === '/api/roleplay/feedback' && req.method === 'POST') {
        const meF = currentUser(req);
        if (!meF) return json(res, 401, { error: 'ログインが必要です' });
        const body = await readJson(req) || {};
        const transcript = String(body.transcript || '').slice(0, 12000).trim();
        if (!transcript) return json(res, 400, { error: 'transcript が必要です' });
        // AIが止まっていても、辞書で分かることは返す（録って終わりにしない）
        const fb = await roleplayFeedback(transcript).catch(() => null) || feedbackByDict(transcript);
        return json(res, 200, { ok: true, ...fb });
      }

      /* AIロープレ③：お客様役の声。GETで <audio src> から直接叩け、生成chunkをそのまま
         ストリーミング配信して鳴り出しまでの待ちを最小化する。
         主＝Deepgram Aura（低遅延・日本語ネイティブ・aura-2-*-ja）、フォールバック＝OpenAI TTS。
         どちらも失敗ならok:falseでフロントはブラウザ読み上げにフォールバック。 */
      if (path === '/api/roleplay/tts' && req.method === 'GET') {
        const meT = currentUser(req);
        if (!meT) return json(res, 401, { error: 'ログインが必要です' });
        const text = String(url.searchParams.get('text') || '').slice(0, 500).trim();
        if (!text) return json(res, 400, { error: 'text が必要です' });
        const vq = url.searchParams.get('voice') || '';
        const voice = /^[a-z0-9-]{2,40}$/i.test(vq) ? vq : 'aura-2-izanami-ja';
        const dgKey = process.env.DEEPGRAM_API_KEY || '';
        const streamOut = async (r) => {
          res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
          const reader = r.body.getReader();
          for (;;) { const { done, value } = await reader.read(); if (done) break; if (!res.write(Buffer.from(value))) await new Promise(rs => res.once('drain', rs)); }
          res.end();
        };
        // ① Deepgram Aura（低遅延・日本語ネイティブ）
        if (/^aura/i.test(voice) && dgKey) {
          try {
            const r = await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voice)}&encoding=mp3`, {
              method: 'POST', headers: { Authorization: `Token ${dgKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ text }),
            });
            if (r.ok && r.body) { await streamOut(r); return; }
            console.warn('[roleplay tts] deepgram', r.status, (await r.text().catch(() => '')).slice(0, 120));
          } catch (e) { console.warn('[roleplay tts] deepgram', e.message); if (res.headersSent) { res.end(); return; } }
        }
        // ② OpenAI TTS フォールバック
        if (API_KEY) {
          const ov = /^aura/i.test(voice) ? 'nova' : voice;
          for (const model of [...new Set([process.env.ROLEPLAY_TTS_MODEL || 'tts-1', 'gpt-4o-mini-tts'])]) {
            try {
              const r = await fetch('https://api.openai.com/v1/audio/speech', {
                method: 'POST', headers: { Authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' },
                body: JSON.stringify({ model, voice: ov, input: text, response_format: 'mp3' }),
              });
              if (!r.ok || !r.body) { console.warn('[roleplay tts] openai', model, r.status); continue; }
              await streamOut(r); return;
            } catch (e) { console.warn('[roleplay tts] openai', model, e.message); if (res.headersSent) { res.end(); return; } }
          }
        }
        return json(res, 200, { ok: false, error: 'TTS生成に失敗しました' });
      }

      /* アポインター全員への個別案内（氏名＋トップ実績＋寺子屋）。owner または合言葉。 */
      if (path === '/api/terakoya/appointers' && req.method === 'GET') {
        const meP = currentUser(req);
        const okP = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okP && (!meP || meP.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        return json(res, 200, terakoya.buildAppointerInvites());
      }

      /* 寺子屋の開催案内（全体向け・成績に触れない一般告知）。owner または合言葉。 */
      if (path === '/api/terakoya/announcement' && req.method === 'GET') {
        const meA = currentUser(req);
        const okA = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okA && (!meA || meA.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        return json(res, 200, terakoya.buildAnnouncement());
      }

      /* 寺子屋 対象者リストのアップロード（owner専用）。
         個人データのためリポジトリには置かず、永続領域(DATA_DIR)に保存する。 */
      if (path === '/api/terakoya/upload' && req.method === 'POST') {
        const meU = currentUser(req);
        if (!meU || meU.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (!buf.length) return json(res, 400, { error: 'ファイルが空です' });
        await mkdir(DATA_DIR_PATH, { recursive: true });
        await writeFile(join(DATA_DIR_PATH, 'terakoya-targets.csv'), buf);
        return json(res, 200, { ok: true, bytes: buf.length, ...terakoya.buildInvites() });
      }

      /* FF寺子屋の対象者への案内文（owner または合言葉）。生成のみ・自動送信はしない。 */
      if (path === '/api/terakoya/invites' && req.method === 'GET') {
        const meT = currentUser(req);
        const okT = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okT && (!meT || meT.role !== 'owner')) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        return json(res, 200, terakoya.buildInvites());
      }

      /* ===== 寺子屋（Zoom研修）=====
         研修は必ず鬼教官を通す運用。ZoomのURLはここでしか見られない。 */
      if (path === '/api/terakoya/session' && req.method === 'GET') {
        const meS = currentUser(req);
        if (!meS) return json(res, 401, { error: 'ログインが必要です' });
        const t = getTerakoya();
        const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
        const joined = t.attendance.some((a) => a.user === meS.name && t.session && a.sessionId === t.session.id);
        return json(res, 200, { session: t.session, joined, today: day, diary: getDiary(meS.name, day) });
      }
      if (path === '/api/terakoya/session' && req.method === 'PUT') {
        const meS = currentUser(req);
        if (!meS || meS.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const body = await readJson(req);
        return json(res, 200, { ok: true, session: setTerakoyaSession(body || {}) });
      }
      /* 参加ボタン（＝出欠）。押した人だけにZoomのURLを返す。 */
      if (path === '/api/terakoya/join' && req.method === 'POST') {
        const meJ = currentUser(req);
        if (!meJ) return json(res, 401, { error: 'ログインが必要です' });
        const t = getTerakoya();
        if (!t.session || !t.session.zoomUrl) return json(res, 404, { error: 'いま予定されている寺子屋はありません' });
        markAttendance(meJ.name, t.session.id);
        return json(res, 200, { ok: true, zoomUrl: t.session.zoomUrl, session: t.session });
      }
      /* 出欠一覧（owner） */
      if (path === '/api/terakoya/attendance' && req.method === 'GET') {
        const meA2 = currentUser(req);
        if (!meA2 || meA2.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const t = getTerakoya();
        return json(res, 200, { session: t.session, attendance: listAttendance(t.session && t.session.id) });
      }
      /* その日の学び（日記）。本人のみ。翌日マイページの先頭に出す。 */
      if (path === '/api/diary' && req.method === 'GET') {
        const meD = currentUser(req);
        if (!meD) return json(res, 401, { error: 'ログインが必要です' });
        const now = new Date(Date.now() + 9 * 3600 * 1000);
        const day = now.toISOString().slice(0, 10);
        const yday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
        return json(res, 200, { today: day, mine: getDiary(meD.name, day), yesterday: getDiary(meD.name, yday), recent: listDiaries(meD.name, 7) });
      }
      if (path === '/api/diary' && req.method === 'POST') {
        const meD = currentUser(req);
        if (!meD) return json(res, 401, { error: 'ログインが必要です' });
        const b = await readJson(req);
        const day = String((b && b.day) || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10));
        if (!b || !String(b.body || '').trim()) return json(res, 400, { error: '内容を入力してください' });
        const t = getTerakoya();
        return json(res, 200, { ok: true, diary: saveDiary(meD.name, day, b.body, t.session && t.session.id) });
      }

      /* 歩行行動量（GPS打刻から算出）。訪問数と結合して歩行効率も返す。 */
      if (path === '/api/cyzen/walk' && req.method === 'GET') {
        const meW = currentUser(req);
        const okW = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okW && !meW) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        const vmap = new Map((cyzen.ready() ? (cyzen.roster().rows || []) : [])
          .filter(r => r.days > 0).map(r => [r.code, { visits: r.visits }]));
        const daysW = +(url.searchParams.get('days') || 30);
        // cyzen APIから貯めた集計を優先。無ければ従来のCSVから。
        if (walkIngest.ready()) {
          // date=YYYY-MM-DD を指定すればその日だけ（夜の通知の「今日歩いた距離」）
          const dateQ = String(url.searchParams.get('date') || '').trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(dateQ)) return json(res, 200, walkIngest.dayStats(dateQ, vmap));
          // ym=YYYY-MM を指定すればその月だけ（月替わりでリセットされる集計）
          const ymQ = String(url.searchParams.get('ym') || '').trim();
          if (/^\d{4}-\d{2}$/.test(ymQ)) {
            const ms = walkIngest.monthStats(ymQ, vmap);
            ms.career = walkIngest.careerStats();      // 通算は月が替わっても消えない
            return json(res, 200, ms);
          }
          const st = walkIngest.stats({ days: daysW, visitsByCode: vmap });
          if (st.ready) { st.career = walkIngest.careerStats(); return json(res, 200, st); }
        }
        if (!walk.ready()) return json(res, 200, { ready: false, error: 'GPSの行動履歴がまだ取り込まれていません' });
        return json(res, 200, walk.stats({ days: daysW, visitsByCode: vmap }));
      }

      /* 人ごとのエリア分布（どの市区町村で動いているか）。合言葉でも取れる。
         ポータルのエリア別表示と、LINEでのエリア別ヒアリングに使う。
         個人の移動経路は返さない。市区町村までに丸めた比率だけ。 */
      /* アポ獲得報告が多く上がっているエリア（市区町村）。ポータルの夜のダイジェストで使う。 */
      if (path === '/api/cyzen/hot-areas' && req.method === 'GET') {
        const okH = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        const meH = okH ? { role: 'bot' } : currentUser(req);
        if (!meH) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!walkIngest.ready()) return json(res, 200, { ready: false, error: 'GPSの行動履歴がまだ取り込まれていません' });
        const ymH = String(url.searchParams.get('ym') || '').trim();
        return json(res, 200, walkIngest.hotAreas({
          ym: /^\d{4}-\d{2}$/.test(ymH) ? ymH : '',
          days: +(url.searchParams.get('days') || 30),
          top: +(url.searchParams.get('top') || 5),
        }));
      }
      if (path === '/api/cyzen/areas' && req.method === 'GET') {
        const okA = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        const meA = okA ? { role: 'bot' } : currentUser(req);
        if (!meA) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!walkIngest.ready()) return json(res, 200, { ready: false, error: 'GPSの行動履歴がまだ取り込まれていません' });
        const ymA = String(url.searchParams.get('ym') || '').trim();
        return json(res, 200, walkIngest.areaStats({
          ym: /^\d{4}-\d{2}$/.test(ymA) ? ymA : '',
          days: +(url.searchParams.get('days') || 30),
          top: +(url.searchParams.get('top') || 3),
        }));
      }

      /* 日ごとのアポ獲得件数（人ごと）。ポータルの朝の配信で
         「昨日いちばんアポを取った人」と「その日の5位まで」を出すのに使う。
         cyzenの「アポ獲得」報告を日付で数えたもの。合言葉でも取れる。 */
      // 1日の実績（ポータルの朝ミッション／夕方の追い込み）。合言葉かログイン。
      if (path === '/api/cyzen/day-facts' && req.method === 'GET') {
        const okDF = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okDF && !currentUser(req)) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false, rows: [] });
        const dateDF = String(url.searchParams.get('date') || '').slice(0, 10) || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
        return json(res, 200, { ready: true, date: dateDF, rows: cyzen.dayFacts(dateDF) });
      }
      // アポ報告の時間帯（直近N日・全員の合計）。
      if (path === '/api/cyzen/apo-hours' && req.method === 'GET') {
        const okAH = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okAH && !currentUser(req)) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false, total: 0, hist: [] });
        return json(res, 200, Object.assign({ ready: true }, cyzen.apoHours(Math.max(1, Math.min(90, +(url.searchParams.get('days') || 30))))));
      }
      // 本人の1か月（セクター＝アポ報告の時刻帯、スティント＝日ごとの稼働）。ポータルのマイページ用。
      if (path === '/api/cyzen/driver-month' && req.method === 'GET') {
        const okDM = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okDM && !currentUser(req)) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false });
        const ymDM = String(url.searchParams.get('ym') || '').slice(0, 7) || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
        const rDM = cyzen.driverMonth(String(url.searchParams.get('name') || ''), ymDM);
        return json(res, 200, rDM ? Object.assign({ ready: true }, rDM) : { ready: true, found: false });
      }
      // 連続アポ記録（稼働日ベース）。
      if (path === '/api/cyzen/apo-streaks' && req.method === 'GET') {
        const okAS = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okAS && !currentUser(req)) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false, rows: [] });
        return json(res, 200, { ready: true, rows: cyzen.apoStreaks() });
      }
      // 連続成約記録（クローザー用。商談のあった日ベース）。
      if (path === '/api/cyzen/close-streaks' && req.method === 'GET') {
        const okCS = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        if (!okCS && !currentUser(req)) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false, rows: [] });
        return json(res, 200, { ready: true, rows: cyzen.closeStreaks() });
      }
      if (path === '/api/cyzen/apo-days' && req.method === 'GET') {
        const okAD = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        const meAD = okAD ? { role: 'bot' } : currentUser(req);
        if (!meAD) return json(res, 401, { error: 'ログイン、または合言葉(secret)が必要です' });
        if (!cyzen.ready()) return json(res, 200, { ready: false, error: 'cyzenのデータがまだ取り込まれていません' });
        const backAD = Math.max(1, Math.min(60, +(url.searchParams.get('days') || 10)));
        const fromAD = new Date(Date.now() + 9 * 3600 * 1000 - backAD * 86400000).toISOString().slice(0, 10);
        const namesAD = cyzen.usersMap();
        const daysAD = {};
        for (const rec of cyzen.records()) {
          if (!rec || !rec.date || rec.date < fromAD || !(rec.apo > 0)) continue;
          const u = namesAD.get(rec.code) || {};
          if (u.suspended) continue;                       // 利用停止のユーザーは数えない
          (daysAD[rec.date] || (daysAD[rec.date] = [])).push({ code: rec.code, name: u.name || '', apo: rec.apo });
        }
        Object.keys(daysAD).forEach((d) => { daysAD[d].sort((a, z) => z.apo - a.apo || String(a.name).localeCompare(String(z.name))); });
        return json(res, 200, { ready: true, from: fromAD, days: daysAD });
      }

      // 全営業KPI / 行動量ランキングの元データ（ログインで閲覧可）。
      // 一般社員には順位・行動量は見せるが、個人の弱点判定(seg/why/成約率)は伏せる。
      if (path === '/api/cyzen/roster' && req.method === 'GET') {
        // 合言葉でも取れるようにする（ポータルがGRAND PRIXのアポ数・成約率に使う）。
        // digest / coach-dm と同じ方式。人ごとの数だけを返し、弱点判定は下で伏せる。
        const okRosterSecret = !!BOT_API_SECRET && url.searchParams.get('secret') === BOT_API_SECRET;
        const me = okRosterSecret ? { role: 'bot' } : currentUser(req);
        if (!me) return json(res, 401, { error: 'ログインが必要です' });
        const ymR = String(url.searchParams.get('ym') || '').trim();   // ?ym=YYYY-MM でその月だけ（ポータルの今月ランキング用）
        const data = cyzen.roster(/^\d{4}-\d{2}$/.test(ymR) ? { ym: ymR } : {});
        // 一般社員には「数えられる数」（訪問/アポ/成約/敗戦/商談…）は全部見せてよい。
        // 伏せるのは弱点判定ラベル(seg/why)とセグメント分布だけ。
        if (me.role !== 'owner' && Array.isArray(data.rows)) {
          data.rows = data.rows.map(({ seg, why, ...rest }) => rest);
          if (data.summary) data.summary = { periodDays: data.summary.periodDays, total: data.summary.total, evaluable: data.summary.evaluable, E: data.summary.E };
        }
        return json(res, 200, data);
      }

      // 伸びているスタッフ（直近◯日 vs その前）。ログインで閲覧可。
      if (path === '/api/cyzen/trends' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me) return json(res, 401, { error: 'ログインが必要です' });
        return json(res, 200, cyzen.trends({ recentDays: +(url.searchParams.get('days') || 7) }));
      }

      // 入力コンプライアンス：GPSで動いているのに勤務終了報告を出していない人（owner専用）
      if (path === '/api/cyzen/compliance' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        return json(res, 200, cyzen.compliance());
      }

      // 入力リマインド：対象・到達可否・設定・いま送る分のプレビュー（owner専用）
      if (path === '/api/cyzen/reminders' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        return json(res, 200, { config: reminders.config(), ...(await reminders.due()) });
      }
      // 今すぐ1回実行（既定ドライラン。?live=1 かつ有効設定なら実送信）（owner専用）
      if (path === '/api/cyzen/reminders/run' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const live = url.searchParams.get('live') === '1';
        return json(res, 200, await reminders.runOnce({ live }));
      }

      /* ---------- 認証 ---------- */
      if (path === '/api/me') return json(res, 200, { user: currentUser(req) });
      // マイページのポータル連携：本人の氏名・所属会社・GRAND PRIX実績（KPI/順位）をポータルからサーバ間で取得。
      if (path === '/api/portal-profile') {
        const cu = currentUser(req);
        const dbu = cu && getDb().users[cu.username];
        const out = { linked: false, portalUrl: PORTAL_URL || null, name: dbu ? dbu.name : null, corp: (dbu && dbu.corp) || null, viaPortal: !!(dbu && dbu.viaPortal) };
        if (dbu && dbu.lineId && PORTAL_URL && BOT_API_SECRET) {
          try {
            const r = await fetch(`${PORTAL_URL}/api/line/whoami?secret=${encodeURIComponent(BOT_API_SECRET)}&lineId=${encodeURIComponent(dbu.lineId)}`);
            const j = await r.json().catch(() => ({}));
            if (j && j.found) { out.linked = true; out.name = j.name || out.name; out.corp = j.corp || out.corp; out.kpi = j.kpi || null; }
          } catch (e) { /* ポータル未到達でもマイページは壊さない */ }
        }
        // cyzen行動量（本人）：repId(=cyzenコード)、無ければ氏名から解決して集計を返す
        if (cyzen.ready() && dbu) {
          const code = dbu.repId || cyzen.codeByName(out.name || dbu.name);
          if (code) {
            if (!dbu.repId) { dbu.repId = code; save(); }
            const cz = cyzen.personSummary(code);
            if (cz && !cz.empty) out.cyzen = cz;
            out.cyzenToday = cyzen.personToday(code);
            const tr = cyzen.trends({ recentDays: 7 });
            out.cyzenTrend = tr.ready ? (tr.rows.find(r => r.code === code) || null) : null;
          }
        }
        return json(res, 200, out);
      }

      /* ---------- Field OS：本人ダッシュボード ---------- */
      if (path === '/api/me/dashboard' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, myDashboard(me));
      }
      // Today集約（目標・実績・不足・達成予測・Next Best Action・学習・同期を1回で）
      if (path === '/api/today' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, await todayPayload(me));
      }
      // ブラウザ用Mapsキー（フラグON時のみ・HTTPリファラ制限前提で公開してよい鍵）
      if (path === '/api/maps/key' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { key: providers.mapsBrowserKey() });
      }
      // 連携ステータス（cyzen/ポータル/Google各種）
      if (path === '/api/integrations/status' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, {
          cyzen: { status: cyzen.currentSource() === 'api' ? 'connected' : (cyzen.ready() ? 'snapshot' : 'off'), lastSync: lastIngest.at || null, ok: lastIngest.ok },
          portal: { status: PORTAL_URL && BOT_API_SECRET ? 'connected' : 'off' },
          google: providers.integrationStatus(),
          flags: flags(),
        });
      }
      // 目標設定（本人）
      if (path === '/api/me/goal' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const b = await readBody(req);
        return json(res, 200, { goal: fieldos.setGoal(me.username, b) });
      }
      // Momentum の重み（GET=誰でも/POST=owner）
      if (path === '/api/momentum/weights' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { weights: fieldos.getWeights() });
      }
      if (path === '/api/momentum/weights' && req.method === 'POST') {
        const me = currentUser(req); if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const r = fieldos.setWeights(await readBody(req));
        return r.error ? json(res, 400, r) : json(res, 200, { weights: r });
      }

      /* ---------- Academy（学習） ---------- */
      if (path === '/api/academy/complete' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const b = await readBody(req);
        if (!b.moduleId) return json(res, 400, { error: 'moduleId が必要です' });
        return json(res, 200, { progress: fieldos.completeDrill(me.username, String(b.moduleId), b.score), xp: fieldos.totalXp(me.username) });
      }
      if (path === '/api/academy/progress' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { learning: fieldos.getLearning(me.username), xp: fieldos.totalXp(me.username), due: fieldos.dueReviews(me.username) });
      }

      /* ---------- ソーシャル（上長投稿・リアクション・既読） ---------- */
      if (path === '/api/posts' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const posts = fieldos.listPosts(30).map(p => ({ ...p, reactions: fieldos.reactionsFor(p.id), myReaction: (getDb().fieldos.reactions.find(r => r.user === me.username && r.targetId === p.id) || {}).kind || null, commentCount: fieldos.commentCount(p.id), readCount: me.role === 'owner' ? fieldos.readInfo(p.id).length : undefined }));
        return json(res, 200, { posts });
      }
      if (path === '/api/posts' && req.method === 'POST') {
        const me = currentUser(req); if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const b = await readBody(req);
        if (!b.title && !b.body) return json(res, 400, { error: '内容が必要です' });
        const post = fieldos.addPost({ ...b, author: me.name, authorUser: me.username });
        if (post.important) fieldos.pushNotifAll(Object.keys(getDb().users).filter(k => !isGoneUser(getDb().users[k])), { type: 'post', title: '重要連絡', body: post.title || '本部からの連絡', link: 'today' }, me.username);
        return json(res, 200, { post });
      }
      // コメント
      if (path === '/api/comments' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { comments: fieldos.listComments(url.searchParams.get('targetId') || '') });
      }
      if (path === '/api/comment' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const b = await readBody(req);
        const c = fieldos.addComment(me.username, me.name, b.targetId, b.text);
        if (!c) return json(res, 400, { error: 'コメントが空です' });
        const author = fieldos.postAuthorUser(b.targetId);
        if (author && author !== me.username) fieldos.pushNotif(author, { type: 'comment', title: 'コメントが届きました', body: `${me.name}：${c.text.slice(0, 40)}`, link: 'today' });
        return json(res, 200, { comment: c });
      }
      const mComDel = path.match(/^\/api\/comment\/(.+)$/);
      if (mComDel && req.method === 'DELETE') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { ok: fieldos.deleteComment(decodeURIComponent(mComDel[1]), me.username, me.role === 'owner') });
      }
      // 通知
      if (path === '/api/notifications' && req.method === 'GET') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        // 派生通知（1日1回）：朝の目標・Daily Drill、復習期限
        const s = fieldos.getNotifSettings(me.username);
        if (s.morning) fieldos.pushNotif(me.username, { type: 'morning', title: '今日の目標とDaily Drill', body: '今日の一歩を確認しましょう。', link: 'today' }, 'morning');
        const due = fieldos.dueReviews(me.username).length;
        if (s.review && due) fieldos.pushNotif(me.username, { type: 'review', title: `復習が${due}件あります`, body: 'Academyで定着させましょう。', link: 'academy' }, 'review');
        return json(res, 200, { notifs: fieldos.listNotifs(me.username), unread: fieldos.unreadCount(me.username), settings: s });
      }
      if (path === '/api/notifications/read' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        fieldos.markNotifsRead(me.username); return json(res, 200, { ok: true });
      }
      if (path === '/api/notifications/settings' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { settings: fieldos.setNotifSettings(me.username, await readBody(req)) });
      }
      // 分析イベント（GPS座標は送らない）
      if (path === '/api/track' && req.method === 'POST') {
        const me = currentUser(req); const b = await readBody(req);
        fieldos.track(me ? me.username : null, b.event, b.props); return json(res, 200, { ok: true });
      }
      const mPostDel = path.match(/^\/api\/posts\/(.+)$/);
      if (mPostDel && req.method === 'DELETE') {
        const me = currentUser(req); if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        fieldos.deletePost(decodeURIComponent(mPostDel[1])); return json(res, 200, { ok: true });
      }
      if (path === '/api/react' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const b = await readBody(req);
        if (!b.targetId || !b.kind) return json(res, 400, { error: 'targetId と kind が必要です' });
        return json(res, 200, { result: fieldos.react(me.username, String(b.targetId), String(b.kind)), reactions: fieldos.reactionsFor(String(b.targetId)) });
      }
      if (path === '/api/read' && req.method === 'POST') {
        const me = currentUser(req); if (!me) return json(res, 401, { error: '未ログイン' });
        const b = await readBody(req); if (b.postId) fieldos.markRead(me.username, String(b.postId));
        return json(res, 200, { ok: true });
      }

      /* ---------- 録音・解析への同意 ---------- */
      // 自分の同意状況（最新版を満たしているか）
      if (path === '/api/consent' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me) return json(res, 401, { error: '未ログイン' });
        const c = getDb().consents[me.username] || null;
        return json(res, 200, { version: CONSENT_VERSION, consent: c, ok: hasConsent(me) });
      }
      // 同意を記録（版・日時・端末を保存）
      if (path === '/api/consent' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me) return json(res, 401, { error: '未ログイン' });
        const body = await readBody(req);
        if (body.agree === false) return json(res, 400, { error: '同意が必要です' });
        const rec = { version: CONSENT_VERSION, at: new Date().toISOString(), name: me.name, ua: String(req.headers['user-agent'] || '').slice(0, 200), agree: true };
        getDb().consents[me.username] = rec; save();
        return json(res, 200, { ok: true, consent: rec });
      }
      // 同意の取得状況一覧（owner専用・監査用）
      if (path === '/api/consents' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const db = getDb();
        const consents = Object.values(db.users).map(u => ({
          username: u.username, name: u.name, role: u.role,
          consent: db.consents[u.username] || null,
          current: !!(db.consents[u.username] && db.consents[u.username].version === CONSENT_VERSION),
        }));
        return json(res, 200, { version: CONSENT_VERSION, consents });
      }

      if (path === '/api/login' && req.method === 'POST') {
        const { username, password } = await readBody(req);
        const u = getDb().users[String(username || '').trim()];
        if (!u || !verifyPassword(password, u.salt, u.hash)) return json(res, 401, { error: 'ユーザー名またはパスワードが違います' });
        setSessionCookie(req, res, signSession({ username: u.username, role: u.role }));
        return json(res, 200, { user: { username: u.username, name: u.name, role: u.role, repId: u.repId } });
      }

      if (path === '/api/logout' && req.method === 'POST') { clearSessionCookie(res); return json(res, 200, { ok: true }); }

      /* ---------- LINEログイン（全スタッフ・初回自動作成） ---------- */
      if (path === '/api/line/login' && req.method === 'GET') {
        if (!LINE_READY) return json(res, 400, { error: 'LINEログインが未設定です' });
        const state = randomUUID();
        const cb = lineCallback(req);
        // CSRF：stateを短命Cookieに置き、コールバックで突合
        const nobot = url.searchParams.get('nobot') === '1';
        // 「1回だけ外して通す」の1回を覚えておく。LINEはコールバックに独自のクエリを
        // 付けて返せないので、Cookieで持つ。これが無いとリダイレクトが無限に回る。
        res.setHeader('Set-Cookie', [
          `rk_lstate=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
          `rk_nobot=${nobot ? '1' : ''}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${nobot ? 600 : 0}`,
        ]);
        const q = new URLSearchParams({ response_type: 'code', client_id: LINE_ID, redirect_uri: cb, state, scope: 'profile' });
        // 友だち追加を促す（RUMINA公式アカウントに繋ぐための入口）。
        // ただし bot_prompt は**LINEログインのチャネルが公式アカウントと連携済みでないと
        // LINE側がリクエストごと弾く**。連携が外れているとログインが丸ごとできなくなるので、
        // 弾かれたら1回だけ外して通す（?nobot=1）。
        if (!nobot) q.set('bot_prompt', 'aggressive');
        res.writeHead(302, { Location: 'https://access.line.me/oauth2/v2.1/authorize?' + q });
        return res.end();
      }

      if (path === '/api/line/callback' && req.method === 'GET') {
        const code = url.searchParams.get('code'), state = url.searchParams.get('state');
        const saved = parseCookies(req).rk_lstate;
        res.setHeader('Set-Cookie', 'rk_lstate=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
        // LINEが断ってきた時は、その理由がここに入る。今まで読まずに捨てていたので、
        // 「失敗しました」としか出ず原因が分からなかった。
        const lerr = url.searchParams.get('error');
        if (lerr) {
          const desc = url.searchParams.get('error_description') || '';
          console.error('[line] LINEが拒否:', lerr, desc);
          // 公式アカウント連携が無いと bot_prompt で弾かれる。1回だけ外して通す。
          if (parseCookies(req).rk_nobot !== '1' && /bot|prompt|invalid_request/i.test(lerr + ' ' + desc)) {
            res.writeHead(302, { Location: '/api/line/login?nobot=1' }); return res.end();
          }
          if (lerr === 'access_denied') { res.writeHead(302, { Location: '/?lineerror=denied' }); return res.end(); }
          res.writeHead(302, { Location: '/?lineerror=line&d=' + encodeURIComponent((desc || lerr).slice(0, 160)) }); return res.end();
        }
        if (!code || !state || !saved || state !== saved) { res.writeHead(302, { Location: '/?lineerror=state' }); return res.end(); }
        try {
          const cb = lineCallback(req);
          const tr = await fetch('https://api.line.me/oauth2/v2.1/token', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cb, client_id: LINE_ID, client_secret: LINE_SECRET }),
          });
          const tj = await tr.json();
          if (!tr.ok || !tj.access_token) throw new Error('token');
          const pr = await fetch('https://api.line.me/v2/profile', { headers: { Authorization: `Bearer ${tj.access_token}` } });
          const pj = await pr.json();
          if (!pr.ok || !pj.userId) throw new Error('profile');

          // ポータルが本人選択まで済んだ人なら本名が返る。返らなければLINEの表示名で作る。
          const who = await nameFromPortal(pj.userId);
          const user = userFromRk({ lineId: pj.userId, driver: who ? who.name : (pj.displayName || '').trim(), corp: who ? who.corp : null });
          // ポータルが知らない人は、誰なのかを管理者が確かめる余地を残す（研修は受けられる）。
          // viaPortal を立てたままにすると「名簿を通った人」と区別がつかなくなる。
          if (!who) { user.viaPortal = false; if (!user.repId) user.pending = true; save(); }
          if (OWNER_LINE_ID && OWNER_LINE_ID === pj.userId && user.role !== 'owner') { user.role = 'owner'; user.pending = false; save(); }
          setSessionCookie(req, res, signSession({ username: user.username, role: user.role }));
          res.writeHead(302, { Location: '/' }); return res.end();
        } catch (e) {
          // 何が起きたか分からないまま「失敗しました」だけ出すと、直しようがない。
          console.error('[line] コールバック失敗:', e && e.message, e && e.stack);
          const reason = /token/.test(String(e && e.message)) ? 'token' : /profile/.test(String(e && e.message)) ? 'profile' : 'auth';
          res.writeHead(302, { Location: '/?lineerror=' + reason }); return res.end();
        }
      }

      // 管理者：名簿からアカウント発行（owner専用）
      if (path === '/api/admin/issue' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const { name, repId } = await readBody(req);
        const uname = String(name || '').trim();
        if (!uname) return json(res, 400, { error: '名前が必要です' });
        const pw = randomPassword();
        const { salt, hash } = hashPassword(pw);
        const db = getDb();
        db.users[uname] = { username: uname, name: uname, role: 'rep', repId: repId || null, salt, hash };
        save();
        return json(res, 200, { username: uname, password: pw });   // 初期パスワードは一度だけ返す
      }

      // 管理者：LINEログインで自動作成された保留中(repId未設定)のユーザー一覧（owner専用）
      // Rumina Coach 連携のため、氏名(表示名)を見てkintoneの営業コード(staff_code)を
      // 割り当てる下準備の一覧を返す。
      if (path === '/api/admin/pending-line-users' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const db = getDb();
        const pending = Object.values(db.users)
          .filter(u => u.lineId && !u.repId)
          .map(u => ({ username: u.username, name: u.name, lineId: u.lineId }));
        return json(res, 200, { pending });
      }

      // 管理者：LINEログイン済みユーザーに kintoneの営業コード(repId)を割り当てる（owner専用）
      if (path === '/api/admin/link-rep' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const { username, repId } = await readBody(req);
        const db = getDb();
        const u = db.users[String(username || '')];
        if (!u) return json(res, 404, { error: 'ユーザーが見つかりません' });
        if (!repId) return json(res, 400, { error: 'repId(営業コード)が必要です' });
        u.repId = String(repId).trim();
        u.pending = false;
        save();
        return json(res, 200, { ok: true, username: u.username, repId: u.repId });
      }

      // Rumina Coach 連携：営業コード(repId) → LINE userId の対応表を返す（共有シークレット認証）。
      // repIdが割り当て済み(=/api/admin/link-rep 済み)のユーザーのみ含む。
      if (path === '/api/rep-line-map' && req.method === 'GET') {
        const secret = url.searchParams.get('secret') || '';
        if (!COACH_WEBHOOK_SECRET || secret !== COACH_WEBHOOK_SECRET) return json(res, 401, { error: 'Unauthorized' });
        const db = getDb();
        const map = Object.values(db.users)
          .filter(u => u.repId && u.lineId && !isGoneUser(u))   // 取引終了の会社の人はCoachの送信先に渡さない
          .map(u => ({ repId: u.repId, name: u.name, lineId: u.lineId }));
        return json(res, 200, { map });
      }

      // 自分の最新レポート
      if (path === '/api/my/latest' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me) return json(res, 401, { error: '未ログイン' });
        return json(res, 200, { submission: getDb().submissions[me.username] || null });
      }

      /* ---------- 成功モデル（カルテの“基準値”） ---------- */
      // 現在登録されている成功モデルを返す（未登録なら null＝初期値運用）
      if (path === '/api/model' && req.method === 'GET') {
        return json(res, 200, { model: getDb().model || null });
      }

      // 成功モデル登録（owner専用）：解析済みセッションの録音を“基準”に採用
      if (path === '/api/model/register' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const { sessionId } = await readBody(req);
        const s = SESSIONS.get(sessionId);
        if (!s || !s.result || !Array.isArray(s.result.pings)) return json(res, 404, { error: 'この録音の解析結果が見つかりません（解析直後に登録してください）' });
        const { profile, denom } = computeModelProfile(s.result.pings);
        if (denom < 3) return json(res, 400, { error: `会話が成立した訪問が${denom}件しかありません（3件以上の録音で登録してください）` });
        const model = { profile, denom, by: me.name, at: new Date().toISOString(), source: s.result.source || 'whisper' };
        getDb().model = model; save();
        return json(res, 200, { model });
      }

      // 成功モデルを初期値へ戻す（owner専用）
      if (path === '/api/model/reset' && req.method === 'POST') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        getDb().model = null; save();
        return json(res, 200, { model: null });
      }

      /* ---------- 診断ログ（録音の記録） ---------- */
      // 一覧（owner専用）：軽量メタのみ。新しい順。
      if (path === '/api/log' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        return json(res, 200, { reports: getDb().reports || [] });
      }
      // 詳細（owner専用）：文字起こし全文・訪問明細・KPIまで
      const mLog = path.match(/^\/api\/log\/(.+)$/);
      if (mLog && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const rec = getReport(decodeURIComponent(mLog[1]));
        return rec ? json(res, 200, { report: rec }) : json(res, 404, { error: 'ログが見つかりません' });
      }
      // 削除（owner専用）：誤出稿や検証データの後始末。実体JSONと索引の両方を消す。
      if (mLog && req.method === 'DELETE') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const id = decodeURIComponent(mLog[1]);
        const ok = deleteReport(id);
        return json(res, ok ? 200 : 404, ok ? { ok: true, id } : { error: 'ログが見つかりません' });
      }

      /* ---------- B-6：LINE↔kintone↔鬼教官 名寄せ・個別コーチング ---------- */
      // LINEログイン済みユーザー一覧（owner専用）：名寄せUIの元データ
      if (path === '/api/admin/line-users' && req.method === 'GET') {
        const me = currentUser(req);
        if (!me || me.role !== 'owner') return json(res, 403, { error: '権限がありません' });
        const db = getDb();
        const users = Object.values(db.users).filter(u => u.lineId).map(u => ({
          username: u.username, name: u.name, role: u.role, lineId: u.lineId,
          repId: u.repId || null, pending: !!u.pending, hasLatest: !!db.submissions[u.username],
        }));
        return json(res, 200, { users });
      }

      // LINE bot 個別コーチング連携：lineId or repId から本人の最新診断＋一言処方を返す。
      // 共有シークレット(BOT_API_SECRET)必須。botが「あなたについて教えて？」等で叩く想定。
      if (path === '/api/coach-context' && req.method === 'GET') {
        if (!BOT_API_SECRET || (url.searchParams.get('secret') || '') !== BOT_API_SECRET) return json(res, 401, { error: 'Unauthorized' });
        const lineId = url.searchParams.get('lineId') || '', repId = url.searchParams.get('repId') || '', name = url.searchParams.get('name') || '';
        if (!lineId && !repId && !name) return json(res, 400, { error: 'lineId か repId か name が必要です' });
        const db = getDb();
        // lineId(鬼教官に直接ログイン済み) → repId → name(ポータルのLINEログインで本人選択済みの氏名／botが橋渡し)の順で照合
        const user = Object.values(db.users).find(u => (lineId && u.lineId === lineId) || (repId && u.repId === repId) || (name && u.name === name));
        if (!user) return json(res, 404, { found: false, error: 'このLINE/営業コード/氏名に紐づくユーザーが未登録です' });
        if (isGoneUser(user)) return json(res, 404, { found: false, excluded: true, error: '取引終了の会社のため対象外です' });
        return json(res, 200, coachContext(user, db.submissions[user.username] || null));
      }

      // LINE bot向け：氏名から鬼教官に直接ログイン済みのLINE userIdを引く（あれば）。
      // ポータル未登録でも鬼教官にログイン済みの人を個別に特定するための橋渡し。共有シークレット必須。
      if (path === '/api/line/by-name' && req.method === 'GET') {
        if (!BOT_API_SECRET || (url.searchParams.get('secret') || '') !== BOT_API_SECRET) return json(res, 401, { error: 'Unauthorized' });
        const name = (url.searchParams.get('name') || '').trim();
        if (!name) return json(res, 400, { error: 'name が必要です' });
        if (cyzen.isExcludedPerson({ name })) return json(res, 200, { found: false, excluded: true });   // 取引終了の会社の人には送らない
        const norm = s => String(s || '').replace(/\s+/g, '').normalize('NFKC');
        const db = getDb();
        const user = Object.values(db.users).find(u => u.lineId && norm(u.name) === norm(name));
        if (user) return json(res, 200, { found: true, lineId: user.lineId, via: 'onikyokan' });
        // 鬼教官を一度も開いていない人はこちらに居ない。名寄せの正本はポータル
        // （LINEログイン＋本人選択でdriverが確定している）なので、そちらに聞く。
        if (PORTAL_URL && BOT_API_SECRET) {
          try {
            const r = await fetch(`${PORTAL_URL}/api/coach/line-id?secret=${encodeURIComponent(BOT_API_SECRET)}&name=${encodeURIComponent(name)}`);
            if (r.ok) {
              const j = await r.json();
              if (j && j.found && j.lineId) return json(res, 200, { found: true, lineId: j.lineId, via: 'portal' });
            }
          } catch (e) { console.warn('[by-name] ポータル照会に失敗:', e.message); }
        }
        return json(res, 404, { found: false });
      }

      // ① アップロード：ファイル本文を raw で受けて保存（multipart不要）
      if (path === '/api/audio/upload' && req.method === 'POST') {
        if (!API_KEY) return json(res, 400, { error: 'OPENAI_API_KEY が未設定です。.env を確認してください。' });
        const meUp = currentUser(req);
        if (meUp && !hasConsent(meUp)) return json(res, 403, { error: '録音・解析への同意が必要です。', needConsent: true });
        const id = randomUUID();
        const fileName = decodeURIComponent(req.headers['x-file-name'] || 'recording.m4a');
        const dir = join(UPLOAD_DIR, id);
        await mkdir(dir, { recursive: true });
        const dest = join(dir, fileName.replace(/[^\w.\-]/g, '_'));
        await streamPipeline(req, createWriteStream(dest));
        SESSIONS.set(id, {
          id, fileName, path: dest, status: 'queued', stage: null, progress: { done: 0, total: 0 },
          userName: (currentUser(req) || {}).username || null,
          salesRepId: req.headers['x-sales-rep-id'] || null, uploadedAt: new Date().toISOString(),
          startHour: +(req.headers['x-start-hour'] || 9), result: null, error: null,
          // Rumina Coach 連携：測定依頼リンク（?staff=&iv=）から来た場合のみ設定される
          interventionId: req.headers['x-intervention-id'] || null,
          staffCode: req.headers['x-staff-code'] || null,
        });
        return json(res, 200, { sessionId: id, fileName });
      }

      // Plaud NotePin 文字起こし取り込み（Whisper不要・即時解析）
      if (path === '/api/audio/import' && req.method === 'POST') {
        const meImp = currentUser(req);
        const body = await readBody(req);
        // 認可：ログイン中の本人、または 共有シークレット付きのサーバー間取り込み(GAS等) のみ許可。
        const ingestSecret = url.searchParams.get('secret') || body.secret || '';
        const ingestOk = !!INGEST_SECRET && ingestSecret === INGEST_SECRET;
        if (!meImp && !ingestOk) return json(res, 401, { error: 'ログイン、または取り込み用の合言葉(secret)が必要です。' });
        if (meImp && !hasConsent(meImp)) return json(res, 403, { error: '録音・解析への同意が必要です。', needConsent: true });
        if (!body.export) return json(res, 400, { error: 'export（Plaud書き出し）がありません' });
        let parsed;
        try { parsed = parsePlaud(body.export); }
        catch (e) { return json(res, 400, { error: '書き出しの解析に失敗しました：' + e.message }); }
        const { segments, meta } = parsed;
        if (!segments.length) return json(res, 400, { error: '有効なセグメントがありません' });
        const id = randomUUID();
        const rep = { name: body.name || meta.recordingId || 'インポート', team: '', workdayCount: 22 };
        const date = new Date().toISOString().slice(0, 10);
        const crm = await fetchAppointments(rep.name, date);   // CRMから確定アポ数を自動取得
        const meCz = currentUser(req);
        const repCode = body.repId || (meCz && getDb().users[meCz.username] || {}).repId || null;
        const { analysis, pings, transcript } = analyze(segments, withCyzen({
          durationSec: meta.durationSec, startHour: body.startHour ?? meta.startHour ?? 9,
          salesRep: rep, benchmark: BENCHMARK, date,
          gps: Array.isArray(body.gps) ? body.gps : null,
          diarize: meta.hasSpeakers ? 'acoustic' : 'heuristic',
          crmAppointmentCount: crm ? crm.count : undefined,
          modelTalk: modelTalk(),
        }, repCode, date));
        // Claude APIで鬼教官の講評を生成（ANTHROPIC_API_KEY 未設定なら null → フロントはルールベースにフォールバック）
        analysis.aiCritique = await generateCritique({ analysis, transcript, benchmark: BENCHMARK, modelTalk: modelTalk() });
        const result = { sessionId: id, source: 'plaud', device: meta.device, benchmark: BENCHMARK, analysis, pings, transcript };
        SESSIONS.set(id, { id, status: 'done', result });
        // マイページ保存：ログイン中はその本人、サーバー間取り込み(GAS)は repId/氏名で該当repを特定して保存。
        const me = currentUser(req) || findRepUser(body.repId, rep.name);
        if (me) { getDb().submissions[me.username] = { at: new Date().toISOString(), name: me.name || rep.name, analysis }; save(); }
        // 診断ログを永続化（文字起こし全文つき）
        persistReport(id, result, me ? me.username : null);
        // Rumina Coach 連携：測定依頼リンク（?staff=&iv=）経由でインポートした場合のみ送信
        if (body.interventionId) notifyCoach(body.interventionId, analysis);
        return json(res, 200, result);
      }

      // ②〜④ 解析実行（transcribe→segment→extract を一括起動・非同期）
      if (path === '/api/audio/analyze' && req.method === 'POST') {
        const { sessionId, gps } = await readBody(req);
        const s = SESSIONS.get(sessionId);
        if (!s) return json(res, 404, { error: 'session not found' });
        if (Array.isArray(gps) && gps.length) s.gps = gps;   // Phase 2：位置ログ（任意）
        runPipeline(s).catch(e => { s.status = 'failed'; s.error = e.message; });
        return json(res, 202, { sessionId, status: 'processing' });
      }

      // ステータス・ポーリング
      const mSess = path.match(/^\/api\/sessions\/(.+)$/);
      if (mSess && req.method === 'GET') {
        const s = SESSIONS.get(mSess[1]);
        if (!s) return json(res, 404, { error: 'not found' });
        return json(res, 200, { id: s.id, status: s.status, stage: s.stage, progress: s.progress, error: s.error });
      }

      // レポート取得
      const mRep = path.match(/^\/api\/reports\/(.+)$/);
      if (mRep && req.method === 'GET') {
        const s = SESSIONS.get(mRep[1]);
        if (!s || !s.result) return json(res, 404, { error: 'report not ready' });
        return json(res, 200, s.result);
      }

      return json(res, 404, { error: 'unknown api route' });
    }

    // ---------- 静的SPA ----------
    let file = path === '/' ? '/index.html' : path;
    try {
      const buf = await readFile(join(ROOT, file));
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(buf);
    } catch {
      const buf = await readFile(join(ROOT, 'index.html')); // SPAフォールバック
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(buf);
    }
  } catch (e) {
    json(res, 500, { error: e.message });
  }
});

/* ---------- パイプライン本体 ---------- */
async function runPipeline(s) {
  s.status = 'transcribing'; s.stage = 'split';
  const duration = await probeDuration(s.path);           // ffprobeが無ければ null
  const chunks = await toChunks(s.path);                  // 24MB以下なら1チャンク（ffmpeg不要）
  s.progress = { done: 0, total: chunks.length };

  // ③ 文字起こし（チャンクを順次エンジンへ。並列にする場合はここをPromise poolに）
  s.stage = 'transcribe';
  const useDeepgram = STT === 'deepgram' && deepgram.ready();
  let segments = [];
  for (const ch of chunks) {
    const segs = useDeepgram
      ? await deepgram.transcribe(ch, { lang: 'ja' })                                    // 話者分離＋用語ブースト＋数字整形
      : await whisper.transcribe(ch, { lang: 'ja', prompt: DOMAIN_PROMPT, model: MODEL, apiKey: API_KEY });
    segments = segments.concat(segs);
    s.progress.done++;
  }
  segments.sort((a, b) => a.startSec - b.startSec);

  // ③-b 日本語の後処理：漢数字→算用数字（Deepgramのnumeralsは日本語に効かない）＋用語の誤認補正
  segments = normalizeSegments(segments);

  // ④ 話者の役割確定：Deepgramの話者番号 → sales/customer（1日で最も長く喋る＝営業）
  let diarizeMethod = process.env.DIARIZE;      // 既定=heuristic、'none'で無効化
  let speakerStats = null;
  if (useDeepgram) {
    const roled = deepgram.assignRoles(segments);
    if (roled.salesSpeaker !== null) {
      segments = roled.segments;
      speakerStats = roled.stats;
      diarizeMethod = 'acoustic';               // 実測済み＝推定バナーを出さない
    }
  }

  // ⑤⑥ ピンポン分割＋KPI抽出
  s.status = 'analyzing'; s.stage = 'segment';
  const rep = { name: s.fileName.replace(/\.[^.]+$/, ''), team: '', workdayCount: 22 };
  const runDate = new Date().toISOString().slice(0, 10);
  const repCode = (s.userName && getDb().users[s.userName] || {}).repId || null;
  const { analysis, pings, transcript } = analyze(segments, withCyzen({
    durationSec: duration, startHour: s.startHour, salesRep: rep, benchmark: BENCHMARK,
    date: runDate, gps: s.gps || null,
    diarize: diarizeMethod,
    modelTalk: modelTalk(),
  }, repCode, runDate));

  // ⑦ 講評・AI採点（話者ラベル付きの文字起こしを渡す。キー未設定ならどちらもnullで素通り）
  s.stage = 'coach';
  analysis.sttProvider = useDeepgram ? `deepgram:${deepgram.model()}` : `whisper:${MODEL}`;
  analysis.speakerStats = speakerStats;
  const labeled = useDeepgram ? deepgram.toLabeledText(segments) : transcript;
  try {
    analysis.aiCritique = await generateCritique({ analysis, transcript: labeled, benchmark: BENCHMARK, modelTalk: modelTalk() });
    analysis.aiScore = await scoreTalk({
      labeledTranscript: labeled,
      diarized: diarizeMethod === 'acoustic',
      kpis: {
        総ピンポン: analysis.totalPings, 在宅反応率: analysis.homeResponseRate,
        アポ率: analysis.appointmentRate, 平均会話秒: analysis.averageConversationSeconds,
        冒頭質問率: analysis.openingQuestionRate, 切り返し: analysis.averageRebuttalCount,
      },
    });
  } catch (e) { console.warn('[coach] 講評/採点をスキップ:', e.message); }

  // 文字起こし済み → 音声の自動削除（PURGE_AUDIO_AFTER_ANALYZE=on のとき）
  let audioRetained = true;
  if (PURGE_AUDIO) {
    try { await rm(join(UPLOAD_DIR, s.id), { recursive: true, force: true }); audioRetained = false; }
    catch (e) { console.error('[purge] 音声削除に失敗:', e.message); }
  }

  s.stage = 'analyze';
  s.result = { sessionId: s.id, source: 'whisper', audioRetained, benchmark: BENCHMARK, analysis, pings, transcript };
  s.status = 'done'; s.stage = 'coach';
  // 本人の最新レポート＋診断ログを永続化（文字起こし全文つき）
  if (s.userName) { const u = getDb().users[s.userName]; if (u) { getDb().submissions[u.username] = { at: new Date().toISOString(), name: u.name, analysis }; save(); } }
  persistReport(s.id, s.result, s.userName || null);
  notifyCoach(s.interventionId, analysis); // fire-and-forget（Coach連携時のみ・未設定なら何もしない）
}

/* ライブ取り込み1回分。安全弁：担当者50名未満なら（＝空/失敗）適用せず既存維持。 */
let lastIngest = { at: null, ok: null, note: 'not-run' };
// 歩行取り込みの直近結果。空のときに理由（打刻0件なのか未設定なのか）を追えるようにする。
let lastWalkRun = { at: null, ok: null, note: 'not-run' };
async function runLiveIngest() {
  if (!cyzenApi.ready()) { lastIngest = { at: new Date().toISOString(), ok: false, note: 'api未設定' }; return lastIngest; }
  try {
    const r = await cyzenIngest.ingestReports({ days: 31 });
    if (!r.ok) { lastIngest = { at: new Date().toISOString(), ok: false, note: r.error }; return { ...lastIngest }; }
    // 安全弁：担当者50名未満（空）か、稼働レコード20件未満（＝報告書のマッピング失敗の疑い）なら適用しない
    if (r.users.size < 50 || r.day.size < 20) { lastIngest = { at: new Date().toISOString(), ok: false, note: `適用せず（担当者${r.users.size}名 / 稼働${r.day.size}レコード＝空 or マッピング要確認）。同梱データ維持`, diag: r.diag }; return { ...lastIngest }; }
    cyzen.applyLive(r.users, r.day, r.meta);
    lastIngest = { at: new Date().toISOString(), ok: true, note: `適用：担当者${r.users.size}名 / 報告${r.diag.reports}件 / 稼働${r.day.size}レコード`, diag: r.diag };
    console.log(`✓ cyzenライブ取り込み：${lastIngest.note}`);
    return { ...lastIngest };
  } catch (e) {
    lastIngest = { at: new Date().toISOString(), ok: false, note: 'エラー: ' + e.message };
    console.error('[cyzen ingest]', e.message);
    return { ...lastIngest };
  }
}

server.listen(PORT, () => {
  console.log(`Rumina 鬼教官 (Phase 1) → http://localhost:${PORT}`);
  console.log(API_KEY ? '✓ Whisper 接続可（OPENAI_API_KEY 検出）' : '⚠ OPENAI_API_KEY 未設定 → モックUIのみ動作');
  // cyzenデータがある時だけ入力リマインドのスケジューラを起動（実送信はenv+トークンで有効化）
  if (cyzen.ready()) reminders.startScheduler();
  // 毎日1回の配信管制。研修が要る人へ1通だけ送る（既定はドライラン）。
  // 研修ゲートはcyzenが無くても回るので、cyzenの有無に関わらず起動する。
  dispatch.startScheduler();
  // UNIVA FIT 行動量チェック（毎朝。既定はオーナー本人へのDMだけ＝試作）
  if (cyzen.ready()) univafit.startScheduler();
  // cyzen API があれば5分ごとに報告書ベースの行動量を最新化（空データは適用しない安全弁つき）
  if (cyzenApi.ready() && !/^(0|off|false)$/i.test(process.env.CYZEN_LIVE_REFRESH || '')) {
    const MIN = Math.max(1, Number(process.env.CYZEN_REFRESH_MINUTES || 5));
    console.log(`✓ cyzenライブ更新スケジューラ起動（${MIN}分ごと）`);
    runLiveIngest();   // 起動直後に1回
    setInterval(() => { runLiveIngest().catch(e => console.error('[cyzen ingest]', e.message)); }, MIN * 60 * 1000);

    // GPS履歴から歩行距離を貯める。件数が多いので報告書より間隔を空ける（既定60分）。
    if (!/^(0|off|false)$/i.test(process.env.WALK_LIVE_REFRESH || '')) {
      const WMIN = Math.max(10, Number(process.env.WALK_REFRESH_MINUTES || 15));
      // 取り込みは通常「直近2日」だけを見る。起動後の初回だけは窓を広げて、
      // 今月ぶんの穴（デプロイ中や不具合で落ちた日）を埋め戻す。
      const BACKFILL = Math.max(2, Number(process.env.WALK_BACKFILL_DAYS || 35));
      let firstWalk = true;
      const runWalk = () => walkIngest.ingestWalk(firstWalk ? { days: BACKFILL } : {})
        .then((r) => { firstWalk = false; return r; })
        .then(r => {
          lastWalkRun = { at: new Date().toISOString(), ok: !!r.ok,
                          note: r.ok ? `打刻${r.histories}件 / 軌跡${r.trackings || 0}件（${r.trackDays || 0}人日）/ ${r.days}人日 / ${r.users}名 / ${r.span || '-'}${r.trackError ? ' / 軌跡の取得に失敗: ' + r.trackError : ''}` : r.error,
                          miss: r.miss || null, keys: r.keys || null, shape: r.shape || null };
          console.log(r.ok
            ? `✓ 歩行距離を取り込み：打刻${r.histories}件 / 軌跡${r.trackings || 0}件 / ${r.days}人日${r.trackError ? '（軌跡の取得に失敗: ' + r.trackError + '）' : ''}`
            : `⚠ 歩行距離の取り込み見送り：${r.error}`);
        })
        .catch(e => { lastWalkRun = { at: new Date().toISOString(), ok: false, note: String(e.message || e).slice(0, 120) };
                      console.error('[walk ingest]', e.message); });
      setTimeout(runWalk, 90 * 1000);          // 起動直後の負荷集中を避ける
      setInterval(runWalk, WMIN * 60 * 1000);
      console.log(`✓ 歩行距離の取り込みスケジューラ起動（${WMIN}分ごと）`);
    }
  }
});
