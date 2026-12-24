/* ============================================================
   初心者研修「営業解禁ゲート」

   仕様書のSupabase前提（Postgres/RLS/auth.users）は、このアプリの作りに
   読み替えている：テーブル→db.jsonのコレクション、RLS→サーバ側の権限チェック。
   採点はすべてここで行い、**出題APIは answer_index を返さない**。

   運用の決めごと（2026-09-25 オーナー承認）：
   ・営業解禁は**状態を出すだけ**。発到停止は運用ルールで行う（このアプリに
     アポ登録・訪問記録・顧客登録が無く、止める対象を持たないため）。
   ・承認は owner。上長ロールは後から足せるよう approve() は役割を引数で受ける。
   ・verified_by（人が中身を読んだ記録）は、出題の可否ではなく**記録**として持つ。
     以前は錠前にしていたが、押されるまで新人が教材すら開けず行き止まりになったため、
     2026-09-30 オーナー判断で外した。出題の可否は isActive が持つ。
     ただし安全・法令（safety_law）の未確認数は研修管理の先頭に出して、抜けを放置しない。
   ============================================================ */
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { getDb, save } from './store.mjs';
import * as oral from './oral.mjs';
import * as lessons from './lessons.mjs';
import { isExcludedPerson } from './cyzen.mjs';

const SEED = join(new URL('..', import.meta.url).pathname, 'seed', 'training-seed.json');

/* ---- ステップの定義（仕様書 第2-1章） ---- */
export const STEPS = {
  1: {
    key: 'must30', title: '必修暗記テスト「鬼の30箇条」', count: 30, pass: 'perfect', cooldownMin: 30, dailyCap: 5,
    purpose: '玄関先で法令に触れないための最低限を、考えなくても言える状態にする',
    contents: '第一声で伝える3つ／断られたときの引き際／クーリングオフ／太陽光と蓄電池の基礎／記録と報告の決めごと',
    studyMin: 20, examMin: 15,
    passRule: '30問すべて正解。1問でも落とすと合格になりません',
    retryRule: '不合格から30分あけて再受験。1日5回まで',
  },
  2: {
    key: 'basic100', title: '基礎知識100問テスト', count: 100, pass: 90, cooldownMin: 0, dailyCap: 0, safetyAllCorrect: true, blockedByReview: true,
    purpose: 'お客様の質問に、その場で事実で答えられるようにする',
    contents: '太陽光の基礎／蓄電池／機器と工事／制度と電気料金／経済性／法令順守／業界と制度の歴史',
    studyMin: 45, examMin: 40,
    passRule: '90点以上。あわせて、法令に関わる問題を1問も落とさないこと',
    retryRule: '間違えた問題が復習キューに入ります。2回連続で正解して卒業するまで受け直せません',
  },
  3: {
    key: 'law', title: '特商法テスト', count: 30, pass: 'perfect', cooldownMin: 60 * 24, dailyCap: 3, expiresMonths: 6,
    purpose: '訪問販売で、お客様と会社と自分を守る',
    contents: '特定商取引法／消費者契約法／景品表示法。行政処分と罰則まで',
    studyMin: 25, examMin: 15,
    passRule: '30問すべて正解',
    retryRule: '不合格から24時間あけて再受験。1日3回まで',
    note: '合格から6ヶ月で失効します。法改正があったときも失効します',
  },
  4: {
    key: 'oral', title: '鬼教官 最終口頭試問', count: 5, pass: 8, cooldownMin: 60 * 24, dailyCap: 0,
    purpose: '覚えたことを、自分の口から言えるかを見る。選べることと言えることは別',
    contents: '玄関先の5場面。名乗りと目的／断られたときの引き際／クーリングオフ／試算の前提／不利になる事実',
    studyMin: 0, examMin: 20,
    passRule: '10点満点で8点以上。0点の問が1つでもあると不合格。言ってはいけない言い回しが1つでも出たら不合格',
    retryRule: '不合格から24時間あけて再受験',
    note: '選択肢はありません。話すか、打ち込むかで答えます',
  },
};
/* STEP2のカテゴリ配分（仕様書 第10-1章） */
export const STEP_KEYS = ['must30', 'basic100', 'law', 'oral'];
export const BASIC_MIX = { A_basic: 20, B_battery: 13, C_equipment: 9, D_system: 17, E_economics: 10, F_compliance: 10, G_history: 13, H_power_cost: 8 };
/* H_power_cost（電力の原価）は2026-11追加。電気代がなぜ動くのかを供給側から説明できないと、
   明細ドライブで「なぜ上がったのか」に答えられないため。合計100問は維持し、
   在庫に余裕があり現場での比重が相対的に低いC_equipment/B_battery/G_history/D_systemから8問ぶん回した。 */

function root() {
  const db = getDb();
  db.training ||= { questions: [], attempts: [], review: {}, cert: {}, audit: [], asks: [], seededAt: null };
  const t = db.training;
  t.questions ||= []; t.attempts ||= []; t.review ||= {}; t.cert ||= {}; t.audit ||= []; t.asks ||= [];
  return t;
}

/** 初回起動時に問題を投入する。既にある code は触らない（管理画面の編集を潰さない）。 */
export function seedQuestions() {
  const t = root();
  if (!existsSync(SEED)) return { seeded: 0, total: t.questions.length, note: 'seedファイルがありません' };
  let rows; try { rows = JSON.parse(readFileSync(SEED, 'utf8')); } catch (e) { return { seeded: 0, error: e.message }; }
  const byCode = new Map(t.questions.map(q => [q.code, q]));
  let n = 0, updated = 0, opened = 0;
  for (const r of rows) {
    const body = {
      code: r.code, testType: r.test_type, category: r.category,
      tags: r.tags || [], question: r.question, choices: r.choices, answerIndex: r.answer_index,
      explanation: r.explanation, talkExample: r.talk_example || '', difficulty: r.difficulty || 1,
      sourceNote: r.source_note || '',
      // 社内の運用と合っているかは、法令や製品知識と違って外から確かめようがない。
      // どの問題がそれかを持たせ、確認画面で名指しできるようにする。
      needsOwnerCheck: r.needs_owner_check || null,
    };
    const cur = byCode.get(r.code);
    if (!cur) {
      // 出典つきで同梱したものは、最初から出題する。
      // 管理者が押すまで新人が何もできない状態にしない（2026-09-30 オーナー判断）。
      t.questions.push({ id: randomUUID(), ...body, verifiedBy: null, verifiedAt: null, isActive: true, updatedAt: new Date().toISOString() });
      n++;
      continue;
    }
    // 既にある問題：**人が確認済みのものは絶対に書き換えない**（承認を無かったことにしない）。
    // まだ確認待ちのものだけ、seedの直しを反映する。
    if (cur.verifiedBy) continue;
    let changed = false;
    // 以前の版で閉じてあったものを開ける。ただし管理者が明示的に止めたもの（suspended）は触らない。
    if (cur.isActive === false && !cur.suspended) { cur.isActive = true; opened++; }
    for (const [k, v] of Object.entries(body)) {
      if (JSON.stringify(cur[k]) !== JSON.stringify(v)) { cur[k] = v; changed = true; }
    }
    if (changed) { cur.updatedAt = new Date().toISOString(); updated++; }
  }
  if (n || updated || opened) { t.seededAt = new Date().toISOString(); save(); }
  return { seeded: n, updated, opened, total: t.questions.length };
}

/* ---- 監査ログ（追記のみ。消す手段を用意しない） ---- */
export function audit(actor, targetUser, action, detail = {}) {
  const t = root();
  t.audit.push({ id: t.audit.length + 1, actor: actor || null, target: targetUser || null, action, detail, at: new Date().toISOString() });
  if (t.audit.length > 20000) t.audit.splice(0, t.audit.length - 20000);   // 上限だけ設ける
  save();
}
export function auditList({ limit = 200, user = '' } = {}) {
  const t = root();
  return t.audit.filter(r => !user || r.target === user || r.actor === user).slice(-limit).reverse();
}

/* ---- 認定 ---- */
export function cert(user) {
  const t = root();
  t.cert[user] ||= { status: 'locked', step1At: null, step2At: null, step3At: null, step3Expires: null, step4At: null, approvedBy: null, approvedAt: null, suspendedReason: null, updatedAt: new Date().toISOString() };
  const c = t.cert[user];
  // 期限切れは読むたびに反映（バッチに頼らない）
  if (c.step3Expires && c.status === 'cleared' && Date.parse(c.step3Expires) < Date.now()) {
    c.status = 'suspended'; c.suspendedReason = '特商法認定の有効期限切れ'; c.updatedAt = new Date().toISOString();
    save(); audit('system', user, 'suspend', { reason: '期限切れ' });
  }
  return c;
}
export function certPublic(user) {
  const c = cert(user);
  return { status: c.status, step1At: c.step1At, step2At: c.step2At, step3At: c.step3At, step3Expires: c.step3Expires, step4At: c.step4At, approvedAt: c.approvedAt, suspendedReason: c.suspendedReason };
}

/** いま受けられるステップ（順番にしか開かない） */
/* STEP4（口頭試問）が使える状態か。
   問題が揃っていて、かつ採点につながることの両方が要る。
   どちらかが欠けている間は、STEP3までの合格をもって「面談で判断する」段へ進める。
   ここを塞いだままにすると、STEP1〜3を全部通した人が永久に営業解禁に到達できない。 */
export function oralReady() { try { return !!oral.ready().ok; } catch (e) { return false; } }
export function oralStatus() { try { return oral.ready(); } catch (e) { return { ok: false, questions: 0, ai: false }; } }

export function unlockedStep(user) {
  const c = cert(user);
  if (!c.step1At) return 1;
  if (!c.step2At) return 2;
  if (!c.step3At || (c.step3Expires && Date.parse(c.step3Expires) < Date.now())) return 3;
  if (!c.step4At) return oralReady() ? 4 : 5;   // 口頭試問が未整備なら面談へ回す
  return 5;   // 承認待ち
}

/* ---- 出題 ----
   出題されるのは isActive のものだけ。**確認者（verifiedBy）は見ない。**

   以前は「人が確認するまで1問も出さない」錠前にしていた。中身を誰も読んでいない
   状態で新人に出したくなかったため。ただ、その結果として管理者が押すまで新人が
   教材すら開けず、行き止まりになっていた。
   2026-09-30 オーナー判断で錠前を外す。確認は**誰が中身を見たかの記録**として残す
   （研修管理に「まだ確認していない問題」として出るので、抜けは追える）。

   新人を現場に出さない関門は、こちらではなく**段階開放（stageOf / STAGES）**が持つ。
   研修を通した人だけが現場の画面とデータに入れる、という線はそのまま。 */
const activeOf = (t, testType) => t.questions.filter(q => q.isActive && q.testType === testType);
const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

