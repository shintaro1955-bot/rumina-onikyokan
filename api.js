/* ============================================================
   Rumina 鬼教官 — バックエンドAPIクライアント（Phase 1）
   Whisper未接続（キー無し）の場合は isReady=false を返し、
   UIはモックシミュレーションにフォールバックする。
   ============================================================ */
window.API = (function () {
  let ready = null;

  // Rumina Coach 連携：測定依頼リンク（?staff=<staff_code>&iv=<intervention_id>）から
  // 開いた場合のみ、解析完了時にCoachへ結果を送るための識別子をここで拾っておく。
  // 通常アクセス（クエリなし）では両方 null のまま＝Coach連携は一切発火しない。
  const params = new URLSearchParams(location.search);
  const COACH_STAFF = params.get('staff') || null;
  const COACH_IV = params.get('iv') || null;

  async function health() {
    try {
      const r = await fetch('/api/health');
      const j = await r.json();
      ready = !!j.whisperReady;
      return j;
    } catch { ready = false; return { whisperReady: false }; }
  }

  async function upload(file, { startHour = 9 } = {}) {
    const headers = { 'x-file-name': encodeURIComponent(file.name), 'x-start-hour': String(startHour) };
    if (COACH_IV) headers['x-intervention-id'] = COACH_IV;
    if (COACH_STAFF) headers['x-staff-code'] = COACH_STAFF;
    const r = await fetch('/api/audio/upload', { method: 'POST', headers, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'アップロードに失敗しました');
    return j; // { sessionId, fileName }
  }

  async function analyze(sessionId, gps) {
    const r = await fetch('/api/audio/analyze', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, gps: Array.isArray(gps) ? gps : undefined }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '解析の開始に失敗しました');
    return r.json();
  }

  // Plaud NotePin 文字起こしの取り込み（Whisper不要・即時レポート返却）
  async function importTranscript(exportData, { name, startHour, gps } = {}) {
    const r = await fetch('/api/audio/import', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ export: exportData, name, startHour, gps, interventionId: COACH_IV, staffCode: COACH_STAFF }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '取り込みに失敗しました');
    return j; // { analysis, pings, transcript, ... }
  }

  const status = id => fetch('/api/sessions/' + id).then(r => r.json());
  async function report(id) {
    const r = await fetch('/api/reports/' + id);
    if (!r.ok) throw new Error('レポートがまだ準備できていません');
    return r.json();
  }

  /* ---------- 認証・マイページ ---------- */
  async function me() { try { return await (await fetch('/api/me')).json(); } catch { return { user: null }; } }
  async function login(username, password) {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'ログインに失敗しました'); return j;
  }
  async function logout() { await fetch('/api/logout', { method: 'POST' }); }
  async function issueAccount(name, repId) {
    const r = await fetch('/api/admin/issue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, repId }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '発行に失敗しました'); return j;
  }
  async function myLatest() { try { const r = await fetch('/api/my/latest'); return r.ok ? r.json() : { submission: null }; } catch { return { submission: null }; } }

  /* ---------- 成功モデル（カルテの基準値） ---------- */
  async function getModel() { try { const r = await fetch('/api/model'); return r.ok ? (await r.json()).model : null; } catch { return null; } }
  async function registerModel(sessionId) {
    const r = await fetch('/api/model/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'モデル登録に失敗しました'); return j.model;
  }
  async function resetModel() {
    const r = await fetch('/api/model/reset', { method: 'POST' });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '初期化に失敗しました'); return j.model;
  }

  /* ---------- 診断ログ（録音の記録） ---------- */
  async function getLog() { const r = await fetch('/api/log'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'ログの取得に失敗しました'); return j.reports || []; }
  async function getLogItem(id) { const r = await fetch('/api/log/' + encodeURIComponent(id)); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'ログ詳細の取得に失敗しました'); return j.report; }
  async function deleteLogItem(id) { const r = await fetch('/api/log/' + encodeURIComponent(id), { method: 'DELETE' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'ログの削除に失敗しました'); return j; }

  /* ---------- 録音・解析への同意 ---------- */
  async function getConsent() { try { const r = await fetch('/api/consent'); return r.ok ? r.json() : { ok: false }; } catch { return { ok: false }; } }
  async function postConsent() { const r = await fetch('/api/consent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agree: true }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '同意の記録に失敗しました'); return j; }
  async function getConsents() { const r = await fetch('/api/consents'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '同意状況の取得に失敗しました'); return j; }

  /* ---------- cyzen（行動量） ---------- */
  async function cyzenStatus() { try { const r = await fetch('/api/cyzen/status'); return r.ok ? r.json() : { ready: false }; } catch { return { ready: false }; } }
  async function portalProfile() { try { return await (await fetch('/api/portal-profile')).json(); } catch { return { linked: false }; } }
  async function apoCoachView() { try { const r = await fetch('/api/cyzen/apo-coach-view'); return r.ok ? r.json() : { ok: false, error: '取得できませんでした' }; } catch { return { ok: false, error: '接続に失敗しました' }; } }
  async function cyzenWalk(days) { const r = await fetch('/api/cyzen/walk?days=' + (days || 30)); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '歩行データの取得に失敗しました'); return j; }
  async function cyzenRoster() { const r = await fetch('/api/cyzen/roster'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '名簿の取得に失敗しました'); return j; }
  async function cyzenCompliance() { const r = await fetch('/api/cyzen/compliance'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '入力状況の取得に失敗しました'); return j; }
  async function cyzenTrends(days) { const r = await fetch('/api/cyzen/trends' + (days ? '?days=' + days : '')); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '伸びの取得に失敗しました'); return j; }

  /* ---------- Field OS ---------- */
  async function dashboard() { try { const r = await fetch('/api/me/dashboard'); return r.ok ? r.json() : null; } catch { return null; } }
  async function today() { try { const r = await fetch('/api/today'); return r.ok ? r.json() : null; } catch { return null; } }
  async function integrations() { try { const r = await fetch('/api/integrations/status'); return r.ok ? r.json() : null; } catch { return null; } }
  async function setGoal(g) { const r = await fetch('/api/me/goal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(g) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '目標の保存に失敗しました'); return j; }
  async function getWeights() { try { const r = await fetch('/api/momentum/weights'); return r.ok ? (await r.json()).weights : null; } catch { return null; } }
  async function setWeights(w) { const r = await fetch('/api/momentum/weights', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(w) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '重みの保存に失敗しました'); return j.weights; }
  async function completeDrill(moduleId, score) { const r = await fetch('/api/academy/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moduleId, score }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '完了記録に失敗しました'); return j; }
  async function academyProgress() { try { const r = await fetch('/api/academy/progress'); return r.ok ? r.json() : { learning: {}, xp: 0, due: [] }; } catch { return { learning: {}, xp: 0, due: [] }; } }
  async function getPosts() { try { const r = await fetch('/api/posts'); return r.ok ? (await r.json()).posts : []; } catch { return []; } }
  async function addPost(p) { const r = await fetch('/api/posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '投稿に失敗しました'); return j.post; }
  async function deletePost(id) { await fetch('/api/posts/' + encodeURIComponent(id), { method: 'DELETE' }); }
  async function react(targetId, kind) { const r = await fetch('/api/react', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetId, kind }) }); const j = await r.json().catch(() => ({})); return j; }
  async function markRead(postId) { try { await fetch('/api/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postId }) }); } catch {} }
  async function getComments(targetId) { try { const r = await fetch('/api/comments?targetId=' + encodeURIComponent(targetId)); return r.ok ? (await r.json()).comments : []; } catch { return []; } }
  async function addComment(targetId, text) { const r = await fetch('/api/comment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetId, text }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'コメントに失敗しました'); return j.comment; }
  async function deleteComment(id) { await fetch('/api/comment/' + encodeURIComponent(id), { method: 'DELETE' }); }
  async function notifications() { try { const r = await fetch('/api/notifications'); return r.ok ? r.json() : { notifs: [], unread: 0 }; } catch { return { notifs: [], unread: 0 }; } }
  async function readNotifs() { try { await fetch('/api/notifications/read', { method: 'POST' }); } catch {} }
  async function setNotifSettings(s) { const r = await fetch('/api/notifications/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) }); return (await r.json().catch(() => ({}))).settings; }
  function track(event, props) { try { navigator.sendBeacon ? navigator.sendBeacon('/api/track', new Blob([JSON.stringify({ event, props })], { type: 'application/json' })) : fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, props }) }); } catch {} }
  async function cyzenReminders() { const r = await fetch('/api/cyzen/reminders'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'リマインド情報の取得に失敗しました'); return j; }
  async function cyzenReminderRun(live) { const r = await fetch('/api/cyzen/reminders/run' + (live ? '?live=1' : ''), { method: 'POST' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '実行に失敗しました'); return j; }
  async function cyzenUpload(file, kind) {
    const r = await fetch('/api/cyzen/upload?kind=' + encodeURIComponent(kind), {
      method: 'POST', headers: { 'x-file-name': encodeURIComponent(file.name) }, body: file,
    });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'アップロードに失敗しました'); return j;
  }

  /* 一日のトークコーチ（その日の診断ログを束ねた判定＋修正指示） */
  async function dayCoach(date, who) {
    const q = new URLSearchParams(); if (date) q.set('date', date);
    if (who && who.user) q.set('user', who.user); if (who && who.name) q.set('name', who.name);
    const r = await fetch('/api/coach/day' + (q.toString() ? '?' + q : ''));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'トークコーチの取得に失敗しました');
    return j;
  }

  /* 録音の提出状況とリマインド（owner） */
  async function recSubmissions(date) {
    const r = await fetch('/api/rec/submissions' + (date ? '?date=' + encodeURIComponent(date) : ''));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '提出状況の取得に失敗しました');
    return j;
  }
  async function lineUnlinkedDiag() {
    const r = await fetch('/api/line/unlinked-diag');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '未連携の内訳の取得に失敗しました');
    return j;
  }
  async function weeklyMine() {
    const r = await fetch('/api/weekly/mine');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '先週からの動きの取得に失敗しました');
    return j;
  }
  async function weeklyNotify(live) {
    const r = await fetch('/api/weekly/notify' + (live ? '?live=1' : ''), { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '通知の実行に失敗しました');
    return j;
  }
  /* 初心者研修「営業解禁ゲート」 */
  const trJson = async (url, opt) => { const r = await fetch(url, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '通信に失敗しました'); return j; };
  const trPost = (url, body) => trJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const trainingOverview = () => trJson('/api/training/overview');
  const trainingStart = (step) => trPost('/api/training/start', { step });
  const trainingGrade = (attemptId, answers) => trPost('/api/training/grade', { attemptId, answers });
  const lessonQuiz = (code) => trJson('/api/training/lesson/quiz?code=' + encodeURIComponent(code));
  const lessonQuizGrade = (code, answers) => trPost('/api/training/lesson/quiz', { code, answers });
  const lessonCheck = (code, q, choiceText) => trPost('/api/training/lesson/check', { code, q, choiceText });
  const lessonRead = (code) => trPost('/api/training/lesson/read', { code });
  const sensei = (code, mode, question) => trPost('/api/training/sensei', { code, mode, question });
  const senseiCheckGrade = (checkId, answers) => trPost('/api/training/sensei/check', { checkId, answers });
  const senseiReport = (id, why) => trPost('/api/training/sensei/report', { id, why });
  const senseiReports = () => trJson('/api/training/sensei/reports');
  const senseiResolve = (at) => trPost('/api/training/sensei/resolve', { at });
  const oralStart = () => trPost('/api/training/oral/start', {});
  const oralGrade = (attemptId, answers) => trPost('/api/training/oral/grade', { attemptId, answers });
  const trainingAbort = (attemptId) => trPost('/api/training/abort', { attemptId });
  const trainingReview = () => trJson('/api/training/review');
  const trainingReviewAnswer = (questionId, choiceText) => trPost('/api/training/review', { questionId, choiceText });
  const trainingRoster = () => trJson('/api/training/admin/roster');
  const trainingQuestions = (type, unverified) => trJson('/api/training/admin/questions?type=' + encodeURIComponent(type || '') + (unverified ? '&unverified=1' : ''));
  const trainingVerify = (codes, verifiedBy) => trPost('/api/training/admin/verify', { codes, verifiedBy });
  const trainingApprove = (user, comment) => trPost('/api/training/admin/approve', { user, comment });
  const trainingSuspend = (user, reason) => trPost('/api/training/admin/suspend', { user, reason });
  const trainingLawAlert = (reason) => trPost('/api/training/admin/law-alert', { reason });
  const trainingAudit = (limit) => trJson('/api/training/admin/audit?limit=' + (limit || 200));
  const trainingStudy = (step) => trJson('/api/training/study?step=' + (step || 1));
  const trainingLesson = (code) => trJson('/api/training/lesson?code=' + encodeURIComponent(code));
  const adminLessons = () => trJson('/api/training/admin/lessons');
  const setLessonVideo = (code, url, title) => trPost('/api/training/admin/lesson-video', { code, url, title });
  const delLessonVideo = (code, yt) => trPost('/api/training/admin/lesson-video', { code, yt, remove: true });
  const trainingAsk = (kind, body) => trPost('/api/training/ask', { kind, body });
  const trainingMyAsks = () => trJson('/api/training/ask');
  const trainingAsksAdmin = () => trJson('/api/training/admin/asks');
  const trainingAnswerAsk = (id, answer) => trPost('/api/training/admin/asks', { id, answer });
  const verifyAll = (verifiedBy, provisional) => trPost('/api/training/admin/verify-all', { verifiedBy, provisional });
  const undoProvisional = () => trPost('/api/training/admin/verify-all', { undo: true });
  const saveQuestion = (q) => trPost('/api/training/admin/question', q);
  const fieldCheck = (days) => trJson('/api/training/admin/field-check?days=' + (days || 14));
  const dispatchPlan = () => trJson('/api/dispatch/plan');
  const inviteOne = (name, corp, kind) => trPost('/api/training/invite', { name, corp, kind });
  const aiRecheck = () => trPost('/api/training/ai-recheck', {});
  const studySearch = (q) => trJson('/api/training/search?q=' + encodeURIComponent(q));
  const glossary = () => trJson('/api/training/glossary');
  const curricula = () => trJson('/api/training/curricula');
  const makers = () => trJson('/api/training/makers');
  const invitedList = () => trJson('/api/training/invited');
  const dispatchSlack = (live) => trJson('/api/dispatch/slack' + (live ? '?live=1' : ''));
  const dispatchRun = (live) => trPost('/api/dispatch/run' + (live ? '?live=1' : ''), {});
  const dispatchMine = () => trJson('/api/dispatch/mine');

  async function teamBench() {
    const r = await fetch('/api/team/bench');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'チームの基準の取得に失敗しました');
    return j;
  }
  async function getBuildup(ym) {
    const r = await fetch('/api/buildup' + (ym ? '?ym=' + encodeURIComponent(ym) : ''));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '底上げ一覧の取得に失敗しました');
    return j;
  }
  async function todayGap() {
    const r = await fetch('/api/today/gap');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '今日の指標の取得に失敗しました');
    return j;
  }
  async function coachDrill() {
    const r = await fetch('/api/coach/day?light=1');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '今日の一点の取得に失敗しました');
    return j;
  }
  async function recMine(date) {
    const r = await fetch('/api/rec/mine' + (date ? '?date=' + encodeURIComponent(date) : ''));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '提出状況の取得に失敗しました');
    return j;
  }
  async function recRemind(date, live) {
    const q = new URLSearchParams(); if (date) q.set('date', date); if (live) q.set('live', '1');
    const r = await fetch('/api/rec/remind' + (q.toString() ? '?' + q : ''), { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'リマインドの実行に失敗しました');
    return j;
  }

  /* ---------- B-6：LINE名寄せ ---------- */
  async function getLineUsers() { const r = await fetch('/api/admin/line-users'); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'LINEユーザー一覧の取得に失敗しました'); return j.users || []; }
  async function linkRep(username, repId) { const r = await fetch('/api/admin/link-rep', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, repId }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '紐付けに失敗しました'); return j; }

  return { health, upload, analyze, importTranscript, status, report, isReady: () => ready, me, login, logout, issueAccount, myLatest, getModel, registerModel, resetModel, getLog, getLogItem, deleteLogItem, getConsent, postConsent, getConsents, getLineUsers, linkRep, cyzenStatus, cyzenRoster, cyzenCompliance, cyzenTrends, cyzenReminders, cyzenReminderRun, cyzenWalk, cyzenUpload, portalProfile, apoCoachView, dayCoach, recSubmissions, recRemind, recMine, coachDrill, todayGap, getBuildup, teamBench, trainingOverview, trainingStart, trainingGrade, lessonQuiz, lessonQuizGrade, lessonCheck, lessonRead, sensei, senseiCheckGrade, senseiReport, senseiReports, senseiResolve, oralStart, oralGrade, trainingAbort, trainingReview, trainingReviewAnswer, trainingRoster, trainingQuestions, trainingVerify, trainingApprove, trainingSuspend, trainingLawAlert, trainingAudit, trainingStudy, trainingLesson, adminLessons, setLessonVideo, delLessonVideo, trainingAsk, trainingMyAsks, trainingAsksAdmin, trainingAnswerAsk, verifyAll, undoProvisional, saveQuestion, fieldCheck, dispatchPlan, dispatchRun, dispatchSlack, inviteOne, aiRecheck, studySearch, glossary, curricula, makers, invitedList, dispatchMine, weeklyMine, weeklyNotify, lineUnlinkedDiag,
    dashboard, today, integrations, setGoal, getWeights, setWeights, completeDrill, academyProgress, getPosts, addPost, deletePost, react, markRead,
    getComments, addComment, deleteComment, notifications, readNotifs, setNotifSettings, track };
})();