/** 出題可能かと、足りない場合の内訳を返す（問題バンクが育つまでの見える化）。 */
export function availability(step) {
  const t = root(); const S = STEPS[step]; if (!S) return null;
  if (step === 4) {
    // 口頭試問は選択式と問題の持ち方が違う（seed/oral.json）。採点につながるかも条件に入る。
    const r = oralStatus();
    return { step, need: oral.COUNT, have: r.questions, ok: !!r.ok, ai: r.ai, graderWhy: (r.grader && r.grader.why) || null };
  }
  if (step === 2) {
    const per = {};
    for (const [cat, need] of Object.entries(BASIC_MIX)) per[cat] = { need, have: activeOf(t, 'basic100').filter(q => q.category === cat).length };
    const total = Object.values(per).reduce((n, x) => n + x.have, 0);
    return { step, need: S.count, have: total, ok: Object.values(per).every(x => x.have >= x.need), per };
  }
  const have = activeOf(t, S.key).length;
  return { step, need: S.count, have, ok: have >= S.count };
}

/** その段にもう合格しているか。合格後に受け直すのは「復習」で、成績でも合否でもない。 */
export function alreadyPassed(user, step) {
  const c = cert(user);
  return !!(step === 1 ? c.step1At : step === 2 ? c.step2At : step === 3 ? c.step3At : c.step4At);
}

/** クールダウン・回数制限・復習キューのチェック。受けられない理由を返す。 */
export function canStart(user, step) {
  const S = STEPS[step]; if (!S) return { ok: false, why: 'ステップが不正です' };
  const u = unlockedStep(user);
  if (step > u) return { ok: false, why: `STEP${u}に合格するまで受けられません` };
  const t = root();
  const mine = t.attempts.filter(a => a.user === user && a.step === step);
  const last = mine[mine.length - 1];
  /* もう合格している段は、いつでも何度でも受け直せる。
     間隔も1日の回数も見ない。合格を取るための受験ではないので、
     急いで受け直して通す、という動機がそもそも無い。 */
  if (alreadyPassed(user, step)) {
    if (S.blockedByReview) {
      const left = reviewQueue(user).length;
      if (left) return { ok: false, why: `復習キューが残っています（${left}問）。2回連続正解で卒業です`, reviewLeft: left };
    }
    const av0 = availability(step);
    if (!av0.ok && step === 4) return { ok: false, why: 'いま採点するAIが動いていないため、口頭試問を始められません。' };
    return { ok: true, isReview: true };
  }
  // 中断（aborted）も対象に入れる。問題を見たあと閉じて即受け直す、という抜け道をふさぐため。
  // notGraded（採点側が動かなかった）だけは本人のせいではないので対象外。
  if (S.cooldownMin && last && !last.passed && last.finishedAt && !last.notGraded) {
    const until = Date.parse(last.finishedAt) + S.cooldownMin * 60000;
    if (Date.now() < until) return { ok: false, why: '再受験までお待ちください', retryAt: new Date(until).toISOString() };
  }
  if (S.dailyCap) {
    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);   // JST
    const n = mine.filter(a => a.startedAt && new Date(Date.parse(a.startedAt) + 9 * 3600 * 1000).toISOString().slice(0, 10) === today).length;
    if (n >= S.dailyCap) return { ok: false, why: `本日の受験回数の上限（${S.dailyCap}回）に達しました` };
  }
  if (S.blockedByReview) {
    const left = reviewQueue(user).length;
    if (left) return { ok: false, why: `復習キューが残っています（${left}問）。2回連続正解で卒業です`, reviewLeft: left };
  }
  const av = availability(step);
  if (!av.ok) {
    // 問題は揃っているのにAIが動かない場合がある。止まっている理由をそのまま出す（問題不足と言うと直す場所を間違える）。
    // 問題数が足りているのに止まっているなら、原因は問題ではない。採点するAIが動いていない。
    const why = (av.have >= av.need)
      ? 'いま採点するAIが動いていないため、口頭試問を始められません。教材と確認問題はそのまま使えます。担当者に連絡してください。'
      : `確認済みの問題が足りません（${av.have}/${av.need}問）`;
    return { ok: false, why, availability: av };
  }
  return { ok: true };
}

/** 開いたまま閉じられた受験を「中断」として閉じる。
    閉じただけで待ち時間が消えるのを防ぐ。点は付けない（0点として残さない）。 */
function closeStale(user, step) {
  const t = root(); let n = 0;
  for (const a of t.attempts) {
    if (a.user !== user || a.step !== step || a.finishedAt) continue;
    a.finishedAt = new Date().toISOString(); a.aborted = true; a.passed = null; a.score = null;
    audit(user, user, 'abort', { step, why: '開いたまま閉じられたため中断として記録' });
    n++;
  }
  if (n) save();
  return n;
}

/** 受験開始。問題を選んで attempt を作り、**正解を含まない**問題文を返す。 */
export function start(user, step) {
  closeStale(user, step);
  const gate = canStart(user, step);
  if (!gate.ok) return { ok: false, ...gate };
  const t = root(); const S = STEPS[step];
  let picked = [];
  if (step === 2) {
    for (const [cat, need] of Object.entries(BASIC_MIX)) {
      picked.push(...shuffle(activeOf(t, 'basic100').filter(q => q.category === cat)).slice(0, need));
    }
    picked = shuffle(picked);
  } else {
    picked = shuffle(activeOf(t, S.key)).slice(0, S.count);
  }
  /* 合格済みの段を受け直したものは「復習」として記録する。
     ここを分けないと、復習で点を落とした人が成績の落ちた人に見えてしまう。 */
  const isReview = alreadyPassed(user, step);
  const attempt = {
    id: randomUUID(), user, step, startedAt: new Date().toISOString(), finishedAt: null,
    score: null, total: picked.length, passed: null, questionIds: picked.map(q => q.id), answers: [], aborted: false,
    isReview,
  };
  t.attempts.push(attempt); save();
  audit(user, user, isReview ? 'review-start' : 'start', { step, total: picked.length });
  return { ok: true, attemptId: attempt.id, step, total: picked.length, isReview, questions: picked.map(publicQuestion) };
}

/* ---- STEP4：口頭試問 ----
   選択式と別の経路にする。問題の形（選択肢がない）も採点の仕方（辞書＋AI）も違うため、
   既存の start/grade に無理に相乗りさせない。記録の置き場（attempts）だけ共有する。 */

/** 口頭試問を始める。5局面から1問ずつ。 */
export function startOral(user) {
  const gate = canStart(user, 4);
  if (!gate.ok) return { ok: false, ...gate };
  if (!oralReady()) return { ok: false, why: '口頭試問はいま使えません。STEP3までの合格として面談で判断します' };
  const t = root();
  const picked = oral.draw();
  if (picked.length < oral.COUNT) return { ok: false, why: '問題が足りません' };
  const isReview = alreadyPassed(user, 4);
  const attempt = {
    id: randomUUID(), user, step: 4, kind: 'oral', startedAt: new Date().toISOString(), finishedAt: null,
    score: null, total: oral.COUNT * 2, passed: null, questionIds: [], codes: picked.map(q => q.code),
    answers: [], aborted: false, isReview,
  };
  t.attempts.push(attempt); save();
  audit(user, user, isReview ? 'review-start' : 'start', { step: 4, total: picked.length });
  return { ok: true, attemptId: attempt.id, step: 4, total: picked.length, isReview, pass: oral.PASS_SCORE, max: oral.COUNT * 2, questions: picked.map(oral.forExam) };
}

/** 口頭試問の採点。answers = [{ code, answer, via }]
    採点につながらなかったときは**落とさない**。受験を無かったことにして面談へ回す。 */
export async function gradeOral(user, attemptId, answers = []) {
  const t = root();
  const a = t.attempts.find(x => x.id === attemptId && x.user === user && x.step === 4);
  if (!a) return { ok: false, why: '受験が見つかりません' };
  if (a.finishedAt) return { ok: false, why: 'この受験はすでに終了しています' };

  const r = await oral.grade((answers || []).filter(x => (a.codes || []).includes(x.code)));
  if (!r.graded) {
    // 機械が動かないことを理由に人を不合格にしない。回数も消費させない。
    a.finishedAt = new Date().toISOString(); a.aborted = true; a.passed = null; a.notGraded = true;
    save(); audit(user, user, 'oral_not_graded', { why: r.why });
    return { ok: true, graded: false, why: r.why };
  }

  a.finishedAt = new Date().toISOString();
  a.score = r.total; a.total = r.max; a.passed = r.passed;
  // 本人の答えと採点理由を残す。面談なしで解禁になるので、あとから経緯を追えること。
  a.answers = r.items.map(i => ({ code: i.code, phase: i.phase, answer: i.answer, via: i.via, score: i.score,
    missing: i.missing, comment: i.comment, risks: i.risks.map(x => ({ id: x.id, level: x.level, label: x.label })) }));
  a.model = r.model;
  a.viaDict = !!r.viaDict;
  // 辞書で判断がつかなかった人は「不合格」として残さない。面談で見る扱いにする。
  // 回数も消費させない（言い方の違いで拾えなかっただけで、本人の落ち度ではない）。
  if (r.toInterview) { a.passed = null; a.aborted = true; a.toInterview = true; }
  if (r.passed) markPassed(user, 4);
  save();
  audit(user, user, r.toInterview ? 'oral_to_interview'
    : a.isReview ? (r.passed ? 'review-pass' : 'review-miss') : (r.passed ? 'pass' : 'fail'),
    { step: 4, score: r.total, total: r.max, highCount: r.highCount, viaDict: !!r.viaDict });
  return { ok: true, graded: true, ...r, isReview: !!a.isReview, cert: certPublic(user), unlocked: unlockedStep(user) };
}

/** 新人に返す形。正解・解説は含めない。選択肢は毎回シャッフルし、並びを控えておく。 */
function publicQuestion(q) {
  // 採点は選んだ文字列で行うので、並び順を送り返す必要はない（順番からの推測も防ぐ）
  return { id: q.id, code: q.code, category: q.category, question: q.question, choices: shuffle(q.choices) };
}

/**
 * 採点。answers = [{questionId, choiceText, ms}]（表示順が毎回違うので**選んだ文字列**で受ける）
 * 時間切れ・無回答は choiceText を空で送れば不正解として扱う。
 */
export function grade(user, attemptId, answers = []) {
  const t = root();
  const a = t.attempts.find(x => x.id === attemptId && x.user === user);
  if (!a) return { ok: false, why: '受験が見つかりません' };
  if (a.finishedAt) return { ok: false, why: 'この受験はすでに終了しています' };
  const S = STEPS[a.step];
  const byId = new Map(t.questions.map(q => [q.id, q]));
  const sent = new Map(answers.map(x => [x.questionId, x]));

  const detail = [];
  let correct = 0, safetyMiss = 0;
  for (const qid of a.questionIds) {
    const q = byId.get(qid); if (!q) continue;
    const got = sent.get(qid);
    const chosen = got ? String(got.choiceText ?? '') : '';
    const ok = chosen !== '' && chosen === q.choices[q.answerIndex];
    if (ok) correct++; else if ((q.tags || []).includes('safety_law')) safetyMiss++;
    if (!ok) pushReview(user, qid); else bumpReview(user, qid);
    detail.push({ questionId: qid, code: q.code, chosen, correct: ok, answer: q.choices[q.answerIndex], explanation: q.explanation, talkExample: q.talkExample, ms: got ? got.ms : null });
  }

  const total = a.questionIds.length;
  let passed;
  if (S.pass === 'perfect') passed = correct === total;
  else passed = (Math.round(correct / Math.max(1, total) * 100) >= S.pass) && (!S.safetyAllCorrect || safetyMiss === 0);

  a.finishedAt = new Date().toISOString(); a.score = correct; a.total = total; a.passed = passed;
  a.answers = detail.map(d => ({ questionId: d.questionId, correct: d.correct, ms: d.ms }));
  /* 合格した場合だけ記録を更新する。復習で点を落としても合格は取り消さない。
     STEP3を受け直すと有効期限が延びる。これは意図した動き（法令の認定を取り直したことになる）。 */
  if (passed) markPassed(user, a.step);
  save();
  audit(user, user, a.isReview ? (passed ? 'review-pass' : 'review-miss') : (passed ? 'pass' : 'fail'),
    { step: a.step, score: correct, total, safetyMiss });

  return {
    ok: true, passed, isReview: !!a.isReview, score: correct, total, safetyMiss,
    rate: Math.round(correct / Math.max(1, total) * 100),
    byCategory: categoryRate(detail, byId),
    detail, cert: certPublic(user), reviewLeft: reviewQueue(user).length,
  };
}

function categoryRate(detail, byId) {
  const m = {};
  for (const d of detail) {
    const q = byId.get(d.questionId); if (!q) continue;
    m[q.category] ||= { correct: 0, total: 0 };
    m[q.category].total++; if (d.correct) m[q.category].correct++;
  }
  for (const k of Object.keys(m)) m[k].rate = Math.round(m[k].correct / Math.max(1, m[k].total) * 100);
  return m;
}

/** 中断（タブを閉じた等）。回数にはカウントし、不合格として閉じる。 */
export function abort(user, attemptId) {
  const t = root();
  const a = t.attempts.find(x => x.id === attemptId && x.user === user);
  if (!a || a.finishedAt) return { ok: false };
  a.finishedAt = new Date().toISOString(); a.aborted = true; a.passed = false; a.score = 0;
  save(); audit(user, user, 'abort', { step: a.step });
  return { ok: true };
}

function markPassed(user, step) {
  const c = cert(user); const now = new Date().toISOString();
  if (step === 1) c.step1At = now;
  if (step === 2) c.step2At = now;
  if (step === 3) {
    c.step3At = now;
    const d = new Date(); d.setMonth(d.getMonth() + STEPS[3].expiresMonths);
    c.step3Expires = d.toISOString();
  }
  if (step === 4) c.step4At = now;
  if (c.status === 'locked') c.status = 'in_training';
  // STEP4が未整備のうちは、STEP3までの合格で「承認待ち（面談で判断）」にする。
  if (c.step1At && c.step2At && c.step3At && (c.step4At || !oralReady()) && c.status !== 'cleared') c.status = 'pending';
  if (c.status === 'suspended' && step === 3) c.status = c.approvedAt ? 'cleared' : 'pending';
  c.suspendedReason = c.status === 'suspended' ? c.suspendedReason : null;
  c.updatedAt = now; save();
}

/* ---- 復習キュー（2回連続正解で卒業） ---- */
function pushReview(user, qid) {
  const t = root(); t.review[user] ||= {};
  t.review[user][qid] = { consecutive: 0, addedAt: t.review[user][qid]?.addedAt || new Date().toISOString() };
}
function bumpReview(user, qid) {
  const t = root(); const r = t.review[user]?.[qid]; if (!r) return;
  r.consecutive = (r.consecutive || 0) + 1;
  if (r.consecutive >= 2) delete t.review[user][qid];
}
export function reviewQueue(user) {
  const t = root(); const m = t.review[user] || {};
  const byId = new Map(t.questions.map(q => [q.id, q]));
  return Object.entries(m).map(([qid, r]) => {
    const q = byId.get(qid); if (!q) return null;
    return { ...publicQuestion(q), consecutive: r.consecutive || 0 };
  }).filter(Boolean);
}
/** 復習の1問に答える。2回連続正解で卒業。 */
export function answerReview(user, questionId, choiceText) {
  const t = root(); const q = t.questions.find(x => x.id === questionId);
  if (!q) return { ok: false };
  const ok = String(choiceText ?? '') === q.choices[q.answerIndex];
  if (ok) bumpReview(user, questionId); else { const r = t.review[user]?.[questionId]; if (r) r.consecutive = 0; }
  save();
  return { ok: true, correct: ok, answer: q.choices[q.answerIndex], explanation: q.explanation, talkExample: q.talkExample, left: reviewQueue(user).length };
}

/* ---- 管理 ---- */
export function approve(actor, user, comment = '') {
  const c = cert(user);
  if (c.status !== 'pending') return { ok: false, why: oralReady() ? 'STEP4まで合格していません' : 'STEP3まで合格していません' };
  // 口頭試問が未整備の間は、面談で判断したことを記録に残す（あとで経緯を追えるように）
  const viaInterview = !c.step4At && !oralReady();
  c.status = 'cleared'; c.approvedBy = actor; c.approvedAt = new Date().toISOString(); c.updatedAt = c.approvedAt;
  save(); audit(actor, user, 'approve', { comment, viaInterview });
  return { ok: true, cert: certPublic(user) };
}
export function suspend(actor, user, reason) {
  if (!reason) return { ok: false, why: '理由が必要です' };
  const c = cert(user);
  c.status = 'suspended'; c.suspendedReason = reason; c.updatedAt = new Date().toISOString();
  save(); audit(actor, user, 'suspend', { reason });
  return { ok: true, cert: certPublic(user) };
}
/** 法改正アラート：全員の特商法認定を失効させる。 */
export function expireAllLaw(actor, reason) {
  const t = root(); let n = 0;
  for (const [user, c] of Object.entries(t.cert)) {
    if (!c.step3At) continue;
    c.step3At = null; c.step3Expires = null;
    if (c.status === 'cleared' || c.status === 'pending') { c.status = 'suspended'; c.suspendedReason = reason || '法改正による再受験'; }
    c.updatedAt = new Date().toISOString(); n++;
  }
  save(); audit(actor, null, 'law_alert', { reason, affected: n });
  return { ok: true, affected: n };
}
/** 問題の確認（確認者名を入れて有効化）。名前が入るまで出題されない。 */
export function verifyQuestion(actor, code, verifiedBy, active = true) {
  const t = root(); const q = t.questions.find(x => x.code === code);
  if (!q) return { ok: false, why: '問題が見つかりません' };
  if (active && !verifiedBy) return { ok: false, why: '確認者名が必要です' };
  q.verifiedBy = verifiedBy || null; q.verifiedAt = verifiedBy ? new Date().toISOString() : null;
  q.isActive = !!(active && verifiedBy); q.updatedAt = new Date().toISOString();
  save(); audit(actor, null, 'question_verify', { code, verifiedBy, active: q.isActive });
  return { ok: true, code: q.code, isActive: q.isActive };
}

/* ---- 社内の運用に依る記載の了承 ----
   18問に「当社の運用と合っているか」という確認事項を付けていた。
   2026-10-02 オーナー指示：**現状の記載のままで了承**。

   確認事項そのものは消さない。`ownerAccepted.was` に残す。
   運用が変わったとき、どの問題を直せばよいかを後から引けるようにするため。
   画面には「社内の運用の確認が要る」ではなく「現状のまま了承（日付）」と出る。 */
export function acceptOwnerChecks(actor, by = 'オーナー', note = '') {
  const t = root();
  const at = new Date().toISOString();
  const hit = [];
  for (const q of t.questions) {
    if (!q.needsOwnerCheck) continue;
    q.ownerAccepted = { at, by: String(by), was: String(q.needsOwnerCheck), note: String(note || '') };
    q.needsOwnerCheck = null;
    if (!q.verifiedBy) { q.verifiedBy = `${by}（現状の記載のまま了承）`; q.verifiedAt = at; }
    q.isActive = q.isActive !== false;
    q.updatedAt = at;
    hit.push(q.code);
  }
  if (hit.length) save();
  audit(actor, null, 'owner_accept_checks', { count: hit.length, codes: hit, by });
  return { ok: true, count: hit.length, codes: hit };
}

/** 了承した問題の一覧（あとから見返せるように）。 */
export function ownerAcceptedList() {
  return root().questions.filter(q => q.ownerAccepted)
    .map(q => ({ code: q.code, question: q.question, was: q.ownerAccepted.was, at: q.ownerAccepted.at, by: q.ownerAccepted.by }));
}

/* ---- 章ごとの学習（読んだ／確認問題） ----
   ここは**練習**。本試験（STEP1〜4）の合否にも営業解禁にも一切効かない。
   判定を持つのは cert と attempts だけで、ここでは触らない。
   残すのは「どこまで読んだか」と「どの分野でつまずいたか」だけ。 */
function study_(user) {
  const t = root();
  t.study ||= {};
  t.study[user] ||= { read: {}, quiz: {} };
  return t.study[user];
}

/** 章を読み終えた印。順番を示すために使う。 */
export function markRead(user, code) {
  const l = lessons.one(code);
  if (!l) return { ok: false, why: 'その章がありません' };
  const st = study_(user);
  st.read[code] = st.read[code] || new Date().toISOString();
  save();
  return { ok: true, read: Object.keys(st.read).length };
}

/** 次に読む章。いま開いている段の、まだ読んでいない最初の章。 */
export function nextLesson(user) {
  const step = Math.min(unlockedStep(user), 3);     // STEP4に教材は無い
  const st = study_(user);
  const list = lessons.forStep(step);
  if (!list.length) return null;
  const idx = list.findIndex(l => !st.read[l.code]);
  const l = idx < 0 ? list[list.length - 1] : list[idx];
  const n = (idx < 0 ? list.length : idx + 1);
  return {
    code: l.code, title: l.title, aim: l.aim, minutes: l.minutes, step,
    no: n, of: list.length,
    allRead: idx < 0,
    quizCount: (l.quiz || []).length,
    sections: (l.sections || []).length,
  };
}

/** 読んだ章の数（段ごと）。 */
export function readProgress(user) {
  const st = study_(user);
  const out = {};
  for (const step of [1, 2, 3]) {
    const list = lessons.forStep(step);
    out[step] = { read: list.filter(l => st.read[l.code]).length, total: list.length };
  }
  return out;
}

/** 章の確認問題（練習）。正解は返さない。 */
export function lessonQuiz(user, code) {
  const l = lessons.one(code);
  if (!l) return { ok: false, why: 'その章がありません' };
  if (l.step > readReach(user)) return { ok: false, why: 'この段の教材はまだ開いていません' };
  const t = root();
  const qs = (l.quiz || []).map(c => t.questions.find(q => q.code === c)).filter(q => q && q.isActive);
  if (!qs.length) return { ok: false, why: 'この章には確認問題がありません' };
  return {
    ok: true, code, title: l.title, topic: l.topic || null, practiceOnly: true,
    questions: shuffle(qs).map(q => ({ code: q.code, question: q.question, choices: shuffle(q.choices) })),
  };
}

/** 確認問題を1問だけ答え合わせする（練習）。
    まとめて採点すると、間違えた理由を思い出せないまま結果だけ並ぶ。
    その場で正解と解説を返すほうが、覚える。cert も attempts も触らない。 */
export function checkLessonAnswer(user, code, qCode, choiceText) {
  const l = lessons.one(code);
  if (!l) return { ok: false, why: 'その章がありません' };
  if (!(l.quiz || []).includes(qCode)) return { ok: false, why: 'この章の問題ではありません' };
  const t = root();
  const q = t.questions.find(x => x.code === qCode);
  if (!q || !q.isActive) return { ok: false, why: '問題が見つかりません' };
  const chosen = String(choiceText ?? '');
  const correct = chosen !== '' && chosen === q.choices[q.answerIndex];
  return {
    ok: true, practiceOnly: true, correct,
    answer: q.choices[q.answerIndex],
    explanation: q.explanation || '',
    talkExample: q.talkExample || '',
    isLaw: (q.tags || []).includes('safety_law'),
  };
}

/** 章の確認問題の採点（練習）。cert も attempts も触らない。 */
export function gradeLessonQuiz(user, code, answers = []) {
  const l = lessons.one(code);
  if (!l) return { ok: false, why: 'その章がありません' };
  const t = root();
  const sent = new Map((answers || []).map(a => [a.code, String(a.choiceText ?? '')]));
  const detail = [];
  for (const c of (l.quiz || [])) {
    const q = t.questions.find(x => x.code === c);
    if (!q || !q.isActive || !sent.has(c)) continue;
    const chosen = sent.get(c);
    const ok = chosen !== '' && chosen === q.choices[q.answerIndex];
    // 結果で「何ができるようになったか」を出すために、設問文も返す（答えだけ並べても分からない）
    detail.push({ code: q.code, question: q.question, chosen, correct: ok, answer: q.choices[q.answerIndex], explanation: q.explanation, talkExample: q.talkExample || '' });
  }
  const correct = detail.filter(d => d.correct).length;
  const st = study_(user);
  st.quiz[code] = { at: new Date().toISOString(), correct, total: detail.length, topic: l.topic || null };
  if (correct === detail.length && detail.length) st.read[code] = st.read[code] || new Date().toISOString();
  save();
  // 次に何をするか。ここで示さないと、新人は結果を見たあと止まる。
  const next = nextLesson(user);
  return {
    ok: true, practiceOnly: true, correct, total: detail.length, detail,
    allCorrect: detail.length > 0 && correct === detail.length,
    next: next && next.code !== code ? next : null,
    nextIsExam: !!(next && next.allRead),
  };
}

/** つまずいている分野（次段階の復習の土台）。 */
export function weakTopics(user) {
  const st = study_(user);
  const by = {};
  for (const [code, r] of Object.entries(st.quiz || {})) {
    const k = r.topic || 'other';
    by[k] ||= { topic: k, correct: 0, total: 0, lessons: [] };
    by[k].correct += r.correct; by[k].total += r.total; by[k].lessons.push(code);
  }
  return Object.values(by).map(x => ({ ...x, rate: x.total ? Math.round(x.correct / x.total * 100) : null }))
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101));
}

/* ============================================================
   勉強コーナー：全章を横断して探す／用語集

   章ごとの検索はAI先生の入口に入れたが、「どの章に書いてあるか分からない」
   ときに使えない。読んだ章をまたいで探せる口をここに持つ。
   どちらも決定論。AIが止まっていても使える。
   ============================================================ */
/* ============================================================
   商材別カリキュラム

   研修はSTEP順に並んでいるが、現場は商材で動く。
   「今日は太陽光の話で行く」「蓄電池を聞かれた」というときに、
   その商材の章だけをまとめて開けるようにする。
   段の並びとは別の入口で、順番の縛り（読める段まで）はそのまま効く。
   ============================================================ */
const CURRICULA = [
  { key: 'solar', name: '太陽光パネル', lead: '何で発電量が決まるか、屋根と工事で何が変わるか',
    codes: ['L2-02', 'L2-08', 'L2-15', 'L2-16', 'L2-31', 'L2-34', 'L2-05'] },
  { key: 'battery', name: '蓄電池', lead: '容量・方式・停電時にできること',
    codes: ['L2-03', 'L2-10', 'L2-17', 'L2-18'] },
  { key: 'power', name: '電気・料金', lead: '明細の読み方と、なぜ上がったか',
    codes: ['L2-01', 'L2-19', 'L2-07', 'L2-32'] },
  { key: 'seido', name: '制度・売電', lead: 'FIT／FIP／卒FIT と、年度で変わること',
    codes: ['L2-04', 'L2-20'] },
  /* お金の帯。L2-06（前提の置き方）と L2-09（kW単価）は、もとは制度・太陽光の帯に
     置いていたが、お客様から来る質問は「いくら」「何年で」でひとまとまりなので、
     費用（L2-35）と回収（L2-36）と並べたほうが読む順になる。
     読む順＝前提の置き方 → kW単価 → かかるお金 → 返るお金。 */
  { key: 'kane', name: 'お金・試算', lead: '相場・維持費・売電単価・回収年数。出どころのある数字で',
    codes: ['L2-06', 'L2-09', 'L2-35', 'L2-36'] },
  { key: 'maker', name: 'メーカー', lead: '公式の記載だけで言う。盛らない',
    codes: ['L2-12', 'L2-33', 'L2-11', 'L2-13', 'L2-14', 'L2-21', 'L2-22', 'L2-23', 'L2-24', 'L2-25', 'L2-28', 'L2-29', 'L2-30'] },
  { key: 'risk', name: '他社の事例', lead: '処分・撤退・倒産。営業で使わないための章',
    codes: ['L2-26', 'L2-27'] },
  { key: 'law', name: '法令・話し方', lead: '玄関先の決まりと、やってはいけない言い方',
    codes: ['L1-01', 'L1-02', 'L1-03', 'L1-04', 'L3-01', 'L3-02', 'L3-03', 'L3-04'] },
];

/** 商材別カリキュラム。読める段かどうかと、読んだかどうかを添えて返す。 */
export function curricula(user) {
  const reach = studyReach(user);
  const read = study_(user).read || {};
  const all = new Map();
  for (const step of [1, 2, 3]) for (const l of lessons.forStep(step)) all.set(l.code, { ...l, step });
  return CURRICULA.map(c => {
    const items = c.codes.map(code => {
      const l = all.get(code); if (!l) return null;
      return { code, title: l.title, step: l.step, minutes: l.minutes || 0,
        open: l.step <= reach, read: !!read[code],
        sections: (l.sections || []).length, quiz: (l.quiz || []).length };
    }).filter(Boolean);
    const open = items.filter(x => x.open);
    return { key: c.key, name: c.name, lead: c.lead, items,
      total: items.length, openCount: open.length,
      readCount: open.filter(x => x.read).length,
      minutes: open.reduce((n, x) => n + x.minutes, 0) };
  });
}

/* ============================================================
   メーカーごとの特徴（早見）

   章は読み物なので、玄関先で「このメーカーは何が違うの」と聞かれたときに
   開くには長い。そこで、メーカーごとに
     ・書面に書く社名
     ・このメーカーは何が違うのか（ひとこと）
     ・言ってよいこと（公式の記載があるもの）
     ・気をつけること（断定すると事実と違うもの）
   の4つだけを並べた早見を持つ。中身は全部、対応する章から取っている。
   ここに章に無いことは書かない。書けば二重管理になり、必ず食い違う。

   段の縛りは章と同じ（readReach）。読めない段のメーカーは、名前と
   ひとことまでで止める。順番に学ばせる作りを、ここだけ外さない。
   ============================================================ */
const MAKERS = [
  { key: 'choshu', code: 'L2-11', name: '長州産業株式会社', call: '長州産業', tag: 'パネル・蓄電池',
    gist: '国内の自社工場で作る。モジュール出力保証30年に施工保証10年が付く',
    says: [
      '1980年に住宅関連機器の製造販売を目的として設立。太陽光発電システムの販売開始は1998年、モジュールの生産開始は2009年（公式の沿革）。',
      '本社工場は山口県山陽小野田市。国内の自社工場で生産していると、カタログに記載がある。',
      'モジュールの出力保証30年、パワコンなど構成機器15年、施工保証（雨漏り保証を含む）10年。',
      '蓄電池はリン酸鉄リチウム。容量は 6.3／6.5／9.7／13.0kWh。重塩害地域に対応するのは 6.5／9.7／13.0kWh。',
      '全負荷対応型ハイブリッドは自立運転時の最大出力 4.0kVA。200V家電も使える。',
      '高温高湿試験は自社で4,000時間（標準1,000時間の4倍）、温度サイクル600サイクル（標準200の3倍）、耐荷重は設計荷重の1.5倍。',
    ],
    care: [
      '「モジュール出力30年保証に加え施工保証を標準で備えるのは長州産業だけ」はカタログの自社調べ・時点つきの記載。注記を落として「業界唯一」と断定しない。',
      '出力保証・機器保証・施工保証を混ぜて説明しない。雨漏りは施工保証の側。',
      '12.7kWhは廃番（2026年時点）。カタログに残っていても提案に使わない。',
      '中国電力のメガソーラー採用は事実だが、当社と電力会社は無関係。必ず添えて言う。',
    ] },

  { key: 'sharp', code: 'L2-14', name: 'シャープ株式会社／シャープエネルギーソリューション株式会社', call: 'シャープ', tag: 'パネル・蓄電池',
    gist: '2種類のサイズを組み合わせて載せる。古い設備のアフター終了の告知に注意',
    says: [
      '太陽電池の研究開発を開始したのは1959年、量産ラインの設置は1964年（公式年表）。会社そのものの創業は1912年。',
      '切妻屋根向けの高出力シリーズは NU-458PU（大電流・横置き限定）／NU-305PU／NU-300MU（防眩）。',
      '458W×12台で5.49kW。短辺の短いNU-305PUを4台足すと6.71kWで約22%アップ、という組み方ができる。',
      '工法は3種。DC立平工法は穴あけ不要、スマートラック工法は軒先オフセット0mm対応、YSZ工法はレール材を廃して部品点数を減らす。',
      'クラウドHEMS「COCORO ENERGY」と連携。蓄電池あんしん運転は、震度4以上の地震と雷注意報の発令に連携して自動で充電する。',
      '丸紅新電力と協業した、卒FIT向けの余剰電力買取サービスがある。',
    ],
    care: [
      'クリーンモードと経済性モードのどちらが得かは、契約プランと考え方で変わる。一律に決めつけない。',
      '2024年10月の告知で、基幹部品の生産終了を理由に、原則として設置後16年を超えたシステムのアフターサービスを終了するとされている。',
      '古いシャープの設備があるお宅では、年数を調べずに「もう直せません」と言わない。まず保証書で設置年を確認する。',
    ] },

  { key: 'dmm', code: 'L2-13', name: '合同会社DMM.com', call: 'DMM（DMM.make）', tag: 'パネル・蓄電池',
    gist: '株式会社ではない。過積載ぶんも充電でき、増設しても各ユニットが満充電まで入る',
    says: [
      'N型セルとハーフカットで、出力保証30年。TUV SUD（ドイツ）の認証も受けている。',
      'アンチグレア仕様の光沢度は1.2（JIS Z 8741に準ずる、入射角60度）。一般ガラス85.5、瓦12.1、ガルバリウム鋼板13.9。屋根材より反射が低い。',
      '長方形に加えハーフや台形も揃う。カタログの例では、375W×10枚で3.75kWだった屋根が 248W×18枚／120W×28枚で7.824kW。',
      'パワコン 4.95-LB0-DM は定格出力4.95kW・最大変換効率97.1%。蓄電ユニットは 4.95-7N／14N／21N-DM。',
      'IP66で重塩害地域にも設置可能（塩害地域は別途相談）。40cmの浸水・雪に耐え最大72時間稼働。',
      '過積載充電機能で、パワコンの出力容量を超えた分も蓄電池へ充電できる。自立並列運転機能で、2台の出力を合わせて使える。',
      '独立制御で、増設しても既存の蓄電池に影響されず各ユニットが最大容量まで充電できる。',
    ],
    care: [
      '書面に書く社名は「合同会社DMM.com」。株式会社ではない。',
      '20年比較の%（影11.5%UP など）は設置条件により異なり、保証値ではないとカタログに注記がある。数字を言うときは前提も一緒に。',
      'サイクル寿命12,000サイクルは試験の実測値で、保証値ではない。',
      '「業界唯一の水没テスト」はカタログの表現。こちらで断定せず「そう書かれています」と言う。',
      '架台の積雪180cm以上・基準風速46m/sは、屋根材・勾配・金具で条件が変わる。「どんな屋根でも大丈夫」と言わない。',
    ] },

  { key: 'nichicon', code: 'L2-21', name: 'ニチコン株式会社', call: 'ニチコン', tag: '蓄電池・V2H',
    gist: '太陽光と蓄電池とEVを直流でまとめるトライブリッド。V2Hの会社',
    says: [
      '1950年設立のコンデンサメーカー。家庭用蓄電システムとV2Hは、どちらも2012年に市場導入（公式の沿革）。',
      '公式サイトの分け方は、トライブリッド蓄電システム／ハイブリッド蓄電システム／単機能蓄電システムの3つ。',
      'トライブリッドのESS-T5／T6は 7.4／9.9／14.9／19.9kWh。公式に「全負荷200Vを標準装備」、自立出力5.9kVAと記載。',
      'ESS-T5／T6は、パワコン・蓄電池・V2Hすべて15年の無償保証と記載されている。',
    ],
    care: [
      '15年無償保証は無条件ではない。ニチコンオーナーズ倶楽部への会員登録（無料）と申請が必要で、ハウスメーカーやパネルメーカーの保証が優先される。',
      'V2Hの保証年数が公式内で分かれている（V2H製品ページは10年、トライブリッドの各ページは「V2Hすべて15年」）。断定しない。',
      '累計販売台数も25.6万台と24.6万台が別ページにある。V2Hのシェアも割れている。',
      '全負荷でも、使えるのはためてある分まで。「停電しても今までどおり」と言わない。',
      '設置条件が機種ごとに違う。ESS-T3は重塩害非対応・南側設置不可、ESS-U4は注記に「北海道ではご使用できません」とある。',
      '2026年9月24日付で、トライブリッド13.2kWhの4型番について蓄電池を一時停止して無料交換する告知が出ている。',
    ] },

  { key: 'omron', code: 'L2-22', name: 'オムロン ソーシアルソリューションズ株式会社', call: 'オムロン', tag: '蓄電池',
    gist: '1プラットフォームで3通り（特許取得済）。FA機器のオムロン株式会社とは別会社',
    says: [
      'オムロンの歴史は1933年から。ただし蓄電池を出しているのはオムロン ソーシアルソリューションズ株式会社で、オムロン株式会社とは別会社。',
      'マルチ蓄電プラットフォーム KPBP-A。公式に「1プラットフォームで3通りの使い方を選択できます。特許取得済」とある。',
      '蓄電池ユニットは 16.4kWh（実効14.8kWh）、9.8kWh など。お客様には実効容量で話す。',
      '自立運転時の定格出力は、単機能・ハイブリッドで2.0kVA、ハイブリッド（トランスユニット接続時）で4.0kVA。',
      '単機能蓄電システムは、既設の太陽光発電システムにマルチ蓄電パワコンと蓄電池ユニットを後付け可能と記載がある。',
      'パワコン・蓄電池ユニット・PVユニット・トランスユニットが15年。容量保証は15年後に初期容量の60%以上。',
    ],
    care: [
      '書面の社名は「オムロン ソーシアルソリューションズ株式会社」。FA機器のオムロン株式会社と混ぜない。',
      '製品ページのバナーにある「住宅用蓄電システム 国内シェアNo.1」は、調査機関と年度の記載が本文に見当たらない。根拠が確認できるまで言わない。',
      '4kVAは構成で変わる数字。構成を言わずに「4kVA出ます」とだけ言わない。',
      '既設が他社製でも付けられるかは公式に記載が見当たらない。型番を見て確認する。',
      '容量保証には「システム搭載の動作モードおよびPOWER JUGGLINGで使用した時に限る」という条件が付く。',
      '「重塩害地域への設置も可能」には「蓄電池ユニットを屋内に設置する場合に限ります」の注記がある。',
    ] },

  { key: 'kyocera', code: 'L2-23', name: '京セラ株式会社', call: '京セラ', tag: '蓄電池',
    gist: '半固体クレイ型リチウムイオン（エネレッツァ）。保証の申込期限が厳しい',
    says: [
      '太陽電池の研究・開発のスタートは1975年。2025年で50周年（公式の特設サイト）。',
      '蓄電システム「エネレッツァ（Enerezza）」は半固体クレイ型リチウムイオン蓄電池。正極はLFP（リン酸鉄リチウム）。',
      'Enerezza PlusⅡ の容量は 5.7／11.4／17.1kWh。型式はマルチ入力型EGS-MC、ハイブリッド型EGS-ML、単機能型EGS-LM。',
      '蓄電池ユニットは滋賀野洲工場で製造と記載がある。',
      '機器保証15年（リモコンは5年、オプション品は1年）、自然災害保証10年、容量保証15年。',
    ],
    care: [
      '「全部国産です」と言わない。一部の原材料は海外から調達、という注記が同じページにある。',
      '長期保証申込書を販売店に提出する必要がある。引き渡しから1年以内に未提出だと機器保証は1年になり、容量保証と自然災害保証は対象外。1年を過ぎた申込は受付不可。',
      'サイクル寿命20,000サイクルは京セラ所定の条件での目安で、サイクル数を保証するものではない。発煙・発火0件も京セラ調べ。「住宅での長期使用実績国内No.1」も量を限った自社調べ。',
      '屋内と屋外で分けて設置はできない。増設は初回設置後2年以内で在庫がある場合に限る。',
      '2024年9月26日に、住宅向けパワコン「エコノライン550」（PVN-550）の使用中止と回収のお願いが出ている。2001年4月〜2005年4月販売の4,944台が対象。',
    ] },

  { key: 'panasonic', code: 'L2-24', name: 'パナソニック株式会社', call: 'パナソニック', tag: 'パネル・蓄電池',
    gist: '創蓄連携。約10.5年で「点検停止のお知らせ」が出ることを、契約前に伝える',
    says: [
      '住宅用のラインは 創蓄連携システムT／創蓄連携システムS＋／V2H蓄電システム eneplat／リチウムイオン蓄電システム スタンドアロンタイプ。',
      '創蓄連携システムTは蓄電容量9.7kWhの全回路構成。停電時の自立出力は定格5.5kVA、100/200V標準搭載。',
      'MODULUS ブラックモデルはN型バックコンタクト（2025年5月21日発売）。MS470αが変換効率23.5%・公称最大出力470W。',
      'モジュールの出力保証25年（10年で81%未満、25年で72%未満が対象）、モジュール瑕疵15年、システム機器瑕疵15年。',
    ],
    care: [
      '2021年2月1日に「太陽電池の生産撤退について」を発表しているが、同じ発表に「国内外における太陽電池の販売は継続します」と明記されている。撤退＝売っていない、と読み替えない。',
      '使用開始から約10.5年後、または蓄電容量が初期の規定値以下になると「点検停止のお知らせ」が表示される（LJB3497を除く）。何が起きていくら掛かりうるかを、契約の前に伝える。',
      '保証は、当社が定めた登録施工店による設置工事と、別途の申請手続きが条件。',
      '創蓄連携Tの5.5kVAは「同時に使える合計」。S＋は構成で2.0／2.75／4.0kVAと変わる。',
      '自然災害補償は系統連系日から15年だが、スタンドアロンタイプは対象外。',
    ] },

  { key: 'huawei', code: 'L2-25', name: 'HUAWEI（ブランド名 FusionSolar）', call: 'ファーウェイ', tag: '蓄電池・パワコン',
    gist: 'パワコンと蓄電池とオプティマイザ。住宅用パネルは公式ページに見当たらない',
    says: [
      '1987年に中国・深センで設立。創業時はPBX（構内交換機）の輸入販売（公式の企業情報）。太陽光事業の開始年は公式の沿革に無い。',
      '公式サイトに載っているのは パワコン（SUN2000-4.95K-LB1-NH）、蓄電システム（LUNA2000シリーズ）、オプティマイザ。',
      'LUNA2000-7／14／21-NHS1 は定格容量 7.1／14.3／21.5kWh、使用可能容量 6.9／13.8／20.7kWh。',
      'パワコンの自立出力は単相3線で定格4.95kVA（片相2.475kVA）、2台並列で最大9.9kVA。',
      '蓄電池の動作温度は-20〜+55度、最大動作高度4000m（2000m以上でディレーティング）。',
    ],
    care: [
      '住宅用の太陽光パネル製品は、読んだ公式ページには見当たらない。パネルは他社のものと組む前提で話す。',
      '保証が公式内で割れている。製品ページはパワコン最長20年・蓄電池最大15年、よくある質問は「4.95シリーズとLUNA2000の蓄電池は10年保証、その他は5年保証」。言い切らない。',
      'JET認証は4.95シリーズのパワコンとLUNA2000シリーズの蓄電池のみ。系統連系の手続きに関わるので、扱う型番を確認する。',
      '「200V」という語は、読んだ範囲のページでは確認できていない。',
      '日本法人の表記は確認できていない。書面に社名を書くときは確認してから。',
    ] },

  { key: 'hanwha', code: 'L2-28', name: 'ハンファジャパン株式会社', call: 'ハンファ', tag: 'パネル・蓄電池・V2H',
    gist: 'パネルの製品保証がシリーズで30年から12年まで開く。社名の取り違えに注意',
    says: [
      '日本法人はハンファジャパン株式会社（東京都港区）。サイトは「ハンファジャパン｜太陽光発電総合サイト」。',
      '住宅用パネルのシリーズは Re.RISE（NBC／G3／S）。ほかにQcellsの Q.TRON M-G2.4＋ がある。',
      '単品の製品保証は Re.RISE-NBC 30年、Re.RISE-G3 25年、Q.TRON M-G2.4＋ 25年、Re.RISE-S 12年。',
      'ENERICH蓄電池の容量は、公称 4.9／9.9／14.8／19.8kWh、初期実効 4.5／9.0／13.5／17.4kWh、自立運転時の実効 4.3／8.7／12.8／16.9kWh。',
      'パワコンの自立出力は定格5.9kVA（片相2.95kVA）、出力電圧AC101/202V。保護等級IP66、使用標高3,000m以下。',
    ],
    care: [
      '「ハンファQセルズジャパン」は別の会社。混ぜて言わない。',
      '蓄電システムは自社製だけではない。どれの話かを確かめる。',
      '容量が公称・初期実効・自立時実効の3つ並ぶ。どれの話かを言わずに数字だけ出さない。',
      '15年の蓄電システム保証は、太陽光発電システムとのセット購入に限る。単品は「当社パネル設置済み案件に限る」。いずれも施工ID保有者の工事と、設置後の保証申請が必須。',
      '保証開始日が公式内で分かれている（製品ページは納品日から90日後、保証ページは180日後）。言い切らない。',
    ] },

  { key: 'diazebra', code: 'L2-29', name: 'ダイヤゼブラ電機株式会社', call: 'ダイヤゼブラ（EIBS）', tag: '蓄電池・パワコン',
    gist: '旧 田淵電機。ブランドはEneTelus、蓄電池はEIBS。「ダイヤセブラ」ではない',
    says: [
      '旧 田淵電機。親会社はダイヤモンドエレクトリックホールディングス。パワコンと太陽光発電システムのブランド名が EneTelus（エネテラス）。',
      '現行の主力は EIBS No.8（通称 恵比寿八）。前機種 EIBS7 は販売台数15万台の記載がある。製造は栃木県大田原市。',
      '蓄電池ユニット EOK-LB77-TK は定格7.7kWh・初期実効容量6.8kWh（JIS C 4413の算出方法による値）。最大2台で合計15.4kWh。',
      '自立運転時は単相3線式で最大5.5kVA、出力電圧101V/202V。',
      '使用環境温度はパワコンも蓄電池も-20〜+50度。防水防塵IP55相当、パワコンの騒音40dB以下。',
      'JC-STARは★1を取得（取得日2026年6月8日）。',
    ],
    care: [
      '社内で「ダイヤセブラ」と呼ぶことがあるが、お客様の前では正式名称で言う。',
      '200Vが使えることと、家中の何でも使えることは別。「モーターで作動する機器や運転開始時に大きな電流が流れる機器は使用できない場合があります」という注記がある。',
      '「自己発火・延焼発火事故は過去一件も発生していません」は自社の設計・試験にもとづく記載。第三者機関の保証ではない。',
      '2026年2月26日の点検のお知らせは、ポータブル蓄電システム（ESC-C-S50B-LB）が対象。EIBSシリーズの住宅用蓄電システムではない。対象を広げて説明しない。',
    ] },

  { key: 'nextenergy', code: 'L2-30', name: 'ネクストエナジー・アンド・リソース株式会社', call: 'ネクストエナジー', tag: 'パネル',
    gist: '狭い屋根と北面に載せられる。住宅用の事業は2027年2月1日に移る予定',
    says: [
      '本社は長野県駒ヶ根市。住宅用のブランドは「ゼロ・エッジ」で、ミニ／タフ／ハイパワー／ミニ コンビネーションの4つ。モジュールは同社製のみ。',
      '狭小屋根向けは NER052M240F-NG（240W・21.7%・W768×H1435）と NER028M130F-NG（130W・21.1%・W768×H800）。製品保証15年・リニア出力保証30年。',
      '防眩の「墨黒（BOKKOKU）」は NER052M235F-NGAG（235W・21.3%）と NER028M125F-NGAG（125W・20.3%）。光沢度1.8（60度）で、北面にも検討できる。',
      '高出力の「漆黒（SHIKKOKU）／NER108M490B-BF(D)」は490W・変換効率24.5%。両面ガラス構造でこの機種だけ製品保証25年。',
      '2026年10月22日から、設計ソフト NEXART でシリーズをまたいだ混在設置に対応。大きな面は漆黒、狭い面は小型、北面は墨黒という置き方ができる。',
      '住宅向け3点が東京都「令和7年度 優れた機能性を有する太陽光発電システム認定（機能性PV）」を取得。令和8年度の補助事業で最大5万円/kWの上乗せ。',
      'ルーフタイルグループジャパンとの業務提携で、条件つきで屋根材保証を継続したまま設置できる組み合わせがある。',
      '太陽電池モジュールの累計出荷量が2GWを突破（2024年8月8日・2012年の統計開始以来）。',
    ],
    care: [
      '2026年10月16日付で、住宅用太陽光発電設備の開発・販売事業をエンバイオ・ホールディングス（東証スタンダード 6092）の子会社へ譲渡する契約が結ばれている。効力発生日は2027年2月1日（予定）。',
      '商品に係る保証対応は同グループの下で継続される予定、とリリースに明記されている。「保証がなくなる」とも「潰れます」とも言わない。伏せるのもだめ。',
      '産業用（カーポート除く）とオフサイトPPAはヴィクトン、オフグリッドはエンザパワーへ。引き継ぎ先が事業ごとに違う。混ぜて話さない。',
      '製品保証25年は漆黒だけ。ほかの機種は15年。機種を言わずに「25年保証」と広げない。',
      '墨黒225W（NER048M225H-NGAG）は受注開始2027年3月4日・納品2027年4月上旬から。まだ出ていないものを「もう入ります」と言わない。',
      '光沢度は同社がJIS Z 8741に準拠して測った参考値。第三者機関の値ではない。',
      '機能性PVは東京都の制度。ほかの都道府県で同じ上乗せがあるとは書かれていない。',
      '設立・資本金の記載が公式の中で分かれている（2013年7月1日・100百万円／2003年12月・268,000千円）。「創業◯年」は使わない。',
    ] },
];

/** メーカーごとの特徴（早見）。段が開いていないメーカーは、名前とひとことまで。 */
export function makers(user) {
  const reach = readReach(user);
  const read = study_(user).read || {};
  const all = new Map();
  for (const step of [1, 2, 3]) for (const l of lessons.forStep(step)) all.set(l.code, { ...l, step });
  return MAKERS.map(m => {
    const l = all.get(m.code);
    const step = l ? l.step : 2;
    const open = step <= reach;
    const row = { key: m.key, name: m.name, call: m.call, tag: m.tag, gist: m.gist,
      code: m.code, title: l ? l.title : '', step, open, read: !!read[m.code] };
    /* 読めない段の中身は返さない。画面で隠すだけだと、通信を見れば読めてしまう。 */
    if (open) { row.says = m.says; row.care = m.care; }
    return row;
  });
}

/* 勉強コーナーで探せる範囲。本人は読める段まで。
   管理側（オーナー・部長・研修担当）は、人に答えるために全章を探せる。 */
function studyReach(user) { return readReach(user); }

/* 教材と勉強コーナーで開ける段。本人は読める段まで。
   管理側（オーナー・部長・研修担当）は、人に答えるために全段を開く。
   検索だけ全段で章が開かない、という食い違いを作らないよう1か所にまとめる。 */
export function readReach(user) {
  const u = (getDb().users || {})[user] || {};
  if (['owner', 'manager', 'trainer', 'admin'].includes(u.role)) return 3;
  return unlockedStep(user);
}

const sNorm = t => String(t == null ? '' : t).normalize('NFKC').replace(/[\s\u3000]+/g, '').toLowerCase();
const STOP2 = /^(です|ます|すか|のは|には|では|から|まで|ことを|して|する|しま|いう|とい|その|この|どの|なに|なん|ので|のか|ださ|くだ|さい|よう|ため|たい|れる|られ|ない|ある|いる)$/;
function grams2(t) {
  const n = sNorm(t); const out = new Set();
  for (let i = 0; i < n.length - 1; i++) {
    const g = n.slice(i, i + 2);
    if (/^[ぁ-んー]{2}$/.test(g) && STOP2.test(g)) continue;
    out.add(g);
  }
  return [...out];
}

/** 読める章（unlocked まで）を横断して探す。章・節・確認問題のどれからでも拾う。 */
export function searchAll(user, q, max = 12) {
  const words = grams2(q);
  if (!words.length) return [];
  const un = studyReach(user);
  const t = root();
  const byCode = new Map(t.questions.map(x => [x.code, x]));
  /* 手がかりごとの重み。
     「メーカー」のようにどこにでも出てくる語で当ててしまうと、
     探している章ではなく、その語をよく使う章が上に来る。
     珍しい語ほど重く見る。 */
  const docs = [];
  for (const step of [1, 2, 3]) {
    if (step > un) continue;
    for (const l of lessons.forStep(step)) {
      for (const sec of (l.sections || [])) {
        docs.push(sNorm(sec.h + ' ' + (Array.isArray(sec.body) ? sec.body.join(' ') : sec.body || '') + ' ' + (sec.talk || '')));
      }
    }
  }
  const nDoc = Math.max(1, docs.length);
  const wt = {};
  for (const w of words) {
    const df = docs.reduce((m, d) => m + (d.includes(w) ? 1 : 0), 0);
    wt[w] = Math.log((nDoc + 1) / (df + 1)) + 0.2;   // どこにでもある語は0に近づく
  }
  const score = txt => { const n = sNorm(txt); return words.reduce((m, w) => m + (n.includes(w) ? wt[w] : 0), 0); };
  /* 抜粋は、当たった所の前後を出す。
     いつも冒頭から切ると、探した言葉が抜粋に入らず、本人が「違う」と思ってしまう。 */
  const snip = (body, len = 260) => {
    const text = String(body || '');
    if (text.length <= len) return text;
    let best = -1, bestS = -1;
    for (const sent of text.split(/(?<=。)/)) {
      const at = text.indexOf(sent);
      const sc = score(sent);
      if (sc > bestS) { bestS = sc; best = at; }
    }
    if (best <= 0 || bestS <= 0) return text.slice(0, len);
    const from = Math.max(0, best);
    return (from > 0 ? '…' : '') + text.slice(from, from + len);
  };
  const hits = [];
  for (const step of [1, 2, 3]) {
    if (step > un) continue;
    for (const l of lessons.forStep(step)) {
      (l.sections || []).forEach((sec, i) => {
        const body = Array.isArray(sec.body) ? sec.body.join(' ') : String(sec.body || '');
        const s2 = score(sec.h) * 3 + score(body) + score(sec.talk || '') * 2;
        if (s2 > 0) hits.push({ kind: '本文', step, code: l.code, chapter: l.title, no: i + 1,
          title: sec.h, text: snip(body), talk: sec.talk || '', s: s2 });
      });
      for (const qc of (l.quiz || [])) {
        const q2 = byCode.get(qc); if (!q2 || !q2.isActive) continue;
        const ans = q2.choices[q2.answerIndex] || '';
        const s2 = score(q2.question) * 3 + score(ans) * 2 + score(q2.explanation || '');
        if (s2 > 0) hits.push({ kind: '確認問題', step, code: l.code, chapter: l.title,
          title: q2.question, text: ans + (q2.explanation ? '　' + q2.explanation : ''),
          talk: q2.talkExample || '', s: s2 });
      }
    }
  }
  /* 手がかりの数に対して当たりが少なすぎるものは捨てる。
     少ししか当たらないものを下げて出すと、関係ない章を本人が読みに行ってしまう。
     見つからないときは、見つからないと言うほうがよい。 */
  const full = words.reduce((m, w) => m + wt[w], 0);
  const need = Math.max(0.6, full * 0.28);
  return hits.filter(h => h.s >= need).sort((a, b) => b.s - a.s).slice(0, max);
}

/* 用語集に載せる言葉。玄関先で説明が要るもの、取り違えると事故になるものを並べる。
   説明は書き下ろさず、教材と確認問題の中から当たりを引いてくる（出どころが追えること）。 */
const GLOSSARY_TERMS = [
  ['kW と kWh', 'kW kWh 力の大きさ 量'],
  ['直流と交流', 'パネルは直流 家は交流 間にパワコンが入る'],
  ['変換効率', '変換効率 受けた光 電気に変えられる割合'],
  ['日射量', '日射量 日照時間 違い'],
  ['ストリング', 'ストリング 直列 影'],
  ['PID', 'PID 高電圧 出力低下'],
  ['全負荷型と特定負荷型', '全負荷 特定負荷 停電時 回路'],
  ['SOC（充電状態）', 'SOC 充電状態 残量 割合'],
  ['ハイブリッド型と単機能型', 'ハイブリッド 単機能 パワコン 1台'],
  ['V2H', 'V2Hは電気自動車にためた電気を家で使う仕組み'],
  ['FIT制度', 'FIT 固定価格買取制度'],
  ['FIP制度', 'FIP 市場価格 上乗せ'],
  ['卒FIT', '卒FIT 買取期間 終わる'],
  ['再エネ賦課金', '再エネ賦課金 国が決める 全国一律'],
  ['燃料費調整額', '燃料費調整額 燃料の輸入価格に連動して毎月動く'],
  ['託送料金', '託送料金 送配電網 費用'],
  ['三段階料金', '三段階 従量電灯 使うほど高い'],
  ['自家消費率', '自家消費率 売電せず 自宅で使った割合'],
  ['クーリングオフ', 'クーリングオフ 8日間 法定書面 起算'],
  ['不実告知', '不実告知 事実と異なる 告げる'],
  ['再勧誘の禁止', '再勧誘 契約しない意思 禁止'],
  ['勧誘目的の明示', '勧誘目的 明示 会社名 商品の種類'],
  ['重塩害', '重塩害 海岸 設置 可否'],
  ['公称容量と実効容量', '公称容量と実効容量は別の数字 使える量'],
  ['出力保証', '出力保証 何%まで 下がったら'],
  ['パワコンの寿命と交換', 'パワコンはパネルより寿命が短く交換を検討する機器'],
];

/** 用語集。言葉は固定、説明は教材から引く。AIを使わない。 */
export function glossary(user) {
  const out = [];
  for (const [term, q] of GLOSSARY_TERMS) {
    const hits = searchAll(user, q, 10);
    if (!hits.length) continue;
    /* その語そのものを説明している所を選ぶ。
       当たりの一番上が、たまたま同じ章の別の話（保証年数など）になることがある。 */
    const keys = term.split(/[と（）()・]/).map(x => sNorm(x)).filter(x => x.length >= 2);
    const says = h2 => { const n = sNorm(h2.title + ' ' + h2.text); return keys.every(k => n.includes(k)); };
    const h = hits.find(says) || hits.find(h2 => keys.some(k => sNorm(h2.title + ' ' + h2.text).includes(k))) || hits[0];
    out.push({
      term,
      body: (h.title && h.kind === '確認問題' ? h.text : h.text) || h.title,
      talk: h.talk || '',
      where: { code: h.code, chapter: h.chapter, step: h.step, kind: h.kind, title: h.title },
    });
  }
  return out;
}

/** 理解チェックの出題を、問題バンクから作る（AIを使わない）。
    その章の確認問題と同じものは出さない。同じ分野の、別の問いを引く。
    「読んだつもり」を潰すのが目的なので、章で扱った分野から外れないこと。 */
export function checkPool(code, n = 5) {
  const l = lessons.one(code);
  if (!l) return [];
  const t = root();
  const own = new Set(l.quiz || []);
  const byCode = new Map(t.questions.map(q => [q.code, q]));
  // その章が扱っている分野（確認問題の category）を拾う
  const cats = new Set((l.quiz || []).map(c => (byCode.get(c) || {}).category).filter(Boolean));
  if (!cats.size) return [];
  const pool = t.questions.filter(q =>
    q.isActive && cats.has(q.category) && !own.has(q.code) &&
    Array.isArray(q.choices) && q.choices.length >= 4);
  return shuffle(pool).slice(0, n).map(q => ({
    q: q.question,
    choices: shuffle(q.choices).slice(0, 4),
    answer: q.choices[q.answerIndex],
    code: q.code,
    explanation: q.explanation || '',
  })).map(x => ({ ...x, answerIndex: x.choices.indexOf(x.answer) }))
    .filter(x => x.answerIndex >= 0);
}

/** 章の読む分数の合計。宣言値ではなく実データから出す。
    「20分」と言って実際は73分かかる、という食い違いが出ていたため。 */
export function studyMinOf(step) {
  const rows = lessons.forStep(step);
  const n = rows.reduce((m, l) => m + (l.minutes || 0), 0);
  return n || STEPS[step].studyMin;
}
/** 全部でどれくらいかかるか。入口でこれを見せる。 */
export function totalMinutes() {
  let study = 0, exam = 0;
  for (const s of [1, 2, 3, 4]) { study += studyMinOf(s); exam += STEPS[s].examMin || 0; }
  return { study, exam, total: study + exam };
}

/** 本人の研修ダッシュボード用。 */
export function overview(user) {
  const t = root();
  const mine = t.attempts.filter(a => a.user === user);
  const best = {};
  for (const s of [1, 2, 3, 4]) {
    // 採点まで行ったものだけを成績にする。中断・未完了を0点として残さない（着手した跡が汚れになる）
    const done = mine.filter(a => a.step === s && a.finishedAt && !a.aborted && a.score != null);
    const graded = done.filter(a => !a.isReview);               // 合格までの本番
    const reviews = done.filter(a => a.isReview);               // 合格後の復習
    const stopped = mine.filter(a => a.step === s && a.aborted && !a.isReview).length;
    best[s] = {
      attempts: graded.length, stopped,
      reviews: reviews.length,
      reviewBest: reviews.length ? Math.max(...reviews.map(a => a.score)) : null,
      reviewLast: reviews.length ? reviews[reviews.length - 1].score : null,
      best: done.length ? Math.max(...done.map(a => a.score)) : null,
      total: STEPS[s].count, title: STEPS[s].title,
    };
  }
  return {
    cert: certPublic(user), unlocked: unlockedStep(user), best, oralReady: oralReady(), minutes: totalMinutes(),
    next: nextLesson(user), readProgress: readProgress(user), weakTopics: weakTopics(user),
    stage: stageOf(user), stages: STAGES, steps: STEPS,
    reviewLeft: reviewQueue(user).length,
    availability: [1, 2, 3].map(s => availability(s)),
    gates: [1, 2, 3, 4].reduce((m, s) => (m[s] = canStart(user, s), m), {}),
  };
}




/** まとめて確認済みにする（owner）。
    3つのタブを順に押す手間を省くだけで、意味は同じ。
    provisional=true は「まだ中身を読んでいないが、動かして見たい」ための仮確認。
    確認者名に（仮）を付けて記録し、あとから1回で取り消せる。
    **本確認と見分けがつかない記録を残さない**ため、名前を分けている。 */
export function verifyAll(actor, verifiedBy, provisional = false) {
  const name = String(verifiedBy || '').trim();
  if (!name) return { ok: false, why: '確認者名が必要です' };
  const t = root();
  const label = provisional ? `${name}（仮確認・中身は未読）` : name;
  let n = 0;
  for (const q of t.questions) {
    if (q.verifiedBy) continue;
    q.verifiedBy = label; q.verifiedAt = new Date().toISOString(); q.isActive = true; n++;
  }
  if (n) save();
  audit(actor, null, provisional ? 'verify_all_provisional' : 'verify_all', { verifiedBy: label, count: n });
  return { ok: true, count: n, provisional, verifiedBy: label };
}

/** 仮確認だけを取り消す。本確認には触らない。 */
export function unverifyProvisional(actor) {
  const t = root();
  let n = 0;
  for (const q of t.questions) {
    if (q.verifiedBy && /（仮確認/.test(q.verifiedBy)) { q.verifiedBy = null; q.verifiedAt = null; q.isActive = false; n++; }
  }
  if (n) save();
  audit(actor, null, 'unverify_provisional', { count: n });
  return { ok: true, count: n };
}

/** 管理画面から問題を作る・直す（owner）。
    種として配る seed とは別に、**現場で気づいたことをその場で問題にできる**ようにする。
    新しく作った問題も verifiedBy が入るまで出題されない（seedと同じ扱い）。
    既にある code を渡すと上書き。**人が確認済みの問題を書き換えたら、確認は外れる**
    （中身が変わったのに「確認済み」のままにはしない）。 */
export function upsertQuestion(actor, q = {}) {
  const t = root();
  const code = String(q.code || '').trim().toUpperCase();
  if (!code) return { ok: false, why: '問題コードが必要です' };
  const testType = String(q.testType || '').trim();
  if (!STEP_KEYS.includes(testType)) return { ok: false, why: '試験の種類が不正です' };
  const question = String(q.question || '').trim();
  if (!question) return { ok: false, why: '設問が必要です' };
  const choices = (Array.isArray(q.choices) ? q.choices : []).map(x => String(x == null ? '' : x).trim()).filter(Boolean);
  if (choices.length !== 4) return { ok: false, why: '選択肢は4つ必要です' };
  if (new Set(choices).size !== 4) return { ok: false, why: '選択肢が重複しています' };
  const answerIndex = Number(q.answerIndex);
  if (!(answerIndex >= 0 && answerIndex < 4)) return { ok: false, why: '正解の選択肢を選んでください' };
  const explanation = String(q.explanation || '').trim();
  if (!explanation) return { ok: false, why: '解説が必要です（なぜそれが正解かを残す）' };
  const category = String(q.category || '').trim() || (testType === 'basic100' ? 'A_basic' : testType === 'law' ? 'LAW' : 'MUST30');
  if (testType === 'basic100' && !Object.keys(BASIC_MIX).includes(category)) return { ok: false, why: '基礎知識のカテゴリが不正です' };

  const body = {
    code, testType, category, tags: Array.isArray(q.tags) ? q.tags : [],
    question, choices, answerIndex, explanation,
    talkExample: String(q.talkExample || '').trim(),
    sourceNote: String(q.sourceNote || '').trim(),
    needsOwnerCheck: q.needsOwnerCheck ? String(q.needsOwnerCheck) : null,
    ownerAccepted: q.ownerAccepted || null,
    difficulty: Number(q.difficulty) || 2,
  };
  const cur = t.questions.find(x => x.code === code);
  if (cur) {
    const wasVerified = !!cur.verifiedBy;
    Object.assign(cur, body, { updatedAt: new Date().toISOString() });
    // 中身を書き換えたら確認はやり直し。確認済みの表示だけ残すことはしない。
    if (wasVerified) { cur.verifiedBy = null; cur.verifiedAt = null; cur.isActive = false; }
    save(); audit(actor, null, 'question_update', { code, reVerify: wasVerified });
    return { ok: true, mode: 'update', code, reVerify: wasVerified };
  }
  t.questions.push({ id: randomUUID(), ...body, verifiedBy: null, verifiedAt: null, isActive: false, updatedAt: new Date().toISOString() });
  save(); audit(actor, null, 'question_create', { code });
  return { ok: true, mode: 'create', code };
}


/* ---- 必修教材（学習モード） ----
   テストだけ作って、学ぶ場所を用意していなかった。
   確認済みの問題は、設問・正解・解説・根拠が揃っている＝そのまま教材になる。
   **受験の前に読める**ようにする。研修の一番最初から開く。
   確認が済んでいない問題は教材にも出さない（出題と同じ線） */
export function study(step) {
  const S = STEPS[step]; if (!S) return { ok: false, why: 'ステップが不正です' };
  const t = root();
  const rows = activeOf(t, S.key);
  const av = availability(step);
  const cards = rows.map(q => ({
    code: q.code, category: q.category, tags: q.tags || [],
    question: q.question, answer: q.choices[q.answerIndex],
    explanation: q.explanation, talkExample: q.talkExample || '', sourceNote: q.sourceNote || '',
  }));
  // カテゴリごとにまとめる（100問を一列で読ませない）
  const groups = {};
  for (const c of cards) (groups[c.category] ||= []).push(c);
  return {
    ok: true, step, title: S.title, purpose: S.purpose, contents: S.contents,
    studyMin: studyMinOf(step), examMin: S.examMin, passRule: S.passRule, retryRule: S.retryRule, note: S.note || null,
    ready: av.ok, have: av.have, need: av.need,
    total: cards.length, groups,
    // 読み物（章）。一問一答だけでは学べないので、先にこちらを読ませる。
    lessons: lessons.indexOf(step),
  };
}

/* ---- 質問の受付 ----
   分からないまま止まる人を減らす。宛先を持たないアプリなので、
   ここでは**受け取って管理者に見せる**ところまでをやる。 */
export function ask(user, kind, body) {
  const t = root();
  t.asks ||= [];
  const text = String(body || '').trim();
  if (!text) return { ok: false, why: '内容を書いてください' };
  const row = { id: t.asks.length + 1, user, kind: String(kind || 'その他'), body: text.slice(0, 2000), at: new Date().toISOString(), answeredAt: null, answer: null };
  t.asks.push(row);
  if (t.asks.length > 2000) t.asks.splice(0, t.asks.length - 2000);
  save(); audit(user, user, 'ask', { kind: row.kind });
  return { ok: true, id: row.id };
}
export function myAsks(user) { return (root().asks || []).filter(a => a.user === user).slice().reverse(); }
export function askList({ limit = 100 } = {}) { return (root().asks || []).slice(-limit).reverse(); }
export function answerAsk(actor, id, answer) {
  const t = root(); const a = (t.asks || []).find(x => x.id === Number(id));
  if (!a) return { ok: false, why: '見つかりません' };
  a.answer = String(answer || '').trim(); a.answeredAt = new Date().toISOString();
  save(); audit(actor, a.user, 'ask_answer', { id: a.id });
  return { ok: true };
}

/* ---- 研修の段に応じて、アプリのどこまで開けるか ----
   このアプリは「現役営業の日次コーチ」と「新人の営業解禁ゲート」の2つを抱えている。
   新人にToday（cyzenの行動量）やLeague（順位）を見せても中身が無く、
   何をすればいいのか分からない画面が並ぶだけになる。
   **通した段の分だけ開く**ことにして、次に何が開くかを本人に見せる。 */
export const STAGES = {
  start:     { label: '研修前',   views: ['training'],                        next: 'STEP1に合格すると ロープレ道場 が開きます' },
  practice:  { label: '研修中',   views: ['training', 'roleplay'],            next: 'STEP3に合格すると Academy（教材）が開きます' },
  pending:   { label: '承認待ち', views: ['training', 'roleplay', 'academy'], next: '承認されると、現場の画面がすべて開きます' },
  field:     { label: '営業解禁', views: null,                                next: null },   // null＝制限なし
  suspended: { label: '停止中',   views: ['training'],                        next: '再認定するまで現場に出ないこと' },
};

/** その人がいまどの段にいるか。 */
export function stageOf(user) {
  const c = cert(user);
  if (c.status === 'cleared') return 'field';
  if (c.status === 'suspended') return 'suspended';
  const u = unlockedStep(user);
  if (u >= 4) return 'pending';     // STEP3まで合格
  if (u >= 2) return 'practice';    // STEP1合格
  return 'start';
}

/** 管理一覧（owner）。 */
export function roster() {
  const t = root();
  // 取引終了の会社の人は研修の対象者から外す（受験記録は消さない）
  const users = Object.keys(getDb().users || {}).filter(k => {
    const u = getDb().users[k] || {};
    if (u.isCheck) return false;   // 画面確認用。受験しないので、止まっている人として数えない
    return !isExcludedPerson({ code: u.repId, name: u.name, corp: u.corp });
  });
  return users.map(u => {
    const c = cert(u);
    const mine = t.attempts.filter(a => a.user === u);
    // 最後に手を動かした日。これが無いと、10日止まっている人と昨日始めた人が同じに見える。
    const st = (t.study || {})[u] || {};
    const times = [
      ...mine.map(a => a.finishedAt || a.startedAt),
      ...Object.values(st.read || {}).map(x => (x && x.at) || x),
      ...Object.values(st.quiz || {}).map(x => x && x.at),
    ].filter(Boolean).map(x => Date.parse(x)).filter(n => !Number.isNaN(n));
    const lastAt = times.length ? new Date(Math.max(...times)).toISOString() : null;
    const idleDays = lastAt ? Math.floor((Date.now() - Date.parse(lastAt)) / 86400000) : null;
    const graded = mine.filter(a => a.finishedAt && !a.aborted && a.score != null);
    return { user: u, name: (getDb().users[u] || {}).name || u, status: c.status, step1At: c.step1At, step2At: c.step2At, step3At: c.step3At, step3Expires: c.step3Expires, step4At: c.step4At, approvedAt: c.approvedAt, approvedBy: c.approvedBy || null, attempts: graded.length, stopped: mine.length - graded.length, lastAt, idleDays, reviewLeft: reviewQueue(u).length };
  });
}

/** 問題バンクの状態（owner）。正解は返さない。 */
export function questionStats() {
  const t = root();
  const by = {};
  let lawUnverified = 0, lawTotal = 0;
  for (const q of t.questions) {
    if ((q.tags || []).includes('safety_law')) { lawTotal++; if (!q.verifiedBy) lawUnverified++; }
    by[q.testType] ||= { total: 0, active: 0, unverified: 0, byCategory: {} };
    by[q.testType].total++;
    if (q.isActive) by[q.testType].active++; else by[q.testType].unverified++;
    by[q.testType].byCategory[q.category] ||= { total: 0, active: 0 };
    by[q.testType].byCategory[q.category].total++;
    if (q.isActive) by[q.testType].byCategory[q.category].active++;
  }
  const noChecker = t.questions.filter(q => !q.verifiedBy).length;
  return { total: t.questions.length, by, seededAt: t.seededAt, noChecker, lawUnverified, lawTotal };
}
/* limit は既定で無し。以前は 500 を既定にしていたが、設問が500問を超えた日に
   管理画面と確認用の一覧が黙って頭から500件に切れ、残りが無いように見えた。
   件数で切るなら、呼ぶ側が明示的に渡すこと。 */
export function listQuestions({ testType = '', onlyUnverified = false, limit = 0 } = {}) {
  const t = root();
  const rows = t.questions
    .filter(q => (!testType || q.testType === testType) && (!onlyUnverified || !q.isActive));
  return (limit > 0 ? rows.slice(0, limit) : rows)
    // owner専用。確認作業には正解が要るので answer を含める（受験側のAPIには出さない）
    .map(q => ({ code: q.code, testType: q.testType, category: q.category, tags: q.tags, question: q.question, choices: q.choices, answer: q.choices[q.answerIndex], explanation: q.explanation, talkExample: q.talkExample, sourceNote: q.sourceNote, needsOwnerCheck: q.needsOwnerCheck || null, ownerAccepted: q.ownerAccepted || null, verifiedBy: q.verifiedBy, isActive: q.isActive }));
}
