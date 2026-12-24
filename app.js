/* ============================================================
   Rumina 鬼教官 — アプリ本体（バニラSPA）
   デザイン方針：フラット／ニュートラル／余白多め／アクセントは緑のみ。
   ============================================================ */
const R = window.RUMINA, C = window.CHARTS;
const app = document.getElementById('app');
// 起動時の画面。'goal' は目標ページを消したときに残った名前で、
// VIEWS に無いため Today の枠だけ描いて中身が永久に「読み込み中…」になっていた。
let currentView = 'today';

/* ---------- 共通パーツ ---------- */
function h1(title, sub = '') {
  // ページ見出し。上に貼り付いて、境界線で本文と分ける（どの画面にいるかを見失わせない）。
  // sub は省略可。短い一行だけ。説明を並べる場所ではない。
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  return `<div class="pg-head"><h1>${title}</h1>${sub ? `<div class="pg-sub">${esc(sub)}</div>` : ''}</div>`;
}
function card(inner, cls = '') { return `<div class="mx-card ${cls}">${inner}</div>`; }

/* ---------- 初期mixi風の箱パーツ ---------- */
/** 見出し帯つきの箱。more={label,nav} を渡すと右肩に「◯◯ »」リンク。 */
function mxBox(title, body, more) {
  const m = more ? `<a class="mx-more" onclick="nav('${more.nav}')">${more.label} »</a>` : '';
  return `<section class="mx-box"><div class="mx-head"><span class="t">${title}</span>${m}</div>
    <div class="mx-body">${body}</div></section>`;
}
/** 「ラベル ： 値」の1行。tone='pos'|'neg' で色分け。 */
function mxRow(label, value, tone) {
  return `<div class="mx-row"><span class="l">${label}</span><span class="v ${tone || ''}">${value}</span></div>`;
}
/** プロフィール枠（顔・氏名・所属・スコア）。 */
function mxProfile(name, meta, score, more) {
  const m = more ? `<a class="mx-more" onclick="nav('${more.nav}')">${more.label} »</a>` : '';
  return `<section class="mx-box"><div class="mx-head"><span class="t">プロフィール</span>${m}</div>
    <div class="mx-body mx-prof">
      <img src="/assets/rumina.png" alt="">
      <div class="min-w-0">
        <div class="mx-prof-n">${name}</div>
        <div class="mx-prof-m">${meta}</div>
        ${score === undefined ? '' : `<div class="mx-prof-s"><span>鬼教官スコア</span><b>${score}</b><span>/ 100</span></div>`}
      </div>
    </div></section>`;
}
function statCell(label, value, unit, sub, accent) {
  return `<div class="p-4">
    <div class="text-xs text-neutral-500 mb-1">${label}</div>
    <div class="text-xl font-semibold tabular-nums ${accent || 'text-neutral-900'}">${value}<span class="text-xs text-neutral-500 ml-0.5">${unit || ''}</span></div>
    ${sub ? `<div class="text-[11px] text-neutral-500 mt-0.5">${sub}</div>` : ''}</div>`;
}
/* 見出し帯＋本文。直下がcardなら1枚の箱として繋がる（CSS: .mx-sec>.mx-card）。 */
function section(title, body) {
  // 説明文（mx-sub）は表示しない
  return `<section class="mx-sec">
    <div class="mx-head"><span class="t">${title}</span></div>
    ${body}</section>`;
}

/* 鬼教官コメント */
function coachPanel() {
  const border = { harsh: 'border-rose-400/50', good: 'border-emerald-400/50', warn: 'border-amber-400/50', close: 'border-neutral-600' };
  const blocks = SESSION.coach.map(b => `
    <div class="border-l-2 ${border[b.tone] || 'border-neutral-600'} pl-4">
      <div class="text-xs text-neutral-500 mb-1">${b.title}</div>
      <p class="text-[15px] leading-relaxed text-neutral-800">${b.text}</p>
    </div>`).join('');
  // Claude APIの講評があれば最上部に。無ければ従来のルールベース講評のみ。
  const ai = SESSION.analysis && SESSION.analysis.aiCritique;
  const aiBlock = ai ? `
    <div class="border-l-2 border-emerald-500 pl-4">
      <div class="text-xs text-emerald-600 font-semibold mb-1">AIの講評（Claude が解析）</div>
      <p class="text-[15px] leading-relaxed text-neutral-800 whitespace-pre-wrap">${String(ai).replace(/</g, '&lt;')}</p>
    </div>` : '';
  return section('鬼教官の講評', card(`
    <div class="flex items-center gap-3 px-5 pt-5">
      <img src="/assets/rumina.png" alt="Rumina 鬼教官" class="w-12 h-12 rounded-full object-cover object-top border border-emerald-200 shadow-sm">
      <div><div class="text-sm font-semibold text-neutral-900">Rumina 鬼教官</div><div class="text-xs text-neutral-500">甘やかさない。だが必ず勝たせる。</div></div>
    </div>
    <div class="p-5 space-y-5">${aiBlock}${blocks}</div>`));
}

/* AI採点（Claude・話者ラベル前提）。参考値であることを明示し、決定論の判定は上書きしない。 */
function aiScoreSection(a) {
  const s = a && a.aiScore;
  if (!s) return '';
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const bar = n => {
    const v = Math.max(0, Math.min(5, +n || 0));
    return `<span class="inline-flex gap-0.5 align-middle ml-1">${[1, 2, 3, 4, 5].map(i =>
      `<span style="width:7px;height:7px;border-radius:1px;background:${i <= v ? (v <= 2 ? '#C2410C' : '#159947') : '#E3DED2'}"></span>`).join('')}</span>`;
  };
  const rows = (s.axes || []).map(x => `
    <div class="py-2.5 border-b border-dotted border-[#E3DED2] last:border-0">
      <div class="flex items-baseline justify-between gap-3">
        <span class="text-[13px] text-neutral-800">${esc(x.label || x.key)}</span>
        <span class="text-[12px] tabular-nums ${(+x.score) <= 2 ? 'text-orange-700' : 'text-emerald-700'} font-bold whitespace-nowrap">${esc(x.score)}/5${bar(x.score)}</span>
      </div>
      <div class="text-[12px] text-neutral-600 mt-1">根拠　${esc(x.evidence)}</div>
      <div class="text-[12px] text-emerald-700 mt-0.5">明日　${esc(x.fix)}</div>
    </div>`).join('');
  return mxBox('AI採点（鬼教官の物差し）', `
    <div class="flex items-baseline gap-3 mb-2">
      <span class="text-2xl font-bold text-emerald-700 tabular-nums">${esc(s.overall)}<span class="text-xs text-neutral-500">/100</span></span>
      <span class="text-[13px] text-neutral-800">${esc(s.verdict)}</span>
    </div>
    <div class="text-[11px] text-neutral-500 mb-2">客の発話量　${esc(s.customerTalkRatio)}</div>
    ${rows}
    <div class="text-[11px] text-neutral-500 mt-3 pt-2 border-t border-[#E3DED2]">
      これはAIによる<b>参考値</b>です。ロープレの合否など確定判定は決定論チェックが正本で、AIでは上書きしません。${s.model ? `（${esc(s.model)}）` : ''}
    </div>`);
}

/* 自動診断 */
function diagnosisSection() {
  const d = SESSION.diagnosis;
  const sevTxt = { critical: 'text-rose-600', warn: 'text-amber-600' };
  const sevTag = { critical: '危険', warn: '要改善' };
  const weak = d.weaknesses.map(w => `
    <div class="pb-4 border-b border-neutral-200 last:border-0 last:pb-0">
      <div class="text-sm text-neutral-900 mb-1">${w.metric} <span class="${sevTxt[w.severity]} text-xs ml-1">${sevTag[w.severity]}</span></div>
      <div class="text-[13px] text-neutral-600 tabular-nums">${w.finding}</div>
      <div class="text-xs text-neutral-500 mt-1.5">原因　${w.cause}</div>
      <div class="text-xs text-emerald-600/90 mt-0.5">処方　${w.fix}</div>
    </div>`).join('') || '<div class="text-sm text-neutral-500">大きな弱点なし。</div>';
  const caut = d.cautions.map(c => `
    <div class="pb-3 border-b border-neutral-200 last:border-0 last:pb-0">
      <div class="text-xs ${c.level === 'tip' ? 'text-emerald-600' : 'text-amber-600'} mb-0.5">${c.label}</div>
      <div class="text-[13px] text-neutral-600 leading-relaxed">${c.note}</div>
    </div>`).join('') || '<div class="text-sm text-neutral-500">特筆なし。</div>';
  return `<section class="mx-box">
    <div class="mx-head">
      <span class="t">自動診断</span>
      <span class="mx-more" style="cursor:default">総合 ${d.grade} ・ 危険 ${d.criticalCount} ・ 要改善 ${d.warnCount} ・ 注意 ${d.cautions.length}</span>
    </div>
    <div class="mx-body grid md:grid-cols-2 gap-4">
      <div><div class="text-xs text-neutral-500 mb-3">何がダメか</div><div class="space-y-4">${weak}</div></div>
      <div class="md:border-l md:border-[#E3DED2] md:pl-4"><div class="text-xs text-neutral-500 mb-3">何に気をつけるべきか</div><div class="space-y-3">${caut}</div></div>
    </div></section>`;
}

/* ---------- ① ホーム ---------- */
function viewHome() {
  const a = SESSION.analysis, g = SESSION.gap;
  const gaps = [['ピンポン数', g.pings, '件'], ['在宅反応率', g.homeResponseRate, '%'], ['平均会話', g.averageConversationSeconds, '秒'], ['切り返し', g.averageRebuttalCount, '回'], ['冒頭質問率', g.openingQuestionRate, '%']]
    .map(([l, v, u]) => mxRow(l, `${v < 0 ? '' : '+'}${v}${u}`, v < 0 ? 'neg' : 'pos')).join('');
  return `
  ${mxProfile('田中 翔', `第2営業部 ・ ${a.workdayIndex}/${a.workdayCount}勤務目`, a.coachScore, null)}
  <div class="mx-2col">
    <div class="min-w-0">
      ${mxBox('本日のサマリー', `
        <div class="mx-kpi">
          <div class="mx-kpi-c">
            <div class="mx-kpi-l">鬼教官スコア</div>
            <div class="mx-kpi-v">${a.coachScore}<small>/100</small></div>
          </div>
          <div class="mx-kpi-c">
            <div class="mx-kpi-l">100ピンポン達成</div>
            ${C.pingGauge(a.totalPings, a.targetPings)}
          </div>
        </div>`, { label: '詳細レポート', nav: 'report' })}
      ${coachPanel()}
      ${diagnosisSection()}
    </div>
    <aside class="min-w-0">
      ${mxBox('トップ営業との差分', gaps)}
      ${mxBox('メニュー', `<div class="mx-nav">
        <a onclick="nav('upload')">稼働終了・録音を出稿</a>
        <a onclick="nav('report')">分析レポートを見る</a>
        <a onclick="nav('submit')">上長へ提出書をつくる</a>
        <a onclick="nav('issues')">チームのイシュー</a>
        <a onclick="nav('reps')">営業マン一覧</a>
        <a onclick="nav('terakoya')">寺子屋（Zoom研修）</a>
      </div>`)}
    </aside>
  </div>`;
}

/* ---------- ② 録音アップロード ---------- */
/* 録音・解析への同意ゲート（未同意なら出稿画面の代わりに表示） */
function consentGate() {
  return `
  ${h1('録音・解析への同意', '出稿の前に一度だけ。装着録音（Plaud NotePin 等）の内容をコーチング目的で解析・保存します。')}
  <div class="max-w-xl">
    ${card(`<div class="p-6 space-y-4">
      <div class="text-sm text-neutral-800 leading-relaxed">
        私は、自分の営業活動の録音（音声・文字起こし）が、<b>営業教育・コーチングを目的</b>に、Rumina 鬼教官で
        <b>文字起こし・解析され、会社の管理下で保存される</b>ことに同意します。
      </div>
      <ul class="text-[13px] text-neutral-600 leading-relaxed list-disc pl-5 space-y-1">
        <li>保存されるもの：文字起こし全文・訪問ごとの結果・KPI／カルテ（診断ログ）。</li>
        <li>お客様への録音の告知は、会社の方針に従い自分が適切に行います。</li>
        <li>音声ファイルは会社の運用設定に従って保持／自動削除されます。</li>
        <li>目的外の利用はしません。同意状況は管理者が記録・監査します。</li>
      </ul>
      <label class="flex items-start gap-2 text-sm text-neutral-800">
        <input id="consentChk" type="checkbox" onchange="document.getElementById('consentBtn').disabled=!this.checked" class="mt-1 accent-emerald-600">
        上記に同意します（同意日時と版が記録されます）
      </label>
      <div class="flex items-center gap-3">
        <button id="consentBtn" onclick="acceptConsent()" disabled class="px-5 py-2.5 rounded-md bg-emerald-500 disabled:bg-neutral-200 disabled:text-neutral-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">同意して続ける</button>
        <span id="consentMsg" class="text-xs text-neutral-500">版：${window.__consentVersion || '—'}</span>
      </div>
    </div>`)}
  </div>`;
}
async function acceptConsent() {
  const msg = document.getElementById('consentMsg');
  if (msg) { msg.textContent = '記録中…'; msg.className = 'text-xs text-neutral-500'; }
  try {
    const j = await API.postConsent();
    window.__consent = { ok: true, consent: j.consent, version: j.consent.version };
    nav('upload');
  } catch (e) { if (msg) { msg.textContent = e.message; msg.className = 'text-xs text-rose-600'; } }
}
window.acceptConsent = acceptConsent;

function viewUpload() {
  // 未同意（ログイン中）なら同意ゲートを先に出す
  if (window.__user && !(window.__consent && window.__consent.ok)) return consentGate();
  const audioNote = window.__audioPurge
    ? '音声は解析後に自動削除される運用です（文字起こしのみ保存）。'
    : '音声は解析後も保存されます（不要なら管理者が自動削除に設定できます）。';
  return `
  ${h1('稼働終了・録音を出稿', '日報の代わりに、その日の録音を出すだけ。AIが分析 → イシュー → 改善提案まで自動。録音機は Plaud NotePin を標準。')}
  <div class="max-w-xl space-y-8">

    <div class="space-y-3">
      <div class="text-sm font-semibold text-neutral-700">① Plaud NotePin の文字起こしを取り込む</div>
      <div class="text-xs text-neutral-500">NotePinの書き出し（JSON / テキスト）をそのまま投入。Whisper不要・APIキー不要で即解析。話者ラベルがあれば在宅・切り返しも確定値に。</div>
      <label class="block border border-dashed border-emerald-400/30 hover:border-emerald-400/60 rounded-lg p-6 text-center cursor-pointer transition">
        <input id="plaudFile" type="file" accept=".json,.txt,application/json,text/plain" class="hidden">
        <div class="text-sm text-neutral-800">Plaud書き出しファイルを選択</div>
        <div class="text-xs text-neutral-500 mt-1">.json / .txt　・　想定フォーマット: SPEC-plaud-import.md</div>
      </label>
      <div class="flex items-center gap-3">
        <div id="importInfo" class="text-xs text-neutral-500"></div>
      </div>
    </div>

    <div class="border-t border-neutral-200"></div>

    <div class="space-y-3">
      <div class="text-sm font-semibold text-neutral-700">② 音声を解析する（Whisper）</div>
      <div id="apiBadge" class="text-xs text-neutral-500">接続状態を確認中…</div>
      <label id="drop" class="block cursor-pointer border border-dashed border-neutral-300 hover:border-emerald-400/50 rounded-lg p-8 text-center transition">
        <input id="file" type="file" accept=".mp3,.m4a,.wav,.mp4,audio/*,video/mp4" class="hidden">
        <div class="text-sm text-neutral-800">音声ファイルをドロップ、またはクリック</div>
        <div class="text-xs text-neutral-500 mt-1">mp3 / m4a / wav / mp4　・　最大7時間</div>
      </label>

      <div class="rounded-lg border border-neutral-200 p-4 space-y-3">
        <div class="text-xs font-semibold text-neutral-700">またはその場で録音（ロープレ・対面OK）</div>
        <div class="text-[11px] text-neutral-500">営業役 × 客役の“人対人”のロープレ会話を、端末のマイクでそのまま録音 → 停止後に「解析を開始する」で鬼教官が講評（話者も自動で振り分け）。</div>
        <div class="flex items-center gap-3">
          <button id="recBtn" type="button" onclick="toggleRoleplayRec()" class="px-4 py-2 rounded-md bg-rose-500 hover:bg-rose-400 text-white text-sm font-semibold transition inline-flex items-center gap-2">
            <span id="recDot" class="w-2.5 h-2.5 rounded-full bg-white"></span><span id="recLabel">録音開始</span>
          </button>
          <span id="recTime" class="text-sm tabular-nums text-neutral-700">00:00</span>
        </div>
        <audio id="recAudio" controls class="hidden w-full"></audio>
        <div id="recStatus" class="text-[11px] text-neutral-500">マイクを使います。ブラウザの許可を求められたら「許可」を選んでください。</div>
      </div>
      <label class="block">
        <div class="text-xs text-neutral-500 mb-1">GPSログ（任意・JSON）— サボりを裏取り</div>
        <input id="gpsFile" type="file" accept=".json,application/json" class="block w-full text-xs text-neutral-600 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-neutral-100 file:text-neutral-700">
        <div id="gpsInfo" class="text-[10px] text-neutral-500 mt-1">[{ "t":秒, "lat":.., "lng":.. }] の配列</div>
      </label>
      <div id="fileMeta" class="hidden border border-neutral-200 rounded-lg p-4 text-sm">
        <div id="fName" class="text-neutral-800 truncate"></div>
        <div id="fInfo" class="text-xs text-neutral-500 mt-0.5"></div>
      </div>
      <button id="startBtn" onclick="startAnalyze()" disabled class="w-full py-3 rounded-md bg-emerald-500 disabled:bg-neutral-200 disabled:text-neutral-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">解析を開始する</button>
      <p class="text-xs text-neutral-500">※ Whisper接続時は実解析、未接続時はモックが走ります。</p>
    </div>

    <div class="text-[11px] text-neutral-400 border-t border-neutral-200 pt-3">録音・解析に同意済み（版 ${window.__consentVersion || '—'}）。${audioNote}</div>
  </div>`;
}

/* ---------- ③ 解析中 ---------- */
function viewAnalyzing() {
  const stages = R.ANALYZE_STAGES.map((s, i) => `
    <div id="stg-${s.key}" class="border border-neutral-200 rounded-lg p-4 opacity-40 transition">
      <div class="flex items-center gap-3">
        <div id="stg-ic-${s.key}" class="w-6 h-6 rounded-full border border-neutral-300 flex items-center justify-center text-neutral-500 text-xs">${i + 1}</div>
        <div class="flex-1"><div class="text-sm text-neutral-800">${s.label}</div><div class="text-[11px] text-neutral-500">${s.sub}</div></div>
        <div id="stg-pct-${s.key}" class="text-xs tabular-nums text-neutral-500">0%</div>
      </div>
      <div class="mt-3 h-1 rounded-full bg-neutral-200 overflow-hidden"><div id="stg-bar-${s.key}" class="h-full bg-emerald-500 transition-all duration-200" style="width:0%"></div></div>
    </div>`).join('');
  return `
  <div class="max-w-xl">
    <div class="mb-5"><h1 class="text-xl font-semibold text-neutral-900">解析中</h1><p class="text-sm text-neutral-500 mt-1" id="chunkInfo">録音を分割して読み込んでいます…</p></div>
    <div class="space-y-3">${stages}</div>
  </div>`;
}

/* データ品質バナー（話者分離の方式で表示を変える＝正直表示） */
function qualityBanner(a) {
  const q = a.quality; if (!q) return '';
  const est = (q.estimatedFields || []);
  const fieldsJa = { homeResponseRate: '在宅反応率', conversationRate: '会話発生率', appointmentRate: 'アポ率', averageRebuttalCount: '切り返し', customerReaction: 'お客様反応', suspiciousIdleTimeMinutes: 'サボり' };
  if (!est.length) return `<div class="border border-emerald-400/25 text-emerald-600/90 rounded-lg px-4 py-2.5 text-[12px] mb-4">全KPI確定：${q.note}</div>`;
  const estLabel = `推定値として残るのは ${est.map(f => fieldsJa[f] || f).join(' / ')}。下の「結果を確定」で総ピンポン数とアポ数を入れると確定します。`;
  return `<div class="border border-amber-400/25 text-amber-700 rounded-lg px-4 py-2.5 text-[12px] mb-4">${q.note} ${estLabel}</div>`;
}

/* 結果突合（GPS総ピンポン数＋CRM確定アポ）パネル */
function crmPanel(a) {
  const autoPing = a.quality?.pingCountSource === 'gps';
  const autoCrm = a.quality?.crm === 'connected';
  const done = a.quality?.crmConfirmed || (autoPing && autoCrm);
  const auto = [autoPing ? `総ピンポン ${a.totalPings}件 GPS自動` : '', autoCrm ? `アポ ${a.appointmentCount}件 CRM自動` : ''].filter(Boolean).join(' ・ ');
  return card(`<div class="p-4">
    <div class="flex items-center justify-between mb-1">
      <div class="text-sm font-semibold text-neutral-700">結果を確定（GPS / CRM 突合）</div>
      ${done ? '<span class="text-xs text-emerald-600">確定済</span>' : '<span class="text-xs text-amber-600">未確定</span>'}
    </div>
    <div class="text-xs text-neutral-500 mb-3">${auto ? `<span class="text-emerald-600/90">自動取得：${auto}</span>。手動で上書きも可。` : 'GPS/カウンターの総ピンポン数と、CRMの確定アポ数を入れると、在宅率・会話率・アポ率が推定→確定になる。'}</div>
    <div class="flex flex-wrap items-end gap-3">
      <label class="text-xs text-neutral-500">総ピンポン数（GPS/カウンター）<input id="crmPings" type="number" value="${a.totalPings}" class="mt-1 block w-32 bg-transparent border border-neutral-200 rounded px-2 py-1 text-neutral-900 tabular-nums focus:border-emerald-400/60 focus:outline-none"></label>
      <label class="text-xs text-neutral-500">確定アポ数（CRM）<input id="crmApo" type="number" value="${a.appointmentCount}" class="mt-1 block w-24 bg-transparent border border-neutral-200 rounded px-2 py-1 text-neutral-900 tabular-nums focus:border-emerald-400/60 focus:outline-none"></label>
      <button onclick="confirmResults()" class="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">確定する</button>
    </div>
  </div>`);
}
function confirmResults() {
  const a = SESSION.analysis;
  const T = Math.max(1, parseInt(document.getElementById('crmPings').value) || a.totalPings);
  const apo = Math.max(0, parseInt(document.getElementById('crmApo').value) || 0);
  R.saveCrm(a, { totalPings: T, apo });
  R.loadAnalysis(a);   // applyCrmConfirm＋スコア再計算（冪等）
  render();
}
window.confirmResults = confirmResults;

/* 勝ちトーク分析（なぜアポが取れたか） */
function winTalkSection(a) {
  const w = a.winTalk; if (!w || !w.wins || !w.wins.length) return '';
  const chip = k => `<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 mr-1 mb-1 inline-block">${k}</span>`;
  const wins = w.wins.map(x => `
    <div class="border border-neutral-200 rounded-lg p-4">
      <div class="flex items-center gap-2 mb-2">
        <span class="text-[11px] px-2 py-0.5 rounded-full ${x.result === 'apo' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}">${x.result === 'apo' ? 'アポ獲得' : '見込み'}</span>
        <span class="text-xs text-neutral-500">この訪問で効いた型</span>
      </div>
      <div class="mb-2">${x.moves.map(chip).join('') || '<span class="text-xs text-neutral-500">—</span>'}</div>
      <div class="text-[13px] text-neutral-800 leading-relaxed">${x.why}</div>
      ${x.excerpt ? `<div class="text-[11px] text-neutral-500 mt-1.5">「${x.excerpt}…」</div>` : ''}
    </div>`).join('');
  const top = w.topMoves.slice(0, 6).map(m => `<div class="flex justify-between text-sm py-1"><span class="text-neutral-700">${m.move}</span><span class="text-neutral-500 tabular-nums">${m.count}回</span></div>`).join('');
  return section('勝ちトーク分析 — なぜアポが取れたか',
    `<div class="border border-emerald-200 rounded-lg p-4 mb-4 text-[13px] text-neutral-800" style="background:#f2f9f4">${w.summary}</div>
     <div class="grid lg:grid-cols-2 gap-4 items-start">
       <div class="space-y-3">${wins}</div>
       ${card(`<div class="p-5"><div class="text-sm font-semibold text-neutral-700 mb-2">効いた勝ち筋（頻度）</div>${top || '<div class="text-sm text-neutral-500">—</div>'}<div class="text-[11px] text-neutral-500 mt-3">この型を「モデルの必勝パターン」として全員に展開できます。</div></div>`)}
     </div>`,
    'アポ・見込みになった訪問だけを取り出し、決め手をAIが言語化（太陽光蓄電池ドメイン）。');
}

/* ---------- ダウンロードユーティリティ ---------- */
function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const el = document.createElement('a');
  el.href = url; el.download = filename; document.body.appendChild(el); el.click();
  document.body.removeChild(el); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- 上長への提出書 ---------- */
function submitKey(a) { return 'submit:' + (a.date || 'd') + '|' + (a.salesRepName || '田中 翔'); }
function loadSubmit(a) { try { return JSON.parse(localStorage.getItem(submitKey(a))) || {}; } catch { return {}; } }
function saveSubmit(a, obj) { try { localStorage.setItem(submitKey(a), JSON.stringify(obj)); } catch {} }
function submitSaveField() {
  const a = SESSION.analysis, o = loadSubmit(a);
  o.self = (document.getElementById('subSelf') || {}).value || '';
  o.ask = (document.getElementById('subAsk') || {}).value || '';
  o.topics = Array.from(document.querySelectorAll('input[data-topic]:checked')).map(el => el.getAttribute('data-topic'));
  saveSubmit(a, o);
}
function downloadSubmitText() {
  const a = SESSION.analysis, d = SESSION.diagnosis, gaps = R.modelGaps(a), s = loadSubmit(a);
  const fid = a.talkFidelity || {};
  let t = `日報・改善提出書（上長宛）\nFit Founder / Rumina 鬼教官\n\n提出日：${a.date || '2026-07-03'}\n営業：${a.salesRepName || '田中 翔'}\n鬼教官スコア：${a.coachScore}/100（判定 ${d.grade}）\n\n`;
  t += `■ トップ営業との主要乖離\n`;
  (d.weaknesses || []).slice(0, 3).forEach(w => { t += `・${w.metric}：${w.finding}\n  → ${w.fix}\n`; });
  if (!(d.weaknesses || []).length) t += `（大きな弱点なし）\n`;
  t += `\n■ 成功モデル乖離カルテ（総合再現率 ${fid.overall != null ? fid.overall + '%' : '—'}）\n`;
  gaps.forEach(r => { t += `・${r.name}：あなた${r.repRate}% / モデル${r.modelRate}%（${r.gap}pt）\n  → ${r.tip}\n`; });
  if (!gaps.length) t += `（すべての型が基準値以上）\n`;
  t += `\n■ 自己所見\n${s.self || '（未記入）'}\n\n■ 上長へ相談したいこと\n`;
  (s.topics || []).forEach(x => { t += `・${x}\n`; });
  if (s.ask) t += `${s.ask}\n`;
  if (!(s.topics || []).length && !s.ask) t += `（未記入）\n`;
  t += `\n■ 上長アドバイス欄\n\n\n\n（承認：　　　　　　　　印）\n\n— Rumina 鬼教官 / Fit Founder\n`;
  downloadText(`提出書_${a.salesRepName || '田中翔'}_${(a.date || '2026-07-03').replace(/-/g, '')}.txt`, t);
}

function viewSubmit() {
  const a = SESSION.analysis, b = R.TOP_BENCHMARK, d = SESSION.diagnosis;
  const gaps = R.modelGaps(a), fid = a.talkFidelity || {}, saved = loadSubmit(a);
  const kpi = [
    ['総ピンポン', a.totalPings + '件', b.targetPings + '件'],
    ['在宅反応率', a.homeResponseRate + '%', b.homeResponseRate + '%'],
    ['会話発生率', a.conversationRate + '%', b.conversationRate + '%'],
    ['アポ率', a.appointmentRate + '%', b.appointmentRate + '%'],
    ['切り返し平均', a.averageRebuttalCount + '回', b.averageRebuttalCount + '回'],
    ['冒頭質問率', a.openingQuestionRate + '%', b.openingQuestionRate + '%'],
  ].map(r => `<tr class="border-t border-neutral-200"><td class="py-1.5 text-neutral-600">${r[0]}</td><td class="py-1.5 text-right tabular-nums text-neutral-900">${r[1]}</td><td class="py-1.5 text-right tabular-nums text-neutral-500">${r[2]}</td></tr>`).join('');
  const topWeak = (d.weaknesses || []).slice(0, 3).map(w => `<li class="text-[13px] text-neutral-700 leading-relaxed py-0.5"><span class="text-rose-600 font-semibold">${w.metric}</span>：${w.finding}<div class="text-[12px] text-neutral-500">→ ${w.fix}</div></li>`).join('') || '<li class="text-sm text-neutral-500">大きな弱点はありません。</li>';
  const gapList = gaps.map(r => `<li class="text-[13px] text-neutral-700 leading-relaxed py-0.5"><span class="${r.gap <= -30 ? 'text-rose-600' : 'text-amber-600'} font-semibold">${r.name}</span>：あなた${r.repRate}% / モデル${r.modelRate}%（${r.gap}pt）<div class="text-[12px] text-emerald-700">→ ${r.tip}</div></li>`).join('') || '<li class="text-sm text-neutral-500">すべての型が基準値以上です。</li>';
  const topicOpts = gaps.map(r => { const v = r.name + ' の型づくり'; return `<label class="flex items-start gap-2 text-[13px] text-neutral-700 py-1"><input type="checkbox" data-topic="${v}" ${(saved.topics || []).includes(v) ? 'checked' : ''} onchange="submitSaveField()" class="mt-1 accent-emerald-600"> ${r.name} をどう埋めればいいか</label>`; }).join('') || '<div class="text-sm text-neutral-500">特に指摘なし</div>';

  return `
  <div class="flex items-center justify-between mb-4 no-print">
    <button onclick="nav('report')" class="text-sm text-neutral-500 hover:text-neutral-800">← レポートに戻る</button>
    <div class="flex flex-wrap gap-2">
      <button onclick="downloadSubmitText()" class="px-3 py-1.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100">提出書をテキストDL</button>
      <button onclick="window.print()" class="px-4 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold">印刷 / PDFで保存</button>
    </div>
  </div>

  <div id="submitSheet" class="border border-neutral-300 rounded-lg p-6 md:p-8 bg-white">
    <div class="flex items-start justify-between border-b-2 border-emerald-600 pb-3 mb-5 gap-3">
      <div>
        <div class="text-[11px] font-semibold tracking-wide text-emerald-700">FIT FOUNDER ・ RUMINA 鬼教官</div>
        <h1 class="text-xl font-bold text-neutral-900 mt-0.5">日報・改善提出書（上長宛）</h1>
      </div>
      <div class="text-right text-[12px] text-neutral-600 shrink-0">
        <div>提出日：${a.date || '2026-07-03'}</div>
        <div>営業：${a.salesRepName || '田中 翔'}</div>
        <div class="mt-1">鬼教官スコア <span class="text-lg font-bold text-emerald-600 tabular-nums">${a.coachScore}</span>/100 ・ 判定 <span class="font-bold">${d.grade}</span></div>
      </div>
    </div>

    <div class="text-sm font-semibold text-neutral-700 mb-1">① 本日の実績サマリー</div>
    <table class="w-full text-sm mb-5"><thead><tr class="text-xs text-neutral-500"><th class="text-left font-normal pb-1">項目</th><th class="text-right font-normal">本人</th><th class="text-right font-normal">トップ営業</th></tr></thead><tbody>${kpi}</tbody></table>

    <div class="text-sm font-semibold text-neutral-700 mb-1">② トップ営業との主要乖離</div>
    <ul class="mb-5 space-y-0.5 list-disc list-inside">${topWeak}</ul>

    <div class="text-sm font-semibold text-neutral-700 mb-1">③ 成功モデル乖離カルテ（総合再現率 ${fid.overall != null ? fid.overall + '%' : '—'}）</div>
    <ul class="mb-5 space-y-0.5 list-disc list-inside">${gapList}</ul>

    <div class="text-sm font-semibold text-neutral-700 mb-1">④ 自己所見（本人記入）</div>
    <textarea id="subSelf" rows="3" oninput="submitSaveField()" placeholder="今日うまくいった点・課題・明日どう変えるかを自分の言葉で。" class="w-full border border-neutral-300 rounded-md px-3 py-2 text-sm text-neutral-900 focus:border-emerald-400/60 focus:outline-none mb-5">${saved.self || ''}</textarea>

    <div class="text-sm font-semibold text-neutral-700 mb-1">⑤ 上長へ相談したいこと（アドバイスをもらいたい点）</div>
    <div class="border border-neutral-200 rounded-md p-3 mb-2">${topicOpts}</div>
    <textarea id="subAsk" rows="2" oninput="submitSaveField()" placeholder="上記以外に相談したいこと（例：14時台の空白の潰し方、断り『間に合ってます』の切り返し）" class="w-full border border-neutral-300 rounded-md px-3 py-2 text-sm text-neutral-900 focus:border-emerald-400/60 focus:outline-none mb-5">${saved.ask || ''}</textarea>

    <div class="text-sm font-semibold text-neutral-700 mb-1">⑥ 上長アドバイス・承認欄</div>
    <div class="border border-neutral-300 rounded-md h-28 mb-2"></div>
    <div class="text-right text-[12px] text-neutral-500">承認：＿＿＿＿＿＿＿＿　印</div>

    <div class="text-[11px] text-neutral-400 mt-4 pt-3 border-t border-neutral-200">※ 数値・判定は解析上の目安です。ダウンロード / 印刷（PDF保存）して上長へ提出してください。— Rumina 鬼教官 / Fit Founder</div>
  </div>`;
}

/* cyzen照合（量の確定）— 行動量はcyzen、トーク品質は鬼教官 */
function cyzenSection(a) {
  const c = a.cyzen; if (!c || !c.matched) return '';
  const conv = a.conversationPings ?? a.conversationCount ?? 0;
  const gap = c.visits - c.visitStamp;
  const cell = (label, val, unit, sub, cls) => `<div class="px-4 py-3">
    <div class="text-[11px] text-neutral-500">${label}</div>
    <div class="text-xl font-semibold tabular-nums ${cls || 'text-neutral-900'}">${val}<span class="text-xs text-neutral-400 ml-0.5">${unit || ''}</span></div>
    ${sub ? `<div class="text-[11px] text-neutral-500 mt-0.5">${sub}</div>` : ''}</div>`;
  const work = (c.workStart || c.workEnd)
    ? `${(c.workStart || '').slice(11, 16) || '—'}〜${(c.workEnd || '').slice(11, 16) || '—'}`
    : '—';
  return section('cyzen照合 — 行動量の確定',
    `${card(`<div class="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-neutral-200">
      ${cell('訪問数（cyzen確定）', c.visits, '件', '本日の訪問件数(不在含む)', 'text-emerald-600')}
      ${cell('アポ（cyzen確定）', c.apo, '件', c.seiyaku || c.haisen ? `成約${c.seiyaku} / 敗戦${c.haisen}` : '', 'text-emerald-600')}
      ${cell('録音で会話が録れた', conv, '件', '鬼教官（質の母数）')}
      ${cell('稼働', work, '', `GPS打刻 ${c.gpsStamp}`)}
    </div>`)}
    <div class="mt-3 grid lg:grid-cols-2 gap-3">
      ${card(`<div class="p-4">
        <div class="text-sm font-semibold text-neutral-700 mb-1">申告 vs 打刻の裏取り</div>
        <div class="text-[13px] text-neutral-800 leading-relaxed">自己申告の訪問 <b>${c.visits}件</b> に対し、cyzenで「訪問」を打刻したのは <b>${c.visitStamp}件</b>。
        ${gap > 0 ? `<span class="text-amber-600">差 ${gap}件は打刻されていません</span>（申告精度・打刻運用の是正余地）。` : '打刻と申告が一致しています。'}</div>
      </div>`)}
      ${card(`<div class="p-4">
        <div class="text-sm font-semibold text-neutral-700 mb-1">照合キー</div>
        <div class="text-[13px] text-neutral-700 leading-relaxed">営業コード <b>${c.code}</b>（${c.name || '—'}）${c.attr ? `<span class="text-[11px] text-neutral-500"> ・ ${c.attr}</span>` : ''}<br>
        照合日：<b>${c.date}</b> ${c.exact ? '<span class="text-emerald-600">（録音日と一致）</span>' : `<span class="text-amber-600">（録音日 ${c.requestedDate} のcyzen記録が無いため直近の稼働日で表示）</span>`}</div>
      </div>`)}
    </div>`,
    '訪問数・アポはcyzen（全営業の“量”）で確定。この下のカルテは録音から鬼教官が出す“質”。量×質で1人を見る。');
}

/* 成功モデル乖離カルテ（健康診断のカルテ形式） */
// 再現率→医療風の判定ランク
function karteJudge(f) {
  if (f >= 90) return { g: 'A', label: '正常', badge: 'bg-emerald-600 text-white', dot: 'bg-emerald-500', text: 'text-emerald-700' };
  if (f >= 70) return { g: 'B', label: '軽度', badge: 'bg-emerald-50 text-emerald-700 border border-emerald-200', dot: 'bg-emerald-400', text: 'text-emerald-700' };
  if (f >= 50) return { g: 'C', label: '要注意', badge: 'bg-amber-100 text-amber-700 border border-amber-200', dot: 'bg-amber-400', text: 'text-amber-700' };
  return { g: 'D', label: '要改善', badge: 'bg-rose-100 text-rose-700 border border-rose-200', dot: 'bg-rose-500', text: 'text-rose-700' };
}
function talkFidelitySection(a) {
  const t = a.talkFidelity; if (!t || !t.moves || !t.moves.length) return '';
  const oj = karteJudge(t.overall);
  const w = t.weakest;
  const model = window.__model || null;
  const isOwner = !!(window.__user && window.__user.role === 'owner');
  const baseline = model
    ? `基準値：<span class="text-emerald-700 font-medium">${model.by} さんの録音</span>（${(model.at || '').slice(0, 10)} ・ 会話${model.denom}訪問から算出）`
    : `基準値：<span class="text-neutral-600 font-medium">初期値</span>（成功モデル未登録 — 成功モデルの録音を登録すると実データ基準に）`;

  // 検査表の行（型 = 検査項目、あなた = 測定値、モデル = 基準値）
  const rows = t.moves.map(m => {
    const j = karteJudge(m.fidelity);
    const gapTxt = m.gap < 0 ? `${m.gap}pt` : `+${m.gap}pt`;
    return `<tr class="border-t border-[#E8EFEA] align-top">
      <td class="py-3 pr-2"><div class="flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full ${j.dot} shrink-0"></span><span class="text-sm font-medium text-neutral-800">${m.key}</span></div></td>
      <td class="py-3 px-2 text-right tabular-nums"><span class="text-base font-semibold ${j.text}">${m.repRate}<span class="text-[11px] text-neutral-400">%</span></span></td>
      <td class="py-3 px-2 text-right tabular-nums text-neutral-500">${m.modelRate}<span class="text-[11px] text-neutral-400">%</span></td>
      <td class="py-3 px-2 text-right tabular-nums ${m.gap < 0 ? 'text-rose-600' : 'text-emerald-600'}">${gapTxt}</td>
      <td class="py-3 px-2 text-center"><span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${j.badge}">${j.g}・${j.label}</span></td>
      <td class="py-3 pl-2 text-[12px] text-neutral-600 leading-relaxed min-w-[180px]">${m.fidelity >= 90 ? '基準を満たしています。この型を維持。' : m.tip}</td>
    </tr>`;
  }).join('');

  const abList = ['A 正常 90%+', 'B 軽度 70–89%', 'C 要注意 50–69%', 'D 要改善 〜49%']
    .map((s, i) => { const cs = ['text-emerald-600', 'text-emerald-500', 'text-amber-600', 'text-rose-600']; return `<span class="${cs[i]}">${s}</span>`; })
    .join('<span class="text-neutral-300 mx-1.5">/</span>');

  const inner = `
    <div class="rounded-2xl border border-[#E8EFEA] bg-white overflow-hidden shadow-[0_1px_3px_rgba(16,40,30,0.05)]">
      <!-- カルテ ヘッダー -->
      <div class="px-5 sm:px-6 py-4 border-b border-[#E8EFEA]" style="background:linear-gradient(180deg,#F4FBF7,#ffffff)">
        <div class="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div class="text-[11px] font-semibold tracking-wide text-emerald-700">RUMINA 鬼教官 ・ 成功モデル乖離ドック</div>
            <h3 class="text-lg font-bold text-neutral-900 mt-0.5">トーク型 健康診断カルテ</h3>
            <div class="text-[12px] text-neutral-500 mt-1">受診者：<span class="text-neutral-700 font-medium">${a.salesRepName || '田中 翔'}</span>　診断日：${a.date || '2026-07-03'}　検体：会話が成立した ${t.denom} 訪問</div>
            <div class="text-[11px] text-neutral-500 mt-1">${baseline}</div>
          </div>
          <div class="text-center shrink-0">
            <div class="text-[11px] text-neutral-500 mb-0.5">総合判定</div>
            <div class="flex items-center gap-2">
              <span class="inline-flex items-center justify-center w-11 h-11 rounded-xl text-xl font-bold ${oj.badge}">${oj.g}</span>
              <div class="text-left"><div class="text-2xl font-bold text-neutral-900 tabular-nums leading-none">${t.overall}<span class="text-sm text-neutral-400">%</span></div><div class="text-[11px] ${oj.text}">${oj.label}</div></div>
            </div>
          </div>
        </div>
      </div>

      <!-- 検査表 -->
      <div class="px-5 sm:px-6 pt-4 pb-2 overflow-x-auto">
        <table class="w-full text-sm border-collapse">
          <thead><tr class="text-[11px] text-neutral-400">
            <th class="text-left font-normal pb-1">検査項目（型）</th>
            <th class="text-right font-normal pb-1 px-2">あなた</th>
            <th class="text-right font-normal pb-1 px-2">成功モデル</th>
            <th class="text-right font-normal pb-1 px-2">乖離</th>
            <th class="text-center font-normal pb-1 px-2">判定</th>
            <th class="text-left font-normal pb-1 pl-2">所見・処方</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="text-[11px] text-neutral-500 mt-2 pb-1">判定基準：${abList}</div>
      </div>

      <!-- Rumina 総合所見 -->
      ${w ? `<div class="mx-5 sm:mx-6 mb-5 mt-2 rounded-xl border border-emerald-100 p-4 flex gap-3 items-start" style="background:#f2f9f4">
        <img src="/assets/rumina.png" alt="Rumina 鬼教官" class="w-11 h-11 rounded-full object-cover object-top border border-emerald-200 shrink-0" onerror="this.style.display='none'">
        <div>
          <div class="text-[12px] font-semibold text-emerald-800 mb-0.5">Ruminaの総合所見</div>
          <div class="text-[13px] text-neutral-800 leading-relaxed">最も乖離が大きいのは <b class="text-rose-600">${w.key}</b>（あなた ${w.repRate}% / 成功モデル ${w.modelRate}%）。ここが総合判定 ${oj.g} の主因です。まずは「${w.tip}」を明日の全訪問で意識。1項目でも B 以上に上げれば、アポ率は必ず動きます。</div>
        </div>
      </div>` : ''}

      ${isOwner ? `<div class="mx-5 sm:mx-6 mb-5 -mt-1 flex flex-wrap items-center gap-2 border-t border-[#E8EFEA] pt-4">
        <span class="text-[12px] text-neutral-600 mr-1">この録音をモデル基準にする：</span>
        <button onclick="registerModelFromReport()" class="px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-[13px] font-semibold transition">この録音を成功モデルに登録</button>
        ${model ? `<button onclick="resetModelBaseline()" class="px-3 py-1.5 rounded-md border border-neutral-300 text-[13px] text-neutral-600 hover:bg-neutral-100 transition">初期値に戻す</button>` : ''}
        <span id="modelActionMsg" class="text-[12px] text-neutral-500"></span>
      </div>` : ''}
    </div>`;

  return section('成功モデルとの乖離カルテ',
    inner,
    '成功モデルの勝ちの型を"基準値"に、あなたのトークを健康診断。どの型がどれだけ足りていないかをカルテで可視化。');
}

/* 成功モデル登録（owner）：いま開いている録音の型を"基準値"に採用 */
async function registerModelFromReport() {
  const msg = document.getElementById('modelActionMsg');
  const sid = window.__lastSessionId;
  if (!sid) { if (msg) { msg.textContent = 'この画面の録音IDが取得できません。録音を解析し直してから登録してください。'; msg.className = 'text-[12px] text-rose-600'; } return; }
  if (msg) { msg.textContent = '登録中…'; msg.className = 'text-[12px] text-neutral-500'; }
  try {
    const model = await API.registerModel(sid);
    window.__model = model;
    if (msg) { msg.textContent = `成功モデルを更新しました（会話${model.denom}訪問から基準を算出）。次回以降の解析はこの基準で診断されます。`; msg.className = 'text-[12px] text-emerald-600'; }
  } catch (e) {
    if (msg) { msg.textContent = '登録に失敗しました：' + e.message; msg.className = 'text-[12px] text-rose-600'; }
  }
}
window.registerModelFromReport = registerModelFromReport;

/* 成功モデルを初期値へ戻す（owner） */
async function resetModelBaseline() {
  const msg = document.getElementById('modelActionMsg');
  if (msg) { msg.textContent = '初期化中…'; msg.className = 'text-[12px] text-neutral-500'; }
  try {
    await API.resetModel();
    window.__model = null;
    if (msg) { msg.textContent = '基準値を初期値に戻しました。'; msg.className = 'text-[12px] text-emerald-600'; }
  } catch (e) {
    if (msg) { msg.textContent = '初期化に失敗しました：' + e.message; msg.className = 'text-[12px] text-rose-600'; }
  }
}
window.resetModelBaseline = resetModelBaseline;

/* ---------- ④ レポート ---------- */
/* ロープレチェック（説明力・差別化）— 研修と同じ評価軸を鬼教官に適用 */
function roleplayCheckSection(a, b) {
  const stOf = r => r >= 0.9 ? 'good' : r >= 0.7 ? 'warn' : 'bad';
  const badge = { good: ['○ 良好', 'text-emerald-600 border-emerald-300 bg-emerald-50'], warn: ['△ 要改善', 'text-amber-600 border-amber-300 bg-amber-50'], bad: ['× 危険', 'text-rose-600 border-rose-300 bg-rose-50'] };
  const fireR = a.openingQuestionRate / (b.openingQuestionRate || 1);
  const explainR = (a.talkFidelity && a.talkFidelity.overall != null) ? a.talkFidelity.overall / 70 : (a.averageConversationSeconds / (b.averageConversationSeconds || 1));
  const mendoR = a.appointmentRate / (b.appointmentRate || 1);
  const axes = [
    { key: '発火機会（欲しくさせる）', r: fireR,
      good: '掴みは合格。冒頭で相手の関心に火をつけられている。',
      bad: '冒頭で“自分ごと化”できず、発火機会を逃している。開口一番で相手の状況（電気代・お住まい）を刺せ。' },
    { key: '差別化の説明力', r: explainR,
      good: '型どおりに、うちの強みを伝えられている。',
      bad: 'アセット（GX実績・クローズドデータ・Rumina・GXlab）を“具体”で説明しきれていない。「実績あります」で終わらせるな。' },
    { key: 'めんどくさいスイッチ回避（決めきり）', r: mendoR,
      good: '判断を軽くして、決めに繋げられている。',
      bad: '情報過多・違い不明で“めんどくさいスイッチ”を押させ、検討で終わっている。違いを1点に絞り、即決理由と期限を置け。' },
  ].map(x => { const st = stOf(x.r), bd = badge[st];
    return `<div class="py-3 border-b border-neutral-200 last:border-0">
      <div class="flex items-center justify-between gap-2">
        <div class="text-sm font-medium text-neutral-900">${x.key}</div>
        <span class="text-[11px] px-2 py-0.5 rounded-full border ${bd[1]} whitespace-nowrap">${bd[0]}</span>
      </div>
      <div class="text-[13px] text-neutral-600 mt-1 leading-relaxed">${st === 'good' ? x.good : x.bad}</div>
    </div>`; }).join('');
  const apo = ['冒頭30秒で相手を「自分ごと化」させた', 'その場の“気づき”（声で診断・電気の健康診断）を出せた', '差別化を1つ、言い切った（“うちだけ”を具体で）', '情報を増やすより「違いを1点」に絞った', '次に会う“理由”を顧客の言葉で作れた', '売り込みでなく、温度を上げてから提案した'];
  const clo = ['「検討します」の理由を先回りで解消した', 'アセット（GX実績・クローズドデータ）で不安を“事実”で消した', '差別化を「比較」で見せた', '選択肢を整理し、判断を“簡単”にした', '沈黙を使い、顧客に選ばせた', '即決の理由・期限と後確導線をセットで作った'];
  const chk = items => items.map(t => `<label class="flex items-start gap-2 text-[13px] text-neutral-700 py-1"><input type="checkbox" class="mt-1 accent-emerald-600"> ${t}</label>`).join('');
  const body = `<div class="grid lg:grid-cols-2 gap-4">
    ${card(`<div class="p-5"><div class="text-xs text-neutral-500 mb-2">録音から鬼教官が自動評価（KPIベース）</div>${axes}</div>`)}
    ${card(`<div class="p-5"><div class="text-xs text-neutral-500 mb-3">ロープレ・相互チェック（研修でその場採点）</div>
      <div class="text-[12px] font-semibold text-neutral-700 mb-1">アポインター版</div><div class="mb-3">${chk(apo)}</div>
      <div class="text-[12px] font-semibold text-neutral-700 mb-1">クローザー版</div><div>${chk(clo)}</div>
    </div>`)}
  </div>`;
  return section('ロープレチェック（説明力・差別化）', body, '研修と同じ観点。発火機会／めんどくさいスイッチ／差別化の説明力で、明日から鬼教官が日々チェックする。');
}

function viewReport() {
  const a = SESSION.analysis, g = SESSION.gap, b = R.TOP_BENCHMARK;
  const idleHours = (a.hourly || []).filter(h => h.ping <= 2).map(h => h.hour);
  const cmp = [
    ['総ピンポン', a.totalPings + '件', b.targetPings + '件', g.pings + '件'],
    ['在宅反応率', a.homeResponseRate + '%', b.homeResponseRate + '%', g.homeResponseRate + '%'],
    ['会話発生率', a.conversationRate + '%', b.conversationRate + '%', g.conversationRate + '%'],
    ['平均会話時間', a.averageConversationSeconds + '秒', b.averageConversationSeconds + '秒', g.averageConversationSeconds + '秒'],
    ['切り返し平均', a.averageRebuttalCount + '回', b.averageRebuttalCount + '回', g.averageRebuttalCount + '回'],
    ['アポ率', a.appointmentRate + '%', b.appointmentRate + '%', g.appointmentRate + '%'],
    ['冒頭質問率', a.openingQuestionRate + '%', b.openingQuestionRate + '%', g.openingQuestionRate + '%'],
  ];
  const cmpRows = cmp.map(r => `<tr class="border-t border-neutral-200">
    <td class="py-2 text-neutral-600">${r[0]}</td>
    <td class="py-2 text-right tabular-nums text-neutral-900">${r[1]}</td>
    <td class="py-2 text-right tabular-nums text-neutral-500">${r[2]}</td>
    <td class="py-2 text-right tabular-nums ${r[3].startsWith('-') ? 'text-rose-600' : 'text-emerald-600'}">${r[3]}</td></tr>`).join('');
  const actions = R.NEXT_ACTIONS.map((x, i) => `
    <div class="flex items-start gap-3 py-2.5 border-b border-neutral-200 last:border-0">
      <span class="text-xs text-neutral-500 tabular-nums mt-0.5">${i + 1}</span>
      <div class="flex-1 text-sm text-neutral-800">${x.text}</div>
      <span class="text-xs text-emerald-600 whitespace-nowrap">${x.metric}</span>
    </div>`).join('');

  const gpsBlock = a.gps?.connected ? section('GPS照合（サボり裏取り＋総ピンポン数）',
    card(`<div class="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-neutral-200">
      ${statCell('総ピンポン', a.gps.totalStops ?? a.gps.visitClusters, '件', `訪問${a.gps.visitClusters}＋不在${a.gps.noAnswerStops ?? 0}`)}
      ${statCell('移動', a.gps.movingTimeMinutes, '分')}
      ${statCell('接客（滞在）', a.gps.stayTimeMinutes, '分')}
      ${statCell('実サボり', a.gps.verifiedIdleMinutes, '分', '', 'text-rose-600')}
    </div>`),
    `停止クラスタから総ピンポン数を自動算出。空白は移動を除いて実サボり${a.gps.verifiedIdleMinutes}分と確定。`) : '';

  return `
  <div class="flex items-end justify-between mb-6">
    <div><div class="text-xs text-neutral-500">解析レポート ・ ${a.date || '2026-07-03'}</div><h1 class="text-xl font-semibold text-neutral-900 mt-0.5">${a.salesRepName || '田中 翔'} の1日</h1></div>
    <div class="text-right"><div class="text-xs text-neutral-500">鬼教官スコア</div><div class="text-2xl font-semibold text-emerald-600 tabular-nums">${a.coachScore}<span class="text-sm text-neutral-500">/100</span></div></div>
  </div>

  ${qualityBanner(a)}
  ${crmPanel(a)}
  ${aiScoreSection(a)}

  <div class="mt-4"></div>
  ${card(`<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-neutral-200">
    ${statCell('総ピンポン', a.totalPings, '件', `達成 ${a.targetAchievementRate}%`)}
    ${statCell('在宅反応', a.homeResponseCount, '件', `${a.homeResponseRate}%`)}
    ${statCell('会話発生', a.conversationCount, '件', `平均${a.averageConversationSeconds}秒`)}
    ${statCell('アポ', a.appointmentCount, '件', `${a.appointmentRate}%`)}
    ${statCell('見込み', a.prospectCount, '件', `${a.prospectRate}%`)}
    ${statCell('サボり', a.suspiciousIdleTimeMinutes, '分', a.gps?.connected ? 'GPS確定' : a.suspiciousWindow, a.gps?.connected ? 'text-rose-600' : '')}
  </div>`)}

  ${cyzenSection(a)}
  ${gpsBlock}
  ${winTalkSection(a)}
  ${talkFidelitySection(a)}
  ${diagnosisSection()}

  ${section('時間帯別 活動密度', card(`<div class="p-5">${C.hourlyDensity(a.hourly || [], idleHours)}<div class="text-[11px] text-neutral-500 mt-1">赤 = 活動が薄い時間帯</div></div>`))}

  <div class="grid lg:grid-cols-2 gap-4 mt-8">
    ${card(`<div class="p-5"><div class="text-sm font-semibold text-neutral-700 mb-3">トップ営業との型比較</div>${C.radarChart(SESSION.radar)}<div class="text-[11px] text-neutral-500 text-center">緑=本人 / 灰=トップ</div></div>`)}
    ${card(`<div class="p-5"><div class="text-sm font-semibold text-neutral-700 mb-4">断り文句ランキング</div><div class="space-y-3">${C.objectionBars(a.objectionRanking || [])}</div></div>`)}
  </div>

  ${section('トップ営業比較', card(`<div class="p-5"><table class="w-full text-sm">
    <thead><tr class="text-xs text-neutral-500"><th class="text-left font-normal pb-1">項目</th><th class="text-right font-normal">本人</th><th class="text-right font-normal">トップ</th><th class="text-right font-normal">差分</th></tr></thead>
    <tbody>${cmpRows}</tbody></table></div>`))}

  ${coachPanel()}
  ${roleplayCheckSection(a, b)}
  ${section('明日の改善アクション', card(`<div class="px-5 py-2">${actions}</div>`))}

  <div class="mt-8 flex flex-wrap gap-3">
    <button onclick="nav('submit')" class="px-5 py-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">上長へ提出書を作成 →</button>
    <button onclick="nav('issues')" class="px-5 py-2.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100 transition">チームのイシュー・改善提案を見る</button>
    <button onclick="nav('upload')" class="px-5 py-2.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100 transition">別の録音を出稿</button>
  </div>`;
}

/* ---------- ⑤ 営業マン一覧 ---------- */
function viewReps() {
  const prTxt = { high: ['最優先', 'text-rose-600'], mid: ['要観察', 'text-amber-600'], low: ['良好', 'text-emerald-600'] };
  const rows = R.SALES_REPS.slice().sort((x, y) => y.score - x.score).map(r => {
    const scoreCol = r.score >= 85 ? 'text-emerald-600' : r.score >= 65 ? 'text-amber-600' : 'text-rose-600';
    return `<tr class="border-t border-neutral-200">
      <td class="py-3">
        <div class="text-neutral-900">${r.name} ${r.current ? '<span class="text-[10px] text-emerald-600 ml-1">本人</span>' : ''}</div>
        <div class="text-[11px] text-neutral-500">${r.team} ・ ${r.role}</div>
      </td>
      <td class="py-3 text-right tabular-nums text-neutral-700">${r.pings}<span class="text-neutral-500 text-xs">/${r.target}</span></td>
      <td class="py-3 text-right tabular-nums ${r.achieve >= 100 ? 'text-emerald-600' : 'text-neutral-700'}">${r.achieve}%</td>
      <td class="py-3 text-right tabular-nums text-neutral-700">${r.apo}</td>
      <td class="py-3 text-right tabular-nums ${scoreCol}">${r.score}</td>
      <td class="py-3 text-right tabular-nums ${r.idle >= 40 ? 'text-rose-600' : 'text-neutral-600'}">${r.idle}分</td>
      <td class="py-3 text-right text-xs ${prTxt[r.priority][1]}">${prTxt[r.priority][0]}</td>
    </tr>`;
  }).join('');
  if (!R.SALES_REPS.length) {
    return `${h1('営業マン一覧', '鬼教官スコア順 ・ 改善優先度でサボり・失速を可視化')}
      ${card(`<div class="p-8 text-center text-sm text-neutral-700">まだ営業マンが登録されていません。<div class="mt-3"><button onclick="nav('admin')" class="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">管理者マスタで登録する</button></div></div>`)}`;
  }
  return `
  ${h1('営業マン一覧', '鬼教官スコア順 ・ 改善優先度でサボり・失速を可視化')}
  ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[680px]">
    <thead><tr class="text-xs text-neutral-500"><th class="text-left font-normal px-5 py-3">営業マン</th><th class="text-right font-normal">ピンポン</th><th class="text-right font-normal">達成率</th><th class="text-right font-normal">アポ</th><th class="text-right font-normal">スコア</th><th class="text-right font-normal">サボり</th><th class="text-right font-normal px-5">優先度</th></tr></thead>
    <tbody class="[&_td:first-child]:pl-5 [&_td:last-child]:pr-5">${rows}</tbody>
  </table></div>`)}`;
}

/* ---------- ⑥ イシュー分析（トップ vs 下位） ---------- */
function viewIssues() {
  const c = ISSUES.compare(R.SALES_REPS);
  if (c.empty) {
    const msg = c.reason === 'no-reps'
      ? '営業名簿が空です。まず「管理者マスタ（名簿編集）」で営業マンを登録してください。'
      : 'トップ群（スコア80以上）と下位群（65未満）の両方が揃うと、比較・イシュー分析が出ます。名簿を追加してください。';
    return `${h1('イシュー分析', 'トップ営業 vs 下位営業を比較し、組織のどこで負けているかを炙り出す。')}
      ${card(`<div class="p-8 text-center text-sm text-neutral-700">${msg}<div class="mt-3"><button onclick="nav('admin')" class="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">管理者マスタを開く</button></div></div>`)}`;
  }
  const sev = { critical: 'text-rose-600', warn: 'text-amber-600', watch: 'text-neutral-600' };

  const groupCard = (title, p, apo, accent) => card(`<div class="p-5">
    <div class="text-xs text-neutral-500 mb-1">${title}（${p.members.length}名）</div>
    <div class="text-sm text-neutral-800">${p.members.map(m => m.name).join('・')}</div>
    <div class="flex gap-6 mt-3">
      <div><div class="text-[11px] text-neutral-500">平均スコア</div><div class="text-lg font-semibold tabular-nums ${accent}">${p.score}</div></div>
      <div><div class="text-[11px] text-neutral-500">アポ/日</div><div class="text-lg font-semibold tabular-nums text-neutral-800">${apo}</div></div>
    </div></div>`);

  const issues = c.issues.map((x, i) => `
    <div class="border border-neutral-200 rounded-lg p-5">
      <div class="flex items-baseline justify-between mb-1">
        <div class="text-sm text-neutral-900">${i + 1}. ${x.stage} <span class="${sev[x.severity]} text-xs ml-1">${x.severity === 'critical' ? '最重要' : x.severity === 'warn' ? '重要' : '要観察'}</span></div>
        <div class="text-xs text-rose-600 tabular-nums">チーム月 約${x.teamMonthly}件の損失</div>
      </div>
      <div class="text-[13px] text-neutral-600">${x.driver}</div>
      <div class="text-xs text-amber-600/90 mt-1.5">特に足を引っ張っている　${x.worstReps.join('・')}</div>
      <div class="text-xs text-neutral-500 mt-1.5">原因　${x.cause}</div>
      <div class="text-xs text-emerald-600/90 mt-0.5">処方　${x.fix}</div>
    </div>`).join('');

  const border = { harsh: 'border-rose-400/50', good: 'border-emerald-400/50', warn: 'border-amber-400/50', close: 'border-neutral-600' };
  const narrative = c.narrative.map(x => `
    <div class="border-l-2 ${border[x.tone]} pl-4">
      <div class="text-xs text-neutral-500 mb-1">${x.title}</div>
      <p class="text-[15px] leading-relaxed text-neutral-800">${x.text}</p>
    </div>`).join('');

  const gapRows = c.gaps.map(g => {
    const behind = g.gap < 0;
    return `<tr class="border-t border-neutral-200">
      <td class="py-2 text-neutral-600">${g.label}</td>
      <td class="py-2 text-right tabular-nums text-emerald-600">${g.top}${g.unit}</td>
      <td class="py-2 text-right tabular-nums text-neutral-700">${g.bottom}${g.unit}</td>
      <td class="py-2 text-right tabular-nums ${behind ? 'text-rose-600' : 'text-neutral-600'}">${behind ? '' : '+'}${g.gap}${g.unit}</td>
      <td class="py-2 pl-4 w-28"><div class="h-1.5 rounded-full bg-neutral-200 overflow-hidden"><div class="h-full ${g.ratio < 70 ? 'bg-rose-500/70' : 'bg-neutral-500'}" style="width:${Math.min(g.ratio, 100)}%"></div></div></td>
    </tr>`;
  }).join('');

  return `
  ${h1('イシュー分析', 'トップ営業 vs 下位営業を比較し、組織のどこで負けているかを炙り出す。')}

  ${card(`<div class="p-5 flex flex-wrap items-center justify-between gap-4">
    <div><div class="text-xs text-neutral-500">下位${c.bottomCount}名の機会損失（トップ群との差）</div>
    <div class="text-3xl font-semibold text-rose-600 tabular-nums">月 約${c.teamMonthlyTotal}<span class="text-base text-neutral-500 ml-1">件のアポ</span></div></div>
    <div class="text-xs text-neutral-500 max-w-xs text-right">1人あたり1日${c.perDayGap.toFixed(1)}件の差。個人の才能差ではなく、埋められる“型の差”。</div>
  </div>`)}

  <div class="grid sm:grid-cols-2 gap-4 mt-4">
    ${groupCard('トップ群', c.top, c.topApoPerDay, 'text-emerald-600')}
    ${groupCard('下位群', c.bottom, c.bottomApoPerDay, 'text-rose-600')}
  </div>

  ${section('イシュー（アポ損失インパクト順）', `<div class="space-y-3">${issues}</div>`, 'アポ損失をファネルに分解し、影響の大きい順に並べた。')}

  ${section('鬼教官の総括', card(`<div class="p-5 space-y-5">${narrative}</div>`))}

  ${section('KPI比較（トップ群 / 下位群）', card(`<div class="p-5"><table class="w-full text-sm">
    <thead><tr class="text-xs text-neutral-500"><th class="text-left font-normal pb-1">指標</th><th class="text-right font-normal">トップ群</th><th class="text-right font-normal">下位群</th><th class="text-right font-normal">差</th><th class="text-right font-normal pl-4">トップ比</th></tr></thead>
    <tbody>${gapRows}</tbody></table></div>`), '緑=トップ群 / 灰=下位群 ・ バーは下位群のトップ到達率')}`;
}

/* ---------- 管理者マスタ（営業名簿の編集） ---------- */
const REP_FIELDS = [
  { k: 'name', label: '名前', t: 'text', w: 'w-28' },
  { k: 'team', label: '部署', t: 'text', w: 'w-24' },
  { k: 'role', label: '役割', t: 'text', w: 'w-16' },
  { k: 'pings', label: 'ピンポン', t: 'num', w: 'w-16' },
  { k: 'apo', label: 'アポ', t: 'num', w: 'w-14' },
  { k: 'homeResponseRate', label: '在宅%', t: 'num', w: 'w-14' },
  { k: 'conversationRate', label: '会話%', t: 'num', w: 'w-14' },
  { k: 'averageConversationSeconds', label: '会話秒', t: 'num', w: 'w-14' },
  { k: 'averageRebuttalCount', label: '切返', t: 'num', w: 'w-14' },
  { k: 'openingQuestionRate', label: '冒頭%', t: 'num', w: 'w-14' },
  { k: 'appointmentRate', label: 'アポ率%', t: 'num', w: 'w-16' },
  { k: 'score', label: 'スコア', t: 'num', w: 'w-14' },
  { k: 'idle', label: 'サボ分', t: 'num', w: 'w-14' },
  { k: 'priority', label: '優先度', t: 'sel', w: 'w-20', opts: ['high', 'mid', 'low'] },
];
function viewAdmin() {
  const reps = R.SALES_REPS;
  const cell = (r, i, f) => {
    const id = `rep-${i}-${f.k}`;
    if (f.t === 'sel') return `<select id="${id}" onchange="adminSave()" class="${f.w} bg-white border border-neutral-300 rounded px-1.5 py-1 text-sm">${f.opts.map(o => `<option value="${o}" ${r[f.k] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
    return `<input id="${id}" type="${f.t === 'num' ? 'number' : 'text'}" step="any" value="${r[f.k] ?? ''}" oninput="adminSave()" class="${f.w} bg-white border border-neutral-300 rounded px-1.5 py-1 text-sm ${f.t === 'num' ? 'tabular-nums text-right' : ''}">`;
  };
  const rows = reps.map((r, i) => `<tr class="border-t border-neutral-200">
    ${REP_FIELDS.map(f => `<td class="px-1.5 py-1">${cell(r, i, f)}</td>`).join('')}
    <td class="px-1.5 py-1 text-right whitespace-nowrap"><button onclick="issueRep(${i})" class="text-xs text-emerald-600 hover:underline mr-2">ログイン発行</button><button onclick="adminDelete(${i})" class="text-xs text-rose-600 hover:underline">削除</button></td>
  </tr>`).join('');
  return `
  ${h1('管理者マスタ（営業名簿）', '営業マンの追加・編集・削除。ここが「営業マン一覧」と「イシュー分析」の元データ。変更は自動保存。')}
  <div class="flex flex-wrap gap-2 mb-3">
    <button onclick="adminAdd()" class="px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">＋ 営業マンを追加</button>
    <button onclick="adminReset()" class="px-3 py-1.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100 transition">名簿を空にする</button>
    <button onclick="adminSample()" class="px-3 py-1.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100 transition">サンプルを入れる</button>
    <span id="adminSaved" class="text-xs text-emerald-600 self-center"></span>
  </div>
  <div id="issueResult" class="mb-3"></div>
  ${card(`<div class="overflow-x-auto"><table class="text-sm min-w-[1040px]">
    <thead><tr class="text-xs text-neutral-500 bg-neutral-50">${REP_FIELDS.map(f => `<th class="px-1.5 py-2 text-left font-normal whitespace-nowrap">${f.label}</th>`).join('')}<th class="px-1.5"></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`)}
  <p class="text-xs text-neutral-500 mt-3">※ ピンポン等の実績値は、通常は録音の解析結果から入ります。ここでの手入力はデモ/調整用です。</p>`;
}
function adminRead() {
  return R.SALES_REPS.map((r, i) => {
    const o = { ...r };
    REP_FIELDS.forEach(f => { const el = document.getElementById(`rep-${i}-${f.k}`); if (!el) return; o[f.k] = f.t === 'num' ? (parseFloat(el.value) || 0) : el.value; });
    o.target = 100; o.achieve = Math.round((o.pings || 0) / 100 * 100);
    return o;
  });
}
function adminSave() {
  R.saveReps(adminRead());
  const s = document.getElementById('adminSaved'); if (s) { s.textContent = '保存しました'; setTimeout(() => { if (s) s.textContent = ''; }, 1200); }
}
function adminAdd() {
  const list = adminRead();
  list.push({ id: 'r' + list.length + '_' + Math.floor(performance.now()), name: '新規 営業', team: '第2営業部', role: '新人', pings: 0, target: 100, achieve: 0, apo: 0, score: 50, idle: 0, priority: 'mid', current: false, homeResponseRate: 0, conversationRate: 0, averageConversationSeconds: 0, averageRebuttalCount: 0, openingQuestionRate: 0, appointmentRate: 0 });
  R.saveReps(list); render();
}
function adminDelete(i) { const list = adminRead(); list.splice(i, 1); R.saveReps(list); render(); }
function adminReset() { R.resetReps(); render(); }
function adminSample() { R.saveReps(R.SAMPLE_REPS.map(r => ({ ...r }))); render(); }
window.adminSave = adminSave; window.adminAdd = adminAdd; window.adminDelete = adminDelete; window.adminReset = adminReset; window.adminSample = adminSample;

/* ---------- ルーター ---------- */
/* ---------- 診断ログ（録音の記録・owner専用） ---------- */
function viewLog() {
  return `
  ${h1('診断ログ（録音の記録）', '出稿・解析した録音を1件ずつ保存。文字起こし全文・訪問ごとの判定・KPI／カルテまで残ります。')}
  ${card(`<div class="p-4 text-[12px] text-neutral-600 leading-relaxed">
    <span class="font-semibold text-neutral-700">保存されるもの</span>：① 文字起こし全文（実際に話した会話）／② 訪問ごとの結果（アポ・見込み・断り文句・切り返し）／③ KPIと成功モデル乖離カルテ。
    <span class="font-semibold text-neutral-700 ml-1">保存先</span>：サーバーの永続領域（本番は Railway Volume の <code>/data</code>）。再デプロイでも消えません。
    <span class="font-semibold text-neutral-700 ml-1">音声ファイル</span>：文字起こし後も同領域に保持（不要なら運用で削除可）。
  </div>`)}
  <div id="recSub" class="mt-4"></div>
  <div id="consentWrap" class="mt-4"></div>
  <div id="logWrap" class="mt-4 text-sm text-neutral-500">読み込み中…</div>
  <div id="logDetail" class="mt-4"></div>`;
}
async function loadConsents() {
  const box = document.getElementById('consentWrap'); if (!box) return;
  let data; try { data = await API.getConsents(); } catch { box.innerHTML = ''; return; }
  const list = data.consents || [];
  const done = list.filter(c => c.current).length;
  const rows = list.map(c => `<tr class="border-t border-neutral-200">
    <td class="px-3 py-1.5 text-neutral-800">${c.name}</td>
    <td class="px-3 py-1.5 text-neutral-500">${c.role === 'owner' ? '管理者' : '営業'}</td>
    <td class="px-3 py-1.5">${c.current
      ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">同意済</span>'
      : (c.consent ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200">要再同意（版が古い）</span>' : '<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">未同意</span>')}</td>
    <td class="px-3 py-1.5 text-[11px] text-neutral-400">${c.consent ? (c.consent.at || '').replace('T', ' ').slice(0, 16) + ' ・ 版' + c.consent.version : '—'}</td>
  </tr>`).join('');
  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between mb-2"><div class="text-sm font-semibold text-neutral-700">録音・解析への同意状況（監査）</div><div class="text-[12px] text-neutral-500">${done}/${list.length} 名 同意済 ・ 現行版 ${data.version}</div></div>
    <div class="overflow-x-auto"><table class="w-full text-sm min-w-[520px]"><thead><tr class="text-xs text-neutral-500 bg-neutral-50">
      <th class="px-3 py-1.5 text-left font-normal">氏名</th><th class="px-3 py-1.5 text-left font-normal">役割</th><th class="px-3 py-1.5 text-left font-normal">同意</th><th class="px-3 py-1.5 text-left font-normal">取得日時・版</th>
    </tr></thead><tbody>${rows}</tbody></table></div>
  </div>`);
}
/* 録音の提出状況：誰が回って、誰が録音を出したか。出ていないと日次コーチが動かない。 */
async function loadRecSubmissions(date) {
  const el = document.getElementById('recSub'); if (!el) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  el.innerHTML = `<div class="p-4 text-sm text-neutral-500 border border-neutral-200 rounded-xl bg-white">提出状況を読み込み中…</div>`;
  let d;
  try { d = await API.recSubmissions(date); }
  catch (e) { el.innerHTML = `<div class="p-4 text-sm text-rose-600 border border-neutral-200 rounded-xl bg-white">${esc(e.message)}</div>`; return; }
  if (!d.cyzenReady && !d.rows.length) {
    el.innerHTML = `<div class="p-4 text-sm text-neutral-500 border border-neutral-200 rounded-xl bg-white">提出状況を出すには、cyzenの稼働データか録音の記録が要ります。</div>`;
    return;
  }
  const rows = d.rows.map(r => `<tr class="border-t border-neutral-200">
    <td class="px-3 py-2 text-neutral-800">${esc(r.name)}</td>
    <td class="px-3 py-2 text-neutral-500 tabular-nums">${r.visits == null ? '—' : r.visits + '件'}</td>
    <td class="px-3 py-2">${r.submitted
      ? `<span class="text-emerald-600 font-semibold">提出済み</span><span class="text-neutral-400 text-[11px] ml-1">${r.recordings}本・${r.pings}訪問</span>`
      : '<span class="text-rose-600 font-semibold">未提出</span>'}</td></tr>`).join('');
  el.innerHTML = `<div class="rounded-xl border border-neutral-200 bg-white overflow-hidden">
    <div class="p-4 flex items-center justify-between gap-3 flex-wrap">
      <div><div class="font-semibold text-neutral-800">録音の提出状況</div>
        <div class="text-[12px] text-neutral-500 mt-0.5">${esc(d.date)}　回った ${d.total}人中、提出 <b class="text-emerald-600">${d.submitted}</b>人／<b class="text-rose-600">未提出 ${d.missing}</b>人</div></div>
      <div class="flex gap-2">
        <input id="recDate" type="date" value="${esc(d.date)}" class="border border-neutral-200 rounded-lg px-2 py-1.5 text-[12.5px]" onchange="loadRecSubmissions(this.value)">
        ${d.missing ? `<button onclick="previewRecRemind()" class="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold">未提出者にリマインド</button>` : ''}
      </div>
    </div>
    ${d.rows.length ? `<table class="w-full text-[13px]"><thead class="bg-neutral-50 text-neutral-500 text-[11.5px]">
      <tr><th class="px-3 py-2 text-left font-medium">氏名</th><th class="px-3 py-2 text-left font-medium">訪問</th><th class="px-3 py-2 text-left font-medium">録音</th></tr></thead>
      <tbody>${rows}</tbody></table>` : '<div class="px-4 pb-4 text-[13px] text-neutral-500">この日に回った記録がありません。</div>'}
    <div id="recRemind" class="px-4 pb-4"></div></div>`;
}

/* リマインドは必ず下書きを見せてから。押した時点では送らない。 */
async function previewRecRemind() {
  const box = document.getElementById('recRemind'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const date = (document.getElementById('recDate') || {}).value || '';
  box.innerHTML = '<div class="text-[13px] text-neutral-500 pt-2">下書きを作っています…</div>';
  let d;
  try { d = await API.recRemind(date, false); }
  catch (e) { box.innerHTML = `<div class="text-[13px] text-rose-600 pt-2">${esc(e.message)}</div>`; return; }
  const list = (d.wouldSend || []).map(x => `<div class="mt-2 p-2.5 rounded-lg bg-neutral-50 border border-neutral-200">
    <div class="text-[12px] font-semibold text-neutral-700">${esc(x.name)}</div>
    <div class="text-[12.5px] text-neutral-700 whitespace-pre-wrap mt-0.5">${esc(x.message)}</div></div>`).join('');
  const un = (d.unreachable || []).map(x => esc(x.name)).join('、');
  box.innerHTML = `<div class="pt-2 border-t border-neutral-200 mt-2">
    <div class="text-[12.5px] font-semibold text-neutral-700">送信の下書き（${(d.wouldSend || []).length}件）</div>
    ${list || '<div class="text-[13px] text-neutral-500 mt-1">送る相手がいません。</div>'}
    ${un ? `<div class="text-[11.5px] text-amber-700 mt-2">LINE未連携のため送れない人：${un}</div>` : ''}
    ${(d.skipped || []).length ? `<div class="text-[11.5px] text-neutral-500 mt-1">本日送信済みのため除外：${d.skipped.map(x => esc(x.name)).join('、')}</div>` : ''}
    <div class="text-[11.5px] text-neutral-500 mt-2">${esc(d.note || '')}</div>
    ${(d.wouldSend || []).length ? `<button onclick="sendRecRemind()" class="mt-2 px-4 py-1.5 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold">この内容で送信する</button>` : ''}
  </div>`;
}

async function sendRecRemind() {
  if (!confirm('未提出者のLINEに送信します。よろしいですか？')) return;
  const date = (document.getElementById('recDate') || {}).value || '';
  const box = document.getElementById('recRemind');
  try {
    const d = await API.recRemind(date, true);
    if (box) box.innerHTML = `<div class="pt-2 text-[13px] text-neutral-700">${String(d.note || '').replace(/</g, '&lt;')}</div>`;
  } catch (e) { if (box) box.innerHTML = `<div class="pt-2 text-[13px] text-rose-600">${String(e.message).replace(/</g, '&lt;')}</div>`; }
}

async function loadLog() {
  loadRecSubmissions();
  const wrap = document.getElementById('logWrap'); if (!wrap) return;
  let reports = [];
  try { reports = await API.getLog(); } catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!reports.length) { wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center border border-neutral-200 rounded-xl bg-white">まだ録音の記録がありません。「② 稼働終了・録音を出稿」から解析すると、ここに残ります。</div>`; return; }
  const badge = o => o == null ? '—' : `<span class="tabular-nums ${o >= 70 ? 'text-emerald-600' : o >= 45 ? 'text-amber-600' : 'text-rose-600'}">${o}%</span>`;
  const rows = reports.map(r => `<tr class="border-t border-neutral-200 hover:bg-emerald-50/40 cursor-pointer" onclick="openLogItem('${r.id}')">
    <td class="px-3 py-2 text-neutral-800">${r.name || '—'}</td>
    <td class="px-3 py-2 text-neutral-500">${r.date || '—'}</td>
    <td class="px-3 py-2 text-neutral-500">${r.source === 'plaud' ? 'NotePin' : r.source === 'whisper' ? '音声解析' : (r.source || '—')}</td>
    <td class="px-3 py-2 text-right tabular-nums text-neutral-700">${r.pings ?? '—'}</td>
    <td class="px-3 py-2 text-right tabular-nums text-neutral-700">${r.score ?? '—'}</td>
    <td class="px-3 py-2 text-right">${badge(r.overall)}</td>
    <td class="px-3 py-2 text-[11px]">${r.audio === 'purged' ? '<span class="text-neutral-400">削除済</span>' : r.audio === 'kept' ? '<span class="text-neutral-600">保持</span>' : '<span class="text-neutral-300">音声なし</span>'}</td>
    <td class="px-3 py-2 text-[11px] text-neutral-400 whitespace-nowrap">${(r.at || '').replace('T', ' ').slice(0, 16)}</td>
    <td class="px-3 py-2 text-right text-[12px] text-emerald-600 whitespace-nowrap">文字起こし →</td>
    <td class="px-3 py-2 text-right whitespace-nowrap"><button onclick="event.stopPropagation();deleteLogItem('${r.id}','${(r.name || '').replace(/'/g, '')}','${(r.at || '').slice(0, 10)}')" class="text-[11px] text-neutral-400 hover:text-rose-600 underline">削除</button></td>
  </tr>`).join('');
  wrap.innerHTML = `${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[760px]">
    <thead><tr class="text-xs text-neutral-500 bg-neutral-50">
      <th class="px-3 py-2 text-left font-normal">受診者</th><th class="px-3 py-2 text-left font-normal">稼働日</th><th class="px-3 py-2 text-left font-normal">出所</th>
      <th class="px-3 py-2 text-right font-normal">ピンポン</th><th class="px-3 py-2 text-right font-normal">スコア</th><th class="px-3 py-2 text-right font-normal">再現率</th>
      <th class="px-3 py-2 text-left font-normal">音声</th><th class="px-3 py-2 text-left font-normal">記録時刻</th><th class="px-3"></th><th class="px-3"></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`)}
    <div class="text-[11px] text-neutral-400 mt-2">${reports.length}件（新しい順）。行をクリックすると文字起こし全文が開きます。</div>`;
}
/* 診断ログの削除（owner専用）。取り消せないので必ず確認を挟む。 */
async function deleteLogItem(id, name, date) {
  const label = `${name || '（氏名なし）'}${date ? ' ・ ' + date : ''}`;
  if (!confirm(`この診断ログを削除します。\n\n　${label}\n\n文字起こし全文・KPI・カルテも消え、元に戻せません。よろしいですか？`)) return;
  try {
    await API.deleteLogItem(id);
    const d = document.getElementById('logDetail'); if (d) d.innerHTML = '';
    await loadLog();
  } catch (e) { alert('削除に失敗しました：' + e.message); }
}
window.deleteLogItem = deleteLogItem;

async function openLogItem(id) {
  const box = document.getElementById('logDetail'); if (!box) return;
  box.innerHTML = `<div class="text-sm text-neutral-500 p-4">読み込み中…</div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let rec; try { rec = await API.getLogItem(id); } catch (e) { box.innerHTML = `<div class="text-sm text-rose-600 p-4">${e.message}</div>`; return; }
  const segs = rec.transcript || [];
  const clock = s => { const t = Math.max(0, Math.round(s)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const spkClass = sp => sp === 'sales' ? 'text-emerald-700' : sp === 'customer' ? 'text-neutral-800' : 'text-neutral-500';
  const spkLabel = sp => sp === 'sales' ? '営業' : sp === 'customer' ? 'お客様' : '—';
  const lines = segs.map(s => `<div class="flex gap-2 py-1 border-b border-neutral-100 last:border-0">
    <span class="text-[11px] text-neutral-400 tabular-nums shrink-0 w-10">${clock(s.startSec)}</span>
    <span class="text-[11px] shrink-0 w-12 ${spkClass(s.speaker)}">${spkLabel(s.speaker)}</span>
    <span class="text-[13px] text-neutral-800 leading-relaxed">${(s.text || '').replace(/</g, '&lt;')}</span>
  </div>`).join('') || '<div class="text-sm text-neutral-500">文字起こしがありません。</div>';
  const pv = (rec.pings || []).map(p => `<span class="text-[11px] px-2 py-0.5 rounded-full border mr-1 mb-1 inline-block ${p.result === 'apo' ? 'bg-emerald-600 text-white border-emerald-600' : p.result === 'prospect' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : p.result === 'talk' ? 'bg-neutral-100 text-neutral-600 border-neutral-200' : 'bg-neutral-50 text-neutral-400 border-neutral-200'}">${clock(p.startSec)} ${p.result === 'apo' ? 'アポ' : p.result === 'prospect' ? '見込み' : p.result === 'talk' ? '会話' : '不在/断り'}${p.objectionType ? '・' + p.objectionType : ''}</span>`).join('') || '<span class="text-sm text-neutral-500">—</span>';
  box.innerHTML = card(`<div class="p-5">
    <div class="flex items-center justify-between mb-1 gap-3 flex-wrap">
      <div class="text-sm font-semibold text-neutral-800">${rec.salesRepName || '—'} ・ ${rec.date || ''} の文字起こし</div>
      <button onclick="document.getElementById('logDetail').innerHTML=''" class="text-xs text-neutral-500 hover:text-neutral-800">閉じる ✕</button>
    </div>
    <div class="text-[11px] text-neutral-400 mb-3">出所 ${rec.source === 'plaud' ? 'NotePin' : '音声解析'} ・ 記録 ${(rec.at || '').replace('T', ' ').slice(0, 16)} ・ ${segs.length}発話</div>
    <div class="text-[12px] font-semibold text-neutral-600 mb-1">訪問ごとの判定</div>
    <div class="mb-4">${pv}</div>
    <div class="text-[12px] font-semibold text-neutral-600 mb-1">会話ログ（文字起こし全文）</div>
    <div class="max-h-[420px] overflow-y-auto border border-neutral-200 rounded-lg p-3 bg-white">${lines}</div>
  </div>`);
}
window.openLogItem = openLogItem;

/* ---------- 全営業KPI（cyzen）＋教育セグメント・owner専用 ---------- */
const SEG = {
  S: { label: '良好', cls: 'bg-emerald-600 text-white', desc: '量・質とも基準クリア' },
  A: { label: 'A 活動量不足', cls: 'bg-amber-100 text-amber-700 border border-amber-200', desc: '訪問数が足りない → 行動量の管理' },
  B: { label: 'B 商談化不足', cls: 'bg-rose-100 text-rose-700 border border-rose-200', desc: '訪問はあるがアポ率が低い → 鬼教官でトーク矯正' },
  C: { label: 'C クロージング', cls: 'bg-rose-100 text-rose-700 border border-rose-200', desc: '成約率が低い → クロージング教育' },
  D: { label: 'D 稼働低下', cls: 'bg-neutral-200 text-neutral-700', desc: 'そもそも稼働日数が少ない → 稼働管理' },
  E: { label: 'E 記録なし', cls: 'bg-neutral-100 text-neutral-400 border border-neutral-200', desc: '報告書が無く評価不能 → まず入力の徹底' },
};
/* ---------- 行動量ランキング（cyzen） ---------- */
let RANK_SORT = 'visits';   // visits=総訪問数 / vpd=訪問per日 / apo=アポ数
const RANK_DEF = {
  visits: { label: '総訪問数', unit: '件', get: r => r.visits, sub: r => `${r.vpd}件/日 ・ ${r.days}日稼働` },
  vpd: { label: '訪問/日', unit: '件/日', get: r => r.vpd, sub: r => `総${r.visits}件 ・ ${r.days}日稼働` },
  apo: { label: 'アポ数', unit: '件', get: r => r.apo, sub: r => `訪問${r.visits}件 ・ アポ率${r.apoRate}%` },
  apoRate: { label: 'アポ率', unit: '%', min: 5, get: r => r.apoRate, sub: r => `アポ${r.apo}件 ÷ 訪問${r.visits}件`, only: r => r.visits >= 20 },
  seiyaku: { label: '成約数', unit: '件', get: r => r.seiyaku ?? 0, sub: r => `敗戦${r.haisen ?? 0}件 ・ 成約率${r.closeRate ?? '—'}%`, only: r => (r.seiyaku ?? 0) + (r.haisen ?? 0) > 0 },
  closeRate: { label: '成約率', unit: '%', get: r => r.closeRate ?? 0, sub: r => `成約${r.seiyaku ?? 0} / 敗戦${r.haisen ?? 0}`, only: r => (r.seiyaku ?? 0) + (r.haisen ?? 0) >= 3 },
  shodan: { label: '商談数', unit: '件', get: r => r.shodan ?? 0, sub: r => `提案中＋新規商談`, only: r => (r.shodan ?? 0) > 0 },
  haisen: { label: '敗戦数', unit: '件', get: r => r.haisen ?? 0, sub: r => `成約${r.seiyaku ?? 0} / 敗戦${r.haisen ?? 0}`, only: r => (r.seiyaku ?? 0) + (r.haisen ?? 0) > 0 },
  days: { label: '稼働日数', unit: '日', get: r => r.days, sub: r => `総訪問${r.visits}件` },
  // 歩行（GPS打刻から算出）。報告書と違い自動記録なので取りこぼしが少ない。
  walkKm: { walk: true, label: '歩行距離', unit: 'km', get: r => r.walkKm, sub: r => `1日${r.walkPerDay}km ・ ${r.days}日 ・ 歩行比${r.walkRatio}%` },
  walkPerDay: { walk: true, label: '歩行/日', unit: 'km/日', get: r => r.walkPerDay, sub: r => `総${r.walkKm}km ・ 車移動${r.rideKm}km` },
  visitsPerKm: { walk: true, label: '歩行効率', unit: '件/km', get: r => r.visitsPerKm || 0, sub: r => `訪問${r.visits ?? '—'}件 ÷ 歩行${r.walkKm}km` },
};
function setRankSort(k) { RANK_SORT = k; loadRanking(); }
window.setRankSort = setRankSort;

/* セクション見出しのビジュアル帯。暗い画像の上に白文字を重ねるので、
   左側に必ず暗がりを作って可読性を担保する（画像側も左を空けて生成してある）。 */
/* データ待ちの空状態。文字だけだと「壊れている」と見えるので、待っている絵を出す。 */
function emptyArt(title, lead, btnLabel, btnAction) {
  return `<section class="relative overflow-hidden rounded-lg border border-[#DDD8CC]">
    <img src="/assets/rumina-empty.jpg" alt="" aria-hidden="true" class="w-full h-[200px] sm:h-[260px] object-cover block">
    <div class="absolute inset-0" style="background:linear-gradient(90deg,rgba(6,16,26,.35) 0%,rgba(6,16,26,.72) 46%,rgba(6,16,26,.92) 100%)"></div>
    <div class="absolute inset-0 flex flex-col justify-center items-end text-right px-5 sm:px-8">
      <div class="text-white font-bold text-[16px] sm:text-[19px] leading-tight">${title}</div>
      <div class="text-emerald-100/85 text-[12px] leading-snug mt-2 max-w-[60%]">${lead}</div>
      ${btnLabel ? `<button onclick="${btnAction}" class="mt-4 px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-[13px] font-semibold">${btnLabel}</button>` : ''}
    </div>
  </section>`;
}

function artBand(src, title, lead) {
  return `<section class="relative overflow-hidden rounded-lg border border-[#DDD8CC] mb-4" aria-label="${title}">
    <img src="${src}" alt="" aria-hidden="true" class="w-full h-[128px] sm:h-[164px] object-cover object-center block">
    <div class="absolute inset-0" style="background:linear-gradient(90deg,rgba(6,16,26,.92) 0%,rgba(6,16,26,.78) 42%,rgba(6,16,26,.08) 78%,rgba(6,16,26,0) 100%)"></div>
    <div class="absolute inset-0 flex flex-col justify-center px-4 sm:px-6 max-w-[72%]">
      <div class="text-white font-bold text-[17px] sm:text-[21px] leading-tight drop-shadow">${title}</div>
      ${lead ? `<div class="text-emerald-100/85 text-[11px] sm:text-[12.5px] leading-snug mt-1.5">${lead}</div>` : ''}
    </div>
  </section>`;
}

function viewRanking() {
  return `
  ${artBand('/assets/rank-band.jpg', '行動量ランキング',
    'cyzenの行動データから、営業マン一人ひとりの「動いた量」を順位で可視化する。量が足りているかは、質を語る前の前提。')}
  <div id="trendWrap" class="mb-4"></div>
  <div id="rankWrap" class="text-sm text-neutral-500">読み込み中…</div>`;
}
/* 伸びているスタッフ（今週 vs 先週）＋その人の到達オペレベル */
async function loadTrends() {
  const box = document.getElementById('trendWrap'); if (!box) return;
  let t; try { t = await API.cyzenTrends(7); } catch { box.innerHTML = ''; return; }
  if (!t.ready || !t.rows.length) { box.innerHTML = ''; return; }
  // 伸びている人（直近の訪問/日が前週より増）を上位、かつ直近も動けている人
  const up = t.rows.filter(r => r.deltaVpd > 0 && r.recVpd >= 8).slice(0, 5);
  if (!up.length) { box.innerHTML = ''; return; }
  const arrow = g => g == null ? '<span class="text-emerald-600">NEW</span>' : `<span class="text-emerald-600">+${g}%</span>`;
  const cards = up.map((r, i) => `
    <div class="px-4 py-3 border border-[#DDD8CC] rounded bg-white">
      <div class="flex items-center gap-2">
        <div class="text-[13px] font-bold text-neutral-900 truncate" title="${r.name}">${r.name || '—'}</div>
      </div>
      <div class="mt-1.5 text-[13px] text-neutral-800">今週 <b class="text-emerald-700 tabular-nums">${r.recVpd}</b> 件/日
        <span class="text-[11px] text-neutral-500">（先週 ${r.priVpd} → ${arrow(r.growth)}）</span></div>
      <div class="text-[11px] text-neutral-600 mt-0.5">アポ率 ${r.recApoRate}% ・ 直近${r.recDays}日で訪問${r.recVisits}件${r.recApo ? ` ・ アポ${r.recApo}件` : ''}</div>
    </div>`).join('');
  box.innerHTML = mxBox('伸びているスタッフ', `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">${cards}</div>`);
}

async function loadRanking() {
  /* 見ている指標で帯の絵を変える（訪問＝ピットウォール／歩行＝GPSトレイル）。
     タブ切替は必ずここを通るので、描画順に依存せず確実に切り替わる。 */
  const bandImg = document.querySelector('[aria-label="行動量ランキング"] img');
  if (bandImg) {
    const want = (RANK_DEF[RANK_SORT] || {}).walk ? '/assets/walk-band.jpg' : '/assets/rank-band.jpg';
    if (!bandImg.src.endsWith(want)) bandImg.src = want;
  }
  const wrap = document.getElementById('rankWrap'); if (!wrap) return;
  let data;
  try { data = await API.cyzenRoster(); }
  catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!data.ready) { wrap.innerHTML = card(`<div class="p-8 text-center text-sm text-neutral-500">データがありません。</div>`); return; }
  const def = RANK_DEF[RANK_SORT];
  // 歩行はデータ源（GPS）も指標も違うので専用描画へ回す
  if (def.walk) return renderWalkRanking(wrap, def);
  const bench = (data.bench || {}).visitsPerDay || 31;
  // 記録が無い人（判定E）は順位に含めない＝「動いていない」ではなく「測れていない」ため
  // 指標ごとの母集団条件(only)も適用（例：アポ率は訪問20件以上・成約率はクローザーのみ）
  const rows = (data.rows || []).filter(r => r.days > 0 && (!def.only || def.only(r))).sort((a, z) => def.get(z) - def.get(a) || z.visits - a.visits);
  if (!rows.length) { wrap.innerHTML = card(`<div class="p-8 text-center text-sm text-neutral-600">期間内に稼働記録のある営業マンがいません。</div>`); return; }

  const max = def.get(rows[0]) || 1;
  const medal = ['1', '2', '3'];
  const segColor = { S: 'bg-emerald-100 text-emerald-800', A: 'bg-orange-100 text-orange-800', B: 'bg-amber-100 text-amber-800', C: 'bg-sky-100 text-sky-800', D: 'bg-rose-100 text-rose-800', E: 'bg-neutral-100 text-neutral-500' };

  const tabs = Object.entries(RANK_DEF).map(([k, v]) =>
    `<button onclick="setRankSort('${k}')" class="px-3 py-1 rounded text-[12px] border ${RANK_SORT === k ? 'bg-emerald-600 text-white border-emerald-600 font-bold' : 'bg-white text-neutral-600 border-[#DDD8CC] hover:bg-emerald-50'}">${v.label}</button>`).join(' ');

  // 表彰台（上位3名）
  const podium = rows.slice(0, 3).map((r, i) => `
    <div class="text-center px-2 py-3 border border-[#DDD8CC] rounded bg-white">
      <div class="text-xl font-extrabold leading-none text-neutral-400 tabular-nums">${medal[i]}<span class="text-[11px] font-semibold ml-0.5">位</span></div>
      <div class="text-[13px] font-bold text-neutral-900 mt-1 truncate" title="${r.name}">${r.name || '—'}</div>
      <div class="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">${def.get(r)}<span class="text-[10px] text-neutral-500 ml-0.5">${def.unit}</span></div>
      <div class="text-[10px] text-neutral-500 mt-0.5">${def.sub(r)}</div>
    </div>`).join('');

  const list = rows.map((r, i) => {
    const v = def.get(r);
    const pct = Math.max(2, Math.round(v / max * 100));
    const overBench = RANK_SORT === 'vpd' && r.vpd >= bench;
    return `<div class="flex items-center gap-3 py-2 border-b border-dotted border-[#E3DED2] last:border-0">
      <div class="w-8 text-right text-[12px] tabular-nums ${i < 3 ? 'font-bold text-emerald-700' : 'text-neutral-500'}">${i + 1}</div>
      <div class="w-32 shrink-0 truncate text-[13px] text-neutral-900" title="${r.name}">${r.name || '—'}</div>
      <div class="flex-1 min-w-0">
        <div class="h-3 rounded-sm bg-[#EFEDE5] overflow-hidden"><div class="h-full ${overBench ? 'bg-emerald-500' : 'bg-emerald-600/70'}" style="width:${pct}%"></div></div>
        <div class="text-[10px] text-neutral-500 mt-0.5 truncate">${def.sub(r)}</div>
      </div>
      <div class="w-20 text-right text-[13px] font-bold tabular-nums text-neutral-900">${v}<span class="text-[10px] text-neutral-500 ml-0.5">${def.unit}</span></div>
      <div class="w-8 text-center">${r.seg ? `<span class="text-[10px] px-1.5 py-0.5 rounded ${segColor[r.seg] || ''}">${r.seg}</span>` : ''}</div>
    </div>`;
  }).join('');

  wrap.innerHTML = `
    ${mxBox('上位3名', `<div class="grid grid-cols-3 gap-2">${podium}</div>`)}
    ${mxBox(def.label, `
      <div class="flex flex-wrap gap-1.5 mb-3">${tabs}</div>
      ${list}`)}`;
}

/* 歩行ランキング（GPS打刻から算出）。全員分をそのまま並べる。 */
async function renderWalkRanking(wrap, def) {
  let w;
  try { w = await API.cyzenWalk(30); }
  catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!w.ready || !(w.rows || []).length) {
    wrap.innerHTML = emptyArt('GPSの行動履歴がまだありません',
      'cyzenの行動履歴を取り込むと、一人ひとりが歩いた距離とルートの効率が出せます。',
      'cyzenを取り込む', "nav('cyzen')");
    return;
  }
  const rows = [...w.rows].sort((a, z) => def.get(z) - def.get(a));
  const max = def.get(rows[0]) || 1;
  const medal = ['1', '2', '3'];
  const tabs = Object.entries(RANK_DEF).map(([k, v]) =>
    `<button onclick="setRankSort('${k}')" class="px-3 py-1 rounded text-[12px] border ${RANK_SORT === k ? 'bg-emerald-600 text-white border-emerald-600 font-bold' : 'bg-white text-neutral-600 border-[#DDD8CC] hover:bg-emerald-50'}">${v.label}</button>`).join(' ');

  const podium = rows.slice(0, 3).map((r, i) => `
    <div class="text-center px-2 py-3 border border-[#DDD8CC] rounded bg-white">
      <div class="text-xl font-extrabold leading-none text-neutral-400 tabular-nums">${medal[i]}<span class="text-[11px] font-semibold ml-0.5">位</span></div>
      <div class="text-[13px] font-bold text-neutral-900 mt-1 truncate" title="${r.name}">${r.name}</div>
      <div class="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">${def.get(r)}<span class="text-[10px] text-neutral-500 ml-0.5">${def.unit}</span></div>
      <div class="text-[10px] text-neutral-500 mt-0.5">${def.sub(r)}</div>
    </div>`).join('');

  const list = rows.map((r, i) => {
    const v = def.get(r);
    const pct = Math.max(2, Math.round(v / max * 100));
    return `<div class="flex items-center gap-3 py-2 border-b border-dotted border-[#E3DED2] last:border-0">
      <div class="w-8 text-right text-[12px] tabular-nums ${i < 3 ? 'font-bold text-emerald-700' : 'text-neutral-500'}">${i + 1}</div>
      <div class="w-32 shrink-0 truncate text-[13px] text-neutral-900" title="${r.name}">${r.name}</div>
      <div class="flex-1 min-w-0">
        <div class="h-3 rounded-sm bg-[#EFEDE5] overflow-hidden"><div class="h-full bg-emerald-600/70" style="width:${pct}%"></div></div>
        <div class="text-[10px] text-neutral-500 mt-0.5 truncate">${def.sub(r)}</div>
      </div>
      <div class="w-24 text-right text-[13px] font-bold tabular-nums text-neutral-900">${v}<span class="text-[10px] text-neutral-500 ml-0.5">${def.unit}</span></div>
    </div>`;
  }).join('');

  const noVisit = rows.filter(r => r.visits == null).length;
  wrap.innerHTML = `
    ${mxBox('集計の前提', `
      ${mxRow('対象期間', `${w.window.days}日（${w.window.from} 〜 ${w.window.to}）`)}
      ${mxRow('対象人数', `${w.count} 名（GPS打刻のある全員）`)}
      ${mxRow('歩行距離の合計', `${w.totalWalkKm.toLocaleString()} km`)}
      ${mxRow('1日あたりの中央値', `${w.medianWalkPerDay} km`)}
    `)}
    ${mxBox('上位3名', `<div class="grid grid-cols-3 gap-2">${podium}</div>`)}
    ${mxBox(`ランキング（${def.label}順・全${rows.length}名）`, `
      <div class="flex flex-wrap gap-1.5 mb-3">${tabs}</div>
      ${list}
      <div class="text-[11px] text-neutral-500 mt-3 pt-2 border-t border-[#E3DED2]">
        GPS打刻の隣接点から距離を積み上げ、<b>時速7.2km以下を歩行</b>・それ超を車等の移動として分離。
        30分以上の空白と20km超の飛び（測位エラー）は除外。
        ${def.label === '歩行効率' ? `<br><b>注意：</b>訪問数は報告書ベースのため記録漏れがあり、${noVisit}名は訪問数が取得できていません。効率が0に近い人は「歩いたが訪問していない」とは限りません。` : ''}
      </div>`)}`;
}

function viewCyzen() {
  return `
  ${h1('全営業KPI（cyzen）')}
  <div id="buildupWrap" class="mb-4"></div>
  <div id="weeklyNotify" class="mb-4"></div>
  <div id="cyzenWrap" class="text-sm text-neutral-500">読み込み中…</div>`;
}

/* 先週からの動きを本人へDM（owner）。必ず下書きを見せてから送る。 */
async function loadWeeklyNotify() {
  const box = document.getElementById('weeklyNotify'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d; try { d = await API.weeklyNotify(false); } catch (e) { box.innerHTML = ''; return; }
  if (!d.ready) { box.innerHTML = ''; return; }
  const c = d.config || {};
  const status = c.canSend ? '<span class="text-emerald-600 font-semibold">実送信 ON</span>'
    : c.tokenSet ? '<span class="text-neutral-500 font-semibold">停止中（WEEKLY_ENABLED 未設定）</span>'
    : '<span class="text-neutral-500 font-semibold">停止中（LINE未設定）</span>';
  const s = d.summary || {};
  const sample = (d.wouldSend || []).slice(0, 3).map(x => `<div class="mt-2 p-2.5 rounded-lg bg-neutral-50 border border-neutral-200">
      <div class="text-[12px] font-semibold ${x.dir === 'up' ? 'text-emerald-700' : x.dir === 'down' ? 'text-rose-600' : 'text-neutral-600'}">${esc(x.name)}（${x.dir === 'up' ? '増' : x.dir === 'down' ? '減' : '横ばい'} ${x.delta > 0 ? '+' : ''}${x.delta}件/日）</div>
      <div class="text-[12.5px] text-neutral-700 whitespace-pre-wrap mt-0.5">${esc(x.message)}</div></div>`).join('');
  const review = (d.review || []).map(x => `${esc(x.name)}（稼働${x.priDays}日→${x.recDays}日）`).join('、');

  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div><div class="font-semibold text-neutral-800">先週からの動きを本人へ送る</div>
        <div class="text-[12px] text-neutral-500 mt-0.5">増えた ${s.up || 0}人 ・ 横ばい ${s.flat || 0}人 ・ 減った ${s.down || 0}人。本人へのDMのみで、グループには出しません。</div></div>
      <div class="text-[12px]">${status}</div>
    </div>
    <div class="text-[12px] text-neutral-600 mt-2">送る相手 <b>${(d.wouldSend || []).length}</b>人${(d.unreachable || []).length ? ` ・ <span class="text-amber-700">LINE未連携 ${(d.unreachable || []).length}人</span>` : ''}${(d.skipped || []).length ? ` ・ 今週送信済み ${(d.skipped || []).length}人` : ''}</div>
    <div id="unlinkedDiag"></div>
    ${review ? `<div class="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[12px] text-amber-800">
      <b>自動送信しない（要確認）${(d.review || []).length}人</b>：${review}<br>稼働が急に落ちています。休職・離脱の可能性があるので、人が確認してから連絡してください。</div>` : ''}
    ${sample ? `<div class="mt-3"><div class="text-[12.5px] font-semibold text-neutral-700">下書き（先頭3件）</div>${sample}</div>` : ''}
    <div class="text-[11.5px] text-neutral-500 mt-2">${esc(d.note || '')}</div>
    ${(d.wouldSend || []).length ? `<button onclick="sendWeeklyNotify()" class="mt-2 px-4 py-1.5 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold">この内容で送信する</button>` : ''}
  </div>`);
  loadUnlinkedDiag();
}

/* LINE未連携の内訳。名寄せで救える人と、本人の登録待ちを分けて出す。 */
async function loadUnlinkedDiag() {
  const box = document.getElementById('unlinkedDiag'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d; try { d = await API.lineUnlinkedDiag(); } catch (e) { return; }
  if (!d.ok) { box.innerHTML = `<div class="mt-2 text-[12px] text-neutral-500">未連携の内訳を出せませんでした（${esc(d.error || '')}）。</div>`; return; }
  const gap = d.nameGap || [], none = d.noLine || [];
  box.innerHTML = `<div class="mt-2 p-2.5 rounded-lg bg-neutral-50 border border-neutral-200 text-[12px] text-neutral-700">
    <div class="font-semibold text-neutral-800">LINE未連携 ${d.total}人の内訳</div>
    ${gap.length ? `<div class="mt-1.5"><b class="text-emerald-700">名寄せで解決できる ${gap.length}人</b>：${gap.map(esc).join('、')}<br>
      ポータルには登録がありますが、氏名で引けていません。ポータルの「LINE名寄せ」で本人の記録を確認してください。</div>` : ''}
    <div class="mt-1.5"><b class="text-amber-700">本人のLINE登録待ち ${none.length}人</b>：${none.slice(0, 12).map(esc).join('、')}${none.length > 12 ? ` ほか${none.length - 12}人` : ''}<br>
      ポータルにLINEログインの記録がありません。本人がLINEでログインして本人選択をするまで、こちらから紐付けることはできません（LINEのIDが存在しないため）。</div>
    <div class="mt-1.5 text-neutral-500">会社全体：名簿 ${d.portal.roster}人 のうち LINE登録済み ${d.portal.registered}人（${Math.round(d.portal.registered / Math.max(1, d.portal.roster) * 100)}%）</div>
  </div>`;
}

async function sendWeeklyNotify() {
  if (!confirm('先週からの動きを、本人のLINEへ送信します。よろしいですか？')) return;
  try { const d = await API.weeklyNotify(true); alert(d.note || '完了しました'); loadWeeklyNotify(); }
  catch (e) { alert(e.message); }
}

/* 底上げ一覧：チーム実データの中央値を基準に、誰がどの段で止まっているか。 */
async function loadBuildup() {
  const box = document.getElementById('buildupWrap'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d;
  try { d = await API.getBuildup(); } catch (e) { box.innerHTML = ''; return; }
  if (!d.ready || !d.rows.length) { box.innerHTML = ''; return; }
  const st = d.stats;
  const RUNG = {
    記録:      { cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    稼働:      { cls: 'bg-neutral-100 text-neutral-600 border-neutral-200' },
    行動量:    { cls: 'bg-rose-50 text-rose-600 border-rose-200' },
    トーク:    { cls: 'bg-sky-50 text-sky-700 border-sky-200' },
    クロージング: { cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  };
  // 先週比。前週に稼働が無い人は比較にならないので伸びに数えない。
  const trendCell = (t) => {
    if (!t) return '<span class="text-neutral-300">—</span>';
    if (t.dir === 'new') return '<span class="text-neutral-400">先週は稼働なし</span>';
    const col = t.dir === 'up' ? 'text-emerald-600' : t.dir === 'down' ? 'text-rose-600' : 'text-neutral-400';
    const mark = t.dir === 'up' ? '▲' : t.dir === 'down' ? '▼' : '→';
    // 今週と先週の両方を出す。「今」の列は期間の集計、この列は直近7日なので母数が違う。
    return `<span class="${col} font-semibold">${mark} ${esc(t.sign)}</span><span class="text-neutral-400 ml-1">${esc(t.now)} ← 先週 ${esc(t.prev)}</span>`;
  };

  const mv = d.movement || null;
  const moveLine = (mv && mv.compared) ? `<div class="mt-2 text-[12.5px] text-neutral-600">
      先週比：<b class="text-emerald-600">上がった ${mv.up}人</b> ・ 横ばい ${mv.flat}人 ・ <b class="text-rose-600">下がった ${mv.down}人</b>
      <span class="text-neutral-400">（直近7日と その前の7日／${esc(mv.anchor || '')}基準${mv.fresh ? ` ・ 先週は稼働なし ${mv.fresh}人` : ''}）</span></div>` : '';

  // 段ごとに分ける。1つの表にすると稼働の人だけで埋まり、鬼教官で直せるトークの人が画面に出てこない。
  const PER = 12;
  const section = (k) => {
    const list = d.rows.filter(r => r.rung === k);
    if (!list.length) return '';
    const fix = list[0];
    return `<div class="mt-4">
      <div class="flex items-baseline gap-2 flex-wrap">
        <span class="text-[11.5px] rounded-full px-2.5 py-1 border ${RUNG[k].cls}">${k} ${list.length}人</span>
        <span class="text-[12px] text-neutral-600">${esc(fix.fix)}</span>
        <span class="text-[11.5px] text-neutral-400">→ ${esc(fix.where)}</span></div>
      <div class="overflow-x-auto mt-2"><table class="w-full text-[13px] min-w-[680px]">
        <thead class="text-neutral-400 text-[11px]"><tr>
          <th class="px-3 py-1 text-left font-medium">氏名</th>
          <th class="px-3 py-1 text-left font-medium">今（期間の集計）</th>
          <th class="px-3 py-1 text-left font-medium">先週比（直近7日 vs その前7日）</th>
          <th class="px-3 py-1 text-left font-medium">チームの位置</th>
          <th class="px-3 py-1 text-right font-medium">あと</th></tr></thead>
        <tbody>${list.slice(0, PER).map(r => `<tr class="border-t border-neutral-200">
          <td class="px-3 py-2 text-neutral-800 whitespace-nowrap">${esc(r.name)}</td>
          <td class="px-3 py-2 text-neutral-700 text-[12.5px] whitespace-nowrap">${esc(r.now)}</td>
          <td class="px-3 py-2 text-[12px] whitespace-nowrap">${trendCell(r.trend)}</td>
          <td class="px-3 py-2 text-neutral-500 text-[12px] whitespace-nowrap">${esc(r.target)}</td>
          <td class="px-3 py-2 text-right text-emerald-700 text-[12.5px] font-semibold whitespace-nowrap">${esc(r.gap)}</td>
        </tr>`).join('')}</tbody></table></div>
      ${list.length > PER ? `<div class="text-[11px] text-neutral-400 mt-1">ほか${list.length - PER}人（訪問数の多い順に${PER}人まで表示）</div>` : ''}
    </div>`;
  };
  const sections = ['記録', '稼働', '行動量', 'トーク', 'クロージング'].map(section).join('');

  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div><div class="font-semibold text-neutral-800">底上げ一覧</div>
        <div class="text-[12px] text-neutral-500 mt-0.5">稼働 ${d.pool}人。下の段から順に、手を入れる相手を並べています（各段は訪問数の多い順）。</div></div>
      <div class="text-[11.5px] text-neutral-500 text-right">
        チームの中央値（止まっている段を見つける線）：訪問 <b class="text-neutral-700">${st.vpd.median ?? '—'}</b>件/日 ・ アポ率 <b class="text-neutral-700">${st.apoRate.median ?? '—'}</b>%<br>
        ${d.std ? `あるべき姿${d.std.source === 'top' ? `（${d.std.name}さんの1日）` : ''}：訪問 <b class="text-neutral-700">${d.std.visitsPerDay}</b>件/日 ・ アポ率 <b class="text-neutral-700">${d.std.apoRate}</b>%` : ''}</div>
    </div>
    ${moveLine}
    ${sections}
    <div class="text-[11px] text-neutral-400 mt-2">止まっている段を見つける線は平均ではなく中央値（訪問数の多い人と1日だけの人が混在し、平均が外れ値に引かれるため）。目指す先は全営業KPI・Today と同じ「あるべき姿」1本です。「記録」はアポ報告の抜けが疑われる人で、低調とは別に出しています。</div>
  </div>`);
}

/* ---------- 入力コンプライアンス（未入力の名指し＋Rumina文面）owner専用 ---------- */
function viewCompliance() {
  return `
  ${h1('入力チェック（cyzen未入力の名指し）', 'GPSで動いているのに勤務終了報告を出していない人を抽出。動いた証拠(GPS)があるのでフェアに指摘できる。Ruminaから本人へ送る文面つき。')}
  <div id="remindWrap" class="mb-4"></div>
  <div id="compWrap" class="text-sm text-neutral-500">読み込み中…</div>`;
}
async function loadReminders() {
  const box = document.getElementById('remindWrap'); if (!box) return;
  let d; try { d = await API.cyzenReminders(); } catch { box.innerHTML = ''; return; }
  const c = d.config || {};
  const status = c.canSend ? '<span class="text-emerald-600 font-semibold">実送信 ON</span>'
    : c.enabled ? '<span class="text-amber-600 font-semibold">ドライラン（トークン未設定）</span>'
    : '<span class="text-neutral-500 font-semibold">停止中（ドライラン）</span>';
  const reach = (d.reachable || []).length, unreach = (d.unreachable || []).length, dueN = (d.due || []).length;
  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-3 flex-wrap mb-2">
      <div class="text-sm font-semibold text-neutral-700">自動リマインド（${c.intervalHours}時間ごと・フレンドリー名指し）</div>
      <div class="text-[12px]">状態：${status}</div>
    </div>
    <div class="text-[13px] text-neutral-700 leading-relaxed">
      未入力のうち <b class="text-emerald-700">LINE連携済み ${reach}名</b> に、${c.quietStart}〜${c.quietEnd}時の間・最大${c.dailyCap}回/日でやさしく催促します（今すぐ送る分：${dueN}名）。
      <span class="text-rose-600">未連携 ${unreach}名</span>はLINEに繋がっていないため届きません（まず本人のLINEログインが必要）。
    </div>
    <div class="mt-3 flex items-center gap-2 flex-wrap">
      <button onclick="runReminders()" class="px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-[13px] font-semibold transition">今すぐ試験実行（ドライラン）</button>
      <span id="remindRunMsg" class="text-[12px] text-neutral-500"></span>
    </div>
    <div class="text-[11px] text-neutral-400 mt-2">実送信は「LINE Messagingトークン設定＋REMINDER_ENABLED=on」で有効化。ドライランは送らず記録だけ残します。文面プレビューは下の表と同じRuminaのやさしい口調です。</div>
  </div>`);
}
async function runReminders() {
  const msg = document.getElementById('remindRunMsg');
  if (msg) { msg.textContent = '実行中…'; msg.className = 'text-[12px] text-neutral-500'; }
  try {
    const r = await API.cyzenReminderRun(false);
    if (msg) { msg.textContent = `${r.mode}：対象${r.dueCount}名を処理（送信記録${r.sent.length}件）。${r.reason === 'quiet-hours' ? '※現在クワイエット時間のため0件' : ''}`; msg.className = 'text-[12px] text-emerald-600'; }
  } catch (e) { if (msg) { msg.textContent = e.message; msg.className = 'text-[12px] text-rose-600'; } }
}
window.runReminders = runReminders;
async function loadCompliance() {
  const wrap = document.getElementById('compWrap'); if (!wrap) return;
  let data;
  try { data = await API.cyzenCompliance(); } catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (data.needHistory) { wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center">GPS行動履歴が現在のデータに含まれていないため、この判定は利用できません。</div>`; return; }
  if (!data.ready || !data.rows.length) { wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center border border-neutral-200 rounded-xl bg-white">未入力の該当者はいません。</div>`; return; }
  const s = data.summary;
  const badge = lv => lv === 'none' ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-600 text-white">完全未入力</span>'
    : lv === 'low' ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">低入力</span>'
    : '<span class="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200">要改善</span>';
  const esc = t => (t || '').replace(/</g, '&lt;');
  const rows = data.rows.map((r, i) => `<tr class="border-t border-neutral-200 align-top">
    <td class="px-3 py-2">${badge(r.level)}</td>
    <td class="px-3 py-2 text-neutral-800 whitespace-nowrap">${r.name}<div class="text-[11px] text-neutral-400">${r.attr}</div></td>
    <td class="px-3 py-2 text-right tabular-nums">${r.worked}</td>
    <td class="px-3 py-2 text-right tabular-nums ${r.reported === 0 ? 'text-rose-600 font-semibold' : ''}">${r.reported}</td>
    <td class="px-3 py-2 text-right tabular-nums ${r.rate < 50 ? 'text-rose-600' : 'text-amber-600'}">${r.rate}%</td>
    <td class="px-3 py-2 w-[46%]">
      <div class="text-[12px] text-neutral-700 leading-relaxed bg-neutral-50 border border-neutral-200 rounded-lg p-2">${esc(r.message)}</div>
      <button onclick="copyText(this,${JSON.stringify(JSON.stringify(r.message))})" class="mt-1 text-[11px] text-emerald-600 hover:underline">この文面をコピー</button>
    </td>
  </tr>`).join('');
  const allText = data.rows.map(r => `【${r.name}】\n${r.message}`).join('\n\n');
  wrap.innerHTML = `
    ${card(`<div class="grid grid-cols-3 divide-x divide-neutral-200">
      <div class="px-4 py-3"><div class="text-[11px] text-neutral-500">完全未入力</div><div class="text-2xl font-semibold text-rose-600 tabular-nums">${s.none}<span class="text-xs text-neutral-400 ml-0.5">名</span></div><div class="text-[11px] text-neutral-500">GPSは動いてるのに報告0日</div></div>
      <div class="px-4 py-3"><div class="text-[11px] text-neutral-500">低入力(50%未満)</div><div class="text-2xl font-semibold text-rose-500 tabular-nums">${s.low}<span class="text-xs text-neutral-400 ml-0.5">名</span></div></div>
      <div class="px-4 py-3"><div class="text-[11px] text-neutral-500">要改善(80%未満)</div><div class="text-2xl font-semibold text-amber-600 tabular-nums">${s.warn}<span class="text-xs text-neutral-400 ml-0.5">名</span></div></div>
    </div>`)}
    <div class="mt-3 flex items-center justify-between gap-3 flex-wrap">
      <div class="text-[12px] text-neutral-600">対象 <b>${s.target}名</b>（期間${s.periodDays}日・稼働3日以上の現場職）。判定根拠はGPS打刻＝動いた物証。</div>
      <button onclick="copyText(this,${JSON.stringify(JSON.stringify(allText))})" class="px-3 py-1.5 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100">全員分の文面をコピー</button>
    </div>
    <div class="mt-3">${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[820px]">
      <thead><tr class="text-xs text-neutral-500 bg-neutral-50">
        <th class="px-3 py-2 text-left font-normal">判定</th><th class="px-3 py-2 text-left font-normal">氏名</th>
        <th class="px-3 py-2 text-right font-normal">稼働日(GPS)</th><th class="px-3 py-2 text-right font-normal">報告日</th><th class="px-3 py-2 text-right font-normal">入力率</th>
        <th class="px-3 py-2 text-left font-normal">Rumina からの連絡（文面）</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`)}</div>
    <div class="mt-3 text-[11px] text-neutral-500">※ 送信は現状「コピーして送る／bot連携で送る」運用です。自動一斉送信は本人のLINE名寄せ完了と承認が前提です。</div>`;
}
function copyText(btn, jsonStr) {
  let t; try { t = JSON.parse(jsonStr); } catch { t = jsonStr; }
  navigator.clipboard.writeText(t).then(() => { const o = btn.textContent; btn.textContent = '✓ コピーしました'; setTimeout(() => btn.textContent = o, 1500); }).catch(() => {});
}
window.copyText = copyText;
async function loadCyzen() {
  const wrap = document.getElementById('cyzenWrap');
  if (!wrap) return;
  let data;
  try { data = await API.cyzenRoster(); } catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!data.ready || !data.rows.length) {
    wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center">データがありません。</div>`;
    return;
  }
  const s = data.summary, b = data.bench;
  const segCard = k => `<div class="px-4 py-3">
    <div class="text-[11px] text-neutral-500">${SEG[k].label}</div>
    <div class="text-2xl font-semibold tabular-nums ${k === 'S' ? 'text-emerald-600' : k === 'E' ? 'text-neutral-400' : k === 'D' ? 'text-neutral-600' : 'text-rose-600'}">${s[k]}<span class="text-xs text-neutral-400 ml-0.5">名</span></div>
    <div class="text-[11px] text-neutral-500 mt-0.5">${SEG[k].desc}</div></div>`;
  const rows = data.rows.filter(r => r.seg !== 'E').map(r => `<tr class="border-t border-neutral-200 hover:bg-emerald-50/40">
    <td class="px-3 py-2"><span class="text-[11px] px-2 py-0.5 rounded-full ${SEG[r.seg].cls}">${r.seg}</span></td>
    <td class="px-3 py-2 text-neutral-800">${r.name || '—'}</td>
    <td class="px-3 py-2 text-[11px] text-neutral-500">${(r.attr || '').split('/').slice(0, 2).join('/')}</td>
    <td class="px-3 py-2 text-right tabular-nums">${r.days}</td>
    <td class="px-3 py-2 text-right tabular-nums">${r.visits}</td>
    <td class="px-3 py-2 text-right tabular-nums ${r.vpd >= b.visitsPerDay ? 'text-emerald-600' : r.vpd < b.visitsPerDay * 0.6 ? 'text-rose-600' : ''}">${r.vpd}</td>
    <td class="px-3 py-2 text-right tabular-nums">${r.apo}</td>
    <td class="px-3 py-2 text-right tabular-nums ${r.apoRate >= b.apoRate ? 'text-emerald-600' : r.apoRate < b.apoRate * 0.6 ? 'text-rose-600' : ''}">${r.apoRate}%</td>
    <td class="px-3 py-2 text-right tabular-nums">${r.closeRate == null ? '—' : r.closeRate + '%'}</td>
    <td class="px-3 py-2 text-[11px] text-neutral-600">${r.why}</td>
  </tr>`).join('');
  wrap.innerHTML = `
    ${card(`<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-neutral-200">
      ${['S', 'A', 'B', 'C', 'D', 'E'].map(segCard).join('')}
    </div>`)}
    <div class="mt-3 text-[12px] text-neutral-600">対象 ${s.total}名 ・ 期間${s.periodDays}日 ・ <b>評価できたのは ${s.evaluable}名</b>（残り${s.E}名は報告書が無く評価不能）</div>
    ${card(`<div class="p-4 mt-3">
      <div class="text-sm font-semibold text-neutral-700 mb-1">あるべき姿${b.source === 'top' ? `＝${b.name}さんの1日（直近${b.days}日の平均）` : ''}</div>
      <div class="text-[13px] text-neutral-700 leading-relaxed">訪問 <b>${b.visitsPerDay}件/日</b>・ アポ率 <b>${b.apoRate}%</b>・ 稼働 <b>${b.workHours}h/日</b>・ 成約率 <b>${b.closeRate}%</b>
      <div class="text-[11px] text-neutral-500 mt-1">${b.source === 'top'
        ? '※ いま社内で一番アポを取っている人の実績。Today・Momentum と同じ物差しです。量ではなく決める率で追います。稼働時間と成約率だけは比較できる実績が無いため従来の水準を残しています。'
        : '※ cyzenのデータが足りないため、従来の水準（上位25%・上位10%）で判定しています。'}</div></div>
    </div>`)}
    <div class="mt-4">${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[900px]">
      <thead><tr class="text-xs text-neutral-500 bg-neutral-50">
        <th class="px-3 py-2 text-left font-normal">判定</th><th class="px-3 py-2 text-left font-normal">氏名</th><th class="px-3 py-2 text-left font-normal">属性</th>
        <th class="px-3 py-2 text-right font-normal">稼働日</th><th class="px-3 py-2 text-right font-normal">訪問</th><th class="px-3 py-2 text-right font-normal">訪問/日</th>
        <th class="px-3 py-2 text-right font-normal">アポ</th><th class="px-3 py-2 text-right font-normal">アポ率</th><th class="px-3 py-2 text-right font-normal">成約率</th>
        <th class="px-3 py-2 text-left font-normal">所見</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`)}</div>`;
}
async function uploadCyzen(input, kind) {
  const msg = document.getElementById('cyzenUpMsg');
  const files = Array.from(input.files || []); if (!files.length) return;
  if (msg) { msg.textContent = `アップロード中…（${files.length}件）`; msg.className = 'text-[12px] text-neutral-500 mt-2'; }
  try {
    for (const f of files) await API.cyzenUpload(f, kind);
    if (msg) { msg.textContent = `✓ ${files.length}件を取り込みました。集計を更新します。`; msg.className = 'text-[12px] text-emerald-600 mt-2'; }
    input.value = '';
    setTimeout(loadCyzen, 400);
  } catch (e) { if (msg) { msg.textContent = e.message; msg.className = 'text-[12px] text-rose-600 mt-2'; } }
}
window.uploadCyzen = uploadCyzen;

/* ---------- LINE名寄せ（LINE↔kintone↔鬼教官・owner専用） ---------- */
function viewLinkRep() {
  return `
  ${h1('LINE名寄せ（個別コーチング連携）', 'LINEログインした営業を kintone の営業コードに紐付けると、Rumina bot が本人の最新診断を使って個別にコーチングできます。')}
  ${card(`<div class="p-4 text-[12px] text-neutral-600 leading-relaxed">
    <span class="font-semibold text-neutral-700">仕組み</span>：LINE userId ↔ 営業コード(repId) ↔ 鬼教官の測定データ を1本の線でつなぎます。
    紐付けると、botが「あなたについて教えて？」に対して本人のカルテ（総合再現率・最弱の型・処方）で答えられます。
    <span id="botReadyNote" class="ml-1"></span>
  </div>`)}
  <div id="linkWrap" class="mt-4 text-sm text-neutral-500">読み込み中…</div>`;
}
async function loadLinkRep() {
  const note = document.getElementById('botReadyNote');
  if (note) note.innerHTML = window.__botReady
    ? '<span class="text-emerald-600">bot連携：有効</span>'
    : '<span class="text-amber-600">bot連携：未設定（環境変数 BOT_API_SECRET を設定すると有効）</span>';
  const wrap = document.getElementById('linkWrap'); if (!wrap) return;
  let users = [];
  try { users = await API.getLineUsers(); } catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!users.length) { wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center border border-neutral-200 rounded-xl bg-white">まだLINEでログインした人がいません。スタッフが「LINEでログイン」すると、ここに表示されます。</div>`; return; }
  const mask = id => id ? id.slice(0, 6) + '…' + id.slice(-4) : '—';
  const rows = users.map(u => `<tr class="border-t border-neutral-200">
    <td class="px-3 py-2 text-neutral-800">${u.name}</td>
    <td class="px-3 py-2 text-[11px] text-neutral-400 font-mono">${mask(u.lineId)}</td>
    <td class="px-3 py-2">${u.repId
      ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">紐付け済 ${u.repId}</span>`
      : `<span class="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200">未紐付け</span>`}</td>
    <td class="px-3 py-2 text-[11px] ${u.hasLatest ? 'text-emerald-600' : 'text-neutral-400'}">${u.hasLatest ? '測定あり' : '測定なし'}</td>
    <td class="px-3 py-2 whitespace-nowrap">
      <input id="rep-${u.username}" value="${u.repId || ''}" placeholder="営業コード" class="w-28 border border-neutral-300 rounded px-2 py-1 text-sm">
      <button onclick="saveLink('${u.username.replace(/'/g, "\\'")}')" class="ml-1 px-3 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-semibold transition">保存</button>
      <span id="linkmsg-${u.username}" class="ml-2 text-[11px]"></span>
    </td>
  </tr>`).join('');
  wrap.innerHTML = card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[720px]">
    <thead><tr class="text-xs text-neutral-500 bg-neutral-50">
      <th class="px-3 py-2 text-left font-normal">氏名（LINE表示名）</th><th class="px-3 py-2 text-left font-normal">LINE ID</th>
      <th class="px-3 py-2 text-left font-normal">紐付け状態</th><th class="px-3 py-2 text-left font-normal">測定</th>
      <th class="px-3 py-2 text-left font-normal">kintone 営業コード</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`);
}
async function saveLink(username) {
  const el = document.getElementById('rep-' + username), msg = document.getElementById('linkmsg-' + username);
  const repId = (el && el.value || '').trim();
  if (!repId) { if (msg) { msg.textContent = 'コードを入力'; msg.className = 'ml-2 text-[11px] text-rose-600'; } return; }
  if (msg) { msg.textContent = '保存中…'; msg.className = 'ml-2 text-[11px] text-neutral-500'; }
  try { await API.linkRep(username, repId); if (msg) { msg.textContent = '✓ 紐付けました'; msg.className = 'ml-2 text-[11px] text-emerald-600'; } setTimeout(loadLinkRep, 600); }
  catch (e) { if (msg) { msg.textContent = e.message; msg.className = 'ml-2 text-[11px] text-rose-600'; } }
}
window.saveLink = saveLink;


/* ===== 寺子屋（Zoom研修）とその日の学び（日記）=====
 * 研修は必ず鬼教官を通す運用にするため、ZoomのURLは「参加する」を押した人にだけ返す。
 * 参加するとマイページに履歴が残り、その日の学びを書いてもらう。
 * 翌日、マイページの先頭に「昨日の学び」を出して忘れないようにする。 */
// 小さなfetchヘルパー（api.jsは用途別メソッド方式なので、ここでは素のfetchを使う）
async function tkFetch(url, opt) {
  const r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opt || {}));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '通信に失敗しました');
  return j;
}
window.__terakoya = null; window.__diary = null;
async function loadTerakoya() {
  try { window.__terakoya = await tkFetch('/api/terakoya/session'); } catch (e) { window.__terakoya = null; }
  try { window.__diary = await tkFetch('/api/diary'); } catch (e) { window.__diary = null; }
  const el = document.getElementById('terakoyaCard'); if (el) el.innerHTML = terakoyaCard();
  const dl = document.getElementById('diaryCard'); if (dl) dl.innerHTML = diaryCard();
}
function terakoyaCard() {
  const t = window.__terakoya; if (!t || !t.session) return '';
  const s = t.session;
  const body = `
    ${mxRow('テーマ', esc(s.theme || '—'))}
    ${mxRow('日時', esc(s.startAt || '—'))}
    <div class="p-3">
      ${t.joined
        ? '<div class="text-[12px] text-neutral-600 mb-2">参加を記録しました。</div>'
        : '<div class="text-[12px] text-neutral-600 mb-2">下のボタンから参加してください。ここからだけ入れます。</div>'}
      <button onclick="joinTerakoya()" class="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[13px] font-semibold">
        ${t.joined ? 'もう一度ひらく' : '寺子屋に参加する'}</button>
      <span id="tkMsg" class="ml-2 text-[11px] text-neutral-500"></span>
    </div>`;
  return mxBox('寺子屋', body);
}
async function joinTerakoya() {
  const m = document.getElementById('tkMsg');
  try {
    const r = await tkFetch('/api/terakoya/join', { method: 'POST', body: '{}' });
    if (m) m.textContent = '参加を記録しました。';
    window.open(r.zoomUrl, '_blank', 'noopener');
    loadTerakoya();
  } catch (e) { if (m) m.textContent = e.message || '開けませんでした'; }
}
window.joinTerakoya = joinTerakoya;

function diaryCard() {
  const d = window.__diary; if (!d) return '';
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');   // ここに無くて毎回落ちていた
  const y = d.yesterday;
  const head = y ? `<div class="p-3 border-b border-dashed" style="border-color:#E3DED2">
      <div class="text-[11px] text-neutral-500 mb-1">昨日の学び（${esc(y.day)}）</div>
      <div class="text-[13px] text-neutral-800 whitespace-pre-wrap">${esc(y.body)}</div>
    </div>` : '';
  const cur = d.mine ? d.mine.body : '';
  const body = `${head}
    <div class="p-3">
      <div class="text-[11px] text-neutral-500 mb-1">今日の学び（${esc(d.today)}）</div>
      <textarea id="diaryBody" rows="4" class="w-full text-[13px] p-2 border rounded"
        style="border-color:#DDD8CC" placeholder="今日わかったこと・明日ためすことを一言で。">${esc(cur)}</textarea>
      <div class="mt-2">
        <button onclick="saveDiary()" class="px-4 py-2 rounded-md bg-neutral-800 hover:bg-neutral-700 text-white text-[13px] font-semibold">書きとめる</button>
        <span id="diaryMsg" class="ml-2 text-[11px] text-neutral-500"></span>
      </div>
    </div>`;
  return mxBox('今日の学び', body);
}
async function saveDiary() {
  const ta = document.getElementById('diaryBody'); const m = document.getElementById('diaryMsg');
  if (!ta || !ta.value.trim()) { if (m) m.textContent = '内容を入力してください'; return; }
  try { await tkFetch('/api/diary', { method: 'POST', body: JSON.stringify({ body: ta.value }) }); if (m) m.textContent = '書きとめました。'; loadTerakoya(); }
  catch (e) { if (m) m.textContent = e.message || '保存できませんでした'; }
}
window.saveDiary = saveDiary;


/* ---------- 寺子屋（Zoom研修の専用ページ）----------
 * ガバショの「応援動画BOX」と同じ発想で、入口をこの1ページに集約する。
 * ZoomのURLは「参加する」を押した人にだけ返るので、必ずここを通る。 */
function viewTerakoya() {
  const t = window.__terakoya, d = window.__diary;
  const s = t && t.session;
  const hero = s ? `
    <div class="p-5">
      <div class="text-[11px] tracking-widest text-emerald-700 font-bold mb-1">TERAKOYA</div>
      <div class="text-[22px] font-bold text-neutral-900 mb-1">${esc(s.title || '寺子屋')}</div>
      <div class="text-[13px] text-neutral-600 mb-4">${esc(s.theme || '')}</div>
      ${mxRow('日時', esc(s.startAt || '—'))}
      ${mxRow('参加', t.joined ? '記録済み' : 'まだ')}
      <div class="mt-4">
        <button onclick="joinTerakoya()"
          class="px-6 py-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[15px] font-bold">
          ${t.joined ? 'もう一度ひらく' : 'Zoomをひらいて参加する'}</button>
        <span id="tkMsg" class="ml-3 text-[12px] text-neutral-500"></span>
      </div>
      <div class="mt-3 text-[11px] text-neutral-500">
        リンクは配られません。参加はこのページからだけです。押すと出欠が記録されます。
      </div>
    </div>` : `
    <div class="p-8 text-center text-[13px] text-neutral-600">
      いま予定されている寺子屋はありません。<br>開催が決まると、ここに出ます。
    </div>`;

  const past = (d && d.recent && d.recent.length)
    ? d.recent.map((x) => `<div class="p-3 border-b border-dashed" style="border-color:#E3DED2">
        <div class="text-[11px] text-neutral-500 mb-1">${esc(x.day)}</div>
        <div class="text-[13px] text-neutral-800 whitespace-pre-wrap">${esc(x.body)}</div></div>`).join('')
    : '<div class="p-5 text-center text-[12px] text-neutral-500">まだ記録がありません。</div>';

  return `
  ${h1('寺子屋', '研修はここから入ります')}
  <div class="mx-2col">
    <div class="min-w-0">
      ${mxBox('次の開催', hero)}
      <div id="diaryCard" class="mt-4"></div>
    </div>
    <aside class="min-w-0">
      ${mxBox('これまでの学び', past)}
      ${mxBox('メニュー', `<div class="mx-nav">
        <a onclick="nav('me')">My Performance へ戻る</a>
        <a onclick="nav('upload')">録音を出稿する</a>
        <a onclick="nav('roleplay')">ロープレ道場</a>
        <a onclick="nav('terakoya')">寺子屋（Zoom研修）</a>
      </div>`)}
    </aside>
  </div>`;
}

/* ---------- アポコーチ確認（owner専用）：訪問はあるのにアポが取れていない人の名指しリスト ---------- */
function viewApoCoach() {
  return `<div class="max-w-[980px] mx-auto">
    ${h1('アポコーチ（訪問はあるのにアポが取れていない人）', '源＝cyzenのアポ獲得、照合＝kintoneの成約。cyzenでアポ0でもkintoneに成約があれば「報告漏れ」として名指しから外しています。毎朝この"送る"の人へ本人LINEに個別コーチ（自動送信ONのときだけ）。')}
    <div id="apocoachWrap"><div class="text-sm text-neutral-500 p-6 text-center">読み込み中…</div></div>
  </div>`;
}
async function loadApoCoach() {
  const wrap = document.getElementById('apocoachWrap');
  if (!wrap) return;
  let d; try { d = await API.apoCoachView(); } catch (e) { wrap.innerHTML = `<div class="text-sm text-rose-600">${e.message}</div>`; return; }
  if (!d || !d.ok) { wrap.innerHTML = `<div class="text-sm text-neutral-500 p-6 text-center">${(d && (d.error || d.reason)) || 'データがありません。'}</div>`; return; }
  const ready = d.ready || [], sup = d.suppressedKintone || [], noline = d.noLine || [];
  const win = d.window ? `${d.window.from}〜${d.window.to}（${d.window.days}日）` : '';
  const badge = d.enabled
    ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">毎朝の自動送信：ON</span>`
    : `<span class="text-[11px] px-2 py-0.5 rounded-full bg-neutral-200 text-neutral-600">毎朝の自動送信：OFF（確認中）</span>`;
  const readyRows = ready.map(r => `<tr class="border-t border-neutral-200 align-top">
    <td class="px-3 py-2 text-neutral-800 whitespace-nowrap">${r.name || '—'}</td>
    <td class="px-3 py-2 text-right tabular-nums">${r.visits}</td>
    <td class="px-3 py-2 text-right tabular-nums text-rose-600">${r.apo}</td>
    <td class="px-3 py-2 text-right tabular-nums text-neutral-500">${r.expected}</td>
    <td class="px-3 py-2 text-[11px] text-neutral-500"><details><summary class="cursor-pointer text-emerald-700">文面を見る</summary><pre class="whitespace-pre-wrap mt-1 text-[11.5px] text-neutral-700">${(r.message || '').replace(/</g, '&lt;')}</pre></details></td>
  </tr>`).join('');
  wrap.innerHTML = `
    <div class="flex items-center gap-2 mb-3 flex-wrap">${badge}<span class="text-[12px] text-neutral-500">対象期間 ${win} ・ トップ率 ${d.stdRate != null ? d.stdRate : '—'}件/訪問100件</span></div>
    ${card(`<div class="p-0 overflow-x-auto">
      <div class="px-4 py-3 text-sm font-semibold border-b border-neutral-200">送る（${ready.length}名）— 訪問はあるのにアポが取れていない</div>
      ${ready.length ? `<table class="w-full text-[13px]"><thead class="text-[11px] text-neutral-500"><tr><th class="px-3 py-1.5 text-left">氏名</th><th class="px-3 py-1.5 text-right">訪問</th><th class="px-3 py-1.5 text-right">アポ</th><th class="px-3 py-1.5 text-right">期待</th><th class="px-3 py-1.5 text-left">本人への文面</th></tr></thead><tbody>${readyRows}</tbody></table>`
      : `<div class="px-4 py-6 text-sm text-neutral-500 text-center">今は対象がいません。</div>`}
    </div>`)}
    <div class="mt-3 grid sm:grid-cols-2 gap-3">
      ${card(`<div class="p-4"><div class="text-[13px] font-semibold mb-2">kintone照合で除外（${sup.length}名）</div><div class="text-[11.5px] text-neutral-500 mb-2">cyzenではアポ0でも、kintoneに成約があった＝報告漏れとみなし名指ししない。</div>${sup.length ? `<table class="w-full text-[12.5px]"><tbody>${sup.map(r => `<tr class="border-t border-neutral-100"><td class="py-1.5 pr-2">${r.name}</td><td class="py-1.5 text-right tabular-nums text-neutral-500">訪問${r.visits}</td><td class="py-1.5 text-right tabular-nums text-emerald-700">成約${r.kintoneDeals}</td></tr>`).join('')}</tbody></table>` : '<div class="text-[12px] text-neutral-400">なし</div>'}</div>`)}
      ${card(`<div class="p-4"><div class="text-[13px] font-semibold mb-2">LINE未連携で送れない（${noline.length}名）</div><div class="text-[11.5px] text-neutral-500 mb-2">本人がポータルでLINEログイン＋本人選択をすると届くようになる。</div>${noline.length ? `<div class="text-[12.5px] text-neutral-700">${noline.map(r => r.name).join('、')}</div>` : '<div class="text-[12px] text-neutral-400">なし</div>'}</div>`)}
    </div>
    ${d.enabled ? '' : `<div class="mt-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-[12.5px] text-neutral-700">まだ自動送信はOFFです。上のリストで問題なければ、本番の環境変数 <b>APO_COACH_ON=1</b> を立てると翌朝から本人LINEへ届き始めます（1日1回・上限${d.dailyMax || 20}名）。</div>`}`;
}

const VIEWS = { login: viewLogin, today: viewToday, field: viewField, academy: viewAcademy, league: viewRanking, me: viewMePerf, training: viewTraining, trainadmin: viewTrainingAdmin, dispatch: viewDispatch, terakoya: viewTerakoya, home: viewHome, upload: viewUpload, analyzing: viewAnalyzing, report: viewReport, submit: viewSubmit, reps: viewReps, issues: viewIssues, admin: viewAdmin, log: viewLog, linkrep: viewLinkRep, cyzen: viewCyzen, compliance: viewCompliance, ranking: viewRanking, roleplay: viewRoleplay, apocoach: viewApoCoach };
// 新IA(today/field/academy/league/me)は同一currentViewでnav-activeを共有させる別名解決
const NAV_ALIAS = { ranking: 'league', my: 'me' };
function nav(v) {
  // まだ開いていない画面には入れない。研修を通した分だけ開く。
  if (!viewAllowed(v)) {
    // 押した画面が開く条件を返す。本人の次の段を返すと、別の画面の条件を案内してしまう。
    const when = opensAt(v);
    const NAME = { today: 'Today', field: 'Field Replay', academy: 'Academy（教材）', league: 'League',
      me: 'My Performance', roleplay: 'ロープレ道場', apocoach: 'アポコーチ', cyzen: '全営業KPI', compliance: '入力チェック' };
    alert(`${NAME[v] || 'この画面'}はまだ開いていません。\n${when}に開きます。`);
    v = 'training';
  }
  // ロープレ道場を離れるときはマイク/音声を止める（付けっぱなし防止）。
  if (currentView === 'roleplay' && v !== 'roleplay' && window.RP && RP._avTeardown) RP._avTeardown();
  // 画面を移ったら読み上げは必ず止める（どの経路で来ても音を残さない）
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
  if (v === 'roleplay' && window.RP) RP.reset();
  // ロープレ道場だけ全画面の集中モード（メニュー等のUIを隠す）。
  document.body.classList.toggle('rp-focus', v === 'roleplay');
  currentView = v; render();
  if (v === 'today') loadToday();
  if (v === 'field') loadField();
  if (v === 'upload') bindUpload();
  if (v === 'log') { loadLog(); loadConsents(); }
  if (v === 'linkrep') loadLinkRep();
  if (v === 'cyzen') { loadBuildup(); loadWeeklyNotify(); loadCyzen(); }
  if (v === 'compliance') { loadCompliance(); loadReminders(); }
  if (v === 'apocoach') loadApoCoach();
  if (v === 'league' || v === 'ranking') { loadRanking(); loadTrends(); }
  if (v === 'me') loadMePerf();
  if (v === 'training') loadTraining();
  if (v === 'trainadmin') { loadInvite(); loadAsks(); loadSenseiReports(); loadLessonVideos(); loadFieldCheck(); loadTrainingAdmin(); }
  if (v === 'dispatch') loadDispatch();
  if (v === 'academy') loadAcademy();
  if (v === 'terakoya') loadTerakoya();
  loadRail();
  try { API.track(v + '_viewed'); } catch {}
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function render() {
  app.innerHTML = (VIEWS[currentView] || viewToday)();
  const active = NAV_ALIAS[currentView] || currentView;
  document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('nav-active', el.dataset.nav === active));
  // 中身が入れ替わったことを一度だけ動きで返す。
  // クラスを付け直さないと2回目以降アニメーションが走らないので、reflowを挟む。
  app.classList.remove('view-in');
  void app.offsetWidth;
  app.classList.add('view-in');
}

/* ---------- アップロード挙動 ---------- */
let selectedFile = null, selectedGps = null;
// 選択（ファイル／その場録音）をUIへ反映＋解析ボタンを有効化
function applySelectedFile(f) {
  selectedFile = f || null;
  const meta = document.getElementById('fileMeta'), btn = document.getElementById('startBtn');
  const fn = document.getElementById('fName'), fi = document.getElementById('fInfo');
  const sizeMB = f ? f.size / 1e6 : 214;
  if (fn) fn.textContent = f ? f.name : 'sample_field_recording_0703.m4a';
  if (fi) fi.textContent = f ? `${sizeMB.toFixed(1)}MB ・ ${window.__whisperReady ? 'Whisperで実解析' : 'デモ（モック解析）'}` : 'デモ用サンプル ・ モック解析';
  if (meta) meta.classList.remove('hidden');
  if (btn) btn.disabled = false;
}
async function bindUpload() {
  const input = document.getElementById('file'), meta = document.getElementById('fileMeta'), btn = document.getElementById('startBtn');
  const drop = document.getElementById('drop'), gpsInput = document.getElementById('gpsFile');
  const show = applySelectedFile;
  input.addEventListener('change', e => show(e.target.files[0]));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('border-emerald-400'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('border-emerald-400'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('border-emerald-400'); show(e.dataTransfer.files[0]); });

  gpsInput.addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { selectedGps = JSON.parse(await f.text()); document.getElementById('gpsInfo').textContent = `GPS ${selectedGps.length}点を読み込みました`; }
    catch { selectedGps = null; document.getElementById('gpsInfo').textContent = 'JSONの解析に失敗しました'; }
  });

  // Plaud NotePin 文字起こしの取り込み → 即レポート
  document.getElementById('plaudFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const info = document.getElementById('importInfo');
    info.innerHTML = '<span class="text-neutral-600">取り込み中…</span>';
    try {
      const text = await f.text();
      let payload = text; try { payload = JSON.parse(text); } catch {} // JSONならオブジェクトで、それ以外はテキストで送る
      const rep = await API.importTranscript(payload, { name: f.name.replace(/\.[^.]+$/, ''), gps: selectedGps });
      R.loadAnalysis(rep.analysis);
      window.__mySubmission = { at: new Date().toISOString(), analysis: rep.analysis };
      info.innerHTML = '<span class="text-emerald-600">取り込み完了</span> — レポートを表示します';
      setTimeout(() => nav('report'), 400);
    } catch (err) {
      info.innerHTML = `<span class="text-rose-600">失敗：${err.message}</span>`;
    }
  });

  const badge = document.getElementById('apiBadge');
  const info = await API.health(); window.__whisperReady = info.whisperReady;
  if (badge) badge.innerHTML = info.whisperReady
    ? '<span class="text-emerald-600">● Whisper接続済</span> — 音声アップロードで実解析します'
    : '<span class="text-amber-600">● デモモード</span> — OPENAI_API_KEY 未設定のため、音声アップロードはモック解析（サンプル/Plaud取り込みは動きます）';
}

/* ---------- 解析中ステージ制御 ---------- */
function setStageActive(key, pct) {
  const stg = document.getElementById('stg-' + key); if (!stg) return;
  stg.classList.remove('opacity-40');
  document.getElementById('stg-ic-' + key).className = 'w-6 h-6 rounded-full border border-emerald-400/50 flex items-center justify-center text-emerald-600 text-xs';
  document.getElementById('stg-bar-' + key).style.width = pct + '%';
  document.getElementById('stg-pct-' + key).textContent = Math.round(pct) + '%';
}
function setStageDone(key) {
  const ic = document.getElementById('stg-ic-' + key); if (!ic) return;
  document.getElementById('stg-' + key).classList.remove('opacity-40');
  document.getElementById('stg-bar-' + key).style.width = '100%';
  ic.className = 'w-6 h-6 rounded-full border border-emerald-400/50 flex items-center justify-center text-emerald-600 text-xs'; ic.textContent = '✓';
  const p = document.getElementById('stg-pct-' + key); p.textContent = '100%'; p.className = 'text-xs tabular-nums text-emerald-600';
}
function driveStages(stageKey, progress) {
  const order = R.ANALYZE_STAGES.map(s => s.key), idx = order.indexOf(stageKey);
  order.forEach((k, i) => { if (i < idx) setStageDone(k); else if (i === idx) setStageActive(k, (k === 'transcribe' && progress && progress.total) ? Math.round(progress.done / progress.total * 100) : 55); });
  const ci = document.getElementById('chunkInfo');
  if (ci && stageKey === 'transcribe' && progress && progress.total) ci.textContent = `${progress.done}/${progress.total} チャンク処理済み`;
}
function analyzeError(msg) {
  const ci = document.getElementById('chunkInfo');
  if (ci) ci.innerHTML = `<span class="text-rose-600">解析に失敗しました：${msg}</span> <button onclick="nav('upload')" class="text-emerald-600 underline ml-1">戻る</button>`;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- その場で録音（ロープレ・MediaRecorder） ---------- */
let __rec = null, __recChunks = [], __recTimer = null, __recStart = 0, __recStream = null;
function recSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
function recSetLabel(recording) {
  const label = document.getElementById('recLabel'), btn = document.getElementById('recBtn'), dot = document.getElementById('recDot');
  if (label) label.textContent = recording ? '停止' : '録音開始';
  if (btn) { btn.classList.toggle('bg-rose-500', !recording); btn.classList.toggle('hover:bg-rose-400', !recording); btn.classList.toggle('bg-neutral-800', recording); btn.classList.toggle('hover:bg-neutral-700', recording); }
  if (dot) dot.classList.toggle('animate-pulse', recording);
}
async function toggleRoleplayRec() {
  if (__rec && __rec.state === 'recording') { stopRoleplayRec(); return; }
  const st = document.getElementById('recStatus');
  if (!recSupported()) { if (st) st.textContent = 'この端末/ブラウザは録音に対応していません。ファイルアップロードをご利用ください。'; return; }
  try { __recStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { if (st) st.textContent = 'マイクの使用が許可されませんでした。ブラウザの許可設定を確認してください。'; return; }
  const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  const mime = cands.find(m => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  __recChunks = [];
  try { __rec = new MediaRecorder(__recStream, mime ? { mimeType: mime } : undefined); }
  catch (e) { __rec = new MediaRecorder(__recStream); }
  __rec.ondataavailable = e => { if (e.data && e.data.size) __recChunks.push(e.data); };
  __rec.onstop = () => {
    const type = (__rec && __rec.mimeType) || mime || 'audio/webm';
    const ext = type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm';
    const blob = new Blob(__recChunks, { type });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = new File([blob], `roleplay_${stamp}.${ext}`, { type });
    const au = document.getElementById('recAudio');
    if (au) { au.src = URL.createObjectURL(blob); au.classList.remove('hidden'); }
    applySelectedFile(file);
    const st2 = document.getElementById('recStatus');
    if (st2) st2.textContent = `録音完了（${(blob.size / 1e6).toFixed(1)}MB）。下の「解析を開始する」でロープレを講評します。`;
    if (__recStream) { __recStream.getTracks().forEach(t => t.stop()); __recStream = null; }
  };
  __rec.start();
  __recStart = performance.now();
  recSetLabel(true);
  if (st) st.textContent = '録音中… ロープレを実施してください。終わったら「停止」を押します。';
  if (__recTimer) clearInterval(__recTimer);
  __recTimer = setInterval(() => {
    const sec = Math.floor((performance.now() - __recStart) / 1000);
    const t = document.getElementById('recTime');
    if (t) t.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 250);
}
function stopRoleplayRec() {
  if (__rec && __rec.state === 'recording') { try { __rec.stop(); } catch (e) {} }
  if (__recTimer) { clearInterval(__recTimer); __recTimer = null; }
  recSetLabel(false);
}
window.toggleRoleplayRec = toggleRoleplayRec;

/* ---------- 解析の入口 ---------- */
async function startAnalyze() {
  nav('analyzing');
  if (window.__whisperReady && selectedFile) {
    try { await realAnalyze(selectedFile); }
    catch (e) { if (/同意/.test(e.message)) { window.__consent = { ok: false }; nav('upload'); return; } analyzeError(e.message); }
  } else { mockAnalyze(); }
}
async function realAnalyze(file) {
  driveStages('split');
  const { sessionId } = await API.upload(file, { startHour: 9 });
  await API.analyze(sessionId, selectedGps);
  while (true) {
    await sleep(1200);
    const st = await API.status(sessionId);
    if (st.status === 'failed') throw new Error(st.error || '不明なエラー');
    driveStages(st.stage || 'split', st.progress);
    if (st.status === 'done') break;
  }
  const rep = await API.report(sessionId);
  R.loadAnalysis(rep.analysis);
  window.__lastSessionId = rep.sessionId || sessionId;
  window.__mySubmission = { at: new Date().toISOString(), analysis: rep.analysis };
  R.ANALYZE_STAGES.forEach(s => setStageDone(s.key));
  await sleep(400); nav('report');
}
function mockAnalyze() {
  R.loadAnalysis(R.TODAY_ANALYSIS);
  const stages = R.ANALYZE_STAGES; let si = 0;
  (function runStage() {
    if (si >= stages.length) { setTimeout(() => nav('report'), 500); return; }
    const s = stages[si]; setStageActive(s.key, 0);
    let p = 0;
    const iv = setInterval(() => {
      p = Math.min(100, p + Math.random() * 22 + 8); setStageActive(s.key, p);
      if (s.key === 'split') { const ci = document.getElementById('chunkInfo'); if (ci) ci.textContent = `${Math.round(p / 100 * 34)}/34 チャンク処理済み`; }
      if (p >= 100) { clearInterval(iv); setStageDone(s.key); si++; setTimeout(runStage, 300); }
    }, 160);
  })();
}

/* ============================================================
   ログイン / マイページ / モデル乖離
   ============================================================ */
function viewLogin() {
  return `<div class="min-h-[72vh] flex items-center justify-center">
    <div class="w-full max-w-lg">
      <!-- Hero。ピットから指示を出すレースエンジニアの姿。左の暗い余白に名前を載せる。
           横長と縦長の2枚を用意し、画面の幅で切り替える（スマホで横長だと小さすぎる）。 -->
      <div class="rumina-hero" role="img" aria-label="Rumina Field OS">
        <div class="rumina-hero-txt">
          <div class="rh-sub">FIT FOUNDER</div>
          <div class="rh-ttl">Rumina<br>Field OS</div>
          <div class="rh-lead">甘やかさない。だが必ず勝たせる。</div>
        </div>
      </div>
      <div class="text-center mb-5 mt-5">
        <div class="text-sm text-neutral-500">マイページにログイン</div></div>
      <div class="mx-auto w-full max-w-sm">${card(`<div class="p-6 space-y-3">
        ${window.__lineReady ? `
        <a href="/api/line/login" class="w-full flex items-center justify-center gap-2 py-2.5 rounded-md text-white text-sm font-semibold transition" style="background:#06C755">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 2C6.5 2 2 5.7 2 10.2c0 4 3.6 7.4 8.5 8 .3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.6 1.1-.5 6-3.5 8.2-6C21.6 13.9 22 12.1 22 10.2 22 5.7 17.5 2 12 2z"/></svg>
          LINEでログイン
        </a>
        <div class="flex items-center gap-3 py-1"><div class="flex-1 h-px bg-neutral-200"></div><span class="text-[11px] text-neutral-400">または</span><div class="flex-1 h-px bg-neutral-200"></div></div>` : ''}
        <label class="block"><div class="text-xs text-neutral-500 mb-1">ユーザー名（名前）</div><input id="loginUser" class="w-full border border-neutral-300 rounded-md px-3 py-2 text-sm" placeholder="例：田中 翔"></label>
        <label class="block"><div class="text-xs text-neutral-500 mb-1">パスワード</div><input id="loginPw" type="password" class="w-full border border-neutral-300 rounded-md px-3 py-2 text-sm" onkeydown="if(event.key==='Enter')doLogin()"></label>
        <button onclick="doLogin()" class="w-full py-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-sm font-semibold transition">ログイン</button>
        <div id="loginErr" class="text-xs text-rose-600"></div>
      </div>`)}
      <p class="text-[11px] text-neutral-400 text-center mt-3">${window.__lineReady ? 'LINEでログインすると自動でアカウントが作成されます。' : 'アカウントは管理者が発行します。'}</p>
      ${(() => {
        const e = new URLSearchParams(location.search).get('lineerror');
        if (!e) return '';
        const d = new URLSearchParams(location.search).get('d') || '';
        const why = { state: '時間が経ちすぎたか、別のタブで開き直したためです。もう一度お試しください。',
          token: 'LINEとの通信が通りませんでした。少し置いてからお試しください。',
          profile: 'LINEからお名前を受け取れませんでした。もう一度お試しください。',
          denied: 'LINEの画面で許可されませんでした。もう一度お試しください。',
          line: 'LINE側で止められました。',
          auth: 'ログインを完了できませんでした。もう一度お試しください。' }[e] || 'ログインを完了できませんでした。';
        const esc2 = t => String(t).replace(/</g, '&lt;');
        return `<p class="text-[11px] text-rose-600 text-center mt-1">${why}${d ? `<br>LINEからの応答：${esc2(d)}` : ''}<br>続けて同じになるときは、この画面をそのまま知らせてください（区分：${esc2(e)}）。</p>`;
      })()}
    </div></div></div>`;
}
async function doLogin() {
  const u = document.getElementById('loginUser').value, p = document.getElementById('loginPw').value;
  const err = document.getElementById('loginErr'); if (err) err.textContent = '';
  try { await API.login(u, p); await boot(); } catch (e) { if (err) err.textContent = e.message; }
}
async function doLogout() { await API.logout(); window.__user = null; window.__mySubmission = null; await boot(); }

// 成功モデルとの乖離を算出
function modelDeviation(a) {
  const b = R.TOP_BENCHMARK, g = R.computeGap(a, b);
  const items = [
    { k: '冒頭質問率', me: a.openingQuestionRate, top: b.openingQuestionRate, d: g.openingQuestionRate, u: '%' },
    { k: '切り返し', me: a.averageRebuttalCount, top: b.averageRebuttalCount, d: g.averageRebuttalCount, u: '回' },
    { k: '会話時間', me: a.averageConversationSeconds, top: b.averageConversationSeconds, d: g.averageConversationSeconds, u: '秒' },
    { k: '在宅反応率', me: a.homeResponseRate, top: b.homeResponseRate, d: g.homeResponseRate, u: '%' },
    { k: '行動量', me: a.totalPings, top: b.targetPings, d: g.pings, u: '件' },
    { k: 'アポ率', me: a.appointmentRate, top: b.appointmentRate, d: g.appointmentRate, u: '%' },
  ];
  const behind = items.filter(x => x.d < 0).sort((x, y) => (x.d / Math.max(1, x.top)) - (y.d / Math.max(1, y.top)));
  return { items, behind };
}
function deviateNarrate(a) {
  const { behind } = modelDeviation(a), out = [];
  if (!behind.length) { out.push({ tone: 'good', title: '結論', text: '成功モデルとほぼ同じ型で動けている。この水準を維持しろ。' }); return out; }
  const t = behind[0], s = behind[1];
  out.push({ tone: 'harsh', title: '結論', text: `君は成功モデルと${behind.length}項目で乖離している。最大は「${t.k}」——君${t.me}${t.u}に対しモデルは${t.top}${t.u}。ここが全ての起点だ。` });
  if (s) out.push({ tone: 'warn', title: '次の乖離', text: `次が「${s.k}」（君${s.me}${s.u} / モデル${s.top}${s.u}）。ここもモデルとの差が大きい。` });
  out.push({ tone: 'close', title: 'やること', text: `全部を一度に真似るな。まず「${t.k}」だけを成功モデルの水準に寄せろ。1項目でいい。それが最短で差を詰める。` });
  return out;
}
function deviationSection(a) {
  const { items } = modelDeviation(a);
  const rows = items.map(x => {
    const neg = x.d < 0, w = Math.min(Math.abs(x.d) / (Math.abs(x.d) + Math.abs(x.top) * 0.5) * 100, 100);
    return `<div class="flex items-center gap-3 py-1.5">
      <div class="w-20 text-xs text-neutral-600 shrink-0">${x.k}</div>
      <div class="flex-1 text-xs text-neutral-500 tabular-nums">君 ${x.me}${x.u} / モデル ${x.top}${x.u}</div>
      <div class="flex-1 h-1.5 rounded-full bg-neutral-200 overflow-hidden"><div class="h-full ${neg ? 'bg-rose-500/70' : 'bg-emerald-500/70'}" style="width:${w}%"></div></div>
      <div class="w-16 text-right text-xs tabular-nums ${neg ? 'text-rose-600' : 'text-emerald-600'}">${neg ? '' : '+'}${x.d}${x.u}</div>
    </div>`;
  }).join('');
  const border = { harsh: 'border-rose-400/60', good: 'border-emerald-400/60', warn: 'border-amber-400/60', close: 'border-neutral-400' };
  const blocks = deviateNarrate(a).map(x => `<div class="border-l-2 ${border[x.tone]} pl-3"><div class="text-xs text-neutral-500 mb-0.5">${x.title}</div><p class="text-[14px] leading-relaxed text-neutral-800">${x.text}</p></div>`).join('');
  return section('成功モデルとの乖離', card(`<div class="p-5 space-y-1 border-b border-neutral-200">${rows}</div><div class="p-5 space-y-3">${blocks}</div>`), '成功モデルのKPIを基準に、どこがどれだけ離れているかをAIが言語化。');
}

// マイページのポータル連携カード：本人確認・所属会社・GRAND PRIX実績（KPI/順位）＋ポータル導線。
async function loadPortalProfile() {
  const box = document.getElementById('portalCard');
  if (!box) return;
  let p; try { p = await API.portalProfile(); } catch (e) { p = { linked: false }; }
  if (!p || (!p.linked && !p.corp && !p.name)) { box.innerHTML = ''; return; }
  const chip = (t) => `<span class="text-[12px] rounded-full px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200">${t}</span>`;
  const k = p.kpi || null;
  const kpiHtml = k ? `<div class="flex flex-wrap gap-2 mt-2 items-center">
      ${k.closerRank ? chip(`クローザー ${k.closerRank}位・成約 ${k.deals != null ? k.deals : '—'}件`) : ''}
      ${k.appointerRank ? chip(`アポインター ${k.appointerRank}位・アポ ${k.appos != null ? k.appos : '—'}件`) : ''}
      ${k.area ? `<span class="text-[12px] rounded-full px-2.5 py-1 bg-neutral-100 text-neutral-600">${k.area}</span>` : ''}
      ${k.round ? `<span class="text-[12px] text-neutral-500">${k.round}</span>` : ''}
    </div>` : (p.linked ? '<div class="text-[12px] text-neutral-500 mt-2">今期の実績はまだ集計されていません。</div>' : '');
  const cz = p.cyzen || null;
  const unfiled = cz && cz.days > 0 && cz.visits === 0;
  const czHtml = cz ? `<div class="mt-3 pt-3 border-t border-[#E8EFEA]">
      <div class="text-[11px] text-neutral-500 mb-1">cyzen 行動量（直近${cz.periodDays}日）</div>
      <div class="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-neutral-800">
        <span>稼働 <b class="tabular-nums text-emerald-700">${cz.days}</b>日<span class="text-neutral-400">（GPS）</span></span>
        <span>訪問 <b class="tabular-nums">${cz.visits}</b>件<span class="text-neutral-400"> / ${cz.visitsPerDay}件·日</span></span>
        <span>アポ <b class="tabular-nums">${cz.apo}</b>件<span class="text-neutral-400"> / ${cz.apoRate}%</span></span>
        ${cz.seiyaku ? `<span>成約 <b class="tabular-nums">${cz.seiyaku}</b>件</span>` : ''}
        ${cz.lastDate ? `<span class="text-neutral-400">最終稼働 ${cz.lastDate}</span>` : ''}
      </div>
      ${unfiled ? `<div class="text-[11px] text-amber-600 mt-1.5">GPSでは${cz.days}日動けていますが、cyzenに訪問件数が未入力です。入力すると数字が正しく残ります。</div>` : ''}
    </div>` : '';
  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center gap-4 flex-wrap">
      <div class="flex-1 min-w-[200px]">
        <div class="text-[11px] text-emerald-700 font-semibold">ポータル連携${p.linked ? '・本人確認済み' : ''}</div>
        <div class="text-base font-semibold text-neutral-900 mt-0.5">${p.name || ''}${p.corp ? ` <span class="text-[13px] text-neutral-500 font-normal">/ ${p.corp}</span>` : ''}</div>
        ${kpiHtml}
      </div>
      ${p.portalUrl ? `<a href="${p.portalUrl}" target="_blank" rel="noopener" class="px-4 py-2 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-neutral-100 transition">ポータルへ戻る</a>` : ''}
    </div>
    ${czHtml}
  </div>`);
}

async function issueRep(i) {
  const r = R.SALES_REPS[i], box = document.getElementById('issueResult');
  try {
    const res = await API.issueAccount(r.name, r.id);
    if (box) box.innerHTML = `<div class="border border-emerald-400/50 bg-emerald-50 rounded-md px-4 py-3 text-sm text-neutral-800">「${res.username}」のログインを発行しました ―― ユーザー名：<b>${res.username}</b>／初期パスワード：<b class="tabular-nums">${res.password}</b><div class="text-xs text-neutral-500 mt-1">この初期パスワードは一度だけ表示。本人に伝えてください。</div></div>`;
  } catch (e) { if (box) box.innerHTML = `<div class="text-sm text-rose-600">発行失敗：${e.message}</div>`; }
}


/* いまどの段にいて、次に何が開くか。新人が「あと何をすれば現場に出られるか」を
   1か所で分かるようにする。ここが無いと、鍵のかかったナビだけが並んで理由が見えない。 */
function stageBox(d) {
  const key = d.stage, S = (d.stages || {})[key];
  if (!S) return '';
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const ORDER = ['start', 'practice', 'pending', 'field'];
  const at = ORDER.indexOf(key);
  if (key === 'suspended') {
    return `<div style="margin-top:14px;padding:12px;border:1px solid #e11d48;border-radius:12px;background:rgba(225,29,48,.05)">
      <div style="font-size:12.5px;font-weight:700;color:#e11d48">停止中</div>
      <div style="font-size:12px;margin-top:2px;color:var(--text)">${esc(S.next || '')}</div></div>`;
  }
  const NAMES = { training: '研修', roleplay: 'ロープレ道場', academy: 'Academy（教材）', terakoya: '寺子屋', today: 'Today', field: 'Field Replay', league: 'League', me: 'My Performance' };
  const steps = ORDER.map((k, i) => {
    const s2 = (d.stages || {})[k] || {};
    const done = i < at, now = i === at;
    const open = s2.views === null ? '現場の画面がすべて' : (s2.views || []).map(v => NAMES[v] || v).join('・');
    return `<div style="display:flex;gap:10px;align-items:flex-start;padding:7px 0">
      <span class="${now ? 'fo-now' : ''}" style="width:18px;height:18px;border-radius:50%;flex:none;margin-top:1px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;
        background:${done || now ? 'var(--primary)' : 'var(--surface-2)'};color:${done || now ? '#fff' : 'var(--muted)'}">${done ? '✓' : i + 1}</span>
      <div style="min-width:0">
        <div style="font-size:12.5px;font-weight:${now ? '700' : '600'};color:${now ? 'var(--text)' : 'var(--muted)'}">${esc(s2.label || k)}${now ? '　← いまここ' : ''}</div>
        <div class="muted" style="font-size:11.5px">開くもの：${esc(open)}</div>
      </div></div>`;
  }).join('');
  return `<div style="margin-top:14px;padding:12px 14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)">
    <div style="font-size:12.5px;font-weight:700;color:var(--text)">アプリはここまで開いています</div>
    <div class="muted" style="font-size:11.5px;margin-top:2px">段を通すごとに使える画面が増えます。${S.next ? esc(S.next) : ''}</div>
    <div style="margin-top:6px">${steps}</div></div>`;
}

/* 一番上に「いま何をすればいいか」を1つだけ置く。
   説明を読まないと次の行動が分からない画面にしない。 */
/* ---- 今日の学習カード（ホーム最上部・1枚だけ） ----
   新人が「何を・どこまで・どれくらいで・何ができたら終わりか」を考えなくて済むようにする。
   主ボタンは1つ。文言は「第1章を始める・約3分」のように、押したら何が起きるかが分かる形。
   色だけで状態を示さない（文字とアイコンを必ず添える）。 */
/* ---- はじめての人への案内 ----
   招待リンクで入ってきた人は、これが何のアプリで、
   全部でどれくらいかかって、終わると何が起きるのかを知らない。
   1度も受けておらず、1章も読んでいない人にだけ、今日やることの上に出す。 */
function welcomeCard(d) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const u = window.__user || {};
  if ((u.role || '') === 'owner') return '';
  const attempts = Object.values(d.best || {}).reduce((n, b) => n + (b.attempts || 0), 0);
  const read = Object.values(d.readProgress || {}).reduce((n, r) => n + (r.read || 0), 0);
  if (attempts > 0 || read > 0) return '';                 // もう始めている人には出さない
  if (localStorage.getItem('tr_welcome_done') === '1') return '';

  const steps = [1, 2, 3, 4].map(n => (d.steps || {})[n] || {});
  // 宣言値ではなくサーバーが実データから出した合計を使う（「20分」と言って73分かかっていた）
  const mins = (d.minutes || {}).total || steps.reduce((n, m) => n + (m.studyMin || 0) + (m.examMin || 0), 0);
  const senseiOn = window.__senseiReady !== false;
  const review = (u.trainKind === 'review');   // 経験者の立て直し。言い回しだけ変える
  return `<section aria-labelledby="wcHead" style="margin-top:14px;padding:20px;border:1px solid var(--border);border-radius:14px;background:var(--surface)">
    <div class="muted" style="font-size:11px;font-weight:700;letter-spacing:.14em">${review ? 'RUMINA 研修' : 'RUMINA 新人研修'}</div>
    <h2 id="wcHead" style="font-size:19px;font-weight:800;color:var(--text);margin:7px 0 0;line-height:1.5">${esc(u.name || '')}さん、${review ? 'おつかれさまです。' : 'はじめまして。'}</h2>
    <p style="font-size:13.5px;line-height:1.95;color:var(--text);margin-top:9px">
      ${review
        ? 'このアプリは初めてですね。知っていることばかりなら、教材は飛ばして先にテストを受けてください。落としたところだけ読めば終わります。'
        : '玄関先で言ってはいけないことを言わないために、そして言えるようになるために、4つのテストを順に通ってもらいます。通り終わるまでは、現場に出る前の段階です。'}</p>
    ${review ? `<div style="margin-top:12px"><button class="fo-btn" onclick="trWelcomeDone();setTimeout(()=>trStart(1),300)" style="width:100%;min-height:48px;font-size:14.5px;font-weight:700">教材を飛ばして、いきなりSTEP1を受ける</button></div>` : ''}

    <div style="margin-top:14px;display:flex;flex-direction:column;gap:9px">
      ${steps.map((m, i) => `<div style="display:flex;gap:11px;align-items:flex-start">
        <span aria-hidden="true" style="flex:none;width:23px;height:23px;border-radius:50%;background:var(--surface-2);color:var(--muted);font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center">${i + 1}</span>
        <span style="flex:1;min-width:0">
          <span style="display:block;font-size:13.5px;font-weight:700;color:var(--text)">${esc(m.title || '')}</span>
          <span style="display:block;font-size:12px;color:var(--muted);margin-top:1px;line-height:1.7">${esc(m.purpose || '')}</span>
        </span></div>`).join('')}
    </div>

    <div style="margin-top:15px;padding:13px 14px;border-radius:11px;background:var(--surface-2);display:flex;flex-direction:column;gap:6px">
      <div style="font-size:12.5px;color:var(--text);line-height:1.8"><b>かかる時間</b>　全部で約${mins}分（読むのに約${(d.minutes || {}).study || 0}分、受験に約${(d.minutes || {}).exam || 0}分）。1章は3〜6分なので、移動中に少しずつで構いません。</div>
      <div style="font-size:12.5px;color:var(--text);line-height:1.8"><b>終わると</b>　承認を受けて営業解禁になり、現場の画面が開きます。</div>
      <div style="font-size:12.5px;color:var(--text);line-height:1.8"><b>分からないとき</b>　${senseiOn ? '教材の中からAIに聞けます。人に質問も送れます。' : '「人に質問する」から担当者に送れます。'}</div>
    </div>

    <button class="fo-btn" onclick="trWelcomeDone()" style="margin-top:15px;width:100%;min-height:48px;font-size:14.5px;font-weight:700">はじめる</button>
  </section>`;
}
function trWelcomeDone() {
  try { localStorage.setItem('tr_welcome_done', '1'); } catch (e) {}
  const el = document.querySelector('#trWrap section[aria-labelledby="wcHead"]');
  if (el) el.remove();
  // 消えるだけだと、進んだのか壊れたのか分からない。そのまま第1章を開く。
  const go = [...document.querySelectorAll('#trWrap section button')].find(b => /章を始める/.test(b.textContent));
  if (go) { go.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => go.click(), 450); return; }
  const any = document.querySelector('#trWrap section button.fo-btn');
  if (any) any.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
window.trWelcomeDone = trWelcomeDone;

function todayCard(d) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const c = d.cert || {};
  if (c.status === 'cleared' || c.status === 'suspended') return '';
  const nx = d.next;
  const n = d.unlocked;
  const M = (d.steps || {})[n] || {};
  const g = (d.gates || {})[n] || {};
  const rp = (d.readProgress || {})[Math.min(n, 3)] || null;

  // 何をする日かを1つに決める。迷わせないために、ここで分岐を閉じる。
  let kind, goal, items, mins, done, btn, sub;
  if (g && g.reviewLeft) {
    kind = '復習'; goal = '間違えた問題を片づける';
    items = `残り${g.reviewLeft}問`; mins = Math.max(3, Math.round(g.reviewLeft * 0.5));
    done = '2回続けて正解すると、その問題は卒業';
    btn = { label: `復習する・残り${g.reviewLeft}問`, fn: 'trReview()' };
  } else if (g && g.retryAt) {
    const m = Math.max(1, Math.ceil((Date.parse(g.retryAt) - Date.now()) / 60000));
    kind = '読み直し'; goal = '落とした理由を潰してから受け直す';
    items = `再受験まで約${m}分`; mins = m;
    done = '教材を読み直したら、もう一度受けられる';
    btn = { label: '教材を読み直す', fn: `trStudy(${n})` };
  } else if (n >= 5) {
    // 全部通したあと。ここで章を勧めると、すぐ下の「あとは面談だけです」と食い違う。
    kind = '面談待ち'; goal = '全部通りました。あとは面談で承認を受けるだけです';
    items = '研修運営から日時の連絡を待つ'; mins = 0;
    done = '承認されると、この画面が「営業解禁」に変わり、現場の画面がすべて開きます';
    btn = { label: '面談を申し込む', fn: `trAsk('面談を申し込む')` };
    sub = '教材はいつでも読み返せます';
  } else if (n === 4) {
    kind = '口頭試問'; goal = '覚えたことを自分の口で言えるようにする';
    items = M.contents || '玄関先の5場面'; mins = M.examMin || 20;
    done = M.passRule || '';
    btn = { label: '口頭試問を受ける・約20分', fn: 'oralStart()' };
  } else if (nx && !nx.allRead) {
    kind = '学習'; goal = nx.aim;
    items = `${esc(nx.title)}（第${nx.no}章 / 全${nx.of}章）`;
    mins = nx.minutes; done = `確認問題${nx.quizCount}問に全部正解したら、この章は終わり`;
    btn = { label: `第${nx.no}章を始める・約${nx.minutes}分`, fn: `trLesson('${nx.code}')` };
    sub = rp ? `この段の教材　${rp.read} / ${rp.total}章` : '';
  } else {
    kind = '受験'; goal = M.purpose || '';
    items = M.contents || ''; mins = M.examMin || 0;
    done = M.passRule || '';
    btn = { label: `STEP${n}のテストを受ける・約${M.examMin || 0}分`, fn: `trStart(${n})` };
    sub = '教材は全部読み終わっています';
  }

  const row = (icon, label, value) => value ? `<div style="display:flex;gap:9px;margin-top:9px;align-items:flex-start">
      <span style="flex:none;width:76px;font-size:12px;color:var(--muted);font-weight:700">${label}</span>
      <span style="flex:1;min-width:0;font-size:13px;color:var(--text);line-height:1.7">${value}</span>
    </div>` : '';

  return `<section aria-labelledby="todayHead" style="margin-top:14px;padding:18px;border:1px solid var(--primary);border-radius:14px;background:var(--primary-soft)">
    <div style="display:flex;align-items:center;gap:8px">
      <span style="font-size:10.5px;font-weight:700;color:var(--on-primary,#fff);background:var(--primary);padding:3px 9px;border-radius:999px">今日やること</span>
      <span class="muted" style="font-size:11.5px;font-weight:700">${esc(kind)}</span>
    </div>
    <h2 id="todayHead" style="font-size:17px;font-weight:700;color:var(--text);margin:9px 0 0;line-height:1.55">${esc(goal)}</h2>
    ${row('目', '学習項目', esc(items))}
    ${row('時', '所要時間', mins ? `約${mins}分` : '')}
    ${row('了', '完了条件', esc(done))}
    <button class="fo-btn" onclick="${btn.fn}" aria-label="${esc(btn.label)}"
      style="margin-top:15px;width:100%;min-height:50px;font-size:15px;font-weight:700">${esc(btn.label)}</button>
    ${sub ? `<div class="muted" style="font-size:11.5px;margin-top:9px;text-align:center">${esc(sub)}</div>` : ''}
    <div style="margin-top:9px;text-align:center"><button onclick="trAsk('進め方が分からない')"
      style="background:none;border:0;padding:12px 14px;min-height:44px;font-size:12px;color:var(--primary);text-decoration:underline;cursor:pointer">困ったときは質問する</button></div>
  </section>`;
}


/* その画面がいつ開くかを一言で。「未開放」だけだと、条件も見込みも分からない。 */
function opensAt(view) {
  const stages = (window.__stages || {});
  const ORDER = ['start', 'practice', 'pending', 'field'];
  const LABEL = { practice: 'STEP1合格後', pending: 'STEP3合格後', field: '営業解禁後' };
  for (const k of ORDER) {
    const v = (stages[k] || {}).views;
    if (v === null) return LABEL.field;               // 制限なし＝解禁後
    if (Array.isArray(v) && v.includes(view)) return LABEL[k] || '解禁後';
  }
  return '営業解禁後';
}

/* 受けられない理由を、誰が動けば解けるのかで書き分ける。
   「確認済みの問題が足りません」だけだと、自分の落ち度に見えて問い合わせもできない。 */
function blockedNote(n, g, av, d) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const wrap = (main, sub, btn) => `<div class="tr-why" style="max-width:280px;text-align:right">
    <div style="font-size:12px;color:#b45309;font-weight:700">${main}</div>
    ${sub ? `<div class="muted" style="font-size:11px;margin-top:2px">${sub}</div>` : ''}
    ${btn || ''}</div>`;
  // 管理者の準備待ち：本人は何もできない。問い合わせ先を出す。
  if (av && !av.ok) {
    return wrap('この段の問題がまだ足りません', `${av.have}/${av.need}問。用意ができると受けられます。`,
      `<button onclick="trAsk('教材が開かない')" style="margin-top:6px;padding:5px 11px;font-size:11.5px;border:1px solid #f59e0b;border-radius:9px;background:#fff;color:#b45309;font-weight:600;cursor:pointer">問い合わせる</button>`);
  }
  // 本人の段階
  if (g && g.reviewLeft) return wrap('先に復習を終えてください', `残り${g.reviewLeft}問。2回連続で正解すると卒業します。`,
    `<button onclick="trReview()" style="margin-top:6px;padding:11px 15px;min-height:44px;font-size:12.5px;border:1px solid var(--primary);border-radius:9px;background:var(--surface);color:var(--primary);font-weight:600;cursor:pointer">復習する</button>`);
  if (g && g.retryAt) {
    const m = Math.max(1, Math.ceil((Date.parse(g.retryAt) - Date.now()) / 60000));
    return wrap('再受験までお待ちください', `あと約${m}分。その間に教材を読み直してください。`,
      `<button onclick="trStudy(${n})" style="margin-top:6px;padding:11px 15px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">教材を読む</button>`);
  }
  return wrap(esc((g && g.why) || '受けられません'), '');
}

/* 研修の段に応じて、左のナビを開け閉めする。
   隠さずに鍵で見せるのは、次に何が待っているかが分かる方が前に進むため。
   押せてしまうと中身の無い画面に着地するので、押したら理由を出して研修へ戻す。 */
function applyStage() {
  const u = window.__user || {};
  const allowed = window.__allowedViews;          // null＝制限なし
  const owner = u.role === 'owner';
  /* 管理者専用の画面は、鍵つきでも並べない。
     新人に「研修管理」「配信プレビュー」が見えていると、
     いつか自分が使うものだと誤解する。owner以外には最初から無いものにする。 */
  const OWNER_ONLY = ['trainadmin', 'dispatch', 'admin', 'linkrep', 'reps', 'issues'];
  document.querySelectorAll('#leftbar .lb-item[data-nav]').forEach(el => {
    const v = el.getAttribute('data-nav');
    el.querySelectorAll('.lb-lock').forEach(x => x.remove());
    if (!owner && OWNER_ONLY.includes(v)) { el.style.display = 'none'; return; }
    el.style.display = '';
    const locked = !owner && Array.isArray(allowed) && !allowed.includes(v);
    el.classList.toggle('lb-locked', locked);
    if (locked) {
      const s = document.createElement('span');
      s.className = 'lb-lock'; s.textContent = opensAt(v);
      el.appendChild(s);
    }
  });
  // 上のヘッダーと下のタブにも同じ入口がある。左だけ閉めても素通りできてしまう。
  document.querySelectorAll('#topnav [data-nav], #botnav [data-nav]').forEach(el => {
    const v = el.getAttribute('data-nav');
    const locked = !owner && Array.isArray(allowed) && !allowed.includes(v);
    el.style.display = locked ? 'none' : '';
  });
  // タブが1つも残らない段では、帯ごと消す。空の白帯だけが毎画面の下に残ると、壊れて見える。
  const bn = document.getElementById('botnav');
  if (bn) {
    const live = [...bn.querySelectorAll('[data-nav]')].filter(el => el.style.display !== 'none').length;
    bn.style.display = live ? '' : 'none';
  }
}
/** その画面に入ってよいか。ダメなら理由を返す。 */
function viewAllowed(v) {
  const u = window.__user || {};
  if (u.role === 'owner') return true;
  const allowed = window.__allowedViews;
  return !Array.isArray(allowed) || allowed.includes(v);
}

/* ---------- 認証ゲート / ロール ---------- */
function applyRole(user) {
  const owner = !!(user && user.role === 'owner');
  document.querySelectorAll('[data-owner]').forEach(el => { el.style.display = owner ? '' : 'none'; });
  const nm = document.getElementById('lbName'), rl = document.getElementById('lbRole');
  if (nm) nm.textContent = user ? (user.name || '') : '';
  if (rl) rl.textContent = user ? (owner ? '管理者' : '営業') : '';
}
async function boot() {
  const { user } = await API.me(); window.__user = user;
  try { const h = await API.health(); window.__lineReady = !!h.lineLoginReady; window.__audioPurge = !!h.audioPurge; window.__consentVersion = h.consentVersion || ''; window.__botReady = !!h.botApiReady;
    // AI先生がつながるか。未設定なら教材画面に「設定が必要」と出す（ダミー回答は出さない）。
    window.__senseiReady = !!(h.sensei && h.sensei.ready && (h.sensei.grader || {}).ok !== false);
    window.__senseiWhy = ((h.sensei || {}).grader || {}).why || ''; }
  catch { window.__lineReady = false; window.__audioPurge = false; window.__botReady = false; }
  try { window.__model = await API.getModel(); } catch { window.__model = null; }
  try { window.__consent = user ? await API.getConsent() : { ok: false }; } catch { window.__consent = { ok: false }; }
  document.body.classList.toggle('logged-out', !user);
  applyRole(user);
  if (!user) { currentView = 'login'; render(); return; }
  if (user.role !== 'owner') { const { submission } = await API.myLatest(); window.__mySubmission = submission; }
  const allowed = ['today', 'field', 'academy', 'league', 'me', 'training', 'trainadmin', 'dispatch', 'home', 'upload', 'report', 'submit', 'issues', 'reps', 'admin', 'log', 'linkrep', 'cyzen', 'compliance', 'ranking', 'roleplay', 'terakoya', 'apocoach'];
  // 管理者専用の画面。別の人でログインし直した時にそのまま残ると、
  // 中身の出ない空の管理画面に着地してしまう（データはサーバが401で止める）。
  const ownerOnly = ['trainadmin', 'dispatch', 'log', 'linkrep', 'cyzen', 'compliance', 'apocoach', 'admin', 'reps', 'issues'];
  // 描ける画面かどうかも見る。名前だけ残って VIEWS に無いと、枠だけ出て中身が来ない。
  if (!allowed.includes(currentView) || currentView === 'login' || !VIEWS[currentView]) currentView = 'today';
  if (user.role !== 'owner' && ownerOnly.includes(currentView)) currentView = 'today';
  // 新人はこのアプリの研修から始める。営業解禁されるまでは研修を最初に出す。
  window.__allowedViews = null; window.__stageInfo = null;
  if (user.role !== 'owner') {
    try {
      const t = await API.trainingOverview();
      window.__cert = t.cert;
      window.__stages = t.stages || {};
      const st = (t.stages || {})[t.stage] || null;
      window.__stageInfo = st ? { key: t.stage, ...st } : null;
      window.__allowedViews = st ? st.views : null;      // null＝制限なし（営業解禁）
      if (t.cert && t.cert.status !== 'cleared') currentView = 'training';
    } catch (e) { window.__cert = null; }
  }
  applyStage();
  nav(currentView);
  loadCurri();                 // 左の商材別カリキュラム（読めるかどうかを含めて作る）
  loadMakers();                // 左のメーカー早見（同じく、読める段のぶんだけ中身が入る）
  updateSync();
  updateBell();
  if (!window.__bellTimer) window.__bellTimer = setInterval(updateBell, 60000);
}
/* ============================================================
   Rumina Field OS — Today / Field / Academy / League / 右レール / テーマ
   ============================================================ */
function initTheme() {
  let t = null; try { t = localStorage.getItem('fo-theme'); } catch {}
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', cur);
  try { localStorage.setItem('fo-theme', cur); } catch {}
}
window.toggleTheme = toggleTheme;

/* 円形プログレス（達成率） */
function ring(pct, big) {
  const p = Math.max(0, Math.min(100, Math.round(pct))), r = 34, c = 2 * Math.PI * r, off = c * (1 - p / 100);
  return `<svg width="92" height="92" viewBox="0 0 92 92" style="flex:none">
    <circle cx="46" cy="46" r="${r}" fill="none" stroke="var(--border)" stroke-width="8"/>
    <circle cx="46" cy="46" r="${r}" fill="none" stroke="var(--primary)" stroke-width="8" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 46 46)"/>
    <text x="46" y="50" text-anchor="middle" font-size="${big || 20}" font-weight="700" fill="var(--text)" class="num">${p}%</text>
  </svg>`;
}
const foGreet = () => { const h = new Date().getHours(); return h < 11 ? 'GOOD MORNING' : h < 17 ? 'こんにちは' : 'お疲れさまです'; };

/* ---------- TODAY（中央フィード） ---------- */
/* ---- Hero の帯（研修とTodayの最上部） ----
   アプリの顔。ただし新人は「今日やること」の押しボタンに早く届く必要があるので、
   高さは抑える。左の暗い余白に名前と一言を載せる。
   画像の中では文字を焼かず、HTMLで重ねる（文言を直すのに画像を作り直さなくて済む）。 */
function heroBand(sub) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const u = window.__user || {};
  const h = new Date().getHours();
  const greet = h < 11 ? 'おはようございます' : h < 18 ? 'おつかれさまです' : 'おつかれさまでした';
  return `<section class="rumina-band" aria-label="Rumina Field OS">
    <div class="rb-txt">
      <div class="rb-sub">RUMINA FIELD OS</div>
      <div class="rb-ttl">${esc(u.name ? u.name + 'さん、' + greet : 'Rumina Field OS')}</div>
      <div class="rb-lead">${esc(sub || '甘やかさない。だが必ず勝たせる。')}</div>
    </div>
  </section>`;
}

function viewToday() {
  return `${heroBand('今日の数字と、みんなとの差を見る。')}<div id="certBar"></div><div id="askRec"></div><div class="space-y-3.5" id="todayWrap"><div class="fo-card" style="padding:20px" class="muted">読み込み中…</div></div>`;
}

/* トップ＝今日の数字と、みんなとの差。
   自分の訪問・アポ・歩いた距離を、今日動いているみんなの平均と並べ、
   足りない分を出す。夕方以降は録音の提出を前に出す。 */
/* 未解禁の人には、Todayの一番上で研修へ戻す。 */
function renderCertBar() {
  const el = document.getElementById('certBar'); if (!el) return;
  const c = window.__cert; if (!c || c.status === 'cleared') { el.innerHTML = ''; return; }
  const msg = c.status === 'suspended' ? `営業が停止中です（${String(c.suspendedReason || '').replace(/</g, '&lt;')}）。再認定するまで現場に出ないこと。`
    : c.status === 'pending' ? 'STEP4まで合格。上長の承認を待っています。'
    : 'まだ営業解禁されていません。研修を終えてから現場に出ること。';
  const col = c.status === 'suspended' ? '#e11d48' : '#b45309';
  el.innerHTML = `<div style="margin:0 0 14px;padding:12px 14px;border:1px solid ${col};border-radius:12px;background:${c.status === 'suspended' ? 'rgba(225,29,72,.05)' : 'rgba(245,158,11,.06)'};display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <div style="flex:1;min-width:200px;font-size:13px;color:${col};font-weight:700">${msg}</div>
    <button class="fo-btn" style="padding:7px 14px;font-size:12.5px;flex:none" onclick="nav('training')">研修へ</button>
  </div>`;
}

async function loadTodayFocus() {
  renderCertBar();
  const el = document.getElementById('askRec'); if (!el) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const [mine, g, dc] = await Promise.all([
    API.recMine().catch(() => null),
    API.todayGap().catch(() => null),
    API.coachDrill().catch(() => null),
  ]);
  const drill = dc && dc.drill;
  const evening = new Date().getHours() >= 16;
  const done = !!(mine && mine.submitted);

  // 指標：自分 / あるべき姿(上位2%) / あと。みんなの平均は文脈として小さく添える。
  const cell = (label, mineV, topV, teamV, unit, shortV, note) => {
    if (topV == null && teamV == null) return '';
    const target = topV;                     // 目標を置かない軸(距離)は topV=null で「あるべき姿」を出さない
    const has = mineV != null;
    const ok = has && target != null && shortV === 0;
    return `<div style="flex:1;min-width:130px;padding:12px 14px;border:1px solid ${ok ? 'var(--primary)' : 'var(--border)'};border-radius:14px;background:var(--surface);text-align:left">
      <div class="muted" style="font-size:11px;font-weight:700">${label}</div>
      <div style="display:flex;align-items:baseline;gap:6px;margin-top:2px">
        <span style="font-size:24px;font-weight:700;color:var(--text)" class="num">${has ? mineV : '—'}</span>
        <span class="muted" style="font-size:11px">${unit}</span></div>
      ${target != null ? `<div style="font-size:11.5px;margin-top:2px;color:#b45309;font-weight:700">あるべき姿 ${target}${unit}</div>` : ''}
      ${teamV != null ? `<div class="muted" style="font-size:10.5px">みんなの平均 ${teamV}${unit}</div>` : ''}
      <div style="font-size:12.5px;font-weight:700;margin-top:4px;color:${target == null ? 'var(--muted)' : !has ? 'var(--muted)' : ok ? 'var(--primary)' : '#e11d48'}">
        ${target == null ? (note || '参考値') : !has ? '記録待ち' : ok ? '届いています' : `あと ${shortV}${unit}`}</div>
    </div>`;
  };

  let board = '';
  if (g && g.ready && g.team && g.team.people) {
    const me = g.me || {}, t = g.team, tp = g.top || {}, gl = g.goal || {}, sh = g.shortTop || {};
    const f = g.focus;
    const rungAction = (f && f.rung === '行動量')
      ? `<button onclick="nav('field')" style="flex:none;padding:8px 16px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:12.5px;cursor:pointer">1日を振り返る</button>`
      : `<button onclick="${drill ? 'startTalkDrill(window.__todayDrill)' : "nav('roleplay')"}" style="flex:none;padding:8px 16px;border-radius:999px;border:0;background:var(--primary);color:var(--on-primary,#fff);font-size:12.5px;font-weight:700;cursor:pointer">${drill ? 'この課題でロープレ' : 'ロープレで練習'}</button>`;
    if (drill) window.__todayDrill = drill;

    board = `<div style="max-width:680px;margin:16px auto 0">
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${cell('訪問', g.found ? me.visits : null, gl.visits, t.visits, '件', sh.visits)}
        ${cell('アポ', g.found ? me.apo : null, gl.apo, t.apo, '件', sh.apo)}
        ${cell('歩いた距離', (g.found && me.walkKm != null) ? me.walkKm : null, gl.walkKm, t.walkKm, 'km', sh.walkKm, '目標は置かない')}
      </div>
      ${g.best ? `<div style="margin-top:12px;padding:11px 14px;border:1px solid #f59e0b;border-radius:14px;background:rgba(245,158,11,.06);text-align:left">
        <div style="font-size:11px;font-weight:700;color:#b45309">あるべき姿＝この人の1日</div>
        <div style="font-size:13.5px;font-weight:700;color:var(--text);margin-top:2px">${esc(g.best.name)}さん</div>
        <div class="muted" style="font-size:12px;margin-top:2px">直近30日で アポ ${g.best.apo}件。1日あたり 訪問 ${g.best.visitsPerDay}件・アポ ${g.best.apoPerDay}件${g.best.apoRate != null ? `（アポ率 ${g.best.apoRate}%）` : ''}</div>
      </div>` : ''}
      ${f ? `<div style="margin-top:12px;padding:12px 14px;border:1px solid var(--border);border-radius:14px;background:var(--surface-2);text-align:left">
        <div style="font-size:12px;font-weight:700;color:var(--text)">この差を埋めるのは　<span style="color:var(--primary)">${esc(f.rung)}</span></div>
        <div class="muted" style="font-size:12px;margin-top:3px">${esc(f.why)}</div>
        ${drill && f.rung === 'トーク' ? `<div style="font-size:12.5px;color:var(--text);margin-top:5px">直す所：<b>${esc(drill.title)}</b></div>` : ''}
        <div style="margin-top:9px">${rungAction}</div>
      </div>` : ''}
      <div class="muted" style="font-size:11px;margin-top:8px">あるべき姿＝${g.best ? `${esc(g.best.name)}さんの1日（直近30日の平均）。量ではなく決める率で追う` : '上位2%の水準'} ・ 歩いた距離はGPSの記録が粗いため目標を置いていません ・ みんなの平均＝${esc(g.date)}に動いている${t.people}人</div>
    </div>`;
  }

  const chip = (label, onclick) => `<button onclick="${onclick}" style="flex:none;padding:8px 16px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:13px;cursor:pointer">${label}</button>`;
  const primary = (label, onclick) => `<button onclick="${onclick}" style="flex:none;padding:11px 22px;border-radius:999px;border:0;background:var(--primary);color:var(--on-primary,#fff);font-size:14px;font-weight:700;cursor:pointer">${label}</button>`;

  let head, sub, actions;
  if (done) {
    head = '今日の録音、受け取りました';
    sub = '崩れた所と明日の言い方は、朝までにまとめておきます。';
    actions = primary('講評を見る', "nav('me')") + chip('ロープレで練習', "nav('roleplay')");
  } else if (evening) {
    head = '今日の録音、出せた？';
    sub = '出しておけば、明日の朝には直す所が分かる。';
    actions = primary('今日の録音を出す', "nav('upload')") + chip('ロープレで練習', "nav('roleplay')");
  } else {
    head = '今日の数字';
    sub = '';
    actions = primary('今日の録音を出す', "nav('upload')") + chip('ロープレで練習', "nav('roleplay')") + chip('1日を振り返る', "nav('field')");
  }

  el.innerHTML = `<div style="padding:30px 16px 20px;text-align:center">
    <div style="font-size:25px;font-weight:600;letter-spacing:-.01em;color:var(--text);line-height:1.45">${esc(head)}</div>
    ${sub ? `<div class="muted" style="font-size:13px;margin-top:8px">${esc(sub)}</div>` : ''}
    ${board}
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px">${actions}</div>
  </div>`;
}
async function loadToday() {
  const wrap = document.getElementById('todayWrap'); if (!wrap) return;
  loadTodayFocus();
  const u = window.__user || {};
  const d = await API.today() || {};
  window.__dash = d;
  const today = d.today, cz = d.cyzen, tr = d.trend, mo = d.momentum, streak = d.streak || 0;
  const tv = today ? today.visits : 0, ta = today ? today.apo : 0;
  const workH = today && today.workStart && today.workEnd
    ? ((Date.parse(today.workEnd.replace(' ', 'T')) - Date.parse(today.workStart.replace(' ', 'T'))) / 3600000) : null;
  const score = mo && mo.score != null ? mo.score : null;

  const hero = `<div class="fo-card" style="padding:20px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
      <div>
        <div class="muted" style="font-size:12px;font-weight:700;letter-spacing:.04em">${foGreet()}, ${u.name || ''}さん</div>
      </div>
      ${score != null ? `<div style="text-align:right"><div class="muted" style="font-size:10px;font-weight:700;letter-spacing:.06em">MOMENTUM</div>
        <div style="font-size:30px;font-weight:700;color:var(--primary);line-height:1" class="num">${score}</div>
        <div class="muted" style="font-size:10px">${mo.confidence === 'low' ? '（データ少・暫定）' : '/ 1000'}</div></div>` : ''}
    </div>
    <div style="display:flex;gap:20px;align-items:center;margin-top:16px;flex-wrap:wrap">
      <div style="display:grid;grid-template-columns:repeat(4,auto);gap:14px 22px">
        ${foStat('訪問', `${tv}`, '件')}
        ${foStat('アポ', `${ta}`, '件')}
        ${foStat('稼働', workH != null ? workH.toFixed(1) : '—', workH != null ? 'h' : '')}
        ${foStat('連続', streak, '日')}
      </div>
    </div>
    ${today ? '' : `<div style="margin-top:16px"><span class="muted" style="font-size:13px">今日の記録はこれからです。回った分だけここに積み上がります。</span></div>`}
    <div class="muted" style="font-size:11px;margin-top:10px">${today && today.date ? today.date + ' の実績' : ''}${today ? ` ・ <span onclick="nav('field')" style="color:var(--primary);cursor:pointer">1日を振り返る →</span>` : ''}</div>
  </div>`;

  const coachCard = d.aiCoach ? `<div class="fo-card" style="padding:16px">
    <div style="display:flex;gap:8px;align-items:center"><span class="fo-chip">AIコーチ</span><span class="muted" style="font-size:10px">${d.aiCoach.source === 'rule' ? '' : 'Vertex AI'}</span></div>
    <div style="font-size:14px;margin-top:10px;line-height:1.6;color:var(--text)">${d.aiCoach.text}</div>
    <div class="muted" style="font-size:11px;margin-top:6px">根拠：${d.aiCoach.evidence || ''}</div>
    ${d.aiCoach.module ? `<div style="margin-top:10px"><button class="fo-btn ghost" style="padding:6px 12px;font-size:12px" onclick="nav('academy')">推奨教材へ</button></div>` : ''}
  </div>` : '';

  let perf = '';
  if (tr && tr.deltaVpd > 0) perf = foPost('perf-' + (u.name || ''), `${u.name || 'あなた'}さん、今週は伸びています`, `今週の訪問/日 <b class="num">${tr.recVpd}</b> 件（先週 ${tr.priVpd} → ${tr.growth == null ? 'NEW' : '+' + tr.growth + '%'}）`, null);
  else if (cz) perf = foPost('perf-' + (u.name || ''), `直近${cz.periodDays}日の実績`, `訪問 <b class="num">${cz.visits}</b>件（${cz.visitsPerDay}件/日）・ アポ <b class="num">${cz.apo}</b>件 ・ 稼働 <b class="num">${cz.days}</b>日`, null);

  wrap.innerHTML = hero + composerHtml() + coachCard + '<div id="growNews"></div>' + perf + '<div id="mgrPosts"></div>';
  loadPosts();
  loadGrowNews();
}

/* 伸びている人のニュース。実名で出すのは**伸びた人だけ**（下がった人は出さない）。
   直近7日とその前7日で訪問/日が伸びた人を、伸び幅の大きい順に。 */
async function loadGrowNews() {
  const box = document.getElementById('growNews'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let t; try { t = await API.cyzenTrends(); } catch (e) { return; }
  if (!t || !t.ready) return;
  // 伸びた人だけ。前週に稼働が無い人は比較にならないので出さない。
  const up = (t.rows || []).filter(r => r.name && r.priVpd > 0 && r.deltaVpd > 0).slice(0, 5);
  if (!up.length) { box.innerHTML = ''; return; }
  const items = up.map((r, i) => `<div style="display:flex;align-items:center;gap:10px;padding:9px 0${i ? ';border-top:1px solid var(--border)' : ''}">
      <span style="width:22px;height:22px;border-radius:50%;background:var(--primary-soft);color:var(--primary);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none">${i + 1}</span>
      <div style="min-width:0;flex:1">
        <div style="font-size:13.5px;font-weight:700;color:var(--text)">${esc(r.name)}</div>
        <div class="muted" style="font-size:11.5px">訪問 ${r.recVpd}件/日（先週 ${r.priVpd}件）${r.recApo ? ` ・ アポ${r.recApo}件` : ''}</div>
      </div>
      <span style="color:var(--primary);font-weight:700;font-size:13px;flex:none">+${r.deltaVpd}件/日</span>
    </div>`).join('');
  box.innerHTML = `<div class="fo-card" style="padding:16px">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
      <div style="font-size:14px;font-weight:700;color:var(--text)">今週のびた人</div>
      <span class="muted" style="font-size:11px">直近7日とその前の7日${t.anchor ? ' ・ ' + esc(t.anchor) + '基準' : ''}</span></div>
    <div style="margin-top:6px">${items}</div>
  </div>`;
}

/* 上長投稿（owner=作成、全員=閲覧・リアクション・既読） */
function composerHtml() {
  if (!(window.__user && window.__user.role === 'owner')) return '';
  return `<div class="fo-card" style="padding:14px 16px">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><span class="fo-chip">上長から配信</span>
      <select id="pgType" class="fo-btn ghost" style="padding:5px 10px;font-size:12px">
        <option value="notice">重要連絡</option><option value="focus">今日の重点</option><option value="success">成功事例</option><option value="talk">営業トーク</option><option value="product">商品アップデート</option><option value="compliance">コンプラ</option></select>
      <label style="font-size:12px;display:flex;align-items:center;gap:4px;margin-left:auto"><input type="checkbox" id="pgImp"> 重要(既読管理)</label></div>
    <input id="pgTitle" placeholder="タイトル" style="width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:14px;color:var(--text)">
    <textarea id="pgBody" rows="2" placeholder="本文" style="width:100%;margin-top:8px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:13px;color:var(--text)"></textarea>
    <div style="margin-top:8px;text-align:right"><button class="fo-btn" style="padding:7px 16px;font-size:13px" onclick="submitPost()">配信する</button></div>
  </div>`;
}
async function submitPost() {
  const type = document.getElementById('pgType').value, title = document.getElementById('pgTitle').value, body = document.getElementById('pgBody').value, important = document.getElementById('pgImp').checked;
  if (!title && !body) return;
  try { await API.addPost({ type, title, body, important }); document.getElementById('pgTitle').value = ''; document.getElementById('pgBody').value = ''; loadPosts(); } catch (e) { alert(e.message); }
}
window.submitPost = submitPost;
const POST_LABEL = { notice: '重要連絡', focus: '今日の重点', success: '成功事例', talk: '営業トーク', product: '商品アップデート', compliance: 'コンプラ' };
async function loadPosts() {
  const box = document.getElementById('mgrPosts'); if (!box) return;
  const posts = await API.getPosts();
  const owner = window.__user && window.__user.role === 'owner';
  box.innerHTML = posts.map(p => {
    if (p.important) API.markRead(p.id);
    const rc = p.reactions || { by: {}, total: 0 };
    const reacts = ['称賛', '良い動き', '学びになった'].map(k => `<button class="fo-btn ghost" style="padding:6px 12px;font-size:12px;${p.myReaction === k ? 'color:var(--primary);border-color:var(--primary)' : ''}" onclick="doReact('${p.id}','${k}')">${k}${rc.by[k] ? ' ' + rc.by[k] : ''}</button>`).join('');
    return `<div class="fo-card" style="padding:16px;margin-top:14px" data-post="${p.id}">
      <div style="display:flex;gap:8px;align-items:center"><span class="fo-chip" style="font-size:11px">${POST_LABEL[p.type] || 'お知らせ'}</span>
        ${p.important ? '<span class="fo-chip" style="font-size:11px;background:transparent;color:var(--danger);border:1px solid var(--danger)">重要</span>' : ''}
        <span class="muted" style="font-size:11px;margin-left:auto">${p.author} ・ ${(p.createdAt || '').replace('T', ' ').slice(5, 16)}</span>
        ${owner ? `<button class="tn-ico" style="width:26px;height:26px" onclick="delPost('${p.id}')" title="削除">✕</button>` : ''}</div>
      ${p.title ? `<div style="font-size:15px;font-weight:700;margin-top:8px;color:var(--text)">${(p.title || '').replace(/</g, '&lt;')}</div>` : ''}
      ${p.body ? `<div style="font-size:14px;margin-top:6px;line-height:1.6;color:var(--text);white-space:pre-wrap">${(p.body || '').replace(/</g, '&lt;')}</div>` : ''}
      <div style="display:flex;gap:6px;margin-top:12px;border-top:1px solid var(--border);padding-top:10px;flex-wrap:wrap;align-items:center">${reacts}
        <button class="fo-btn ghost" style="padding:6px 12px;font-size:12px" onclick="toggleComments('${p.id}')">コメント${p.commentCount ? ' ' + p.commentCount : ''}</button>
        ${owner && p.important ? `<span class="muted" style="font-size:11px;margin-left:auto;align-self:center">既読 ${p.readCount ?? 0}名</span>` : ''}</div>
      <div id="cm-${p.id}" data-open="0"></div>
    </div>`;
  }).join('');
}
async function doReact(id, kind) { await API.react(id, kind); API.track('feed_reaction_added'); loadPosts(); }
async function delPost(id) { if (confirm('この投稿を削除しますか？')) { await API.deletePost(id); loadPosts(); } }
window.doReact = doReact; window.delPost = delPost;


function goalBar(label, val, target, unit) {
  const pct = target ? Math.min(100, Math.round(val / target * 100)) : 0;
  const over = val >= target;
  return `<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;font-size:12.5px"><span style="color:var(--text)">${label}</span><span class="num" style="color:${over ? 'var(--primary)' : 'var(--text)'}">${val}<span class="muted"> / ${target}${unit}</span></span></div>
    <div style="height:8px;border-radius:5px;background:var(--surface-2);margin-top:4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--primary)"></div></div></div>`;
}


/* ---------- MY PERFORMANCE（/me） ---------- */
function viewMePerf() { return `<div id="mePerf"><div class="fo-card muted" style="padding:20px">読み込み中…</div></div>`; }
async function loadMePerf() {
  const wrap = document.getElementById('mePerf'); if (!wrap) return;
  const d = await API.dashboard() || {}; window.__dash = d;
  const u = window.__user || {}; const mo = d.momentum, cz = d.cyzen;
  const PL = { goal: '訪問の量（トップ比）', conversion: 'アポ・成約への転換', continuity: '稼働の継続', learning: '学習・ロープレ', report: '報告品質' };
  const bars = mo && mo.parts ? Object.keys(PL).map(k => {
    const v = Math.round((mo.parts[k] || 0) * 100), w = mo.weights[k];
    return `<div style="margin-top:10px"><div style="display:flex;justify-content:space-between;font-size:12.5px"><span style="color:var(--text)">${PL[k]} <span class="muted">・重み${w}%</span></span><span class="num" style="color:var(--text)">${v}%</span></div>
      <div style="height:8px;border-radius:5px;background:var(--surface-2);margin-top:4px;overflow:hidden"><div style="height:100%;width:${v}%;background:var(--primary)"></div></div></div>`;
  }).join('') : '<div class="muted" style="font-size:13px">Momentumの算出に十分なデータがありません。</div>';

  const moCard = `<div class="fo-card" style="padding:20px">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><div style="font-size:15px;font-weight:700;color:var(--text)">Momentum Score</div>
      <div class="muted" style="font-size:11px">式 v${mo && mo.weights ? mo.weights.version : '—'}</div></div>
    <div style="font-size:40px;font-weight:700;color:var(--primary);line-height:1.1;margin-top:6px" class="num">${mo && mo.score != null ? mo.score : '—'}<span class="muted" style="font-size:14px;font-weight:500"> / 1000</span></div>
    ${mo && mo.confidence === 'low' ? '<div class="muted" style="font-size:11px">※データが少なく暫定値です</div>' : ''}
    ${bars}
    ${u.role === 'owner' ? `<div style="margin-top:14px;text-align:right"><button class="fo-btn ghost" style="padding:6px 12px;font-size:12px" onclick="openWeights()">重みを設定</button></div>` : ''}
  </div>`;

  const statCard = cz ? `<div class="fo-card" style="padding:16px;margin-top:14px">
    <div style="font-weight:700;color:var(--text)">直近${cz.periodDays}日</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:12px">
      ${foStat('訪問', cz.visits, '件')}${foStat('訪問/日', cz.visitsPerDay, '')}${foStat('アポ', cz.apo, '件')}${foStat('連続', d.streak, '日')}</div>
  </div>` : '';

  const xpCard = `<div class="fo-card" style="padding:16px;margin-top:14px">
    <div style="display:flex;justify-content:space-between;align-items:center"><div style="font-weight:700;color:var(--text)">学習</div><div class="fo-chip">${d.xp || 0} XP</div></div>
    <div class="muted" style="font-size:12px;margin-top:8px">${d.dueReviews ? `復習期限 ${d.dueReviews}件` : '復習期限はありません'}</div>
    <div style="margin-top:10px"><button class="fo-btn" style="padding:7px 14px;font-size:13px" onclick="nav('academy')">Academyへ</button></div>
  </div>`;

  const recCard = `<div class="fo-card" style="padding:16px;margin-top:14px"><div style="font-weight:700;color:var(--text)">録音の振り返り</div>
    <div class="muted" style="font-size:12px;margin-top:6px">${window.__mySubmission ? '直近の講評があります' : 'まだ録音の記録がありません'}</div>
    <div style="margin-top:10px;display:flex;gap:8px"><button class="fo-btn ghost" style="padding:7px 14px;font-size:13px" onclick="nav('upload')">録音を出稿</button>${window.__mySubmission ? `<button class="fo-btn" style="padding:7px 14px;font-size:13px" onclick="nav('report')">レポート</button>` : ''}</div></div>`;

  // 一日のトークコーチ（中身は非同期で差し込む）
  const dayCard = `<div class="fo-card" style="padding:16px;margin-top:14px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="font-weight:700;color:var(--text)">一日のトークコーチ</div>
      <select id="dcDate" class="fo-chip" style="padding:5px 10px;font-size:12px" onchange="loadDayCoach(this.value)"></select>
    </div>
    <div class="muted" style="font-size:12px;margin-top:6px">その日の録音を全部読んで、崩れている局面と直し方を出します。</div>
    <div id="dcBody" style="margin-top:12px"><div class="muted" style="font-size:13px">読み込み中…</div></div>
  </div>`;

  wrap.innerHTML = `${h1('My Performance')}<div id="portalCard" class="mb-4"></div><div id="weekMove" class="mb-4"></div>${moCard}${dayCard}${statCard}`
    + `<div id="terakoyaCard" style="margin-top:14px"></div><div id="diaryCard" style="margin-top:14px"></div>${xpCard}${recCard}`;
  loadDayCoach();
  // マイページから移した3カード（本人確認・寺子屋・日記）。器を描いてから読み込む。
  loadPortalProfile(); loadTerakoya(); loadWeekMove();
}

/* 先週からの動き（本人ぶん）。上がっても下がっても事実を出し、次の一手を添える。 */
async function loadWeekMove() {
  const box = document.getElementById('weekMove'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d; try { d = await API.weeklyMine(); } catch (e) { return; }
  if (!d.ready || !d.found || !d.comparable) { box.innerHTML = ''; return; }
  const up = d.dir === 'up', down = d.dir === 'down';
  const col = up ? 'var(--primary)' : down ? '#e11d48' : 'var(--muted)';
  const mark = up ? '▲' : down ? '▼' : '→';
  const head = up ? '先週より増えています' : down ? '先週より減っています' : '先週と同じくらいです';
  const next = up ? 'この動きはそのまま続けてください。'
    : down ? `まずは1日あと${Math.max(1, Math.ceil(d.priVpd - d.recVpd))}件、戻すところから。`
    : (d.median != null && d.recVpd < d.median ? `チームの中央値は${d.median}件です。あと${Math.ceil(d.median - d.recVpd)}件上げられると景色が変わります。` : 'この調子で続けてください。');
  box.innerHTML = `<div class="fo-card" style="padding:16px">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
      <div style="font-weight:700;color:var(--text)">先週からの動き</div>
      <span class="muted" style="font-size:11px">直近7日とその前の7日${d.anchor ? ' ・ ' + esc(d.anchor) + '基準' : ''}</span></div>
    <div style="display:flex;align-items:baseline;gap:10px;margin-top:10px;flex-wrap:wrap">
      <span style="font-size:22px;font-weight:700;color:${col}">${mark} ${d.deltaVpd > 0 ? '+' : ''}${d.deltaVpd}<span style="font-size:12px;font-weight:500">件/日</span></span>
      <span style="font-size:13px;color:var(--text)">${esc(head)}</span></div>
    <div class="muted" style="font-size:12px;margin-top:4px">訪問 ${d.recVpd}件/日（先週 ${d.priVpd}件）・稼働 ${d.recDays}日${d.recApo ? ` ・ アポ${d.recApo}件` : ''}${d.median != null ? ` ・ チーム中央値 ${d.median}件` : ''}</div>
    <div style="font-size:13px;color:var(--text);margin-top:8px">${esc(next)}</div>
  </div>`;
}

/* 一日のトークコーチ：判定（決定論）＋指導文（AI・参考）を描画する。 */
async function loadDayCoach(date) {
  const body = document.getElementById('dcBody'); if (!body) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  body.innerHTML = '<div class="muted" style="font-size:13px">その日のトークを読み込んでいます…（少し時間がかかります）</div>';
  let d;
  try { d = await API.dayCoach(date); }
  catch (e) { body.innerHTML = `<div style="font-size:13px;color:var(--danger,#e11d48)">${esc(e.message)}</div>`; return; }

  const sel = document.getElementById('dcDate');
  if (sel && d.days && d.days.length) {
    sel.innerHTML = d.days.map(x => `<option value="${x}"${x === d.date ? ' selected' : ''}>${x}</option>`).join('');
    sel.style.display = '';
  } else if (sel) { sel.style.display = 'none'; }

  if (d.empty || !d.facts) { body.innerHTML = `<div class="muted" style="font-size:13px">${esc(d.error || 'この日の記録がありません。')}</div>`; return; }
  const f = d.facts, c = d.coach;

  const num = (v, u) => `<b class="num" style="color:var(--text)">${v}</b><span class="muted" style="font-size:11px">${u}</span>`;
  const head = `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;font-size:13px">
    <div>訪問 ${num(f.totalPings, '件')}</div><div>在宅 ${num(f.homeCount, '件')}</div>
    <div>会話 ${num(f.convCount, '件')}</div><div>アポ ${num(f.apoCount, '件')}</div></div>`;

  const phaseRows = f.phases.map(p => {
    const col = p.rate >= 60 ? 'var(--primary)' : p.rate >= 30 ? '#f59e0b' : '#e11d48';
    return `<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;font-size:12.5px">
      <span style="color:var(--text)">${p.id}${esc(p.phase)}${p.req ? '<span class="muted" style="font-size:10.5px"> ※必須</span>' : ''}</span>
      <span class="num" style="color:${col}">${p.done}/${p.of}・${p.rate}%<span class="muted" style="font-size:10.5px;font-weight:400">・${esc(p.baseLabel || '')}</span></span></div>
      <div style="height:7px;border-radius:4px;background:var(--surface-2);margin-top:3px;overflow:hidden"><div style="height:100%;width:${p.rate}%;background:${col}"></div></div></div>`;
  }).join('');

  const wLabel = { press: '粘れる', once: '1回だけ', stop: '引く' };
  const wCol = { press: 'var(--primary)', once: '#f59e0b', stop: '#e11d48' };
  const objRows = (f.objections || []).map(o => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;margin-top:6px">
    <span style="color:var(--text)">「${esc(o.label)}」<span class="muted">・切り返し ${o.pressed}/${o.count}</span></span>
    <span style="color:${wCol[o.worth]};font-weight:700">${wLabel[o.worth]}</span></div>`).join('')
    || '<div class="muted" style="font-size:12.5px;margin-top:6px">断りの記録はありません。</div>';

  // 危ない言い回し（辞書による検出＝要確認）。成績より先に見せる。
  const rk = f.risks || { items: [], high: 0, mid: 0 };
  const riskHtml = rk.items.length ? `<div style="margin-top:14px;border:1px solid ${rk.high ? '#e11d48' : '#f59e0b'};border-radius:12px;padding:12px;background:${rk.high ? 'rgba(225,29,72,.05)' : 'rgba(245,158,11,.06)'}">
      <div style="font-size:12.5px;font-weight:700;color:${rk.high ? '#e11d48' : '#b45309'}">危ない言い回し${rk.high ? `　重いもの ${rk.high}件` : ''}</div>
      ${rk.items.map(r => `<div style="margin-top:8px">
        <div style="font-size:12.5px;font-weight:700;color:var(--text)">${esc(r.label)}
          <span class="muted" style="font-weight:400;font-size:11px">・${esc(r.law)}・${r.count}回</span>
          <span style="font-size:10.5px;font-weight:700;color:${r.level === 'high' ? '#e11d48' : '#b45309'};margin-left:4px">${r.level === 'high' ? '重い' : '要注意'}</span></div>
        <div class="muted" style="font-size:11.5px;margin-top:2px">「${esc(r.quotes[0])}」</div>
        <div style="font-size:12.5px;color:var(--text);margin-top:2px">${esc(r.why)}</div>
        <div style="font-size:12.5px;color:var(--text);margin-top:2px"><b>こう言う：</b>${esc(r.instead)}</div>
      </div>`).join('')}
      <div class="muted" style="font-size:10.5px;margin-top:8px">※ 言い回しの検出です。違反かどうかの判断は人がしてください。</div>
    </div>` : '';

  const lossBits = [];
  if (f.gaveUpEarly) lossBits.push(`<div style="font-size:12.5px;color:#e11d48;margin-top:8px"><b>粘れる断りで引いた：${f.gaveUpEarly}件</b> — 今日いちばんの取りこぼし。</div>`);
  if (f.pushedTooFar) lossBits.push(`<div style="font-size:12.5px;color:#e11d48;margin-top:4px"><b>引くべき断りに粘った：${f.pushedTooFar}件</b> — 時間の浪費で、明確な拒絶なら再勧誘は法令違反。</div>`);

  const listOf = (title, arr) => (arr && arr.length)
    ? `<div style="margin-top:12px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">${title}</div>
       <ul style="margin:4px 0 0 18px;font-size:13px;color:var(--text)">${arr.map(x => `<li style="margin-top:3px">${esc(x)}</li>`).join('')}</ul></div>` : '';

  const coachHtml = c ? `
    ${c.summary ? `<div style="font-size:13.5px;color:var(--text);margin-top:12px">${esc(c.summary)}</div>` : ''}
    ${(c.mistakes || []).length ? `<div style="margin-top:12px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">今日の間違いと、正しい言い方</div>
      ${c.mistakes.map(m => `<div style="border-left:3px solid #e11d48;padding:6px 0 6px 10px;margin-top:8px">
        <div class="muted" style="font-size:12px">「${esc(m.scene)}」</div>
        <div style="font-size:12.5px;color:#e11d48;margin-top:2px">${esc(m.wrong)}</div>
        <div style="font-size:13px;color:var(--text);margin-top:3px"><b>こう言う：</b>${esc(m.right)}</div></div>`).join('')}</div>` : ''}
    ${(c.fixes || []).length ? `<div style="margin-top:12px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">トークの修正</div>
      ${c.fixes.map(x => `<div style="margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--surface-2)">
        <div style="font-size:12px;font-weight:700;color:var(--text)">${esc(x.phase)}</div>
        <div class="muted" style="font-size:12.5px;margin-top:3px">今日：${esc(x.before)}</div>
        <div style="font-size:13px;color:var(--text);margin-top:2px"><b>明日：</b>${esc(x.after)}</div></div>`).join('')}</div>` : ''}
    ${listOf('今すぐ直すこと', c.risky)}
    ${listOf('明日やること', c.tomorrow)}
    ${listOf('続けること', c.keep)}
    <div class="muted" style="font-size:10.5px;margin-top:10px">※ 指導文はAIによる参考です。上の件数と六局面の判定が正本です。</div>`
    : `<div class="muted" style="font-size:12.5px;margin-top:12px">${d.coachReady === false ? '指導文の生成は未設定です。上の判定はそのまま使えます。' : '指導文を生成できませんでした。上の判定はそのまま使えます。'}</div>`;

  // 今日の弱点を、そのままロープレの課題にする
  const dr = d.drill;
  const drillHtml = dr ? `<div style="margin-top:14px;padding:12px;border-radius:12px;border:1px solid var(--primary);background:var(--surface-2)">
      <div style="font-size:12.5px;font-weight:700;color:var(--text)">今日の弱点でロープレする</div>
      <div style="font-size:13.5px;font-weight:700;color:var(--primary);margin-top:4px">${esc(dr.title)}</div>
      <div class="muted" style="font-size:12px;margin-top:3px">${esc(dr.why)}</div>
      <div style="font-size:12.5px;color:var(--text);margin-top:6px">合格条件：${esc(dr.goal)}</div>
      <div style="margin-top:10px"><button class="fo-btn" style="padding:8px 16px;font-size:13px" onclick='startTalkDrill(${JSON.stringify(dr).replace(/'/g, "&#39;")})'>この課題でロープレをはじめる</button></div>
    </div>` : '';

  body.innerHTML = head
    + `<div style="margin-top:14px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">六局面<span class="muted" style="font-weight:400;font-size:11px">　①の母数＝在宅 ${f.homeCount}件／②〜⑥＝会話 ${f.convCount}件</span></div>${phaseRows}</div>`
    + (f.weakest ? `<div style="font-size:12.5px;color:var(--text);margin-top:10px">崩れどころ：<b>${f.weakest.id}${esc(f.weakest.phase)}</b>（${f.weakest.rate}%）</div>` : '')
    + `<div style="margin-top:14px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">断りの扱い</div>${objRows}${lossBits.join('')}</div>`
    + riskHtml
    + drillHtml
    + coachHtml;
}

/* 今日の弱点を課題として持ち込み、ロープレ道場を開く。※Academyの startDrill とは別物。 */
function startTalkDrill(drill) {
  try { localStorage.setItem('rp_drill', JSON.stringify(drill)); } catch (e) {}
  nav('roleplay');
}

/* Momentum重み設定（owner） */
async function openWeights() {
  const w = await API.getWeights() || { goal: 35, conversion: 25, continuity: 15, learning: 15, report: 10 };
  const PL = { goal: '訪問の量', conversion: '転換', continuity: '継続', learning: '学習', report: '報告品質' };
  const m = document.createElement('div'); m.id = 'wModal';
  m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = `<div class="fo-card" style="padding:20px;max-width:380px;width:100%" onclick="event.stopPropagation()">
    <div style="font-size:16px;font-weight:700;color:var(--text)">Momentum の重み（合計100）</div>
    ${Object.keys(PL).map(k => `<label style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;font-size:13px;color:var(--text)">${PL[k]}
      <input type="number" id="w_${k}" value="${w[k]}" style="width:80px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:14px;color:var(--text)"></label>`).join('')}
    <div id="wMsg" class="muted" style="font-size:12px;margin-top:10px"></div>
    <div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end"><button class="fo-btn ghost" onclick="document.getElementById('wModal').remove()">閉じる</button><button class="fo-btn" onclick="saveWeights()">保存</button></div>
  </div>`;
  m.onclick = () => m.remove(); document.body.appendChild(m);
}
async function saveWeights() {
  const keys = ['goal', 'conversion', 'continuity', 'learning', 'report'];
  const w = {}; keys.forEach(k => w[k] = parseInt(document.getElementById('w_' + k).value) || 0);
  try { await API.setWeights(w); document.getElementById('wModal').remove(); loadMePerf(); }
  catch (e) { const el = document.getElementById('wMsg'); if (el) { el.textContent = e.message; el.style.color = 'var(--danger)'; } }
}
window.openWeights = openWeights; window.saveWeights = saveWeights;


/* ---------- 初心者研修「営業解禁ゲート」 ---------- */
const TR_STATUS = {
  locked:      { label: '研修前',       cls: 'bg-neutral-100 text-neutral-600 border-neutral-200' },
  in_training: { label: '研修中',       cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  pending:     { label: '面談待ち',     cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  cleared:     { label: '営業解禁',     cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  suspended:   { label: '停止中',       cls: 'bg-rose-50 text-rose-600 border-rose-200' },
};
let TR = { exam: null, idx: 0, answers: [], timer: null, left: 0, locked: false };

function viewTraining() {
  // 管理側には「営業解禁ゲート」だが、受ける側には研修そのもの。名乗りを分ける。
  const owner = (window.__user || {}).role === 'owner';
  const review = ((window.__user || {}).trainKind === 'review');
  return `<div id="trHero">${heroBand(review ? '玄関先の基準を、もう一度そろえる。' : '合格するまで現場には出さない。ここを通ってから玄関に立つ。')}
    ${h1(owner ? '研修（営業解禁ゲート）' : (((window.__user || {}).trainKind === 'review') ? 'Rumina 研修' : 'Rumina 新人研修'), '')}</div>
    <div id="trWrap"><div class="fo-card muted" style="padding:20px">読み込み中…</div></div>`;
}
/* ヒーローは研修トップの顔。章や受験の画面にまで出ると、毎回同じ絵を越えてから
   本文に入ることになり、いま何をしているのかが分からなくなる。 */
function trHero(show) { const el = document.getElementById('trHero'); if (el) el.style.display = show ? '' : 'none'; }

/* 研修の面（trWrap）に、あとから書き込む人のための整理券。

   nav('training') は同期だが、その中で呼ばれる loadTraining() は
   研修の一覧を取りに行ってから書き込む。だから nav のすぐあとに
   別の中身（カリキュラム・メーカー早見・章）を書くと、あとから
   届いた loadTraining() の書き込みに上書きされて、研修のトップに
   戻ってしまう。回線が遅いほど起きやすい（本番で実際に起きた）。

   そこで、書く前に券を取る。取ったあとに別の人が券を取ったら、
   自分の書き込みはやめる。いちばん新しく券を取った人だけが書く。 */
let TR_CLAIM = 0;
function trClaim() { return ++TR_CLAIM; }
function trMine(n) { return n === TR_CLAIM; }
window.trHero = trHero;

async function loadTraining() {
  trHero(true);
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  const claim = trClaim();
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d; try { d = await API.trainingOverview(); } catch (e) { if (trMine(claim)) wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48">${esc(e.message)}</div>`; return; }
  if (!trMine(claim)) return;   // 待っている間に別の中身が入った。上書きしない
  window.__trOverview = d;   // 受験前の確認で、合格条件と再受験の決まりを出すのに使う
  // 合格した直後に段が変わる。ナビの鍵もその場で開ける（再ログインを待たせない）。
  if ((window.__user || {}).role !== 'owner') {
    window.__stages = d.stages || {};
    const S = (d.stages || {})[d.stage] || null;
    window.__stageInfo = S ? { key: d.stage, ...S } : null;
    window.__allowedViews = S ? S.views : null;
    applyStage();
    loadCurri();               // 段が進むと読める章が増えるので、左も作り直す
  }
  const c = d.cert, st = TR_STATUS[c.status] || TR_STATUS.locked;
  const u = window.__user || {};

  const steps = [1, 2, 3, 4].map(n => {
    const b = d.best[n], g = d.gates[n] || {};
    // 口頭試問が未整備のときは unlocked が5まで進む。そのまま描くとSTEP4が「合格」に
    // 見えてしまうので、受けていない口頭試問を合格扱いしない。
    const oralPending = n === 4 && !d.oralReady && !c.step4At;
    const M = (d.steps || {})[n] || {};
    const done = n < d.unlocked && !oralPending, now = n === d.unlocked;
    const av = (d.availability || []).find(a => a && a.step === n);
    const col = done ? 'var(--primary)' : now ? 'var(--text)' : 'var(--muted)';
    return `<div class="tr-step" style="display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--border)">
      <span class="tr-step-no" style="width:26px;height:26px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;
        background:${done ? 'var(--primary)' : 'var(--surface-2)'};color:${done ? '#fff' : 'var(--muted)'}">${done ? '✓' : n}</span>
      <div class="tr-step-body" style="flex:1;min-width:0">
        <div style="font-size:13.5px;font-weight:700;color:${col}">STEP${n}　${esc(b.title)}</div>
        <div class="muted" style="font-size:11.5px">${b.best != null ? `ベスト ${b.best}/${b.total}　` : ''}受験 ${b.attempts}回${b.stopped ? `　中断 ${b.stopped}回` : ''}</div>
        ${(now || done) ? `<div style="margin-top:6px;font-size:11.5px;line-height:1.75;color:var(--muted)">
          ${M.purpose ? `<div><b style="color:var(--text)">目的</b>　${esc(M.purpose)}</div>` : ''}
          ${M.contents ? `<div><b style="color:var(--text)">内容</b>　${esc(M.contents)}</div>` : ''}
          ${M.studyMin ? `<div><b style="color:var(--text)">目安</b>　教材 約${M.studyMin}分／受験 約${M.examMin}分</div>` : ''}
          ${M.passRule ? `<div><b style="color:var(--text)">合格</b>　${esc(M.passRule)}</div>` : ''}
          ${M.retryRule && M.retryRule !== '—' ? `<div><b style="color:var(--text)">不合格のとき</b>　${esc(M.retryRule)}</div>` : ''}
          ${M.note ? `<div style="color:#b45309">${esc(M.note)}</div>` : ''}
        </div>` : ''}
      </div>
      <div class="tr-step-act" style="flex:none">
      ${done ? `<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
            <span style="font-size:11px;font-weight:700;color:var(--primary)">合格</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              <button onclick="trStudy(${n})" style="padding:9px 12px;min-height:44px;font-size:12px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);cursor:pointer">教材</button>
              <button onclick="${n === 4 ? 'oralStart()' : `trStart(${n})`}" style="padding:9px 12px;min-height:44px;font-size:12px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--primary);font-weight:600;cursor:pointer">受け直す</button>
            </div>
            ${b.reviews ? `<span class="muted" style="font-size:10.5px">復習 ${b.reviews}回${b.reviewLast != null ? `　前回 ${b.reviewLast}/${b.total}` : ''}</span>` : ''}
          </div>`
        : n === 4 ? (oralPending ? '<span class="muted" style="font-size:11px">面談で判断</span>'
            : now && g.ok ? `<button class="fo-btn" style="padding:9px 16px;font-size:13px" onclick="oralStart()">${b.attempts ? 'もう一度受ける' : '口頭試問を受ける'}</button>`
            : now ? blockedNote(n, g, av, d)
            : '<span class="muted" style="font-size:11px">—</span>')
        : now && g.ok ? `<div style="display:flex;gap:8px;flex-wrap:wrap">
            <button onclick="trStudy(${n})" style="padding:11px 16px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">教材を読む</button>
            <button class="fo-btn" style="padding:9px 16px;font-size:13px" onclick="trStart(${n})">${b.attempts ? 'もう一度受ける' : '受験する'}</button></div>`
        : now ? blockedNote(n, g, av, d)
        : '<span class="muted" style="font-size:11px">—</span>'}
      </div>
    </div>`;
  }).join('');

  const expires = c.step3Expires ? new Date(c.step3Expires) : null;
  const daysLeft = expires ? Math.ceil((expires - Date.now()) / 86400000) : null;

  wrap.innerHTML = `
    ${welcomeCard(d)}
    ${todayCard(d)}
    <div class="fo-card" style="padding:20px;margin-top:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div>
          <div class="muted" style="font-size:11px;font-weight:700">現在の状態</div>
          <div style="font-size:22px;font-weight:700;color:var(--text);margin-top:2px">${esc(u.name || '')}さん</div>
        </div>
        <span style="padding:7px 16px;border-radius:999px;border:1px solid;font-size:14px;font-weight:700" class="${st.cls}">${st.label}</span>
      </div>
      ${c.status === 'cleared'
        ? `<div style="font-size:13px;color:var(--text);margin-top:12px">営業解禁です。${daysLeft != null ? `特商法認定の有効期限まであと <b>${daysLeft}日</b>（${expires.toISOString().slice(0, 10)}）。` : ''}</div>`
        : c.status === 'suspended'
          ? `<div style="font-size:13px;color:#e11d48;margin-top:12px">停止中：${esc(c.suspendedReason || '')}　再認定するまで現場に出ないこと。</div>`
          : c.status === 'pending'
            ? `<div style="margin-top:12px;padding:12px 14px;border:1px solid var(--primary);border-radius:12px;background:var(--primary-soft)">
                <div style="font-size:13px;font-weight:700;color:var(--primary)">${d.oralReady ? 'STEP4まで合格' : 'STEP3まで合格'}。あとは面談だけです</div>
                <div style="font-size:12.5px;margin-top:6px;line-height:1.8;color:var(--text)">
                  <b>見られること</b>　玄関先の第一声／断られたときの引き際／クーリングオフの説明／明細の読み方を、自分の言葉で言えるか<br>
                  <b>決めるひと</b>　管理者（研修運営）<br>
                  <b>申し込み</b>　下のボタンから。日時は担当者から連絡します<br>
                  <b>結果</b>　承認されるとこの画面が「営業解禁」に変わり、現場の画面がすべて開きます
                </div>
                <div style="margin-top:10px"><button class="fo-btn" style="padding:8px 16px;font-size:13px" onclick="trAsk('面談を申し込む')">面談を申し込む</button></div>
              </div>`
            : `<div style="font-size:13px;color:var(--text);margin-top:12px">いまはSTEP${d.unlocked}。合格すると次が開きます。${d.oralReady ? `残り ${Math.max(0, 4 - d.unlocked + 1)}つです。` : `STEP3まで合格したら面談です（いま口頭試問を実施できないため）。残り ${Math.max(0, 3 - d.unlocked + 1)}つと面談。`}</div>`}
      <div id="trMyAsks"></div>
      ${stageBox(d)}
      <div class="fo-stagger" style="margin-top:14px">${steps}</div>
      ${d.reviewLeft ? `<div style="margin-top:14px;padding:12px;border:1px solid #f59e0b;border-radius:12px;background:rgba(245,158,11,.06)">
        <div style="font-size:12.5px;font-weight:700;color:#b45309">復習キュー ${d.reviewLeft}問</div>
        <div class="muted" style="font-size:12px;margin-top:2px">2回連続で正解すると卒業します。全部卒業するまでSTEP2は受け直せません。</div>
        <div style="margin-top:9px"><button class="fo-btn" style="padding:11px 16px;min-height:44px;font-size:13px" onclick="trReview()">復習する</button></div>
      </div>` : ''}
    </div>`;
  loadMyAsks();   // trWrap を書き換えた後でないと消える
}

/* ---- 受験 ---- */
async function trStart(step) {
  // 押した瞬間に本番が始まり、1問60秒・中断の扱いは始まってから初めて出ていた。
  // 受験回数を消費する操作なので、先に条件を見せて確認を取る。
  const M = ((window.__trOverview || {}).steps || {})[step] || {};
  const done = step < ((window.__trOverview || {}).unlocked || 1);
  /* 合格済みの段を受け直すときは、脅さない。
     ここで「中断は記録されます」と出すと、復習しようとした人が引き返してしまう。 */
  const okGo = confirm(done ? [
    `STEP${step} ${M.title || ''} を復習として受け直します。`, '',
    '・いまの合格は変わりません。点を落としても取り消されません',
    '・1問60秒。回数の制限はありません',
    step === 3 ? '・合格すると、特商法の認定の有効期限がそこから数え直しになります' : '',
    '', 'いま始めますか。',
  ].filter(Boolean).join('\n') : [
    `STEP${step} ${M.title || ''} を受けます。`, '',
    `・${M.passRule || ''}`,
    '・1問60秒。時間切れはその問題が不正解になります',
    '・途中で閉じると「中断」として記録され、すぐには受け直せません',
    `・${M.retryRule || ''}`, '',
    'いま始めますか。',
  ].filter(x => x !== undefined).join('\n'));
  if (!okGo) return;
  let d; try { d = await API.trainingStart(step); } catch (e) { alert(e.message); return; }
  if (!d.ok) { alert(d.why || '受験できません'); return; }
  TR = { exam: d, idx: 0, answers: [], timer: null, left: 60, started: Date.now() };
  trHero(false);
  window.onbeforeunload = () => '受験中です。閉じると1回ぶんとして記録されます。';
  trRenderQ();
}

function trRenderQ() {
  const wrap = document.getElementById('trWrap'); if (!wrap || !TR.exam) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const q = TR.exam.questions[TR.idx];
  if (!q) return trFinish();
  TR.left = 60; TR.qStart = Date.now();
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div style="display:flex;justify-content:space-between;align-items:baseline">
      <div class="muted" style="font-size:12px;font-weight:700">${TR.idx + 1} / ${TR.exam.total}</div>
      <div id="trTimer" style="font-size:13px;font-weight:700;color:var(--text)">60秒</div>
    </div>
    <div class="fo-bar" role="progressbar" aria-label="受験の進み" aria-valuemin="0" aria-valuemax="${TR.exam.total}" aria-valuenow="${TR.idx}"
      style="height:5px;border-radius:3px;background:var(--surface-2);margin-top:8px;overflow:hidden">
      <i style="background:var(--primary);width:${Math.round(TR.idx / TR.exam.total * 100)}%"></i></div>
    <h2 id="trQ" style="font-size:16px;font-weight:600;color:var(--text);margin:16px 0 0;line-height:1.6">${esc(q.question)}</h2>
    <div class="fo-stagger" role="radiogroup" aria-labelledby="trQ" style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
      ${q.choices.map((ch, i) => `<button class="q-choice" role="radio" aria-checked="false" onclick="trAnswer(${i})" style="text-align:left;padding:13px 15px;min-height:48px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);font-size:14.5px;cursor:pointer;line-height:1.5">${esc(ch)}</button>`).join('')}
    </div>
    <div class="muted" style="font-size:11px;margin-top:12px">時間切れは不正解になります。途中で閉じると1回ぶんとして記録されます。</div>
  </div>`;
  if (TR.timer) clearInterval(TR.timer);
  TR.timer = setInterval(() => {
    TR.left--;
    const el = document.getElementById('trTimer');
    if (el) { el.textContent = TR.left + '秒'; el.style.color = TR.left <= 10 ? '#e11d48' : 'var(--text)'; }
    if (TR.left <= 0) { clearInterval(TR.timer); trAnswer(-1); }
  }, 1000);
}

function trAnswer(i) {
  if (!TR.exam || TR.locked) return;
  if (TR.timer) clearInterval(TR.timer);
  const q = TR.exam.questions[TR.idx];
  TR.answers.push({ questionId: q.id, choiceText: i >= 0 ? q.choices[i] : '', ms: Date.now() - (TR.qStart || Date.now()) });
  TR.idx++;
  // 押したことだけを返して次へ。**正誤はここでは出さない**（最後にまとめて見せる）。
  // 押した直後に連打で次の問題まで送ってしまわないよう、その間は入力を止める。
  const btn = document.querySelectorAll('.q-choice')[i];
  const wait = (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0 : 220;
  if (btn && wait) {
    TR.locked = true;
    btn.classList.add('picked');
    setTimeout(() => { TR.locked = false; trRenderQ(); }, wait);
    return;
  }
  trRenderQ();
}

async function trFinish() {
  const wrap = document.getElementById('trWrap');
  if (TR.timer) clearInterval(TR.timer);
  window.onbeforeunload = null;
  if (wrap) wrap.innerHTML = '<div class="fo-card muted" style="padding:20px">採点しています…</div>';
  let r; try { r = await API.trainingGrade(TR.exam.attemptId, TR.answers); } catch (e) { if (wrap) wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48">${e.message}</div>`; return; }
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const miss = (r.detail || []).filter(d => !d.correct);
  const cats = Object.entries(r.byCategory || {}).map(([k, v]) => `<span class="muted" style="font-size:11.5px">${esc(k)} ${v.rate}%</span>`).join(' ・ ');
  /* 復習として受け直したときは「不合格」と出さない。
     合格は取り消されないので、ここで赤く落とすのは事実と違うし、復習をやめさせてしまう。 */
  const rv = !!r.isReview;
  const good = r.passed, bad = !r.passed && !rv;
  const label = rv ? (r.passed ? '復習　全問クリア' : '復習の結果') : (r.passed ? '合格' : '不合格');
  const edge = good ? 'var(--primary)' : bad ? '#e11d48' : 'var(--border)';
  const tint = good ? 'rgba(22,199,132,.06)' : bad ? 'rgba(225,29,72,.05)' : 'var(--surface-2)';
  if (wrap) wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div class="fo-result${bad ? ' fail' : ''}" style="padding:14px 16px;border-radius:14px;border:1px solid ${edge};background:${tint}">
      <div style="display:flex;align-items:center;gap:10px">
        ${good ? `<svg class="fo-check" width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="11" stroke="var(--primary)" stroke-width="1.6" opacity=".35"/>
          <path d="M7 12.4l3.4 3.4L17 9.2" stroke="var(--primary)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
        <div style="font-size:22px;font-weight:700;color:${good ? 'var(--primary)' : bad ? '#e11d48' : 'var(--text)'}">${label}</div>
      </div>
      <div style="font-size:14px;color:var(--text);margin-top:4px"><span id="trScore" class="num">0</span> / ${r.total}（${r.rate}%）</div>
      ${rv ? `<div style="font-size:12.5px;color:var(--muted);margin-top:4px">これは復習です。いまの合格は変わりません。</div>` : ''}
      ${r.safetyMiss ? `<div style="font-size:12.5px;color:#e11d48;margin-top:4px">安全・法令の問題を${r.safetyMiss}問間違えています。ここは1問も落とせません。</div>` : ''}
    </div>
    ${cats ? `<div style="margin-top:12px">${cats}</div>` : ''}
    ${miss.length ? `<div class="fo-stagger" style="margin-top:16px"><div style="font-size:12.5px;font-weight:700;color:var(--text)">間違えた問題（${miss.length}問）</div>
      ${miss.map(m => `<div style="margin-top:10px;padding:11px 13px;border-left:3px solid #e11d48;background:var(--surface-2);border-radius:0 10px 10px 0">
        <div class="muted" style="font-size:11px">${esc(m.code)}</div>
        <div style="font-size:12.5px;color:var(--text);margin-top:2px">あなたの答え：${esc(m.chosen || '（無回答）')}</div>
        <div style="font-size:13px;color:var(--text);margin-top:2px"><b>正解：</b>${esc(m.answer)}</div>
        <div class="muted" style="font-size:12px;margin-top:3px">${esc(m.explanation)}</div>
        ${m.talkExample ? `<div style="font-size:12px;color:var(--text);margin-top:3px">現場ではこう使う：${esc(m.talkExample)}</div>` : ''}
      </div>`).join('')}</div>` : '<div style="font-size:13px;color:var(--primary);margin-top:14px">全問正解。</div>'}
    ${r.reviewLeft ? `<div class="muted" style="font-size:12px;margin-top:14px">間違えた問題は復習キューに入りました（${r.reviewLeft}問）。</div>` : ''}
    ${r.passed ? trOpened(r) : ''}
    <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
      ${r.passed && r.unlocked >= 2 && TR.exam && TR.exam.step === 1
        ? `<button class="fo-btn" onclick="nav('roleplay')">ロープレ道場をのぞく</button>` : ''}
      <button onclick="nav('training')" style="padding:11px 20px;min-height:46px;font-size:14px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">研修トップへ</button>
    </div>
  </div>`;
  countUp(document.getElementById('trScore'), r.score);
  TR = { exam: null, idx: 0, answers: [], timer: null, left: 0 };
}

/* 合格した直後に「何が開いたか」を出す。ここが一番の山場なのに、
   いままで「合格」とスコアだけで、ロープレ道場が開いたことも書いていなかった。 */
function trOpened(r) {
  const step = (TR.exam || {}).step;
  const OPEN = {
    1: ['ロープレ道場', '玄関先の入口3局面を、録音して採点できます'],
    2: ['Academy（教材）', '全部の章を、いつでも読み返せます'],
    3: ['面談の申し込み', 'あとは面談で承認を受けるだけです'],
  }[step];
  if (!OPEN) return '';
  return `<div style="margin-top:14px;padding:13px 15px;border:1px solid var(--primary);border-radius:12px;background:var(--primary-soft)">
    <div style="font-size:12px;font-weight:700;color:var(--primary)">ここが開きました</div>
    <div style="font-size:15px;font-weight:700;color:var(--text);margin-top:3px">${OPEN[0]}</div>
    <div class="muted" style="font-size:12.5px;margin-top:2px;line-height:1.7">${OPEN[1]}</div>
  </div>`;
}

/* ---- 復習 ---- */
async function trReview() {
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let d; try { d = await API.trainingReview(); } catch (e) { alert(e.message); return; }
  const q = (d.items || [])[0];
  if (!q) { loadTraining(); return; }
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div class="muted" style="font-size:12px;font-weight:700">復習　残り ${d.items.length}問　（この問題はあと${2 - (q.consecutive || 0)}回連続正解で卒業）</div>
    <div style="font-size:16px;font-weight:600;color:var(--text);margin-top:14px;line-height:1.6">${esc(q.question)}</div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
      ${q.choices.map(ch => `<button onclick="trReviewAnswer('${q.id}', this.dataset.c)" data-c="${esc(ch).replace(/"/g, '&quot;')}" style="text-align:left;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);font-size:14px;cursor:pointer;line-height:1.5">${esc(ch)}</button>`).join('')}
    </div>
    <div style="margin-top:14px"><button class="fo-btn ghost" style="padding:6px 12px;font-size:12px" onclick="nav('training')">やめる</button></div>
  </div>`;
}
async function trReviewAnswer(qid, choiceText) {
  const wrap = document.getElementById('trWrap');
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  let r; try { r = await API.trainingReviewAnswer(qid, choiceText); } catch (e) { alert(e.message); return; }
  if (wrap) wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div style="font-size:18px;font-weight:700;color:${r.correct ? 'var(--primary)' : '#e11d48'}">${r.correct ? '正解' : '不正解'}</div>
    ${r.correct ? '' : `<div style="font-size:13px;color:var(--text);margin-top:6px"><b>正解：</b>${esc(r.answer)}</div>`}
    <div class="muted" style="font-size:12.5px;margin-top:6px">${esc(r.explanation)}</div>
    ${r.talkExample ? `<div style="font-size:12.5px;color:var(--text);margin-top:4px">現場ではこう使う：${esc(r.talkExample)}</div>` : ''}
    <div class="muted" style="font-size:12px;margin-top:10px">残り ${r.left}問</div>
    <div style="margin-top:14px;display:flex;gap:8px">
      ${r.left ? '<button class="fo-btn" onclick="trReview()">次へ</button>' : ''}
      <button class="fo-btn ghost" onclick="nav('training')">研修トップへ</button></div>
  </div>`;
}
window.trStart = trStart; window.trAnswer = trAnswer; window.trReview = trReview; window.trReviewAnswer = trReviewAnswer;

/* ---------- STEP4：口頭試問 ----------
   選択肢を出さない。場面を読んで、実際に言う言葉で答える。
   話すのが本番なので録音を既定にし、マイクが使えない端末のために打ち込みも残す。 */
const OR = { exam: null, idx: 0, answers: [], rec: null, chunks: [], stream: null, busy: false, t0: 0, timer: null };

function orEsc(t) { return String(t == null ? '' : t).replace(/</g, '&lt;'); }

async function oralStart() {
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  wrap.innerHTML = `<div class="fo-card muted" style="padding:20px">用意しています…</div>`;
  let r; try { r = await API.oralStart(); } catch (e) { wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48">${orEsc(e.message)}</div>`; return; }
  if (!r.ok) { wrap.innerHTML = `<div class="fo-card" style="padding:20px">${orEsc(r.why || '始められません')}
    <div style="margin-top:12px"><button class="fo-btn ghost" onclick="nav('training')">研修トップへ</button></div></div>`; return; }
  OR.exam = r; OR.idx = 0; OR.answers = []; OR.busy = false;
  orRender();
}

function orRender() {
  const wrap = document.getElementById('trWrap'); if (!wrap || !OR.exam) return;
  const q = OR.exam.questions[OR.idx];
  const cur = OR.answers[OR.idx] || { answer: '', via: 'text' };
  const n = String(cur.answer || '').replace(/\s/g, '').length;
  wrap.innerHTML = `
    <div class="fo-card" style="padding:20px">
      <div class="muted" style="font-size:12px;font-weight:700">${OR.idx + 1} / ${OR.exam.total}　${orEsc(q.phaseLabel)}</div>
      <div class="muted" style="font-size:11px;margin-top:2px">${orEsc(q.law)}</div>
      <div class="fo-bar" style="height:5px;border-radius:3px;background:var(--surface-2);margin-top:8px;overflow:hidden">
        <i style="background:var(--primary);width:${Math.round(OR.idx / OR.exam.total * 100)}%"></i></div>

      <div style="margin-top:16px;padding:14px 15px;border-radius:12px;background:var(--surface-2);font-size:14px;line-height:1.8;color:var(--text)">${orEsc(q.scene)}</div>
      <div style="margin-top:12px;font-size:15.5px;font-weight:700;line-height:1.7;color:var(--text)">${orEsc(q.ask)}</div>

      <div style="margin-top:16px;display:flex;align-items:center;gap:12px">
        <button id="orMic" onclick="orMic()" style="flex:none;width:62px;height:62px;border-radius:50%;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;
          background:${OR.rec ? '#e11d48' : 'var(--primary)'};box-shadow:0 2px 10px rgba(0,0,0,.14)" title="押して話す">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="#fff">${OR.rec
            ? '<rect x="6" y="6" width="12" height="12" rx="2"/>'
            : '<path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3z"/><path d="M18 11a6 6 0 0 1-12 0H4a8 8 0 0 0 7 7.9V22h2v-3.1A8 8 0 0 0 20 11h-2z"/>'}</svg>
        </button>
        <div style="flex:1;min-width:0">
          <div style="font-size:13.5px;font-weight:700;color:var(--text)">${OR.rec ? '録音中… 話し終えたら押して止めます' : OR.busy ? '聞き取っています…' : '押して話す'}</div>
          <div class="muted" style="font-size:11.5px;margin-top:2px">${OR.rec ? `<span id="orTime">00:00</span>` : 'お客様が目の前にいるつもりで、声に出してください'}</div>
        </div>
      </div>

      <div style="margin-top:14px">
        <div class="muted" style="font-size:11.5px;margin-bottom:5px">答え（話した内容がここに入ります。直しても構いません）</div>
        <textarea id="orText" oninput="orInput(this.value)" rows="4" placeholder="マイクが使えないときは、ここに打ち込んでも答えられます"
          style="width:100%;padding:12px 13px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);font-size:14px;line-height:1.8;font-family:inherit;resize:vertical">${orEsc(cur.answer)}</textarea>
        <div class="muted" style="font-size:11px;margin-top:4px">${n}文字${n < q.minChars ? `（あと${q.minChars - n}文字くらいは必要です）` : ''}</div>
      </div>

      <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
        ${OR.idx > 0 ? `<button onclick="orPrev()" style="padding:10px 18px;font-size:13.5px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer">前へ</button>` : ''}
        <button class="fo-btn" onclick="orNext()" ${n < q.minChars ? 'disabled style="opacity:.45;padding:10px 20px;font-size:13.5px"' : 'style="padding:10px 20px;font-size:13.5px"'}>
          ${OR.idx + 1 >= OR.exam.total ? '採点する' : '次へ'}</button>
      </div>
    </div>`;
}

function orInput(v) {
  OR.answers[OR.idx] = { code: OR.exam.questions[OR.idx].code, answer: v, via: (OR.answers[OR.idx] || {}).via || 'text' };
  const q = OR.exam.questions[OR.idx];
  const n = String(v || '').replace(/\s/g, '').length;
  // 文字数の表示とボタンの出し入れだけを更新する（毎回描き直すと入力中にカーソルが飛ぶ）
  const w = document.getElementById('trWrap'); if (!w) return;
  const cnt = w.querySelector('#orText') && w.querySelector('#orText').nextElementSibling;
  if (cnt) cnt.textContent = `${n}文字${n < q.minChars ? `（あと${q.minChars - n}文字くらいは必要です）` : ''}`;
  const btn = [...w.querySelectorAll('button')].find(b => /次へ|採点する/.test(b.textContent));
  if (btn) { btn.disabled = n < q.minChars; btn.style.opacity = n < q.minChars ? '.45' : '1'; }
}

function orPrev() { if (OR.idx > 0) { OR.idx--; orRender(); } }

async function orNext() {
  const q = OR.exam.questions[OR.idx];
  const cur = OR.answers[OR.idx] || { answer: '' };
  if (String(cur.answer || '').replace(/\s/g, '').length < q.minChars) return;
  if (OR.idx + 1 < OR.exam.total) { OR.idx++; orRender(); return; }
  await orGrade();
}

/* ---- 押して話す ---- */
async function orMic() {
  if (OR.busy) return;
  if (OR.rec) { try { OR.rec.stop(); } catch (e) {} return; }
  if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder)) {
    alert('この端末では録音が使えません。下の欄に打ち込んで答えてください。'); return;
  }
  try { OR.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { alert('マイクの使用が許可されませんでした。下の欄に打ち込んで答えてください。'); return; }
  const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  const mime = cands.find(m => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  OR.chunks = [];
  try { OR.rec = new MediaRecorder(OR.stream, mime ? { mimeType: mime } : undefined); }
  catch (e) { OR.rec = new MediaRecorder(OR.stream); }
  OR.rec.ondataavailable = e => { if (e.data && e.data.size) OR.chunks.push(e.data); };
  OR.rec.onstop = async () => {
    const type = (OR.rec && OR.rec.mimeType) || mime || 'audio/webm';
    if (OR.stream) { OR.stream.getTracks().forEach(t => t.stop()); OR.stream = null; }
    if (OR.timer) { clearInterval(OR.timer); OR.timer = null; }
    OR.rec = null; OR.busy = true; orRender();
    try {
      const blob = new Blob(OR.chunks, { type });
      const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      const ext = type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm';
      const res = await fetch('/api/roleplay/stt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio: b64, ext }) });
      const j = await res.json();
      const text = ((j && j.ok && j.text) || '').trim();
      if (text) {
        const prev = (OR.answers[OR.idx] || {}).answer || '';
        OR.answers[OR.idx] = { code: OR.exam.questions[OR.idx].code, answer: (prev ? prev + ' ' : '') + text, via: 'voice' };
      }
      OR.busy = false; orRender();
      if (!text) alert('うまく聞き取れませんでした。もう一度話すか、打ち込んでください。');
    } catch (e) { OR.busy = false; orRender(); alert('聞き取りに失敗しました。打ち込みで答えてください。'); }
  };
  OR.rec.start(); OR.t0 = performance.now(); orRender();
  OR.timer = setInterval(() => {
    const sec = Math.floor((performance.now() - OR.t0) / 1000);
    const t = document.getElementById('orTime');
    if (t) t.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 250);
}

/* ---- 採点結果 ---- */
async function orGrade() {
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  wrap.innerHTML = `<div class="fo-card muted" style="padding:20px">採点しています… 少し時間がかかります</div>`;
  let r; try { r = await API.oralGrade(OR.exam.attemptId, OR.answers); }
  catch (e) { wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48">${orEsc(e.message)}</div>`; return; }

  if (!r.ok) { wrap.innerHTML = `<div class="fo-card" style="padding:20px">${orEsc(r.why || '採点できませんでした')}
    <div style="margin-top:12px"><button class="fo-btn ghost" onclick="nav('training')">研修トップへ</button></div></div>`; return; }

  if (!r.graded) {
    // 機械の都合で落とさない。本人に理由をそのまま出す。
    wrap.innerHTML = `<div class="fo-card" style="padding:20px">
      <div style="font-size:16px;font-weight:700;color:var(--text)">採点できませんでした</div>
      <div style="font-size:13.5px;line-height:1.8;color:var(--muted);margin-top:8px">${orEsc(r.why)}</div>
      <div class="muted" style="font-size:12px;margin-top:10px">この受験は回数に数えません。もう一度受けられます。</div>
      <div style="margin-top:14px;display:flex;gap:8px"><button class="fo-btn" onclick="oralStart()">もう一度受ける</button>
        <button class="fo-btn ghost" onclick="nav('training')">研修トップへ</button></div></div>`;
    return;
  }

  const items = (r.items || []).map(i => {
    const bad = i.risks.filter(x => x.level === 'high');
    const mid = i.risks.filter(x => x.level === 'mid');
    const col = i.score === 2 ? 'var(--primary)' : i.score === 1 ? '#b45309' : '#e11d48';
    return `<div style="padding:15px 0;border-top:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px">
        <div style="font-size:13.5px;font-weight:700;color:var(--text)">${orEsc(i.phaseLabel)}</div>
        <div style="font-size:13px;font-weight:700;color:${col}">${i.score} / 2</div>
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:3px">${orEsc(i.scene)}</div>
      <div style="margin-top:8px;padding:11px 13px;border-radius:10px;background:var(--surface-2);font-size:13px;line-height:1.8;color:var(--text)">${orEsc(i.answer) || '（無言）'}</div>
      ${bad.length ? `<div style="margin-top:8px;padding:11px 13px;border-radius:10px;border:1px solid #fecdd3;background:#fff1f2">
        <div style="font-size:12.5px;font-weight:700;color:#be123c">言ってはいけない言い回しが出ています</div>
        ${bad.map(x => `<div style="font-size:12.5px;line-height:1.75;color:#9f1239;margin-top:4px">${orEsc(x.label)}　<span style="opacity:.8">${orEsc(x.law || '')}</span></div>`).join('')}</div>` : ''}
      ${mid.length ? `<div class="muted" style="font-size:11.5px;margin-top:6px">言い換えたほうがよい表現：${mid.map(x => orEsc(x.label)).join('・')}</div>` : ''}
      ${i.tooShort ? `<div style="font-size:12.5px;color:#b45309;margin-top:6px">答えが短すぎます。言ったことになりません。</div>` : ''}
      ${i.missing && i.missing.length ? `<div style="font-size:12.5px;color:var(--text);margin-top:6px"><b>言えていないこと</b>　${i.missing.map(orEsc).join('／')}</div>` : ''}
      ${i.comment ? `<div class="muted" style="font-size:12.5px;line-height:1.8;margin-top:5px">${orEsc(i.comment)}</div>` : ''}
      ${i.score < 2 && i.modelAnswer ? `<details style="margin-top:8px"><summary style="font-size:12.5px;color:var(--primary);cursor:pointer;font-weight:600">言い方の例を見る</summary>
        <div style="font-size:13px;line-height:1.85;color:var(--text);margin-top:6px;padding:11px 13px;border-radius:10px;background:var(--surface-2)">${orEsc(i.modelAnswer)}</div></details>` : ''}
    </div>`;
  }).join('');

  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="font-size:19px;font-weight:700;color:${r.passed ? 'var(--primary)' : '#e11d48'}">${r.passed ? '合格' : '不合格'}</div>
      <div style="font-size:15px;font-weight:700;color:var(--text)">${r.total} / ${r.max}　<span class="muted" style="font-size:12px;font-weight:400">合格は${r.pass}点以上</span></div>
    </div>
    ${r.why ? `<div style="font-size:13.5px;line-height:1.8;color:var(--text);margin-top:8px">${orEsc(r.why)}</div>` : ''}
    ${r.passed ? `<div style="font-size:13px;line-height:1.8;color:var(--muted);margin-top:8px">STEP1〜4をすべて通りました。承認されると現場に出られます。</div>`
      : `<div class="muted" style="font-size:12.5px;margin-top:8px">再受験は24時間あけてからです。下の内容を読み直してから受けてください。</div>`}
    <div style="margin-top:14px">${items}</div>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="fo-btn ghost" onclick="nav('training')">研修トップへ</button></div>
  </div>`;
}

window.oralStart = oralStart; window.orMic = orMic; window.orNext = orNext; window.orPrev = orPrev; window.orInput = orInput;


/* ---------- 研修管理（owner専用） ---------- */
function viewTrainingAdmin() {
  return `${h1('研修管理', '誰がどこまで進んでいるか、どの問題をまだ確認していないかを見る。')}
    <div id="traInvite" class="mb-4"></div>
    <div id="traAsks" class="mb-4"></div>
    <div id="traSensei" class="mb-4"></div>
    <div id="traVideo" class="mb-4"></div>
    <div id="traField" class="mb-4"></div>
    <div id="traRoster" class="mb-4"></div>
    <div id="traQ" class="mb-4"></div>
    <div id="traAudit"></div>`;
}

const TRA_ST = {
  locked: ['未解禁', 'text-neutral-500'], in_training: ['研修中', 'text-amber-700'],
  pending: ['承認待ち', 'text-sky-700'], cleared: ['営業解禁', 'text-emerald-600'], suspended: ['停止中', 'text-rose-600'],
};

async function loadTrainingAdmin() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traRoster');
  let d; try { d = await API.trainingRoster(); } catch (e) { if (box) box.innerHTML = `<div class="fo-card" style="padding:18px;color:#e11d48">${esc(e.message)}</div>`; return; }
  const all = d.rows || [];
  const cnt = k => all.filter(r => r.status === k).length;
  // 15人を毎朝さばくには、止まっている人から順に出るのが前提。既定は止まっている順。
  const SORT = window.__traSort || 'idle';
  const ORD = { locked: 0, in_training: 1, pending: 2, cleared: 3, suspended: 4 };
  const rows = [...all].sort((a, b) => {
    if (SORT === 'idle') return (b.idleDays ?? -1) - (a.idleDays ?? -1);
    if (SORT === 'status') return (ORD[a.status] ?? 9) - (ORD[b.status] ?? 9);
    return String(a.name).localeCompare(String(b.name), 'ja');
  });
  const stale = all.filter(r => r.status !== 'cleared' && r.idleDays != null && r.idleDays >= 3).length;

  const tr = rows.map(r => {
    const [lab, cls] = TRA_ST[r.status] || TRA_ST.locked;
    const dot = n => r['step' + n + 'At'] ? '<span style="color:var(--primary)">✓</span>' : '<span class="muted">—</span>';
    const exp = r.step3Expires ? new Date(r.step3Expires) : null;
    const days = exp ? Math.ceil((exp - Date.now()) / 86400000) : null;
    return `<tr class="border-t border-neutral-200">
      <td class="px-3 py-2 text-neutral-800 whitespace-nowrap">${esc(r.name)}<div class="text-[10.5px] text-neutral-400">${esc(r.user)}</div></td>
      <td class="px-3 py-2 whitespace-nowrap"><span class="${cls} font-semibold text-[12.5px]">${lab}</span></td>
      <td class="px-3 py-2 text-center text-[13px] whitespace-nowrap">${dot(1)} ${dot(2)} ${dot(3)} ${dot(4)}</td>
      <td class="px-3 py-2 text-[12px] text-neutral-500 whitespace-nowrap">${days == null ? '—' : days < 0 ? '<span class="text-rose-600">期限切れ</span>' : `あと${days}日`}</td>
      <td class="px-3 py-2 text-[12px] whitespace-nowrap ${r.status !== 'cleared' && r.idleDays != null && r.idleDays >= 3 ? 'text-rose-600 font-semibold' : 'text-neutral-500'}">${r.lastAt ? (r.idleDays === 0 ? '今日' : `${r.idleDays}日前`) : 'まだ'}</td>
      <td class="px-3 py-2 text-[12px] text-neutral-500 whitespace-nowrap">${r.attempts}回${r.stopped ? ` ・ 中断${r.stopped}` : ''}${r.reviewLeft ? ` ・ 復習${r.reviewLeft}` : ''}</td>
      <td class="px-3 py-2 whitespace-nowrap">
        ${r.status === 'pending' ? `<button onclick="traApprove('${esc(r.user)}')" class="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold">承認する</button>` : ''}
        ${r.status === 'cleared' ? `<button onclick="traSuspend('${esc(r.user)}')" class="px-3 py-1 rounded-lg border border-neutral-300 text-neutral-600 text-[12px]">停止</button>` : ''}
      </td></tr>`;
  }).join('');

  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div><div class="font-semibold text-neutral-800">研修の進み</div>
        <div class="text-[12px] text-neutral-500 mt-0.5">営業解禁 ${cnt('cleared')}人 ・ 承認待ち ${cnt('pending')}人 ・ 研修中 ${cnt('in_training')}人 ・ 未解禁 ${cnt('locked')}人 ・ 停止中 ${cnt('suspended')}人</div>
        ${stale ? `<div class="text-[12px] text-rose-600 font-semibold mt-1">3日以上動いていない人が ${stale}人います</div>` : ''}
        ${(d.questions && d.questions.lawUnverified) ? `<div class="text-[12px] text-amber-700 font-semibold mt-1">安全・法令の問題で、まだ人が中身を読んでいないものが ${d.questions.lawUnverified}/${d.questions.lawTotal}問あります</div>` : ''}
        <div id="traAi" class="text-[12px] mt-1"></div></div>
      <div class="flex gap-2 flex-wrap">
        ${[['idle', '止まっている順'], ['status', '状態順'], ['name', '氏名順']].map(([k, l]) => `<button onclick="traSort('${k}')" class="px-3 py-1.5 rounded-lg border text-[12.5px] ${SORT === k ? 'bg-emerald-600 text-white border-emerald-600' : 'border-neutral-300 text-neutral-700'}">${l}</button>`).join('')}
        <button onclick="traCsv()" class="px-3 py-1.5 rounded-lg border border-neutral-300 text-neutral-700 text-[12.5px]">CSVで出す</button>
        <button onclick="traLawAlert()" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-600 text-[12.5px]">法改正アラート</button>
      </div>
    </div>
    <div class="overflow-x-auto mt-3"><table class="w-full text-[13px] min-w-[720px]">
      <thead class="bg-neutral-50 text-neutral-500 text-[11.5px]"><tr>
        <th class="px-3 py-2 text-left font-medium">氏名</th><th class="px-3 py-2 text-left font-medium">状態</th>
        <th class="px-3 py-2 text-center font-medium">STEP 1234</th><th class="px-3 py-2 text-left font-medium">特商法の期限</th>
        <th class="px-3 py-2 text-left font-medium">最後に動いた</th>
        <th class="px-3 py-2 text-left font-medium">受験</th><th class="px-3 py-2 text-left font-medium"></th></tr></thead>
      <tbody>${tr || '<tr><td class="px-3 py-4 text-neutral-500" colspan="7">対象者がいません。</td></tr>'}</tbody></table></div>
  </div>`);
  window.__traRows = rows;
  loadAiState();
  loadTrainingQuestions();
  loadTrainingAudit();
}

async function loadTrainingQuestions(type) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traQ'); if (!box) return;
  const t = type || window.__traType || 'must30';
  window.__traType = t;
  let st, q;
  try { st = (await API.trainingRoster()).questions; q = await API.trainingQuestions(t); }
  catch (e) { box.innerHTML = ''; return; }
  const by = (st.by || {})[t] || { total: 0, active: 0 };
  const TABS = { must30: '鬼の30箇条', basic100: '基礎知識100問', law: '特商法' };
  const tabs = Object.entries(TABS).map(([k, v]) => {
    const b = (st.by || {})[k] || { total: 0, active: 0 };
    return `<button onclick="loadTrainingQuestions('${k}')" class="px-3 py-1.5 rounded-lg text-[12.5px] border ${k === t ? 'bg-emerald-600 text-white border-emerald-600 font-bold' : 'bg-white text-neutral-600 border-neutral-300'}">${v} ${b.active}/${b.total}</button>`;
  }).join(' ');

  const items = (q.items || []).map(x => `<div class="border-t border-neutral-200 px-3 py-2.5">
    <div class="flex items-start gap-2 flex-wrap">
      <span class="text-[10.5px] text-neutral-400 font-mono">${esc(x.code)}</span>
      ${x.isActive ? '<span class="text-[10.5px] text-emerald-600 font-semibold">確認済み</span>' : '<span class="text-[10.5px] text-amber-700 font-semibold">未確認</span>'}
      ${(x.tags || []).includes('safety_law') ? '<span class="text-[10.5px] text-rose-600 font-semibold">安全・法令</span>' : ''}
      ${x.needsOwnerCheck ? '<span class="text-[10.5px] text-orange-700 font-semibold">社内の運用の確認が要る</span>' : ''}
      ${x.ownerAccepted ? '<span class="text-[10.5px] text-neutral-500 font-semibold">現状のまま了承</span>' : ''}
      ${x.verifiedBy ? `<span class="text-[10.5px] text-neutral-400">確認者 ${esc(x.verifiedBy)}</span>` : ''}
    </div>
    <div class="text-[13px] text-neutral-800 mt-1">${esc(x.question)}</div>
    <div class="text-[12.5px] text-emerald-700 mt-0.5">正解：${esc(x.answer)}</div>
    <div class="text-[12px] text-neutral-500 mt-0.5">${esc(x.explanation)}</div>
    ${x.sourceNote ? `<div class="text-[11px] text-neutral-400 mt-0.5">根拠：${esc(x.sourceNote)}</div>` : ''}
    ${x.needsOwnerCheck ? `<div class="text-[11.5px] text-orange-800 mt-1.5 px-2 py-1.5 rounded bg-orange-50 border border-orange-200">確認してください：${esc(x.needsOwnerCheck)}</div>` : ''}
    ${x.ownerAccepted ? `<div class="text-[11.5px] text-neutral-600 mt-1.5 px-2 py-1.5 rounded bg-neutral-50 border border-neutral-200">現状の記載のまま了承（${esc((x.ownerAccepted.at || '').slice(0, 10))}）　もとの確認事項：${esc(x.ownerAccepted.was)}</div>` : ''}
  </div>`).join('');

  // 社内の運用に依るものは、法令や製品知識と違って外から確かめようがない。
  // 65問を端から読み直すのではなく、ここだけ見れば済むようにする。
  const need = (q.items || []).filter(x => x.needsOwnerCheck);
  const needBox = need.length ? `<div class="mt-3 p-3 rounded-lg bg-orange-50 border border-orange-200">
    <div class="text-[12.5px] font-semibold text-orange-900">この${need.length}問だけ、社内の運用と合っているか見てください</div>
    <div class="text-[11.5px] text-orange-800 mt-0.5">法令と製品知識は条文・仕様と照合できますが、当社の決めごとはここからは確かめられません。違っていれば言ってください。直します。</div>
    <ul class="text-[12px] text-orange-900 mt-1.5 list-disc pl-5 space-y-0.5">${need.map(x => `<li><span class="font-mono text-[10.5px] text-orange-700">${esc(x.code)}</span> ${esc(x.needsOwnerCheck)}</li>`).join('')}</ul>
  </div>` : '';

  box.innerHTML = card(`<div class="p-4">
    <div class="font-semibold text-neutral-800">問題バンク</div>
    <div class="text-[12px] text-neutral-500 mt-0.5">問題は最初から出題されます。ここは<b>誰が中身を見たかの記録</b>です。読んだら確認者名を残してください。抜けが追えます。</div>
    <div class="flex gap-2 flex-wrap mt-3">${tabs}</div>
    ${needBox}
    <div class="mt-3 p-3 rounded-lg border border-emerald-300 bg-emerald-50/60">
      <div class="text-[12.5px] font-semibold text-emerald-900">読んだ記録を残す</div>
      <div class="text-[11.5px] text-emerald-800 mt-0.5">出題はすでに開いています。ここは中身を読んだ記録で、監査ログに残ります。</div>
      <div class="flex gap-2 items-center flex-wrap mt-2">
        <input id="vaName" placeholder="確認者名（例：濱西）" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px] flex-1 min-w-[160px]">
        <button onclick="traVerifyAll2(false)" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold">全部を確認済みにする</button>
      </div>
      <div class="text-[11.5px] text-neutral-600 mt-2.5 pt-2.5 border-t border-emerald-200">
        まだ読んでいないが記録だけ先に置きたい場合は下を使ってください。<br>
        確認者名に「（仮確認・中身は未読）」が付いて記録され、あとから1回で取り消せます。
      </div>
      <div class="flex gap-2 mt-2 flex-wrap">
        <button onclick="traVerifyAll2(true)" class="px-3 py-1.5 rounded-lg border border-amber-400 bg-white text-[12.5px] font-semibold text-amber-800">仮確認で開ける</button>
        <button onclick="traUndoProvisional()" class="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-[12.5px] text-neutral-600">仮確認を取り消す</button>
      </div>
      <div id="vaMsg" class="text-[12px] mt-2"></div>
    </div>
    <div class="mt-3">
      <button onclick="traToggleNew()" class="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-[12.5px] font-semibold text-neutral-700">問題を作る・直す</button>
      <div id="traNew" style="display:none" class="mt-2 p-3 rounded-lg border border-neutral-200 bg-neutral-50">
        <div class="text-[12px] text-neutral-600 mb-2">現場で気づいたことをその場で問題にできます。作った問題も、確認者名を入れるまで出題されません。既にあるコードを入れると上書きになり、その場合は確認がやり直しになります。</div>
        <div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
          <input id="qCode" placeholder="コード（例：P-023）" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]">
          <select id="qType" onchange="traTypeChanged()" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]">
            <option value="basic100">基礎知識100問</option><option value="must30">鬼の30箇条</option><option value="law">特商法</option>
          </select>
          <select id="qCat" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]">
            <option value="A_basic">A 太陽光の基礎</option><option value="B_battery">B 蓄電池</option><option value="C_equipment">C 機器・工事</option>
            <option value="D_system">D 制度・電気料金</option><option value="E_economics">E 経済性</option><option value="F_compliance">F 法令順守</option><option value="G_history">G 業界の歴史</option>
          </select>
        </div>
        <textarea id="qQ" rows="2" placeholder="設問" class="w-full mt-2 border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]"></textarea>
        <div class="grid gap-2 mt-2" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
          ${[0, 1, 2, 3].map(i => `<label class="flex items-center gap-2"><input type="radio" name="qAns" value="${i}"${i === 0 ? ' checked' : ''}>
            <input id="qC${i}" placeholder="選択肢${i + 1}${i === 0 ? '（既定で正解）' : ''}" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px] flex-1"></label>`).join('')}
        </div>
        <div class="text-[11.5px] text-neutral-500 mt-1">左の丸が正解です。並びは出題時に毎回シャッフルされます。</div>
        <textarea id="qE" rows="2" placeholder="解説（なぜそれが正解か。ここが空だと保存できません）" class="w-full mt-2 border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]"></textarea>
        <input id="qSrc" placeholder="根拠・出典（例：特定商取引法 第9条／SHARP(カタログ)）" class="w-full mt-2 border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px]">
        <div class="flex gap-2 items-center mt-2 flex-wrap">
          <label class="text-[12px] text-neutral-600 flex items-center gap-1.5"><input type="checkbox" id="qLaw">法令・安全に関わる問題（STEP2で1問でも落とすと不合格になる）</label>
          <button onclick="traSaveQuestion()" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold ml-auto">保存する</button>
        </div>
        <div id="qMsg" class="text-[12px] mt-2"></div>
      </div>
    </div>
    <div class="flex gap-2 items-center flex-wrap mt-3 p-2.5 rounded-lg bg-neutral-50 border border-neutral-200">
      <input id="traVerifier" placeholder="確認者名（例：濱西）" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12.5px] flex-1 min-w-[160px]">
      <button onclick="traVerifyAll()" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold">この${TABS[t]}を確認済みにする（${by.total}問）</button>
    </div>
    <div class="mt-2 max-h-[420px] overflow-auto border border-neutral-200 rounded-lg">${items || '<div class="px-3 py-4 text-[13px] text-neutral-500">問題がありません。</div>'}</div>
  </div>`);
}

async function loadTrainingAudit() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traAudit'); if (!box) return;
  const n = window.__auditN || 200;
  let d; try { d = await API.trainingAudit(n); } catch (e) { box.innerHTML = ''; return; }
  const A = { start: '受験開始', pass: '合格', fail: '不合格', abort: '中断', approve: '承認', suspend: '停止',
    law_alert: '法改正アラート', question_verify: '問題を確認', ask: '新人からの質問', invite: '招待を発行',
    owner_accept_checks: '記載のまま了承', oral_not_graded: '口頭試問を採点できず', oral_to_interview: '口頭試問→面談で確認' };
  const rows = (d.rows || []).map(r => `<tr class="border-t border-neutral-200">
    <td class="px-3 py-1.5 text-[11.5px] text-neutral-400 whitespace-nowrap">${esc(String(r.at).replace('T', ' ').slice(0, 16))}</td>
    <td class="px-3 py-1.5 text-[12px] text-neutral-700 whitespace-nowrap">${esc(A[r.action] || r.action)}</td>
    <td class="px-3 py-1.5 text-[12px] text-neutral-500 whitespace-nowrap">${esc(r.actor || '—')}</td>
    <td class="px-3 py-1.5 text-[12px] text-neutral-600 whitespace-nowrap">${esc(r.target || '—')}</td>
    <td class="px-3 py-1.5 text-[11.5px] text-neutral-500">${esc(JSON.stringify(r.detail || {}).slice(1, -1).replace(/"/g, '').slice(0, 90))}</td></tr>`).join('');
  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <div><div class="font-semibold text-neutral-800">記録</div>
      <div class="text-[12px] text-neutral-500 mt-0.5">受験・合否・承認・問題の確認をすべて残しています。消せません。いま ${(d.rows || []).length} 件を表示。</div></div>
      <div class="flex gap-1.5">
        ${[200, 1000, 5000].map(x => `<button onclick="traAuditN(${x})" class="px-2.5 py-1.5 rounded-lg border text-[12px] ${n === x ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white border-neutral-200 text-neutral-700'}">${x}件</button>`).join('')}
        <button onclick="traAuditCsv()" class="px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-white text-[12px] text-neutral-700">CSVで出す</button>
      </div>
    </div>
    <div class="overflow-x-auto mt-3 max-h-[320px] overflow-y-auto"><table class="w-full text-[13px] min-w-[560px]"><tbody>${rows || '<tr><td class="px-3 py-3 text-neutral-500">まだ記録がありません。</td></tr>'}</tbody></table></div>
  </div>`);
}

/* AIが使えるかを管理画面に出す。残高を足したら、ここから待たずに確かめ直せる。 */
async function loadAiState(recheck) {
  const box = document.getElementById('traAi'); if (!box) return;
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  if (recheck) box.innerHTML = '<span class="text-neutral-500">確かめています…</span>';
  let h;
  try {
    if (recheck) { await API.aiRecheck(); }
    h = await API.health();
  } catch (e) { box.innerHTML = ''; return; }
  const se = (h.sensei || {}).grader || {};
  const or = (h.oral || {}).grader || {};
  const ok = se.ok !== false && or.ok !== false;
  box.innerHTML = ok
    ? `<span class="text-emerald-700 font-semibold">AI先生と口頭試問は使えます</span>
       <button onclick="loadAiState(true)" class="ml-2 px-2 py-0.5 rounded border border-neutral-200 text-[11.5px] text-neutral-600">確かめ直す</button>`
    : `<span class="text-rose-600 font-semibold">AIがいま使えません</span>
       <span class="text-neutral-600">　${esc(String(se.why || or.why || '').slice(0, 90))}</span>
       <button onclick="loadAiState(true)" class="ml-2 px-2 py-0.5 rounded border border-neutral-200 text-[11.5px] text-neutral-600">確かめ直す</button>`;
}
window.loadAiState = loadAiState;

function traSort(k) { window.__traSort = k; loadTrainingAdmin(); }
window.traSort = traSort;
function traAuditN(n) { window.__auditN = n; loadTrainingAudit(); }
async function traAuditCsv() {
  const d = await API.trainingAudit(window.__auditN || 200);
  const A = { start: '受験開始', pass: '合格', fail: '不合格', abort: '中断', approve: '承認', suspend: '停止',
    law_alert: '法改正アラート', question_verify: '問題を確認', ask: '新人からの質問', invite: '招待を発行',
    owner_accept_checks: '記載のまま了承', oral_not_graded: '口頭試問を採点できず', oral_to_interview: '口頭試問→面談で確認' };
  const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [['日時', '操作', '実行した人', '対象', '中身'].map(q).join(',')];
  for (const r of (d.rows || [])) lines.push([r.at, A[r.action] || r.action, r.actor || '', r.target || '', JSON.stringify(r.detail || {})].map(q).join(','));
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a'); a.href = url; a.download = `研修の記録_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}
window.traAuditN = traAuditN; window.traAuditCsv = traAuditCsv;

async function traVerifyAll() {
  const v = (document.getElementById('traVerifier') || {}).value || '';
  if (!v.trim()) { alert('確認者名を入れてください。誰が確認したかを記録します。'); return; }
  const t = window.__traType || 'must30';
  const q = await API.trainingQuestions(t);
  const codes = (q.items || []).map(x => x.code);
  if (!codes.length) return;
  if (!confirm(`${codes.length}問を「${v}」の確認済みとして有効にします。中身は確認しましたか？`)) return;
  try { await API.trainingVerify(codes, v.trim()); loadTrainingAdmin(); } catch (e) { alert(e.message); }
}
async function traApprove(user) {
  const c = prompt('承認コメント（面談でいつ・誰が・何を見たか。記録に残ります）'); if (c === null) return;
  if (String(c).trim().length < 10) { alert('面談の中身を書いてください。いつ・誰が・何を確認したかが分かる形でお願いします（10文字以上）。'); return; }
  try { const r = await API.trainingApprove(user, c); if (!r.ok) { alert(r.why || '承認できません'); return; } loadTrainingAdmin(); } catch (e) { alert(e.message); }
}
async function traSuspend(user) {
  const r = prompt('停止の理由（必須）'); if (!r) return;
  try { const x = await API.trainingSuspend(user, r); if (!x.ok) { alert(x.why || '停止できません'); return; } loadTrainingAdmin(); } catch (e) { alert(e.message); }
}
async function traLawAlert() {
  const r = prompt('法改正アラートの理由（全員の特商法認定を失効させます）'); if (!r) return;
  if (!confirm('全員の特商法認定を失効させ、再受験を求めます。よろしいですか？')) return;
  try { const x = await API.trainingLawAlert(r); alert(`${x.affected}人の認定を失効させました。`); loadTrainingAdmin(); } catch (e) { alert(e.message); }
}
function traCsv() {
  const rows = window.__traRows || [];
  const head = ['ログイン名', '氏名', '状態', 'STEP1合格', 'STEP2合格', 'STEP3合格', '特商法期限', 'STEP4合格',
    '承認日', '承認した人', '最後に動いた日', '止まっている日数', '受験回数', '中断回数', '復習の残り'];
  const esc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const body = rows.map(r => [r.user, r.name, (TRA_ST[r.status] || [])[0] || r.status,
    (r.step1At || '').slice(0, 10), (r.step2At || '').slice(0, 10), (r.step3At || '').slice(0, 10),
    (r.step3Expires || '').slice(0, 10), (r.step4At || '').slice(0, 10), (r.approvedAt || '').slice(0, 10),
    r.approvedBy || '', (r.lastAt || '').slice(0, 10), r.idleDays == null ? '' : r.idleDays,
    r.attempts, r.stopped || 0, r.reviewLeft || 0].map(esc).join(','));
  const csv = '﻿' + [head.map(esc).join(','), ...body].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `研修実施記録_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
}
window.loadTrainingQuestions = loadTrainingQuestions; window.traVerifyAll = traVerifyAll;
window.traApprove = traApprove; window.traSuspend = traSuspend; window.traLawAlert = traLawAlert; window.traCsv = traCsv;

/* ---------- 通知 ---------- */
// 通知の種別ラベル（絵文字は使わない）
const NOTIF_LABEL = { post: 'お知らせ', comment: 'コメント', selfbest: '記録', morning: '朝', review: '復習', info: 'info' };
async function updateBell() {
  const badge = document.getElementById('bellBadge'); if (!badge) return;
  if (!window.__user) { badge.style.display = 'none'; return; }
  try { const n = await API.notifications(); window.__notifs = n; badge.textContent = n.unread > 9 ? '9+' : n.unread; badge.style.display = n.unread ? 'block' : 'none'; } catch {}
}
async function openNotifs(ev) {
  if (ev) ev.stopPropagation();
  const exist = document.getElementById('notifPanel'); if (exist) { exist.remove(); return; }
  const n = window.__notifs || await API.notifications();
  const panel = document.createElement('div'); panel.id = 'notifPanel';
  panel.style.cssText = 'position:fixed;top:56px;right:12px;z-index:90;width:340px;max-width:calc(100vw - 24px);max-height:70vh;overflow:auto';
  panel.className = 'fo-card';
  const items = (n.notifs || []).length ? n.notifs.map(x => `<div style="display:flex;gap:10px;padding:12px 14px;border-bottom:1px solid var(--border);${x.read ? '' : 'background:var(--primary-soft)'}" ${x.link ? `onclick="nav('${x.link}');document.getElementById('notifPanel').remove()" role="button"` : ''}>
      <div class="muted" style="font-size:10px;font-weight:700;flex:none;width:44px;padding-top:2px">${NOTIF_LABEL[x.type] || 'info'}</div>
      <div style="min-width:0"><div style="font-size:13px;font-weight:700;color:var(--text)">${(x.title || '').replace(/</g, '&lt;')}</div>
        <div class="muted" style="font-size:12px;margin-top:2px">${(x.body || '').replace(/</g, '&lt;')}</div>
        <div class="muted" style="font-size:10px;margin-top:3px">${(x.at || '').replace('T', ' ').slice(5, 16)}</div></div></div>`).join('')
    : '<div class="muted" style="padding:24px;text-align:center;font-size:13px">通知はありません</div>';
  panel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid var(--border)">
      <div style="font-weight:700;color:var(--text)">通知</div><button class="fo-btn ghost" style="padding:4px 10px;font-size:11px" onclick="openNotifSettings()">設定</button></div>${items}`;
  document.body.appendChild(panel);
  setTimeout(() => document.addEventListener('click', closeNotifsOnce), 0);
  await API.readNotifs(); updateBell();
}
function closeNotifsOnce(e) { const p = document.getElementById('notifPanel'); if (p && !p.contains(e.target) && e.target.id !== 'bellBtn') { p.remove(); document.removeEventListener('click', closeNotifsOnce); } }
window.openNotifs = openNotifs;
async function openNotifSettings() {
  const p = document.getElementById('notifPanel'); if (p) p.remove();
  const s = (window.__notifs && window.__notifs.settings) || { morning: true, pace: true, praise: true, review: true };
  const L = { morning: '朝の通知・学習', pace: '自己ベスト・ペース', praise: '称賛・コメント', review: '復習期限' };
  const m = document.createElement('div'); m.id = 'nsModal';
  m.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = `<div class="fo-card" style="padding:20px;max-width:320px;width:100%" onclick="event.stopPropagation()">
    <div style="font-size:16px;font-weight:700;color:var(--text)">通知設定</div>
    ${Object.keys(L).map(k => `<label style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;font-size:14px;color:var(--text)">${L[k]}<input type="checkbox" id="ns_${k}" ${s[k] ? 'checked' : ''}></label>`).join('')}
    <div style="margin-top:16px;text-align:right"><button class="fo-btn" onclick="saveNotifSettings()">保存</button></div></div>`;
  m.onclick = () => m.remove(); document.body.appendChild(m);
}
async function saveNotifSettings() {
  const s = {}; ['morning', 'pace', 'praise', 'review'].forEach(k => s[k] = document.getElementById('ns_' + k).checked);
  await API.setNotifSettings(s); const m = document.getElementById('nsModal'); if (m) m.remove();
}
window.openNotifSettings = openNotifSettings; window.saveNotifSettings = saveNotifSettings;

/* ---------- コメント（投稿スレッド） ---------- */
async function toggleComments(id) {
  const box = document.getElementById('cm-' + id); if (!box) return;
  if (box.dataset.open === '1') { box.dataset.open = '0'; box.innerHTML = ''; return; }
  box.dataset.open = '1'; box.innerHTML = '<div class="muted" style="font-size:12px;padding:8px 0">読み込み中…</div>';
  renderComments(id);
}
async function renderComments(id) {
  const box = document.getElementById('cm-' + id); if (!box) return;
  const cs = await API.getComments(id);
  const owner = window.__user && window.__user.role === 'owner';
  const meU = window.__user && window.__user.username;
  const list = cs.map(c => `<div style="display:flex;gap:8px;padding:8px 0;border-top:1px solid var(--border)">
      <div style="min-width:0;flex:1"><span style="font-size:12px;font-weight:700;color:var(--text)">${c.name}</span>
        <span class="muted" style="font-size:10px;margin-left:6px">${(c.at || '').replace('T', ' ').slice(5, 16)}</span>
        <div style="font-size:13px;color:var(--text);margin-top:2px;white-space:pre-wrap">${(c.text || '').replace(/</g, '&lt;')}</div></div>
      ${(owner || c.user === meU) ? `<button class="tn-ico" style="width:24px;height:24px" onclick="delComment('${c.id}','${id}')" aria-label="削除">✕</button>` : ''}</div>`).join('');
  box.innerHTML = `${list}
    <div style="display:flex;gap:8px;margin-top:8px">
      <input id="ci-${id}" placeholder="コメントを書く" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:13px;color:var(--text)" onkeydown="if(event.key==='Enter')sendComment('${id}')">
      <button class="fo-btn" style="padding:6px 14px;font-size:12px" onclick="sendComment('${id}')">送信</button></div>`;
}
async function sendComment(id) {
  const el = document.getElementById('ci-' + id); const t = el && el.value.trim(); if (!t) return;
  try { await API.addComment(id, t); el.value = ''; renderComments(id); if (typeof track === 'function') API.track('feed_comment_added'); } catch (e) { alert(e.message); }
}
async function delComment(cid, pid) { await API.deleteComment(cid); renderComments(pid); }
window.toggleComments = toggleComments; window.sendComment = sendComment; window.delComment = delComment;
function foStat(label, val, unit) {
  return `<div><div class="muted" style="font-size:11px">${label}</div><div style="font-size:22px;font-weight:700;color:var(--text)" class="num">${val}<span class="muted" style="font-size:12px;font-weight:500;margin-left:2px">${unit || ''}</span></div></div>`;
}
function foPost(id, title, body) {
  const reacts = ['称賛', '良い動き', '学びになった'].map(r =>
    `<button class="fo-btn ghost" style="padding:6px 12px;font-size:12px" onclick="${id ? `doReact('${id}','${r}')` : `foReact(this,'${r}')`}">${r}</button>`).join('');
  return `<div class="fo-card" style="padding:16px">
    <div style="display:flex;gap:10px;align-items:center">
      <img src="/assets/rumina.png" style="width:38px;height:38px;border-radius:50%;object-fit:cover;object-position:top;border:1px solid var(--border)">
      <div style="font-size:14px;font-weight:700;color:var(--text)">${title}</div>
    </div>
    <div style="font-size:14px;margin-top:10px;line-height:1.6;color:var(--text)">${body}</div>
    <div style="display:flex;gap:6px;margin-top:12px;border-top:1px solid var(--border);padding-top:10px">${reacts}</div>
  </div>`;
}
function foReact(btn, kind) { btn.textContent = '✓ ' + kind; btn.style.color = 'var(--primary)'; btn.style.borderColor = 'var(--primary)'; }
window.foReact = foReact;

/* ---------- FIELD（1日の振り返り） ---------- */
function viewField() { return `<div id="fieldWrap"><div class="fo-card muted" style="padding:20px">読み込み中…</div></div>`; }
async function loadField() {
  const wrap = document.getElementById('fieldWrap'); if (!wrap) return;
  let p = {}; try { p = await API.portalProfile(); } catch {}
  const t = p.cyzenToday, cz = p.cyzen;
  const sub = window.__mySubmission;
  const head = `<div class="fo-card" style="padding:20px">
    <div class="fo-chip">FIELD REPLAY</div>
    ${t ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:16px">
      ${foStat('訪問', t.visits, '件')}${foStat('アポ', t.apo, '件')}${foStat('成約', t.seiyaku, '件')}</div>
      <div class="muted" style="font-size:12px;margin-top:12px">${t.date}${t.workStart ? ' ・ ' + t.workStart.slice(11, 16) + '〜' + (t.workEnd ? t.workEnd.slice(11, 16) : '') : ''}</div>`
      : `<div class="muted" style="margin-top:12px;font-size:13px">今日のcyzen記録がまだありません。</div>`}
  </div>`;
  const replay = sub && sub.analysis
    ? `<div class="fo-card" style="padding:16px;margin-top:14px"><div style="font-weight:700;color:var(--text)">録音からの振り返り</div>
        <div class="muted" style="font-size:12px;margin-top:4px">鬼教官スコア ${sub.analysis.coachScore}/100</div>
        <div style="margin-top:12px"><button class="fo-btn" style="padding:8px 16px;font-size:13.5px" onclick="nav('report')">詳しいレポートを開く</button></div></div>`
    : `<div class="fo-card" style="padding:16px;margin-top:14px"><div class="muted" style="font-size:13px">録音の振り返りはここに出ます。</div>
        <div style="margin-top:12px"><button class="fo-btn ghost" style="padding:8px 16px;font-size:13.5px" onclick="nav('upload')">録音を出稿</button></div></div>`;
  wrap.innerHTML = head + replay;
}

/* ---------- ACADEMY（学習：Daily Drill＋間隔復習＋XP） ---------- */
const DRILLS = [
  { id: 'hook', t: '玄関先10秒の第一声', d: '警戒を解く入り方', tag: '必修' },
  { id: 'rebuttal', t: '「間に合ってます」の切り返し', d: '断りを会話に戻す', tag: '切り返し' },
  { id: 'value', t: '創蓄・補助金の"今だけ"', d: '価値提示の型', tag: '商品' },
  { id: 'close', t: '2択クロージング', d: '日程を置いてくる', tag: 'クロージング' },
  { id: 'detail', t: '明細ドライブ', d: '30秒だけ、で数字に入る', tag: '必修' },
  { id: 'compliance', t: '訪販コンプライアンス', d: '言ってはいけない一言', tag: 'コンプラ' },
];
function viewAcademy() { return `${h1('Academy')}<div id="acaWrap"><div class="fo-card muted" style="padding:20px">読み込み中…</div></div>`; }
async function loadAcademy() {
  const wrap = document.getElementById('acaWrap'); if (!wrap) return;
  const pr = await API.academyProgress();
  const L = pr.learning || {}; const today = new Date().toISOString().slice(0, 10);
  const isDue = m => { const p = L[m.id]; return p && p.nextReviewAt && p.nextReviewAt <= today; };
  const done = m => { const p = L[m.id]; return p && p.status === 'completed' && !isDue(m); };
  const todays = DRILLS.find(m => !done(m)) || DRILLS[0];
  const head = `<div class="fo-card" style="padding:16px">
    <div style="display:flex;justify-content:space-between;align-items:center"><span class="fo-chip">DAILY DRILL ・ 3分</span><span class="fo-chip">${pr.xp || 0} XP</span></div>
    <div style="font-size:17px;font-weight:700;margin-top:10px;color:var(--text)">${todays.t}</div>
    
    <div style="margin-top:14px;display:flex;gap:8px"><button class="fo-btn" onclick="startDrill('${todays.id}','${todays.t}')">トレーニングを始める</button><button class="fo-btn ghost" onclick="nav('roleplay')">ロープレ道場</button></div>
  </div>`;
  const cards = DRILLS.map(x => {
    const p = L[x.id], d = done(x), due = isDue(x);
    return `<div class="fo-card" style="padding:14px">
      <div style="display:flex;justify-content:space-between;align-items:start"><span class="fo-chip" style="font-size:11px">${x.tag}</span>
        ${d ? '<span class="fo-chip" style="font-size:10px;background:var(--primary-soft)">✓ 完了</span>' : due ? '<span class="fo-chip" style="font-size:10px;background:transparent;color:var(--warning);border:1px solid var(--warning)">復習</span>' : ''}</div>
      <div style="font-weight:700;margin-top:8px;color:var(--text)">${x.t}</div>
      <div class="muted" style="font-size:12px;margin-top:3px">${x.d}</div>
      ${p ? `<div class="muted" style="font-size:11px;margin-top:6px">${p.reps}回 ・ 次の復習 ${p.nextReviewAt}</div>` : ''}
      <div style="margin-top:10px"><button class="fo-btn ${d && !due ? 'ghost' : ''}" style="padding:6px 12px;font-size:12px" onclick="startDrill('${x.id}','${x.t}')">${d && !due ? 'もう一度' : due ? '復習する' : '始める'}</button></div>
    </div>`;
  }).join('');
  wrap.innerHTML = head + `<div style="margin-top:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">${cards}</div>`;
}
/* 3問クイズの簡易フロー → 完了でXP＋間隔復習を記録 */
function startDrill(id, title) {
  const m = document.createElement('div'); m.id = 'drillModal';
  m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = `<div class="fo-card" style="padding:20px;max-width:420px;width:100%">
    <div class="fo-chip">DRILL</div>
    <div style="font-size:16px;font-weight:700;margin-top:10px;color:var(--text)">${title}</div>
    
    <ul style="margin-top:12px;padding-left:18px;font-size:13px;color:var(--text);line-height:1.8">
      <li>一言目で「電気の健康診断／明細／電気代」を出す</li>
      <li>売り込まず、相手に課題を言わせる</li>
      <li>断りは入口。最低1回は切り返す</li>
    </ul>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end"><button class="fo-btn ghost" onclick="document.getElementById('drillModal').remove()">閉じる</button><button class="fo-btn" onclick="finishDrill('${id}')">完了（+XP）</button></div>
  </div>`;
  document.body.appendChild(m);
}
async function finishDrill(id) {
  try { const r = await API.completeDrill(id, 100); API.track('daily_drill_completed',{id}); const m = document.getElementById('drillModal'); if (m) m.remove(); loadAcademy(); loadRail(); }
  catch (e) { alert(e.message); }
}
window.startDrill = startDrill; window.finishDrill = finishDrill;

/* ---------- 右レール ---------- */
async function loadRail() {
  const rail = document.getElementById('rail'); if (!rail) return;
  if (!window.__user) { rail.innerHTML = ''; return; }
  const d = window.__dash || (await API.dashboard()) || {};
  const today = d.today, mo = d.momentum;
  const tv = today ? today.visits : 0;
  // 研修中の人に「訪問0件・連続0日」を見せても意味がない（まだ現場に出ていない）。
  // 右のレールは、その人がいまやっていることに合わせて中身を差し替える。
  const inTraining = (window.__cert && window.__cert.status !== 'cleared');
  const stInfo = window.__stageInfo || null;
  const goalCard = inTraining ? `<div class="fo-card" style="padding:14px">
    <div class="muted" style="font-size:11px;font-weight:700">いまの段</div>
    <div style="font-size:17px;font-weight:700;color:var(--primary);margin-top:4px">${stInfo ? esc0(stInfo.label) : '研修前'}</div>
    <div class="muted" style="font-size:11.5px;margin-top:4px;line-height:1.6">${stInfo && stInfo.next ? esc0(stInfo.next) : '研修を進めると現場の画面が開きます'}</div>
    <div style="margin-top:9px"><button class="fo-btn" style="padding:6px 13px;font-size:12px" onclick="nav('training')">研修へ</button></div>
  </div>` : `<div class="fo-card" style="padding:14px">
    <div class="muted" style="font-size:11px;font-weight:700">今日</div>
    <div style="display:flex;align-items:center;gap:12px;margin-top:8px">
      <div><div style="font-size:20px;font-weight:700;color:var(--text)" class="num">${tv}<span class="muted" style="font-size:12px"> 件</span></div><div class="muted" style="font-size:11px">訪問 ・ 連続${d.streak || 0}日</div></div></div>
  </div>`;
  const moCard = mo && mo.score != null ? `<div class="fo-card" style="padding:14px">
    <div class="muted" style="font-size:11px;font-weight:700">Momentum</div>
    <div style="font-size:24px;font-weight:700;color:var(--primary);margin-top:4px" class="num">${mo.score}<span class="muted" style="font-size:11px;font-weight:500"> / 1000</span></div>
    <div style="margin-top:6px"><span class="mx-more" onclick="nav('me')">内訳を見る »</span></div>
  </div>` : '';
  // Academyは研修を通すまで開かない。押せるのに開かないボタンは置かない。
  const canAcademy = !Array.isArray(window.__allowedViews) || window.__allowedViews.includes('academy');
  const learnCard = inTraining ? '' : `<div class="fo-card" style="padding:14px">
    <div class="muted" style="font-size:11px;font-weight:700">本日の学習</div>
    <div style="font-size:13px;margin-top:6px;color:var(--text)">XP ${d.xp || 0}${d.dueReviews ? ` ・ 復習${d.dueReviews}件` : ''}</div>
    ${canAcademy ? `<div style="margin-top:8px"><button class="fo-btn ghost" style="padding:5px 12px;font-size:12px" onclick="nav('academy')">Academyへ</button></div>` : ''}
  </div>`;
  let trendCard = '';
  // 研修中は他人の行動量を見られない（サーバが403で止める）。呼ばないようにする。
  try {
    if (inTraining) throw new Error('skip');
    const t = await API.cyzenTrends(7);
    const up = (t.rows || []).filter(r => r.deltaVpd > 0 && r.recVpd >= 8).slice(0, 3);
    if (up.length) trendCard = `<div class="fo-card" style="padding:14px">
      <div class="muted" style="font-size:11px;font-weight:700">今週伸びている仲間</div>
      ${up.map(r => `<div style="display:flex;justify-content:space-between;font-size:13px;margin-top:7px;color:var(--text)"><span>${r.name}</span><span class="num" style="color:var(--primary)">${r.recVpd}件/日</span></div>`).join('')}
    </div>`;
  } catch {}
  rail.innerHTML = goalCard + moCard + trendCard + learnCard;
}

/* 同期バッジ更新 */
async function updateSync() {
  const txt = document.getElementById('syncTxt'), dot = document.querySelector('#syncBadge .sync-dot');
  if (!txt) return;
  try {
    const h = await API.health();
    if (h.cyzenSource === 'api' && h.cyzenLastIngest && h.cyzenLastIngest.at) {
      const d = new Date(h.cyzenLastIngest.at); txt.textContent = '同期 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      if (dot) dot.className = 'sync-dot' + (h.cyzenLastIngest.ok ? '' : ' warn');
    } else { txt.textContent = 'データ'; if (dot) dot.className = 'sync-dot'; }
  } catch { txt.textContent = ''; }
}

window.doLogin = doLogin; window.doLogout = doLogout; window.issueRep = issueRep;
window.nav = nav; window.startAnalyze = startAnalyze;
initTheme();
boot();

/* ============================================================
   配信プレビュー（owner）
   毎日1回、研修が要る人へLINEで1通だけ送る。その下書きをそのまま見せる。
   送る前に必ず人が読む。ここで納得できない文面は送らない。
   ============================================================ */
function viewDispatch() {
  return `${h1('配信プレビュー', '名簿の正本はcyzen。毎日1回、研修が止まっている人・未登録のまま訪問している人へ1通だけ送ります。送る前の下書きをそのまま出しています。')}
    <div id="dpWrap"></div>`;
}

/* 送る理由と、人に回す理由。cyzenの判定記号そのままでは読めないので日本語にする。 */
const DP_REASON = {
  register: ['アプリに未登録のまま訪問している', '#be123c'],
  training: ['研修が止まっている', '#0f7a45'],
  visits:   ['A 訪問の数が足りない', '#b45309'],
  talk:     ['B トークの質', '#b45309'],
  close:    ['C 最後の詰め', '#b45309'],
  record:   ['報告の抜けの疑い', '#6b7280'],
  atrisk:   ['稼働が急に落ちている', '#be123c'],
  low:      ['稼働そのものが無い', '#be123c'],
  thin:     ['母数が小さく数字が振れる', '#6b7280'],
  closer:   ['クローザー', '#6b7280'],
  top:      ['トップ水準', '#6b7280'],
};

async function loadDispatch() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('dpWrap'); if (!box) return;
  box.innerHTML = `<div class="fo-card" style="padding:18px" class="muted">読み込み中…</div>`;
  let d; try { d = await API.dispatchPlan(); } catch (e) { box.innerHTML = `<div class="fo-card" style="padding:18px;color:#e11d48">${esc(e.message)}</div>`; return; }

  const c = d.config || {}, s = d.summary || {};
  const state = c.canSend
    ? `<b style="color:#e11d48">実送信が有効です</b>（JST ${c.hour}時台に自動で送られます）`
    : `<b>送信は止まっています</b>（下書きを作るだけ。有効にするには DISPATCH_ENABLED=on と LINEトークンが必要です）`;

  const card1 = `<div class="fo-card" style="padding:16px">
    <div style="font-weight:600;margin-bottom:6px">いまの状態</div>
    <div style="font-size:13px;line-height:1.7">${state}<br>
      送る内容：<b>研修だけ</b>${c.withPerformance ? 'と<b>cyzenの判定（訪問の数・トークの質・最後の詰め）</b>' : ''}。<br>
      対象：${c.target === 'weak'
        ? '<b>成績が止まっている人だけ</b>（cyzenの判定 A 訪問の数／B トークの質／C 最後の詰め）。トップ水準の人と、稼働そのものが無い人・報告が上がっていない人には送りません。'
        : '<b>訪問している人は全員</b>。'}<br>
      1人1日1通・週${c.weekCap}通まで・同じ内容は中${c.cooldownDays}日あける。他の連絡（入力リマインド・録音の催促・先週比）と重ならないよう、送った記録は1か所で共有しています。</div>
    <div style="font-size:12.5px;margin-top:10px;color:#57534e">
      今日の対象 <b>${(s.register || 0) + (s.training || 0) + (s.visits || 0) + (s.talk || 0) + (s.close || 0)}人</b>（未登録 ${s.register || 0}・研修 ${s.training || 0}${c.withPerformance ? `・A 訪問の数 ${s.visits || 0}・B トークの質 ${s.talk || 0}・C 最後の詰め ${s.close || 0}` : ''}）
      ・ うちLINEで届く <b>${s.reachable || 0}人</b>／未連携で届かない <b>${s.unreachable || 0}人</b>
      ・ 自動送信せず人が確認 <b>${s.review || 0}人</b>
      ・ 送りすぎになるので今日は見送り <b>${s.skipped || 0}人</b></div>
  </div>`;

  const msgCard = (r, reachable) => `<div style="border:1px solid #DDD8CC;border-radius:4px;padding:12px;margin-bottom:8px;background:#fff">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:6px">
      <div style="font-weight:600">${esc(r.name)}</div>
      <div style="font-size:11px;font-weight:700;color:${(DP_REASON[r.reason] || ['', '#666'])[1]}">${(DP_REASON[r.reason] || [r.reason])[0]}${r.reason === 'register' && ['A', 'B', 'C'].includes(r.seg) ? `<span style="color:#78716c;font-weight:400">（判定${r.seg}＝${{ A: '訪問の数', B: 'トークの質', C: '最後の詰め' }[r.seg]}で選ばれています）</span>` : ''}${reachable ? '' : ' ・ LINE未連携で届きません'}</div>
    </div>
    <div style="font-size:12.5px;white-space:pre-wrap;line-height:1.75;color:#3f3f46;border-left:3px solid #E3DED2;padding-left:10px">${esc(r.message)}</div>
  </div>`;

  const sec = (title, note, html) => `<div class="fo-card" style="padding:16px;margin-top:12px">
    <div style="font-weight:600">${title}</div>
    ${note ? `<div class="muted" style="font-size:12px;margin:2px 0 10px">${note}</div>` : '<div style="height:8px"></div>'}
    ${html}</div>`;

  const sendable = (d.reachable || []).map(r => msgCard(r, true)).join('') || '<div class="muted" style="font-size:12.5px">今日送る相手はいません。</div>';
  const unreach = (d.unreachable || []).length
    ? sec('LINEが繋がっていないため届かない人', '本人がポータルでLINEログインと氏名の選択を済ませると届くようになります。こちらでは解決できません。',
      (d.unreachable || []).map(r => msgCard(r, false)).join(''))
    : '';
  /* 人に回す相手は数が出る（稼働が落ちた人・報告が無い人が多いほど増える）。
     名前を全部並べても読めないので、まず理由ごとの数を出し、名簿は畳んでおく。 */
  const rv = d.review || [];
  const rvBy = {};
  rv.forEach(r => { (rvBy[r.reason || 'other'] ||= []).push(r); });
  const rvOrder = ['atrisk', 'low', 'record', 'thin'].filter(k => rvBy[k]).concat(Object.keys(rvBy).filter(k => !['atrisk', 'low', 'record', 'thin'].includes(k)));
  const review = rv.length
    ? sec(`自動送信しない人　${rv.length}人`, '機械が判断してはいけない相手です。数字が低いのではなく、そもそも測れていない、あるいは休職や離脱の可能性があります。営業教育部の決めごとに沿って、ここは人が見ます。',
      rvOrder.map(k => {
        const rows = rvBy[k];
        const [label, col] = DP_REASON[k] || [k, '#6b7280'];
        return `<div style="margin-top:10px">
          <div style="display:flex;align-items:baseline;gap:8px">
            <span style="font-size:13px;font-weight:700;color:${col}">${esc(label)}</span>
            <span style="font-size:13px;font-weight:700;color:#3f3f46">${rows.length}人</span>
          </div>
          <div style="font-size:12px;color:#57534e;margin-top:2px">${esc(rows[0].why)}</div>
          <details style="margin-top:5px"><summary style="font-size:12px;color:#0f7a45;cursor:pointer;padding:4px 0">名前を見る</summary>
            <div style="font-size:12.5px;color:#3f3f46;line-height:1.9;margin-top:4px">${rows.map(r => esc(r.name)).join('　')}</div>
          </details></div>`;
      }).join(''))
    : '';
  const skipped = (d.skipped || []).length
    ? sec('今日は送らない人', '送りすぎると読まれなくなります。理由を残しています。',
      `<table style="width:100%;font-size:12.5px;border-collapse:collapse">${(d.skipped || []).map(r => `<tr style="border-top:1px dotted #E3DED2">
        <td style="padding:7px 4px;width:120px;font-weight:600">${esc(r.name)}</td>
        <td style="padding:7px 4px;color:#57534e">${esc(r.why)}</td></tr>`).join('')}</table>`)
    : '';
  const recent = (d.recent || []).length
    ? sec('直近7日に実際に送ったもの', '入力リマインド・録音の催促・先週比も含めた全経路ぶんです。',
      `<table style="width:100%;font-size:12.5px;border-collapse:collapse">${(d.recent || []).slice(0, 40).map(r => `<tr style="border-top:1px dotted #E3DED2">
        <td style="padding:6px 4px;width:96px;color:#78716c">${esc(r.day)}</td>
        <td style="padding:6px 4px;width:120px;font-weight:600">${esc(r.name)}</td>
        <td style="padding:6px 4px;color:#57534e">${esc((DP_REASON[r.reason] || [r.reason])[0])}（${esc(r.by)}）</td></tr>`).join('')}</table>`)
    : '';

  box.innerHTML = card1
    + sec('今日の下書き', 'この文面のまま届きます。読んで納得できないものがあれば言ってください。直します。', sendable)
    + unreach + review + skipped + recent;
}

/* ============================================================
   営業解禁の突合（研修管理の先頭に出す）
   このアプリは訪問そのものを止められない。止められるのは画面まで。
   ただし現場に出た事実は cyzen に残るので、突き合わせて名指しで出す。
   ============================================================ */
async function loadFieldCheck() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traField'); if (!box) return;
  let d; try { d = await API.fieldCheck(14); } catch (e) { box.innerHTML = `<div class="fo-card" style="padding:16px;color:#e11d48">${esc(e.message)}</div>`; return; }
  if (!d.ready) { box.innerHTML = card(`<div class="p-4 text-[13px] text-neutral-500">${esc(d.why || 'データがありません')}</div>`); return; }
  const s = d.summary;

  const rows = (list, tone) => `<table style="width:100%;font-size:12.5px;border-collapse:collapse">
    ${list.slice(0, 40).map(r => `<tr style="border-top:1px dotted #E3DED2">
      <td style="padding:7px 4px;width:130px;font-weight:600;color:${tone}">${esc(r.name)}</td>
      <td style="padding:7px 4px;width:150px;color:#57534e">訪問${r.visits}件・${r.days}日</td>
      <td style="padding:7px 4px;color:#57534e">${esc(r.why || 'アプリのアカウントがありません')}</td>
      <td style="padding:7px 4px;width:90px;color:#a8a29e;text-align:right">最終 ${esc(r.last)}</td></tr>`).join('')}
  </table>${list.length > 40 ? `<div class="muted" style="font-size:11.5px;margin-top:6px">ほか${list.length - 40}人</div>` : ''}`;

  const head = `<div class="fo-card" style="padding:16px">
    <div style="font-weight:600">営業解禁の突合</div>
    <div class="muted" style="font-size:12px;margin-top:2px">${esc(d.from)}〜${esc(d.to)}に訪問記録がある${s.moved}人を、研修の認定と突き合わせています。</div>
    <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:12.5px">
      <div><span style="color:#e11d48;font-weight:700">${s.violation}人</span> 未解禁なのに現場に出ています</div>
      <div><span style="color:#b45309;font-weight:700">${s.unregistered}人</span> アカウントがありません</div>
      <div><span style="color:#0f7a45;font-weight:700">${s.cleared}人</span> 解禁済み</div>
    </div>
    <div class="muted" style="font-size:11.5px;margin-top:8px">${esc(d.note)}</div>
  </div>`;

  const v = s.violation ? `<div class="fo-card" style="padding:16px;margin-top:12px;border-color:#e11d48">
    <div style="font-weight:600;color:#e11d48">いま止めるべき人（${s.violation}人・訪問${s.visitsByViolation}件）</div>
    <div class="muted" style="font-size:12px;margin:2px 0 8px">アカウントはあるのに、研修が終わっていません。現場に出ています。</div>
    ${rows(d.violation, '#e11d48')}</div>` : '';

  const u = s.unregistered ? `<div class="fo-card" style="padding:16px;margin-top:12px">
    <div style="font-weight:600">まずアカウントを出す人（${s.unregistered}人）</div>
    <div class="muted" style="font-size:12px;margin:2px 0 8px">現場には出ていますが、アプリに登録がないので研修の状態を追えません。LINEログインしてもらうか、管理者マスタで発行してください。</div>
    ${rows(d.unregistered, '#b45309')}</div>` : '';

  box.innerHTML = head + v + u;
}

/* 問題を作る・直す（owner）。確認が入るまで出題されないのはseedと同じ。 */
function traToggleNew() {
  const el = document.getElementById('traNew'); if (!el) return;
  el.style.display = el.style.display === 'none' ? '' : 'none';
}
function traTypeChanged() {
  const t = document.getElementById('qType').value;
  const cat = document.getElementById('qCat');
  if (cat) cat.disabled = (t !== 'basic100');   // カテゴリ配分があるのは基礎知識だけ
}
async function traSaveQuestion() {
  const v = id => (document.getElementById(id) || {}).value || '';
  const msg = document.getElementById('qMsg');
  const ansEl = document.querySelector('input[name="qAns"]:checked');
  const body = {
    code: v('qCode'), testType: v('qType'), category: v('qType') === 'basic100' ? v('qCat') : '',
    question: v('qQ'), choices: [v('qC0'), v('qC1'), v('qC2'), v('qC3')],
    answerIndex: ansEl ? +ansEl.value : 0,
    explanation: v('qE'), sourceNote: v('qSrc'),
    tags: (document.getElementById('qLaw') || {}).checked ? ['safety_law'] : [],
  };
  try {
    const r = await API.saveQuestion(body);
    if (!r.ok) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = r.why || '保存できませんでした'; return; }
    msg.className = 'text-[12px] mt-2 text-emerald-700';
    msg.textContent = r.mode === 'update'
      ? `${r.code} を上書きしました。${r.reVerify ? '中身が変わったので、確認はやり直しになります。' : ''}`
      : `${r.code} を作りました。確認者名を入れるまで出題されません。`;
    ['qCode', 'qQ', 'qC0', 'qC1', 'qC2', 'qC3', 'qE', 'qSrc'].forEach(x => { const e = document.getElementById(x); if (e) e.value = ''; });
    loadTrainingQuestions(window.__traType || 'must30');
  } catch (e) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = e.message; }
}

/* ============================================================
   必修教材（学習モード）
   テストだけあって学ぶ場所が無かった。確認済みの問題は
   設問・正解・解説・根拠が揃っている＝そのまま教材になる。受験の前に読む。
   ============================================================ */
const esc0 = t => String(t == null ? '' : t).replace(/</g, '&lt;');
const CATNAME = {
  MUST30: '鬼の30箇条', LAW: '特定商取引法ほか',
  A_basic: '太陽光の基礎', B_battery: '蓄電池', C_equipment: '機器・工事',
  D_system: '制度と電気料金', E_economics: '経済性', F_compliance: '法令順守', G_history: '業界と制度の歴史',
};
async function trStudy(step) {
  trHero(false);
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  wrap.innerHTML = `<div class="fo-card muted" style="padding:20px">教材を開いています…</div>`;
  let d; try { d = await API.trainingStudy(step); } catch (e) { wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48">${esc(e.message)}</div>`; return; }
  if (!d.ready) {
    wrap.innerHTML = `<div class="fo-card" style="padding:20px">
      <div style="font-weight:700;color:#b45309">この段の教材はまだありません</div>
      <div style="font-size:13px;margin-top:6px;line-height:1.8">この段に使える問題が ${d.have}/${d.need}問 しかありません。<br>用意ができると、ここで読めるようになります。</div>
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="fo-btn" style="padding:8px 16px;font-size:13px" onclick="trAsk('教材が開かない')">問い合わせる</button>
        <button onclick="loadTraining()" style="padding:8px 16px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer">研修トップへ</button>
      </div></div>`;
    return;
  }
  const groups = Object.entries(d.groups || {}).map(([cat, rows]) => `
    <div style="margin-top:18px">
      <div style="font-size:13px;font-weight:700;color:var(--primary)">${esc(CATNAME[cat] || cat)}　<span class="muted" style="font-weight:600">${rows.length}項目</span></div>
      ${rows.map(r => `<details style="border-top:1px solid var(--border);padding:12px 0">
        <summary style="font-size:13.5px;font-weight:600;color:var(--text);line-height:1.6;cursor:pointer;list-style:none;min-height:44px;display:flex;align-items:center;gap:8px">
          <span style="flex:none;font-size:11px;font-weight:700;color:var(--primary)">答えを見る</span>
          <span style="min-width:0">${esc(r.question)}</span>
        </summary>
        <div style="font-size:13px;color:var(--primary);font-weight:600;margin-top:6px">${esc(r.answer)}</div>
        <div class="muted" style="font-size:12.5px;margin-top:4px;line-height:1.7">${esc(r.explanation)}</div>
        ${r.talkExample ? `<div style="font-size:12.5px;margin-top:5px;padding:8px 10px;border-left:3px solid var(--border);color:var(--text);line-height:1.7">${esc(r.talkExample)}</div>` : ''}
        ${r.sourceNote ? `<div class="muted" style="font-size:11px;margin-top:4px">根拠：${esc(r.sourceNote)}</div>` : ''}
      </details>`).join('')}
    </div>`).join('');
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
      <div style="min-width:0">
        <div style="font-size:11.5px;font-weight:700;color:var(--muted)">STEP${d.step} の教材</div>
        <div style="font-size:19px;font-weight:700;color:var(--text)">${esc(d.title)}</div>
      </div>
      <button onclick="loadTraining()" style="padding:7px 14px;font-size:12.5px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer;flex:none">研修トップへ</button>
    </div>
    <div style="margin-top:10px;font-size:12.5px;line-height:1.85;color:var(--muted)">
      <div><b style="color:var(--text)">目的</b>　${esc(d.purpose || '')}</div>
      <div><b style="color:var(--text)">目安</b>　読むのに約${d.studyMin}分／受験は約${d.examMin}分</div>
      <div><b style="color:var(--text)">合格</b>　${esc(d.passRule || '')}</div>
    </div>
    ${lessonList(d)}
    ${studyTools()}
    <div style="margin-top:24px;padding-top:16px;border-top:1px solid var(--border)">
      <div style="font-size:14px;font-weight:700;color:var(--text)">一問一答（全${d.total}項目）</div>
      <div class="muted" style="font-size:12px;margin-top:2px">ここに出ているものがそのまま出題されます。並びと選択肢は毎回変わります。<br>答えは閉じてあります。まず自分で言ってみてから開いてください。開かずに言えるようになったら、受けに行ってください。</div>
    </div>
    ${groups}
    <div style="margin-top:20px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="fo-btn" style="padding:9px 18px;font-size:13.5px" onclick="trStart(${d.step})">読み終わったので受験する</button>
      <button onclick="trAsk('教材が分からない')" style="padding:9px 18px;font-size:13.5px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer">分からないところを質問する</button>
    </div>
  </div>`;
  window.scrollTo(0, 0);
}

/* 分からないまま止まらせない。宛先を持たないアプリなので、受け取って管理者に見せる。 */
async function trAsk(kind) {
  const body = prompt(`${kind}\n\n困っていることを書いてください。担当者に届きます。`, '');
  if (body == null || !body.trim()) return;
  try {
    const r = await API.trainingAsk(kind, body);
    if (!r.ok) { alert(r.why || '送れませんでした'); return; }
    // 送ったあと何も出ず、届いたか分からなかった。画面にも残す。
    trAskSent(body.trim());
  } catch (e) { alert(e.message); }
}
function trAskSent(body) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const wrap = document.getElementById('trWrap'); if (!wrap) { alert('送りました。担当者が確認します。'); return; }
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText = 'margin:12px 0;padding:13px 15px;border:1px solid var(--primary);border-radius:12px;background:var(--primary-soft)';
  el.innerHTML = `<div style="font-size:12.5px;font-weight:700;color:var(--primary)">担当者に送りました</div>
    <div style="font-size:12.5px;color:var(--text);margin-top:4px;line-height:1.8">${esc(body).slice(0, 200)}</div>
    <div class="muted" style="font-size:11.5px;margin-top:4px">返事が来ると、研修トップの「あなたが送った質問」に出ます。待っている間も教材は進められます。</div>`;
  wrap.prepend(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
window.trAskSent = trAskSent;

/* 新人からの質問（owner）。受け取りっぱなしにしない。 */
async function loadAsks() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traAsks'); if (!box) return;
  let d; try { d = await API.trainingAsksAdmin(); } catch (e) { box.innerHTML = ''; return; }
  const rows = (d.rows || []);
  const open = rows.filter(r => !r.answeredAt);
  if (!rows.length) { box.innerHTML = ''; return; }
  box.innerHTML = card(`<div class="p-4">
    <div class="font-semibold text-neutral-800">新人からの質問${open.length ? `　<span class="text-rose-600">未対応 ${open.length}件</span>` : ''}</div>
    <div class="text-[12px] text-neutral-500 mt-0.5">研修画面の「質問する」から届きます。答えると本人の画面に出ます。</div>
    <div class="mt-3 max-h-[300px] overflow-auto">
      ${rows.slice(0, 30).map(r => `<div class="border-t border-neutral-200 px-1 py-2.5">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-[12.5px] font-semibold text-neutral-800">${esc(r.user)}</span>
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600">${esc(r.kind)}</span>
          <span class="text-[11px] text-neutral-400">${esc(String(r.at).slice(0, 16).replace('T', ' '))}</span>
          ${r.answeredAt ? '<span class="text-[11px] text-emerald-600 font-semibold">回答済み</span>' : '<span class="text-[11px] text-rose-600 font-semibold">未対応</span>'}
        </div>
        <div class="text-[13px] text-neutral-700 mt-1 whitespace-pre-wrap">${esc(r.body)}</div>
        ${r.answer ? `<div class="text-[12.5px] text-emerald-800 mt-1.5 pl-3 border-l-2 border-emerald-300 whitespace-pre-wrap">${esc(r.answer)}</div>`
          : `<button onclick="traAnswerAsk(${r.id})" class="mt-1.5 px-3 py-1 rounded-lg border border-neutral-300 bg-white text-[12px] font-semibold text-neutral-700">答える</button>`}
      </div>`).join('')}
    </div></div>`);
}
async function traAnswerAsk(id) {
  const a = prompt('本人に返す内容を書いてください。');
  if (a == null || !a.trim()) return;
  try { await API.trainingAnswerAsk(id, a); loadAsks(); } catch (e) { alert(e.message); }
}

/* 新人を招待する（owner）。研修運用の起点。
   cyzenに訪問実績が出るまで待てないので、名前を入れたらその場でリンクが出る。
   出したあと「来ているか」まで同じ画面で見えないと、送りっぱなしになる。 */
async function loadInvite() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traInvite'); if (!box) return;
  let d; try { d = await API.invitedList(); } catch (e) { box.innerHTML = ''; return; }
  const cfg = d.config || {};
  const rows = d.rows || [];
  const notYet = rows.filter(r => !r.entered);
  const idle = rows.filter(r => r.entered && r.attempts === 0 && r.read === 0);
  const going = rows.filter(r => r.entered && (r.attempts > 0 || r.read > 0));

  const table = (list, empty) => list.length
    ? `<table style="width:100%;font-size:12.5px;border-collapse:collapse">${list.map(r => `<tr style="border-top:1px dotted #E3DED2">
        <td style="padding:7px 4px;width:140px;font-weight:600">${esc(r.name)}</td>
        <td style="padding:7px 4px;width:110px;color:#78716c">${esc(r.corp || '—')}</td>
        <td style="padding:7px 4px;width:92px;color:#78716c">${r.days === 0 ? '今日' : r.days + '日前'}</td>
        <td style="padding:7px 4px;color:#3f3f46">${esc(r.state)}</td></tr>`).join('')}</table>`
    : `<div class="muted" style="font-size:12.5px">${empty}</div>`;

  box.innerHTML = card(`<div class="p-4">
    <div class="font-semibold text-neutral-800">新人を招待する</div>
    <div class="text-[12px] text-neutral-500 mt-0.5">
      氏名を入れるとリンクが出ます。受け取った人はそれを開くだけで研修が始まります。登録もログインも要りません。
      ${cfg.ready ? `リンクは${cfg.days}日で切れます。` : '<span class="text-rose-600">いまリンクを出せません（RUMINA_SSO_SECRET と PUBLIC_URL が要ります）。</span>'}
    </div>
    <div class="flex gap-2 mt-3 flex-wrap">
      <input id="invName" placeholder="氏名（例：田中 翔）" class="flex-1 min-w-[180px] border border-neutral-300 rounded-lg px-3 py-2 text-[13px]">
      <input id="invCorp" placeholder="会社・エリア（任意）" class="w-[180px] border border-neutral-300 rounded-lg px-3 py-2 text-[13px]">
      <select id="invKind" class="w-[190px] border border-neutral-300 rounded-lg px-3 py-2 text-[13px]">
        <option value="new">新人（はじめから）</option>
        <option value="review">経験者の立て直し</option>
      </select>
      <button onclick="traInvite()" class="px-4 py-2 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold">リンクを出す</button>
    </div>
    <div class="text-[11.5px] text-neutral-500 mt-1.5">研修の中身と合否は同じです。「経験者の立て直し」を選ぶと、画面の言い回しが変わり、教材を飛ばしてテストから受けられるようになります。</div>
    <div id="invOut" class="mt-3"></div>

    <div class="mt-5 border-t border-neutral-200 pt-3">
      <div class="text-[12.5px] font-semibold text-rose-700">まだ開いていない　${notYet.length}人</div>
      <div class="text-[11.5px] text-neutral-500 mt-0.5 mb-1.5">リンクは渡っているが、一度も入っていません。渡し方か、相手に届いているかを見てください。</div>
      ${table(notYet, 'ありません。')}
    </div>
    <div class="mt-4">
      <div class="text-[12.5px] font-semibold text-amber-700">開いたが、まだ始めていない　${idle.length}人</div>
      ${table(idle, 'ありません。')}
    </div>
    <div class="mt-4">
      <div class="text-[12.5px] font-semibold text-emerald-700">進んでいる　${going.length}人</div>
      ${table(going, 'まだいません。')}
    </div>
  </div>`);
}

async function traInvite() {
  const name = (document.getElementById('invName') || {}).value || '';
  const corp = (document.getElementById('invCorp') || {}).value || '';
  const kind = (document.getElementById('invKind') || {}).value || 'new';
  const out = document.getElementById('invOut');
  if (!String(name).trim()) { if (out) out.innerHTML = '<div class="text-[12.5px] text-rose-600">氏名を入れてください。</div>'; return; }
  if (out) out.innerHTML = '<div class="text-[12.5px] text-neutral-500">出しています…</div>';
  let r; try { r = await API.inviteOne(name, corp, kind); } catch (e) { r = { ok: false, why: e.message }; }
  if (!r.ok) { if (out) out.innerHTML = `<div class="text-[12.5px] text-rose-600">${String(r.why || '出せませんでした').replace(/</g, '&lt;')}</div>`; return; }
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const card = `<div class="p-3 rounded-lg border border-emerald-300 bg-emerald-50">
    <div class="text-[12.5px] font-semibold text-emerald-900">${esc(r.name)}さんのリンク（${r.days}日有効）</div>
    <div class="text-[11.5px] text-neutral-700 mt-1.5 break-all font-mono">${esc(r.url)}</div>
    <div class="flex gap-2 mt-2">
      <button onclick="traCopyInvite(this)" data-url="${esc(r.url)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold">コピーする</button>
      <span class="text-[11.5px] text-neutral-500 self-center">Slackでも、口頭でも、紙でも渡せます。</span>
    </div></div>`;
  const n = document.getElementById('invName'); if (n) n.value = '';
  // 先に一覧を描き直してから、新しくできた #invOut にリンクを入れる。
  // 逆にすると loadInvite() が親ごと描き直して、出したばかりのリンクが消える。
  await loadInvite();
  const out2 = document.getElementById('invOut'); if (out2) out2.innerHTML = card;
}
async function traCopyInvite(btn) {
  try { await navigator.clipboard.writeText(btn.dataset.url); btn.textContent = 'コピーしました'; setTimeout(() => (btn.textContent = 'コピーする'), 1800); }
  catch (e) { btn.textContent = 'コピーできません'; }
}
window.loadInvite = loadInvite; window.traInvite = traInvite; window.traCopyInvite = traCopyInvite;

/* AI先生の誤り報告（owner）。
   報告を受け取るだけで返さない作りにしない。何が違うと言われたのかと、
   そのときAIが実際に何と答えたのかを並べて見せる。
   直すのは**教材か資料**であって、AIではない。そこに辿り着けるよう章と入口も出す。 */
const SENSEI_MODE_LABEL = { explain: 'やさしく説明', talk: 'お客様への伝え方', check: '理解をチェック', ask: '自由に質問' };

async function loadSenseiReports() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traSensei'); if (!box) return;
  let d; try { d = await API.senseiReports(); } catch (e) { box.innerHTML = ''; return; }
  const rows = d.items || [];
  const open = rows.filter(r => !r.done);
  if (!rows.length) {
    box.innerHTML = card(`<div class="p-4">
      <div class="font-semibold text-neutral-800">AI先生への「内容が違う」報告</div>
      <div class="text-[12px] text-neutral-500 mt-0.5">まだ報告はありません。教材画面のAI先生の回答の下にある「内容が違うと思う」から届きます。</div>
    </div>`);
    return;
  }
  box.innerHTML = card(`<div class="p-4">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div>
        <div class="font-semibold text-neutral-800">AI先生への「内容が違う」報告${open.length ? `　<span class="text-rose-600">未対応 ${open.length}件</span>` : ''}</div>
        <div class="text-[12px] text-neutral-500 mt-0.5">直すのはAIではなく<b>教材か資料</b>です。章と入口を見て、本文・問題・資料の更新日のどれが原因かを見てください。</div>
      </div>
      <button onclick="loadSenseiReports()" class="px-3 py-1.5 rounded-lg border border-neutral-300 text-neutral-700 text-[12.5px]">読み直す</button>
    </div>
    <div class="mt-3 max-h-[460px] overflow-auto">
      ${rows.slice(0, 50).map(r => {
        const a = r.answer || {};
        const mode = SENSEI_MODE_LABEL[a.mode] || a.mode || '—';
        return `<div class="border-t border-neutral-200 px-1 py-3">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-[12.5px] font-semibold text-neutral-800">${esc(r.user)}</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 font-mono">${esc(a.code || '章不明')}</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600">${esc(mode)}</span>
            ${a.grounded === false ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">根拠なしと答えていた</span>' : ''}
            <span class="text-[11px] text-neutral-400">${esc(String(r.at).slice(0, 16).replace('T', ' '))}</span>
            ${r.done ? '<span class="text-[11px] text-emerald-600 font-semibold">対応済み</span>' : '<span class="text-[11px] text-rose-600 font-semibold">未対応</span>'}
          </div>

          <div class="mt-2">
            <div class="text-[11px] font-semibold text-rose-700">どこが違うと言われたか</div>
            <div class="text-[13px] text-neutral-800 mt-0.5 whitespace-pre-wrap">${esc(r.why) || '（理由は書かれていません）'}</div>
          </div>

          ${a.question ? `<div class="mt-2">
            <div class="text-[11px] font-semibold text-neutral-500">新人の質問</div>
            <div class="text-[12.5px] text-neutral-700 mt-0.5 whitespace-pre-wrap">${esc(a.question)}</div>
          </div>` : ''}

          <div class="mt-2">
            <div class="text-[11px] font-semibold text-neutral-500">そのときAIが答えた内容</div>
            <div class="text-[12.5px] text-neutral-700 mt-0.5 p-2 rounded bg-neutral-50 border border-neutral-200 whitespace-pre-wrap">${esc(a.answer) || '（記録が残っていません）'}</div>
          </div>

          <div class="mt-2 flex gap-2 flex-wrap items-center">
            ${a.code ? `<button onclick="traOpenLesson('${esc(a.code)}')" class="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-[12px] font-semibold text-neutral-700">この章を開く</button>` : ''}
            ${r.done ? '' : `<button onclick="traResolveReport('${esc(r.at)}')" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold">対応済みにする</button>`}
            <span class="text-[11px] text-neutral-400">${esc(a.model || '')}</span>
          </div>
        </div>`;
      }).join('')}
    </div></div>`);
}

async function traResolveReport(at) {
  try { await API.senseiResolve(at); loadSenseiReports(); } catch (e) { alert(e.message); }
}
/* 報告された章を、そのまま研修画面で開く（owner は段の制限を受けない）。 */
function traOpenLesson(code) { nav('training'); setTimeout(() => trLesson(code), 400); }
window.loadSenseiReports = loadSenseiReports; window.traResolveReport = traResolveReport; window.traOpenLesson = traOpenLesson;

/* 自分が出した質問と、返ってきた答え。 */
async function loadMyAsks() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('trMyAsks'); if (!box) return;
  let d; try { d = await API.trainingMyAsks(); } catch (e) { box.innerHTML = ''; return; }
  const rows = (d.rows || []).slice(0, 5);
  if (!rows.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div style="margin-top:14px;padding:14px 16px;border:1px solid var(--border);border-radius:12px">
    <div style="font-size:12.5px;font-weight:700;color:var(--text)">出した質問</div>
    ${rows.map(r => `<div style="border-top:1px dotted var(--border);padding:8px 0;margin-top:6px">
      <div class="muted" style="font-size:11px">${esc(r.kind)}　${esc(String(r.at).slice(0, 16).replace('T', ' '))}${r.answeredAt ? '' : '　返事を待っています'}</div>
      <div style="font-size:12.5px;color:var(--text);margin-top:2px;white-space:pre-wrap">${esc(r.body)}</div>
      ${r.answer ? `<div style="font-size:12.5px;margin-top:5px;padding-left:10px;border-left:3px solid var(--primary);color:var(--text);white-space:pre-wrap">${esc(r.answer)}</div>` : ''}
    </div>`).join('')}</div>`;
}

/* ============================================================
   教材の図
   文字だけでは入らないものだけを描く。装飾の図は置かない。
   色はテーマ変数を使う（暗い配色でも読めるように）。
   ============================================================ */
/* 図の設計幅。390pxの画面で、図の枠の内側はちょうどこの幅になる。
   ここを実際の描画幅に合わせておくと、図の中の12pxは画面でも12pxで出る。
   348で作っていたときは0.845倍に縮んで、11.5pxが9.7pxになっていた。 */
const FIGW = 294;

const FIGURES = {
  // 玄関先の最初の10秒。名乗りの3点はどこまでが義務で、どこからが努力義務か
  opening: () => FIGURES.__steps('勧誘を始める前に言う（世間話のあとでは遅い）', [
    { n: '1', t: '会社の名前', d: '特定商取引法 第3条　義務' },
    { n: '2', t: '勧誘が目的であること', d: '特定商取引法 第3条　義務' },
    { n: '3', t: '何の商品か（商品の種類）', d: '特定商取引法 第3条　義務' },
    { n: '＋', t: '「このままお話を続けてよろしいですか」', d: '特定商取引法 第3条の2　努力義務', on: false },
  ], [
    { t: 'ここを外すと、点検商法と同じ枠で見られる。', red: true },
    { t: '名乗りを外すと、そのあとのやり取り全部が「勝手に始めた勧誘」になる。' },
  ]),

  genchi: () => FIGURES.__list('この5つが決まるまで、工期も金額も確定しない', [
    { t: '屋根材', d: 'スレート・瓦・金属・陸屋根', e: '工法と防水処理が変わる', c: '#0f7a45' },
    { t: '雨漏りのリスク', d: '穴を開ける工法か', e: '工事保証の範囲を説明する', c: '#e11d48' },
    { t: '地域の条件', d: '塩害・積雪', e: '条件を外すと保証の対象外になることがある', c: '#f59e0b' },
    { t: '分電盤', d: '主幹容量と空き回路', e: '交換なら費用と工期に響く', c: '#0369a1' },
    { t: 'パワコンの置き場所', d: '動作音', e: '先に合意しておく', c: '#64748b' },
  ], '電気工事は電気工事士だけ。営業は分電盤を開けない。配線に触れない。'),

  shisan: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const ins = [['そのお宅の使用量', 'できれば1年ぶん'], ['そのお宅の単価', '明細の実際の単価'], ['自家消費率', '昼に在宅か']];
    const cost = FIGURES.__chips(['パワコンの交換', '定期点検', '分電盤の交換・屋根補修'], 0, W, { bg: '#fff1f2', bd: '#fecdd3', fg: '#9f1239' });
    const notes = ['言ってはいけない：「必ず◯年で元が取れます」「電気代が必ずゼロになります」',
      '「実質0円」は条件が要る。ローンなら支払総額・金利・期間まで伝える。',
      '月々の額だけを示すのは不十分（景品表示法・特商法・割賦販売法）。'].flatMap(t => WR(t, W, 12));
    const y1 = 22, inH = ins.length * 38, y2 = y1 + inH + 30, y3 = y2 + 14 + cost.h + 14;
    const H = y3 + notes.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="試算の前提と、入れ忘れやすい費用">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">同じ設備でも、ここが変われば答えが変わる</text>
      ${ins.map(([t, d], i) => `
        <rect x="0" y="${y1 + i * 38}" width="${W}" height="32" rx="8" fill="#0f7a45" fill-opacity=".09" stroke="#0f7a45"/>
        <text x="12" y="${y1 + i * 38 + 14}" font-size="12.5" fill="currentColor" font-weight="700">${t}</text>
        <text x="12" y="${y1 + i * 38 + 27}" font-size="11.5" fill="currentColor" opacity=".7">${d}</text>`).join('')}
      <text x="0" y="${y1 + inH + 12}" font-size="12" fill="currentColor">↓　この3つを入れて出すのが「試算」。保証ではない</text>
      <text x="0" y="${y2 + 4}" font-size="12.5" fill="#e11d48" font-weight="700">入れ忘れると「話が違う」と言われる費用</text>
      <g transform="translate(0,${y2 + 14})">${cost.html}</g>
      ${notes.map((t, i) => `<text x="0" y="${y3 + 12 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  hatsuden: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [['影', 'パネルは直列。1枚の一部でも、まとまり全体が落ちることがある'],
      ['温度', '真夏はモジュールが熱くなって効率が落ちる'],
      ['経年劣化', '年およそ0.4%。20年で1割弱'],
      ['変換・配線ロス、汚れ', '試算の数値がこれを見込んでいるか確かめる']];
    const L = rows.map(([t, d]) => [t, WR(d, W - 14, 11.5)]);
    let y = 118;
    const body = L.map(([t, d]) => {
      const top = y; y += 20 + d.length * 15;
      return `<rect x="0" y="${top}" width="4" height="${14 + d.length * 15}" rx="2" fill="#e11d48"/>
        <text x="12" y="${top + 12}" font-size="12.5" fill="currentColor" font-weight="700">${t}</text>
        ${d.map((x, i) => `<text x="12" y="${top + 27 + i * 15}" font-size="11.5" fill="currentColor" opacity=".75">${x}</text>`).join('')}`;
    }).join('');
    const tail = WR('一番伸びるのは春から初夏。真夏ではない。月別を見せると驚かれる。', W, 12);
    const H = y + 6 + tail.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="発電量の見積りかた">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">出発点</text>
      <rect x="0" y="20" width="${W}" height="42" rx="8" fill="#0f7a45"/>
      <text x="${W / 2}" y="38" font-size="13" fill="#fff" text-anchor="middle" font-weight="700">1kWあたり 年 1,000〜1,200kWh</text>
      <text x="${W / 2}" y="55" font-size="11.5" fill="#fff" text-anchor="middle" opacity=".85">5kWなら 年 5,000〜6,000kWh</text>
      <text x="0" y="79" font-size="12" fill="currentColor" opacity=".75">ここから方角・角度・影・地域で増減させる。</text>
      <text x="0" y="95" font-size="12" fill="currentColor" opacity=".75">確定するのは屋根を見てから。</text>
      <text x="0" y="114" font-size="12" fill="#e11d48" font-weight="700">減る方向に効くもの（カタログより小さくなる）</text>
      ${body}
      ${tail.map((t, i) => `<text x="0" y="${y + 18 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  kwtanka: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const card = (y, label, total, kw, unit) => `
      <rect x="0" y="${y}" width="${W}" height="54" rx="10" fill="var(--surface-2)" stroke="var(--border)"/>
      <text x="12" y="${y + 20}" font-size="12.5" fill="currentColor" opacity=".65">${label}</text>
      <text x="12" y="${y + 42}" font-size="18" fill="currentColor" font-weight="700">${total}</text>
      <text x="${W * .31}" y="${y + 42}" font-size="12.5" fill="currentColor" opacity=".7">${kw}</text>
      <text x="${W - 12}" y="${y + 36}" font-size="15" fill="currentColor" font-weight="700" text-anchor="end">${unit}</text>`;
    const chips = FIGURES.__chips(['足場', '屋根の補修', '分電盤の交換', '申請費用', '保証の年数と範囲'], 0, W, { bg: '#fff1f2', bd: '#fecdd3', fg: '#9f1239' });
    const tail = WR('他社の見積は否定しない。「この項目が含まれていないようです」と事実で言う。', W, 12);
    const h2 = WR('同じkW単価でも、含まれているものが違えば比べられない', W, 12).length;
    const y2 = 150, y3 = y2 + 4 + h2 * 15 + 8 + chips.h + 8;
    const H = y3 + tail.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="総額ではなくkW単価で比べる">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">同じ150万円でも、載る量が違えば単価は違う</text>
      ${card(22, 'A社', '150万円', '5kW', '30万円 / kW')}
      ${card(84, 'B社', '150万円', '6kW', '25万円 / kW')}
      ${WR('同じkW単価でも、含まれているものが違えば比べられない', W, 12).map((t, i) => `<text x="0" y="${y2 + 4 + i * 15}" font-size="12" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      <g transform="translate(0,${y2 + 4 + h2 * 15 + 6})">${chips.html}</g>
      ${tail.map((t, i) => `<text x="0" y="${y3 + 12 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  kigen: () => {
    const W = FIGW, BW = 240, WR = FIGURES.__wrapT;
    const bars = [['クーリングオフ', '8日', W * .14, '#0f7a45', '契約書面を受け取った日から'],
      ['過量販売の解除', '1年', W * .33, '#0369a1', '契約から'],
      ['取消権', '1年', W * .33, '#f59e0b', '誤認に気づいた時から'],
      ['取消権（上限）', '5年', W * .69, '#f59e0b', '契約を結んだ時から']];
    const notes = [['書面の記載事項が欠けていると、クーリングオフの期間がそもそも始まらない。', true],
      ['会社が請求できる額には法律で上限がある。', false],
      ['契約書に高額な違約金を書いても、上限を超える部分は無効。', false],
      ['電子メール等での交付もできるが、定められた方法で承諾を得る必要がある。', false]];
    let y = 22;
    const body = bars.map(([n, d, len, c, from]) => {
      const top = y; y += 42;
      return `<text x="0" y="${top + 12}" font-size="12.5" fill="currentColor" font-weight="700">${n}</text>
        <text x="${W}" y="${top + 12}" font-size="11.5" fill="currentColor" opacity=".7" text-anchor="end">${from}</text>
        <rect x="0" y="${top + 18}" width="${len}" height="18" rx="4" fill="${c}" opacity=".9"/>
        <text x="6" y="${top + 31}" font-size="11.5" fill="#fff" font-weight="700">${d}</text>`;
    }).join('');
    const nl = notes.flatMap(([t, red]) => WR(t, W, 12).map(x => [x, red]));
    const H = y + 6 + nl.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="契約のあとに効いてくる期限">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">起点がそれぞれ違う。日数だけ覚えても間違える</text>
      ${body}
      ${nl.map(([t, red], i) => `<text x="0" y="${y + 18 + i * 16}" font-size="12" fill="${red ? '#e11d48' : 'currentColor'}" ${red ? 'font-weight="700"' : 'opacity=".8"'}>${t}</text>`).join('')}
    </svg>`;
  },

  bill: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [['基本料金', '#94a3b8', '使わなくてもかかる', false],
      ['電力量料金', '#0f7a45', '使った量に応じる。段階で単価が変わる', true],
      ['燃料費調整額', '#f59e0b', '燃料価格に連動。毎月動く', true],
      ['再エネ賦課金', '#64748b', '使った量に比例', true]];
    const notes = ['関西・中国・四国・沖縄は「基本料金」ではなく「最低料金」という形。明細の見た目が違う。',
      '燃料費調整額はマイナス（値引き）になることもある。再エネ賦課金の単価は年度ごとに改定。'].flatMap(t => WR(t, W, 12));
    const BW = W * .36, TX = W * .4;
    let y = 24;
    const body = rows.map(([n, c, d, cut]) => {
      const dl = WR(d, W - TX, 11.5);
      const top = y;
      const h = Math.max(34, 4 + dl.length * 15 + 16);   // 説明の行数＋結論の1行が入る高さ
      y += h + 8;
      return `<rect x="0" y="${top}" width="${BW}" height="${Math.min(h, 34)}" rx="6" fill="${c}" opacity=".9"/>
        <text x="${BW / 2}" y="${top + Math.min(h, 34) / 2 + 5}" font-size="12" fill="#fff" text-anchor="middle" font-weight="700">${n}</text>
        ${dl.map((x, i) => `<text x="${TX}" y="${top + 13 + i * 15}" font-size="11.5" fill="currentColor" opacity=".75">${x}</text>`).join('')}
        <text x="${TX}" y="${top + 15 + dl.length * 15}" font-size="11.5" fill="${cut ? '#0f7a45' : '#e11d48'}" font-weight="700">${cut ? '太陽光で減る' : '基本料金は残る'}</text>`;
    }).join('');
    const H = y + 6 + notes.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="電気代の明細の内訳">
      <text x="0" y="13" font-size="12" fill="currentColor" opacity=".65">1か月の請求額は、この4つでできている</text>
      ${body}
      ${notes.map((t, i) => `<text x="0" y="${y + 12 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  tiered: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    // 帯は重ねない。重ねると後から描いた帯が前の帯のラベルを隠す（一度それで消えた）。
    const bands = [['第3段階', '300kWh〜', 46, '#0f7a45', '#fff'],
      ['第2段階', '120〜300kWh', 38, '#4ade80', '#14532d'],
      ['第1段階', 'およそ〜120kWh', 32, '#bbf7d0', '#14532d']];
    const notes = ['だから、たくさん使っている家ほど削減額が大きくなる。',
      '使用量が少ない家では効きにくい。同じ設備でも家によって効き方が違うのはこのため。'].flatMap(t => WR(t, W, 12));
    const BX = 68, BW = W - BX;
    let y = 24;
    const ys = [];
    const body = bands.map(([n, r, h, c, tc]) => {
      const top = y; ys.push([top, h]); y += h + 6;
      return `<rect x="${BX}" y="${top}" width="${BW}" height="${h}" rx="5" fill="${c}"/>
        <text x="${BX - 6}" y="${top + h / 2 + 4}" font-size="12" fill="currentColor" text-anchor="end" font-weight="700">${n}</text>
        <text x="${BX + 10}" y="${top + h / 2 + 4}" font-size="11.5" fill="${tc}">${r}</text>`;
    }).join('');
    const cutTop = ys[0][0], cutBot = ys[1][0] + ys[1][1];     // 上2段にかかる
    const yN = y + 6;
    const H = yN + 18 + notes.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="三段階料金と、太陽光で減る部分">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">1kWhあたりの単価（イメージ）</text>
      ${body}
      <path d="M24 ${y - 6} L24 ${cutTop}" stroke="currentColor" stroke-width="1.5" opacity=".4" marker-end="url(#tiAr)"/>
      <defs><marker id="tiAr" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="currentColor" opacity=".4"/></marker></defs>
      <text x="14" y="${(cutTop + y) / 2}" font-size="11" fill="currentColor" opacity=".6" text-anchor="middle" transform="rotate(-90 14 ${(cutTop + y) / 2})">使うほど高い</text>
      <path d="M${W - 4} ${cutTop} L${W - 1} ${cutTop} L${W - 1} ${cutBot} L${W - 4} ${cutBot}" fill="none" stroke="#e11d48" stroke-width="2"/>
      <text x="0" y="${yN + 12}" font-size="12" fill="#e11d48" font-weight="700">自家消費で減るのは、上の2段から（赤い印）</text>
      ${notes.map((t, i) => `<text x="0" y="${yN + 30 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  kaiden: () => {
    const d = [[2010,21.39],[2012,23.44],[2014,27.49],[2016,24.31],[2018,27.73],[2020,25.82],[2022,34.00],[2024,32.80]];
    const W = FIGW, WR = FIGURES.__wrapT;
    const max = 36, x0 = 26, y0 = 150, w = W - 34, h = 112;
    const px = (i) => x0 + i * (w / (d.length - 1));
    const py = (v) => y0 - (v / max) * h;
    const note = WR('出典：経済産業省資源エネルギー庁（自社開示資料より）。再エネ賦課金は含まれていません。', W, 11.5);
    const H = 172 + note.length * 15;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="家庭用の電気料金平均単価の推移">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">家庭用の電気料金 平均単価（円/kWh）</text>
      ${[10, 20, 30].map(v => `<line x1="${x0}" y1="${py(v)}" x2="${x0 + w}" y2="${py(v)}" stroke="currentColor" opacity=".12"/>
        <text x="${x0 - 5}" y="${py(v) + 4}" font-size="11" fill="currentColor" opacity=".55" text-anchor="end">${v}</text>`).join('')}
      <polyline points="${d.map((p, i) => `${px(i)},${py(p[1])}`).join(' ')}" fill="none" stroke="#e11d48" stroke-width="2.5"/>
      ${d.map((p, i) => `<circle cx="${px(i)}" cy="${py(p[1])}" r="3.2" fill="#e11d48"/>
        ${i % 2 === 0 ? `<text x="${px(i)}" y="${y0 + 15}" font-size="11" fill="currentColor" opacity=".6" text-anchor="middle">${p[0]}</text>` : ''}`).join('')}
      <text x="${px(0) + 2}" y="${py(21.39) - 9}" font-size="11.5" fill="#e11d48" font-weight="700">21.39</text>
      <text x="${px(6)}" y="${py(34.0) - 8}" font-size="11.5" fill="#e11d48" font-weight="700" text-anchor="middle">34.00</text>
      ${note.map((t, i) => `<text x="0" y="${180 + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  fit: () => {
    const d = [[2009,48],[2012,42],[2014,37],[2016,31],[2018,26],[2020,21],[2022,17],[2024,16]];
    const W = FIGW, WR = FIGURES.__wrapT;
    const max = 52, x0 = 26, y0 = 150, w = W - 34, h = 112;
    const px = (i) => x0 + i * (w / (d.length - 1));
    const py = (v) => y0 - (v / max) * h;
    const n1 = WR('およそ3分の1。買取単価は設備価格の低下に合わせて見直されてきたものです。', W, 11.5);
    const n2 = WR('年度ごとに改定されます。当年度の確定値は必ず公表資料で確認してください。', W, 11.5);
    /* 年の目盛りは y0+15=165（11px）なので下端は約168。
       注記をそこから始めると1pxかぶる。8px下げて184から置く。 */
    const NY = 184;
    const H = NY - 4 + (n1.length + n2.length) * 15 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="住宅用太陽光の買取単価の推移">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">住宅用（10kW未満）の買取単価（円/kWh）</text>
      ${[10, 20, 30, 40].map(v => `<line x1="${x0}" y1="${py(v)}" x2="${x0 + w}" y2="${py(v)}" stroke="currentColor" opacity=".12"/>
        <text x="${x0 - 5}" y="${py(v) + 4}" font-size="11" fill="currentColor" opacity=".55" text-anchor="end">${v}</text>`).join('')}
      <polyline points="${d.map((p, i) => `${px(i)},${py(p[1])}`).join(' ')}" fill="none" stroke="#0f7a45" stroke-width="2.5"/>
      ${d.map((p, i) => `<circle cx="${px(i)}" cy="${py(p[1])}" r="3.2" fill="#0f7a45"/>
        ${i % 2 === 0 ? `<text x="${px(i)}" y="${y0 + 15}" font-size="11" fill="currentColor" opacity=".6" text-anchor="middle">${p[0]}</text>` : ''}`).join('')}
      <text x="${px(0) + 2}" y="${py(48) - 9}" font-size="11.5" fill="#0f7a45" font-weight="700">48</text>
      <text x="${px(7) - 6}" y="${py(16) - 8}" font-size="11.5" fill="#0f7a45" font-weight="700" text-anchor="end">16</text>
      ${n1.map((t, i) => `<text x="0" y="${NY + i * 15}" font-size="11.5" fill="#b45309" font-weight="700">${t}</text>`).join('')}
      ${n2.map((t, i) => `<text x="0" y="${NY + 4 + n1.length * 15 + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  battery: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const t1 = WR('容量が大きくても出力が小さいと、同時に多くは動かない', W, 12);
    const l1 = WR('ただし200V非対応だとIH・エコキュートは動かない', W - 28, 11.5);
    const l2 = WR('どの部屋を生かすかを先に決める', W - 28, 11.5);
    const y2 = 112 + t1.length * 16;
    const b1 = 44 + l1.length * 15, b2 = 44 + l2.length * 15;
    const H = y2 + 20 + b1 + 10 + b2 + 4;
    const box = (y, h, t, s, lines, on) => `
      <rect x="0" y="${y}" width="${W}" height="${h}" rx="8" fill="${on ? '#0f7a45' : 'currentColor'}" fill-opacity="${on ? '.1' : '.06'}"/>
      <text x="14" y="${y + 20}" font-size="12.5" fill="${on ? '#0f7a45' : 'currentColor'}" font-weight="700">${t}</text>
      <text x="14" y="${y + 37}" font-size="12" fill="currentColor" opacity=".85">${s}</text>
      ${lines.map((x, i) => `<text x="14" y="${y + 53 + i * 15}" font-size="11.5" fill="${on ? '#e11d48' : 'currentColor'}" opacity="${on ? '1' : '.65'}">${x}</text>`).join('')}`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="蓄電池の容量と出力、全負荷と特定負荷">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">容量（kWh）と出力（kW）は別のもの</text>
      <rect x="0" y="22" width="${(W - 10) / 2}" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".45"/>
      <text x="${(W - 10) / 4}" y="44" font-size="13" fill="currentColor" text-anchor="middle" font-weight="700">容量 kWh</text>
      <text x="${(W - 10) / 4}" y="62" font-size="11.5" fill="currentColor" text-anchor="middle" opacity=".7">ためられる量</text>
      <text x="${(W - 10) / 4}" y="79" font-size="11" fill="currentColor" text-anchor="middle" opacity=".55">どれだけ持つか</text>
      <rect x="${(W + 10) / 2}" y="22" width="${(W - 10) / 2}" height="66" rx="8" fill="none" stroke="#0f7a45" stroke-width="2"/>
      <text x="${W - (W - 10) / 4}" y="44" font-size="13" fill="#0f7a45" text-anchor="middle" font-weight="700">出力 kW</text>
      <text x="${W - (W - 10) / 4}" y="62" font-size="11.5" fill="currentColor" text-anchor="middle" opacity=".7">同時に使える力</text>
      <text x="${W - (W - 10) / 4}" y="79" font-size="11" fill="currentColor" text-anchor="middle" opacity=".55">何台いっぺんに</text>
      ${t1.map((t, i) => `<text x="0" y="${106 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
      <text x="0" y="${y2 + 12}" font-size="12.5" fill="currentColor" opacity=".65">停電したとき</text>
      ${box(y2 + 20, b1, '全負荷型', '家全体に電気が届く', l1, true)}
      ${box(y2 + 20 + b1 + 10, b2, '特定負荷型', '事前に決めた回路だけ', l2, false)}
    </svg>`;
  },

  roof: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [['南', 100, '#0f7a45'], ['東・西', 85, '#4ade80'], ['北', 0, '#f59e0b']];
    const BX = 68, BW = W - BX - 44;
    const notes = ['角度は30度前後が目安。ただし最後は屋根の勾配・影・現地調査で決まる。',
      '北は南より落ちる。どれだけ落ちるかは屋根の勾配と影で変わるので、現地で測ってから出す。'].flatMap(t => WR(t, W, 12));
    const H = 24 + rows.length * 34 + 10 + notes.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="屋根の方角と発電量の目安">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">南面を100としたときの目安</text>
      ${rows.map(([n, v, c], i) => {
        const y = 24 + i * 34;
        return `<text x="0" y="${y + 17}" font-size="12.5" fill="currentColor" font-weight="700">${n}</text>
          ${+v ? `<rect x="${BX}" y="${y + 3}" width="${+v / 100 * BW}" height="20" rx="5" fill="${c}"/>
            <text x="${BX + +v / 100 * BW + 5}" y="${y + 18}" font-size="12" fill="currentColor" font-weight="700">${v}%</text>`
               : `<text x="${BX}" y="${y + 18}" font-size="11.5" fill="currentColor" opacity=".7">南より落ちる（現地で測る）</text>`}`;
      }).join('')}
      ${notes.map((t, i) => `<text x="0" y="${34 + rows.length * 34 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  __komaSvg: (label, head, panels) => {
    const hl = head ? FIGURES.__wrapT(head, FIGW, 12) : [];   // 見出しも枠の幅で折り返す
    const top = hl.length ? hl.length * 16 + 6 : 4;
    const H = top + FIGURES.__komaH(panels) + 10;   // 下の余白。詰めると注記の下端が切れる
    return `<svg viewBox="0 0 ${FIGW} ${H}" width="100%" role="img" aria-label="${label}">
      ${hl.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12" fill="currentColor" opacity=".6">${t}</text>`).join('')}
      <g transform="translate(0,${top})">${FIGURES.__koma(panels)}</g>
    </svg>`;
  },
  /* コマの高さ。__komaH と __koma の2か所に同じ式を書いていたせいで、
     片方だけ直したときに高さが足りず、オチが切れた。式はここだけに置く。 */
  __komaPH: (p) => {
    const lines = FIGURES.__komaSay(p).length;
    const nl = FIGURES.__komaNote(p).length;
    const byText = 44 + lines * 17 + nl * 16 + 6 * (nl ? 1 : 0) + (p.scene ? 18 : 0);
    const faceBottom = (p.scene ? 64 : 46) + 30;     // 顔は吹き出しより下に伸びる
    return Math.max(byText, faceBottom + (nl ? 10 + nl * 16 : 10));
  },
  // 注記も枠の幅で折り返す。1行で置くと右が切れて、結論が読めなくなる
  __komaNote: (p) => (p.note ? FIGURES.__wrapT(p.note, FIGW - 22, 12) : []),
  // セリフは吹き出しの幅で折り返す。手で改行した行が幅を超えていたら、さらに折る。
  __komaSay: (p) => (p.say || []).flatMap(t => FIGURES.__wrapT(t, FIGW - 68 - 22, 13)),
  __komaH: (panels) => panels.reduce((n, p) => n + FIGURES.__komaPH(p), 0) + 10 * (panels.length - 1),

  __koma: (panels) => {
    const PW = FIGW, GAP = 10;
    /* コマの高さは中身で決める。固定にすると、短いコマに空きができて間延びする。
       場面のコマ（who なし）は、見出しの1行ぶんを足す。 */
    const ph = FIGURES.__komaPH;

    /* 顔は表情を変える。全員が同じ笑顔だと、どのコマが悪い例なのかが
       赤い注記の文字を読むまで分からない。4コマなのに顔で判断できないのは作りの負け。
         ok    … ふつう
         sweat … 悪い例を言っている側（汗）
         angry … 怒っているお客様
         down  … 青ざめている側 */
    const face = (x, y, who, mood) => {
      const c = who === 'cust' ? '#94a3b8' : '#0f7a45';
      const m = mood || 'ok';
      const mouth = m === 'angry' ? `M${x - 6} ${y + 9} q6 -5 12 0`
                    : m === 'down' ? `M${x - 6} ${y + 9} q6 -4 12 0`
                    : `M${x - 6} ${y + 6} q6 5 12 0`;
      const brow = m === 'angry'
        ? `<path d="M${x - 9} ${y - 8} l6 3 M${x + 9} ${y - 8} l-6 3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`
        : m === 'sweat' || m === 'down'
          ? `<path d="M${x - 9} ${y - 7} l6 -2 M${x + 9} ${y - 7} l-6 -2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` : '';
      const drop = (m === 'sweat' || m === 'down')
        ? `<path d="M${x + 15} ${y - 10} q4 6 0 9 q-4 -3 0 -9z" fill="#38bdf8"/>` : '';
      const mad = m === 'angry'
        ? `<path d="M${x - 20} ${y - 16} l-5 -5 M${x - 22} ${y - 10} l-7 -2 M${x - 20} ${y - 4} l-6 3" stroke="#e11d48" stroke-width="2" stroke-linecap="round"/>` : '';
      return `<circle cx="${x}" cy="${y}" r="15" fill="${c}"/>
        <circle cx="${x - 5}" cy="${y - 3}" r="2" fill="#fff"/><circle cx="${x + 5}" cy="${y - 3}" r="2" fill="#fff"/>
        ${brow}
        <path d="${mouth}" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M${x} ${y + 16} v14 M${x - 11} ${y + 22} h22" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>
        ${drop}${mad}`;
    };

    const bubble = (x, y, w, lines, tail) => `
      <rect x="${x}" y="${y}" width="${w}" height="${18 + lines.length * 17}" rx="9" fill="var(--surface)" stroke="currentColor" stroke-opacity=".3" stroke-width="1.5"/>
      <path d="${tail}" fill="var(--surface)" stroke="currentColor" stroke-opacity=".3" stroke-width="1.5"/>
      ${lines.map((t, i) => `<text x="${x + 11}" y="${y + 21 + i * 17}" font-size="13" fill="currentColor">${t}</text>`).join('')}`;

    // 1列に縦積み。2列にすると390pxの画面で右の列が隠れ、オチが見えなくなる。
    let oy = 0;
    return panels.map((p, i) => {
      const H = ph(p), y = oy; oy += H + GAP;
      const top = p.scene ? 42 : 24;                       // 場面の見出しがある分だけ下げる
      const fy = p.scene ? 64 : 46;
      return `<g transform="translate(0,${y})">
        <rect x="0" y="0" width="${PW}" height="${H}" rx="10" fill="${p.scene ? 'rgba(225,29,72,.05)' : 'var(--surface-2)'}" stroke="${p.scene ? '#e11d48' : 'currentColor'}" stroke-opacity="${p.scene ? '.5' : '.18'}" stroke-width="1.5"/>
        <text x="11" y="20" font-size="13" fill="currentColor" opacity=".55" font-weight="700">${i + 1}</text>
        ${p.scene ? `<text x="30" y="20" font-size="12" fill="#e11d48" font-weight="700">${p.scene}</text>` : ''}
        ${p.who ? face(p.who === 'cust' ? PW - 30 : 30, fy, p.who, p.mood) : ''}
        ${bubble(p.who === 'cust' ? 12 : 56, top, PW - 68, FIGURES.__komaSay(p),
          p.who === 'cust' ? `M${PW - 68} ${top + 20} l13 7 l-13 4 z` : `M56 ${top + 20} l-13 7 l13 4 z`)}
        ${FIGURES.__komaNote(p).map((t, k, a) => `<text x="11" y="${H - 9 - (a.length - 1 - k) * 16}" font-size="12" fill="${p.bad ? '#e11d48' : '#0f7a45'}" font-weight="700">${t}</text>`).join('')}
      </g>`;
    }).join('');
  },

  // kW と kWh。混ぜると全部ずれるので、最初に分ける
  kwkwh: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const d1 = WR('パネルの容量。「5kWのパネル」は設備の大きさ', W - 28, 12);
    const d2 = WR('発電した量。蓄電池にためられる量', W - 28, 12);
    const h1 = 40 + d1.length * 16, h2 = 40 + d2.length * 16;
    const tail = ['例：5kWのパネルで、年に5,000〜6,000kWh が目安',
      '蛇口の太さが kW、バケツに溜まった水が kWh。'].flatMap(t => WR(t, W, 12.5));
    const warn = WR('「5kWってどれくらい減る？」に、量の話で即答しないこと。', W, 12.5);
    const y2 = 22 + h1 + 8, y3 = y2 + h2 + 14;
    const H = y3 + tail.length * 17 + 6 + warn.length * 17 + 4;
    const card = (y, h, k, t, lines, c) => `
      <rect x="0" y="${y}" width="${W}" height="${h}" rx="10" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".2"/>
      <text x="14" y="${y + 27}" font-size="19" font-weight="700" fill="${c}">${k}</text>
      <text x="${k === 'kW' ? 60 : 72}" y="${y + 27}" font-size="13.5" font-weight="700" fill="currentColor">${t}</text>
      ${lines.map((x, i) => `<text x="14" y="${y + 48 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${x}</text>`).join('')}`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="kWは力の大きさ、kWhは量">
      <text x="0" y="13" font-size="12" fill="currentColor" opacity=".65">ここを混ぜると、設備の話と発電量の話がすり替わる</text>
      ${card(22, h1, 'kW', '力の大きさ', d1, '#0f7a45')}
      ${card(y2, h2, 'kWh', '量', d2, '#2878d0')}
      ${tail.map((t, i) => `<text x="0" y="${y3 + 12 + i * 17}" font-size="12.5" fill="currentColor" ${i === 0 ? 'font-weight="700"' : 'opacity=".85"'}>${t}</text>`).join('')}
      ${warn.map((t, i) => `<text x="0" y="${y3 + 18 + tail.length * 17 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  dcac: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const head = WR('カタログの発電量が、この損失を見込んだ数字かどうかを確認する', W, 12.5);
    const mid = WR('ここで数%が失われる（変換効率はおおむね95%前後）', W, 12.5);
    const tail = WR('パネルがつくるのは直流。家で使うのは交流。だから間にパワコンが要る。', W, 12.5);
    const y0 = 6 + head.length * 16;
    const BW = (W - 24) / 3;
    const H = y0 + 62 + mid.length * 17 + 14 + tail.length * 17 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="パネルは直流、家は交流。パワコンで変換し数パーセント失われる">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${[['パネル', '直流 DC', 0, '#0f7a45'], ['パワコン', '変換', 1, '#2878d0'], ['家の中', '交流 AC', 2, '#0f7a45']]
        .map(([t, s2, i, c]) => `
          <rect x="${i * (BW + 12)}" y="${y0 + 4}" width="${BW}" height="52" rx="9" fill="var(--surface-2)" stroke="${c}" stroke-width="1.5"/>
          <text x="${i * (BW + 12) + BW / 2}" y="${y0 + 26}" font-size="12.5" font-weight="700" fill="currentColor" text-anchor="middle">${t}</text>
          <text x="${i * (BW + 12) + BW / 2}" y="${y0 + 45}" font-size="12" fill="${c}" font-weight="700" text-anchor="middle">${s2}</text>`).join('')}
      ${[0, 1].map(i => `<path d="M${i * (BW + 12) + BW + 1} ${y0 + 30} h10 l-4 -4 m4 4 l-4 4" stroke="currentColor" stroke-width="2" fill="none" stroke-opacity=".6"/>`).join('')}
      ${mid.map((t, i) => `<text x="0" y="${y0 + 76 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      ${tail.map((t, i) => `<text x="0" y="${y0 + 90 + mid.length * 17 + i * 17}" font-size="12.5" fill="currentColor" opacity=".85">${t}</text>`).join('')}
    </svg>`;
  },

  nissha: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const t1 = WR('日照時間が長くても、弱い光なら発電量は伸びない。', W, 12.5);
    const t2 = WR('「うちは日当たりがいい」に、日照時間の話だけで答えない。', W, 12.5);
    const row = (y, t, d, barW, c, on) => `
      <rect x="0" y="${y}" width="${W}" height="60" rx="10" fill="var(--surface-2)" stroke="${on ? '#0f7a45' : 'currentColor'}" stroke-opacity="${on ? '1' : '.2'}" stroke-width="${on ? 1.5 : 1}"/>
      <text x="14" y="${y + 22}" font-size="13.5" font-weight="700" fill="currentColor">${t}</text>
      <text x="14" y="${y + 39}" font-size="12" fill="currentColor" opacity=".8">${d}</text>
      <rect x="14" y="${y + 46}" width="${barW}" height="10" rx="5" fill="${c}"/>`;
    const H = 162 + t1.length * 17 + t2.length * 17;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="日照時間と日射量の違い">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">発電量に効くのは、長さではなく強さ</text>
      ${row(20, '日照時間', '日が照った「長さ」', W - 60, '#94a3b8', false)}
      ${row(88, '日射量', '降り注いだエネルギーの「量」', (W - 60) * .55, '#0f7a45', true)}
      ${t1.map((t, i) => `<text x="0" y="${168 + i * 17}" font-size="12.5" fill="currentColor" opacity=".85">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${174 + t1.length * 17 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  engai: () => FIGURES.__steps('海の近くは、提案より先に確認する', [
    { n: '1', t: '設置できる地域か', d: 'メーカーごとに可否が違う' },
    { n: '2', t: '保証の条件はどうか', d: '条件を満たさないと保証対象外' },
    { n: '3', t: '対応するラインナップはあるか', d: '対応容量はそのつど確認する' },
  ], [{ t: '確認せずに売ると、保証の対象外になるおそれがある。', red: true }]),

  string: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const PN = 6, PW2 = (W - 5 * 6) / PN;
    const mid = WR('1枚に影がかかると、このまとまり全体の発電が落ちることがある', W, 12.5);
    const t2 = WR('電柱・アンテナ・隣家・木。季節で影の向きが変わることまで見る。', W, 12.5);
    const t3 = WR('「1枚くらい大丈夫」ではない。直列なので全体に響く（バイパスダイオードやオプティマイザで和らぐ場合はある）。', W, 12.5);
    const y1 = 24, y2 = y1 + 46 + 8;
    const H = y2 + mid.length * 17 + 24 + 17 + t2.length * 17 + 4 + t3.length * 17 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="直列につないだストリングは1枚の影で全体が落ちる">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">直列につないだまとまり＝ストリング</text>
      ${[0,1,2,3,4,5].map(i => `<rect x="${i * (PW2 + 6)}" y="${y1}" width="${PW2}" height="40" rx="5" fill="${i === 3 ? '#64748b' : '#0f7a45'}"/>
        ${i === 3 ? `<path d="M${i * (PW2 + 6) + 5} ${y1 + 7} l${PW2 - 10} 26 M${i * (PW2 + 6) + 5} ${y1 + 23} l${PW2 - 16} 14" stroke="#1e293b" stroke-width="2.5" opacity=".7"/>` : ''}
        ${i < 5 ? `<line x1="${i * (PW2 + 6) + PW2}" y1="${y1 + 20}" x2="${(i + 1) * (PW2 + 6)}" y2="${y1 + 20}" stroke="currentColor" stroke-width="2.5" stroke-opacity=".5"/>` : ''}`).join('')}
      ${mid.map((t, i) => `<text x="0" y="${y2 + 12 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      <text x="0" y="${y2 + mid.length * 17 + 30}" font-size="13" fill="currentColor" font-weight="700">だから影の確認が要る</text>
      ${t2.map((t, i) => `<text x="0" y="${y2 + mid.length * 17 + 48 + i * 17}" font-size="12.5" fill="currentColor" opacity=".8">${t}</text>`).join('')}
      ${t3.map((t, i) => `<text x="0" y="${y2 + mid.length * 17 + 52 + t2.length * 17 + i * 17}" font-size="12.5" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  hybrid: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const head = WR('まずは既設パワコンの年数。最後は既設の型番と設置条件を見て決める', W, 12.5);
    const t1 = WR('電池はリチウムイオンが主流。ただし同じリチウムイオンでも材料で特性が違う。', W, 12.5);
    const y0 = 6 + head.length * 16;
    const card = (y, t, l1, l2, when, on) => `
      <rect x="0" y="${y}" width="${W}" height="78" rx="10" fill="var(--surface-2)" stroke="${on ? '#0f7a45' : 'currentColor'}" stroke-opacity="${on ? '1' : '.2'}" stroke-width="${on ? 1.5 : 1}"/>
      <text x="14" y="${y + 22}" font-size="13.5" font-weight="700" fill="currentColor">${t}</text>
      <text x="14" y="${y + 41}" font-size="12" fill="currentColor" opacity=".85">${l1}</text>
      <text x="${W - 14}" y="${y + 41}" font-size="12.5" fill="currentColor" font-weight="700" text-anchor="end">${l2}</text>
      <text x="14" y="${y + 62}" font-size="12" fill="#0f7a45" font-weight="700">${when}</text>`;
    const y2 = y0 + 86;
    const H = y2 + 78 + 14 + t1.length * 17 + 20;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="単機能型とハイブリッド型のちがい">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${card(y0 + 4, '単機能型', '太陽光のパワコン ＋ 蓄電池のパワコン', '2台', '既設パワコンがまだ新しいとき', false)}
      ${card(y2, 'ハイブリッド型', '太陽光と蓄電池を1台で制御', '1台', 'まとめて入れ替えるとき', true)}
      ${t1.map((t, i) => `<text x="0" y="${y2 + 96 + i * 17}" font-size="12.5" fill="currentColor" opacity=".8">${t}</text>`).join('')}
      <text x="0" y="${y2 + 102 + t1.length * 17}" font-size="12.5" fill="#e11d48" font-weight="700">「リチウムイオンだから同じ」とは言わない。</text>
    </svg>`;
  },

  mode: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const head = WR('どちらが正解ということはない。お客様の優先順位を聞いてから決める', W, 12.5);
    const t1 = WR('SOC＝満充電に対して、いまどれだけ残っているかの割合', W, 12.5);
    const t2 = WR('備えと節約は逆を向く。両取りはできないと先に伝える。', W, 12.5);
    const y0 = 6 + head.length * 16;
    const card = (y, t, d, warn) => `
      <rect x="0" y="${y}" width="${W}" height="72" rx="10" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".2"/>
      <text x="14" y="${y + 22}" font-size="13.5" font-weight="700" fill="currentColor">${t}</text>
      <text x="14" y="${y + 42}" font-size="12" fill="currentColor" opacity=".85">${d}</text>
      <text x="14" y="${y + 61}" font-size="12" fill="#e11d48" font-weight="700">${warn}</text>`;
    const H = y0 + 174 + t1.length * 17 + t2.length * 17;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="運転モードは何を優先するかの設定">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${card(y0 + 4, '節約を優先', '安い時間にためて、高い時間に使う', '残量は減る＝停電への備えは弱まる')}
      ${card(y0 + 84, '備えを優先', '残量を一定以上に保つ', '毎日の節約効果は小さくなる')}
      ${t1.map((t, i) => `<text x="0" y="${y0 + 178 + i * 17}" font-size="12.5" fill="currentColor" font-weight="700">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${y0 + 184 + t1.length * 17 + i * 17}" font-size="12.5" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  kousei: () => FIGURES.__list('どの電力会社の明細にも、この4つが並ぶ', [
    { t: '基本料金', d: '契約の大きさで決まる。使わなくてもかかる', c: '#64748b' },
    { t: '電力量料金', d: '使った分。プランで単価の付き方が変わる', c: '#0f7a45' },
    { t: '燃料費調整額', d: '燃料の値段で上下する。プラスにもマイナスにもなる', c: '#2878d0' },
    { t: '再エネ賦課金', d: '国が年1回決める全国一律の単価。会社を変えても同じ', c: '#f59e0b' },
  ], '「上がった」と言われたら、どれが動いたのかを明細で一緒に切り分ける。'),

  seido: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const d = [[2009,'余剰電力買取が始まる'],[2012,'FIT が始まる'],[2016,'小売の全面自由化'],
      [2017,'改正FIT法（事業計画の認定）'],[2020,'送配電の法的分離'],[2022,'FIP が始まる']];
    const head = WR('年とセットで覚える。住宅用と産業用の制度を混ぜないこと', W, 12.5);
    const tail = WR('家庭用の蓄電池が広く求められた背景は、災害による停電への備えが大きいとされている。', W, 12);
    const y0 = 8 + head.length * 16;
    const H = y0 + d.length * 30 + 10 + tail.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="電気と再エネの制度の移り変わり">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      <line x1="38" y1="${y0 + 2}" x2="38" y2="${y0 + d.length * 30 - 14}" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/>
      ${d.map(([y, t], i) => `<circle cx="38" cy="${y0 + 10 + i * 30}" r="5.5" fill="#0f7a45"/>
        <text x="0" y="${y0 + 14 + i * 30}" font-size="12.5" fill="currentColor" font-weight="700">${y}</text>
        <text x="54" y="${y0 + 15 + i * 30}" font-size="13" fill="currentColor">${t}</text>`).join('')}
      ${tail.map((t, i) => `<text x="0" y="${y0 + d.length * 30 + 8 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  sotsufit: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const tail = WR('引き取り先を案内できるかは、いま自社から案内できる状態かを確認してから言う。', W, 12.5);
    const BW = (W - 26) / 2;
    const H = 150 + tail.length * 17;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="卒FITは売れなくなることではない">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">卒FIT＝固定価格での買取期間が終わること</text>
      <rect x="0" y="24" width="${BW}" height="64" rx="10" fill="var(--surface-2)" stroke="#0f7a45" stroke-width="1.5"/>
      <text x="${BW / 2}" y="48" font-size="12.5" font-weight="700" fill="currentColor" text-anchor="middle">買取期間の中</text>
      <text x="${BW / 2}" y="68" font-size="11.5" fill="currentColor" opacity=".8" text-anchor="middle">固定価格で</text>
      <text x="${BW / 2}" y="82" font-size="11.5" fill="currentColor" opacity=".8" text-anchor="middle">買ってもらえる</text>
      <path d="M${BW + 4} 56 h18 l-6 -5 m6 5 l-6 5" stroke="currentColor" stroke-width="2.5" fill="none" stroke-opacity=".6"/>
      <rect x="${BW + 26}" y="24" width="${BW}" height="64" rx="10" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".3" stroke-width="1.5"/>
      <text x="${BW + 26 + BW / 2}" y="48" font-size="12.5" font-weight="700" fill="currentColor" text-anchor="middle">期間が終わったあと</text>
      <text x="${BW + 26 + BW / 2}" y="68" font-size="11.5" fill="currentColor" opacity=".8" text-anchor="middle">買取先と単価が</text>
      <text x="${BW + 26 + BW / 2}" y="82" font-size="11.5" fill="currentColor" opacity=".8" text-anchor="middle">変わる</text>
      <text x="0" y="114" font-size="13" fill="#0f7a45" font-weight="700">売れなくなるわけではない。</text>
      ${tail.map((t, i) => `<text x="0" y="${136 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  komaTeiden: () => FIGURES.__komaSvg('停電しても今までどおり使えるか、という質問への4コマ', '停電の話は、盛ると必ず苦情になる', [
      { who: 'cust', say: ['停電しても、今までどおり','使えるんだよね？'] },
      { who: 'rep', mood: 'sweat', say: ['はい、全部そのまま','使えます'], note: 'ここで苦情が決まる', bad: true },
      { who: 'cust', mood: 'angry', scene: '半年後・停電の夜', say: ['IHもエコキュートも','動かないんだけど！'], note: '言った本人は、その場では気づけない', bad: true },
      { who: 'rep', say: ['特定負荷なら決めた回路だけ。','全負荷でも、ためてある分までで、','200V非対応ならIHは動きません'], note: '容量と回路と200V。ここまで言って初めて正解' },
    ]),

  // 電気代が上がった、の切り分け（L2-19）
  komaAgatta: () => FIGURES.__komaSvg('電気代が上がったと言われたときの4コマ', '原因を決めつけずに、明細の4つで切り分ける', [
      { who: 'cust', say: ['最近、電気代が','また上がってさ'] },
      { who: 'rep', mood: 'sweat', say: ['電力会社を変えれば','安くなりますよ'], note: '賦課金も託送も、変えても乗る', bad: true },
      { who: 'cust', mood: 'angry', scene: '乗り換えた翌月', say: ['変えたのに','下がってないじゃない'], note: '原因を見ずに答えると、必ずここに来る', bad: true },
      { who: 'rep', say: ['明細を30秒見せてください。','上がったのは燃料費調整です。','ここは使い方では動きません'], note: '見てから、動いた項目を名指しで言う' },
    ]),

  // 補助金の聞かれ方（L2-20）
  komaHojokin: () => FIGURES.__komaSvg('補助金についての4コマ', '事実でない限定は不実告知。ここは一度でも言えば戻せない', [
      { who: 'cust', say: ['補助金、もらえるんだよね？'] },
      { who: 'rep', mood: 'sweat', say: ['今だけなんです。','急がないと終わります'], note: '事実でなければ不実告知', bad: true },
      { who: 'cust', mood: 'angry', scene: '申請して対象外と分かった日', say: ['今だけって言ったよね。','対象じゃないって何なの'], note: '一度言えば戻せない。会社の処分につながる', bad: true },
      { who: 'rep', say: ['年度と自治体で条件が変わります。','対象か確認してお答えします'], note: '確認してから答える、で閉じる' },
    ]),

  // 断られたのに粘る（L1-02）。再勧誘の禁止に触れる場面
  komaKotowari: () => FIGURES.__komaSvg('断られたときにどこで引くか、の4コマ', '「結構です」は、はっきりした断りの意思表示', [
      { who: 'cust', say: ['いや、うちは結構です'] },
      { who: 'rep', mood: 'sweat', say: ['お話だけでも。','5分で終わりますので'], note: 'ここで再勧誘の禁止に触れる', bad: true },
      { who: 'cust', mood: 'angry', scene: '後日・消費生活センターへ', say: ['断ったのに','帰ってくれなかった'], note: '会社に調査が入る。本人は粘ったとしか思っていない', bad: true },
      { who: 'rep', say: ['失礼しました。','ここで失礼いたします'], note: '引くのが正解。次へ行く' },
    ]),

  // 金銭を預かる（L1-04）。断られないどころか、お客様から持ちかけられる
  komaKinsen: () => FIGURES.__komaSvg('お金を預かってと言われたときの4コマ', 'お客様から持ちかけられる。だから断り方を型で持っておく', [
      { who: 'cust', say: ['銀行に行くのが面倒でね。','お金、預かってくれない？'] },
      { who: 'rep', mood: 'sweat', say: ['分かりました。','お預かりします'], note: '最も重い処分につながる行為', bad: true },
      { who: 'cust', mood: 'angry', scene: '金額が合わないと分かった日', say: ['渡した額と','領収書が違う'], note: '預かった時点で、言い分が成立しなくなる', bad: true },
      { who: 'rep', say: ['お金はお預かりできない','決まりになっています。','お振込か、ご一緒に窓口へ'], note: '例外なし。ここは迷わない' },
    ]),

  // 実質0円（L2-06）。遅れて効いてくる失敗の典型
  komaJisshitsu: () => FIGURES.__komaSvg('実質0円と言われたときの4コマ', '月々の額だけを言うのは不十分。総額・金利・期間まで', [
      { who: 'cust', say: ['月々の支払いゼロで','いいってこと？'] },
      { who: 'rep', mood: 'sweat', say: ['はい、実質0円です'], note: '月々の額だけを示すのは不十分', bad: true },
      { who: 'cust', mood: 'angry', scene: '契約後・明細を見て', say: ['金利と総額、','こんな話は聞いてない'], note: '景品表示法・特商法・割賦販売法にかかる', bad: true },
      { who: 'rep', say: ['お支払総額は◯円、金利◯%、','期間◯年です。そのうえで','月々のご負担はこうなります'], note: '総額から先に言う' },
    ]),

  // 他社を落とす（L2-09／L2-27）。撤退の話を武器にしてしまう
  komaTettai: () => FIGURES.__komaSvg('他社が撤退したと聞かれたときの4コマ', '撤退の話は、不安を煽る道具にしない', [
      { who: 'cust', say: ['パナソニック、','撤退したんでしょ？'] },
      { who: 'rep', mood: 'sweat', say: ['そうなんです。だから','うちのメーカーが安心で'], note: '不安を煽って契約を急がせる形になる', bad: true },
      { who: 'cust', mood: 'angry', scene: '他社に確認された日', say: ['販売は続いてるって','言われたけど'], note: '不実告知。他社を落とすのは不正競争防止法にも触れる', bad: true },
      { who: 'rep', say: ['生産からの撤退で、販売は','続いています。保証とアフターも','従来どおりと発表されています'], note: '答えるのは撤退の有無ではなく、保証とアフター' },
    ]),

  // 点検商法（L2-26）。処分の入口そのもの
  komaTenken: () => FIGURES.__komaSvg('訪問の入り方の4コマ', '目的を隠して上がるのが、処分の入口', [
      { who: 'rep', mood: 'sweat', say: ['点検に伺いました'], note: '勧誘目的を隠している。この一言が入口', bad: true },
      { who: 'rep', mood: 'sweat', say: ['（上がってから）','ところで蓄電池なんですが'], note: '法3条の勧誘目的の明示に反する', bad: true },
      { who: 'cust', mood: 'angry', scene: '行政処分の公表に社名が載る', say: ['点検だと言われて','上げてしまった'], note: '本人ではなく会社が処分を受ける', bad: true },
      { who: 'rep', say: ['◯◯株式会社の△△です。','電気のご提案で回っています。','お話を続けてよろしいですか'], note: '社名・目的・商品。先に全部言う' },
    ]),

  // kWとkWhのすり替え（L2-15）。盛るつもりがなくても盛ってしまう
  komaKw: () => FIGURES.__komaSvg('5kWってどれくらい、と聞かれたときの4コマ', '設備の大きさを聞かれて、発電量で答えてしまう', [
      { who: 'cust', say: ['5kWって、','どれくらい減るの？'] },
      { who: 'rep', mood: 'sweat', say: ['年に5,000kWh','減りますよ'], note: 'kW（大きさ）をkWh（量）にすり替えている', bad: true },
      { who: 'cust', mood: 'angry', scene: '1年後・明細を見て', say: ['言われた量に','全然届いてない'], note: '量を断定すると、必ず差が出る', bad: true },
      { who: 'rep', say: ['5kWは設備の大きさです。','どれだけ発電するかは、お宅の','屋根で計算してお出しします'], note: '大きさと量を分けて、計算してから出す' },
    ]),

  /* ---- メーカー章の共通部品（幅348）----
     列の幅に収まる幅で作る。560で作ると390pxの画面で右が隠れ、
     右に置いた条件や注意が読まれない。
     数値はすべて各社の公式サイト・カタログの記載。食い違うものは図でも断定しない。 */

  /* 図の中の文字は折り返されない。長い注記を1行で置くと右が切れて読めなくなるので、
     幅から入る文字数を出して折る。半角は全角の約0.55として数える。 */
  __wrapT: (t, width, size) => {
    const per = size * 1.04;                      // 全角1文字あたりの幅（余裕を見て大きめに取る）
    const max = Math.max(6, (width - 6) / per);
    const out = []; let cur = '', w = 0;
    for (const ch of String(t)) {
      const cw = /[\x00-\x7F｡-ﾟ]/.test(ch) ? 0.62 : 1;   // 数字は0.55より広い。狭く見積もると右で切れる
      if (w + cw > max) { out.push(cur); cur = ''; w = 0; }
      cur += ch; w += cw;
    }
    if (cur) out.push(cur);
    return out;
  },

  /* 色の縦棒つきの箇条。見出し・補足・結果を縦に積む。
     横に並べると、390pxの画面では結果のほうが画面外に出る。
     結果（何に響くか）こそ現場が要るものなので、縦に積んで必ず見えるようにする。 */
  __list: (label, rows, foot) => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const L = rows.map(r => ({
      t: r.t, c: r.c || '#0f7a45',
      d: r.d ? WR(r.d, W - 16, 11.5) : [],
      e: r.e ? WR(r.e, W - 16, 12) : [],
    }));
    const labL = WR(label, W, 13);
    const footL = foot ? WR(foot, W, 12.5) : [];
    let y = 6 + labL.length * 16;
    const body = L.map(r => {
      const top = y;
      const h = 18 + r.d.length * 15 + r.e.length * 16;
      y += h + 8;
      return `<rect x="0" y="${top}" width="4" height="${h - 4}" rx="2" fill="${r.c}"/>
        <text x="12" y="${top + 13}" font-size="13" fill="currentColor" font-weight="700">${r.t}</text>
        ${r.d.map((t, i) => `<text x="12" y="${top + 28 + i * 15}" font-size="11.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
        ${r.e.map((t, i) => `<text x="12" y="${top + 28 + r.d.length * 15 + i * 16}" font-size="12" fill="${r.c}">${t}</text>`).join('')}`;
    }).join('');
    const H = y + footL.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${labL.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="13" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}
      ${footL.map((t, i) => `<text x="0" y="${y + 12 + i * 16}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  // 番号つきの手順・項目。守る／守らないを色で分ける
  __steps: (label, rows, foots) => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const L = rows.map(r => ({ n: r.n, on: r.on !== false,
      t: WR(r.t, W - 34, 13), d: r.d ? WR(r.d, W - 34, 11.5) : [] }));
    const labL = WR(label, W, 13);
    const fs = (foots || []).map(f => ({ red: !!f.red, L: WR(f.t, W, 12.5) }));
    let y = 6 + labL.length * 16;
    const body = L.map(r => {
      const top = y;
      const h = Math.max(26, 6 + r.t.length * 17 + r.d.length * 15);
      y += h + 8;
      return `<rect x="0" y="${top}" width="22" height="22" rx="5" fill="${r.on ? '#0f7a45' : '#94a3b8'}"/>
        <text x="11" y="${top + 16}" font-size="12.5" fill="#fff" text-anchor="middle" font-weight="700">${r.n}</text>
        ${r.t.map((t, i) => `<text x="32" y="${top + 15 + i * 17}" font-size="13" fill="currentColor" font-weight="700">${t}</text>`).join('')}
        ${r.d.map((t, i) => `<text x="32" y="${top + 15 + r.t.length * 17 + i * 15}" font-size="11.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}`;
    }).join('');
    let fy = y + 6;
    const foot = fs.map(f => {
      const o = f.L.map((t, i) => `<text x="0" y="${fy + 12 + i * 16}" font-size="12.5" fill="${f.red ? '#e11d48' : 'currentColor'}" ${f.red ? 'font-weight="700"' : 'opacity=".75"'}>${t}</text>`).join('');
      fy += f.L.length * 16 + 4; return o;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${fy + 4}" width="100%" role="img" aria-label="${label}">
      ${labL.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="13" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}${foot}
    </svg>`;
  },

  // 短い語を並べる札。折り返して2段・3段になる
  /* 割合の棒。名前・％・実数の3点を1行ずつ。dengenMix と同じ形だが、
     実数を下に添えられるようにした。L2-34 でシェアの図に3枚使う。
     ％だけ見せると「何に対する％か」が落ちるので、s に母数ごと書く。 */
  __bars: (label, rows, foot) => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const labL = WR(label, W, 12.5);
    const L = rows.map(r => ({ n: r.n, v: r.v, c: r.c || '#0f7a45', s: r.s ? WR(r.s, W, 11) : [] }));
    const footL = foot ? WR(foot, W - 4, 11.5) : [];
    let y = 6 + labL.length * 16;
    const body = L.map(r => {
      const top = y, h = 34 + r.s.length * 14;
      y += h + 6;
      return `<text x="0" y="${top + 11}" font-size="12.5" fill="currentColor" font-weight="700">${r.n}</text>
        <text x="${W}" y="${top + 11}" font-size="12.5" fill="${r.c}" font-weight="700" text-anchor="end">${r.v}%</text>
        <rect x="0" y="${top + 17}" width="${W}" height="12" rx="6" fill="var(--surface-2)"/>
        <rect x="0" y="${top + 17}" width="${(W * r.v / 100).toFixed(1)}" height="12" rx="6" fill="${r.c}"/>
        ${r.s.map((t, i) => `<text x="0" y="${top + 42 + i * 14}" font-size="11" fill="currentColor" opacity=".6">${t}</text>`).join('')}`;
    }).join('');
    const H = y + footL.length * 15 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${labL.map((t, i) => `<text x="0" y="${12 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}
      ${footL.map((t, i) => `<text x="0" y="${y + 11 + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  /* 金額の棒。__bars は 100 を全幅にする割合用なので、単価や費用のように
     単位のある実数は扱えない。max を引数で明示するのは、棒の長さだけ見て
     「倍半分の違い」を読み違えないようにするため。unit は棒の右に出す。
     L2-35（設置費用）と L2-36（単価の比較）で使う。 */
  __kingaku: (label, rows, unit, max, foot) => {
    const W = FIGW, WR = FIGURES.__wrapT, BW = W - 76;
    const labL = WR(label, W, 12.5);
    const L = rows.map(r => ({ n: r.n, v: r.v, c: r.c || '#0f7a45',
      s: r.s ? WR(r.s, W, 11) : [] }));
    const footL = foot ? WR(foot, W - 4, 11.5) : [];
    const top0 = 6 + labL.length * 16;
    let y = top0;
    const body = L.map(r => {
      const top = y, h = 34 + r.s.length * 14;
      y += h + 6;
      return `<text x="0" y="${top + 11}" font-size="12.5" fill="currentColor" font-weight="700">${r.n}</text>
        <text x="${W}" y="${top + 11}" font-size="12.5" fill="${r.c}" font-weight="700" text-anchor="end">${r.v}${unit}</text>
        <rect x="0" y="${top + 17}" width="${BW}" height="12" rx="6" fill="var(--surface-2)"/>
        <rect x="0" y="${top + 17}" width="${(BW * Math.min(r.v / max, 1)).toFixed(1)}" height="12" rx="6" fill="${r.c}"/>
        ${r.s.map((t, i) => `<text x="0" y="${top + 42 + i * 14}" font-size="11" fill="currentColor" opacity=".6">${t}</text>`).join('')}`;
    }).join('');
    const H = y + footL.length * 15 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${labL.map((t, i) => `<text x="0" y="${12 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}
      ${footL.map((t, i) => `<text x="0" y="${y + 11 + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  __chips: (items, y0, w, col) => {
    const PAD = 9, G = 6, SZ = 11.5;
    const rows = []; let cur = [], cw = 0;
    for (const t of items) {
      const tw = [...t].reduce((a, c) => a + (/[\x00-\x7F｡-ﾟ]/.test(c) ? SZ * 0.57 : SZ), 0) + PAD * 2;
      if (cw + tw > w && cur.length) { rows.push(cur); cur = []; cw = 0; }
      cur.push([t, tw]); cw += tw + G;
    }
    if (cur.length) rows.push(cur);
    let out = '';
    rows.forEach((r, i) => {
      let x = 0;
      for (const [t, tw] of r) {
        out += `<rect x="${x}" y="${y0 + i * 30}" width="${tw}" height="25" rx="6" fill="${col.bg}" stroke="${col.bd}"/>
          <text x="${x + tw / 2}" y="${y0 + i * 30 + 17}" font-size="${SZ}" fill="${col.fg}" text-anchor="middle" font-weight="700">${t}</text>`;
        x += tw + G;
      }
    });
    return { html: out, h: rows.length * 30 };
  },

  /* 保証の帯。年数だけでなく「条件」を赤で刺す。年数だけで比べさせないため。
     名前は棒の横ではなく上に置く。横に置くと名前の幅が足りず、
     文字を小さくするしかなくなって、390pxの画面で読めない大きさになる。 */
  __hoshou: (label, rows, foot) => {
    const W = FIGW, BW = W - 48, MAX = 30, WR = FIGURES.__wrapT;
    const labL = WR(label, W, 13);
    const condL = rows.map(r => r.cond ? WR(r.cond, W, 12.5) : []);
    const footL = foot ? WR(foot, W, 13) : [];
    const rowH = (i) => 34 + condL[i].length * 16;
    let y = 4 + labL.length * 16;
    const head = labL.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="13" fill="currentColor" opacity=".65">${t}</text>`).join('');
    const body = rows.map((r, i) => {
      const top = y; y += rowH(i) + 8;
      const w = Math.max(14, (r.years / MAX) * BW);
      return `<text x="0" y="${top + 12}" font-size="13.5" fill="currentColor">${r.name}</text>
        <rect x="0" y="${top + 18}" width="${BW}" height="13" rx="4" fill="currentColor" opacity=".07"/>
        <rect x="0" y="${top + 18}" width="${w}" height="13" rx="4" fill="${r.cond ? '#f59e0b' : '#0f7a45'}"/>
        <text x="${BW + 6}" y="${top + 29}" font-size="13" fill="currentColor" font-weight="700">${r.years}年</text>
        ${condL[i].map((t, k) => `<text x="0" y="${top + 44 + k * 16}" font-size="12.5" fill="#e11d48">${t}</text>`).join('')}`;
    }).join('');
    const H = y + footL.length * 17 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${head}${body}
      ${footL.map((t, i) => `<text x="0" y="${y + 12 + i * 17}" font-size="13" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  // 容量。公称だけを言うと盛ったことになる、を長さで見せる
  __youryou: (label, rows, foot) => {
    const W = FIGW, BW = W - 72, WR = FIGURES.__wrapT;
    const max = Math.max(...rows.map(r => r.v));
    const labL = WR(label, W, 13);
    const footL = foot ? WR(foot, W, 13) : [];
    let y = 6 + labL.length * 16;
    const head = labL.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="13" fill="currentColor" opacity=".65">${t}</text>`).join('');
    const body = rows.map(r => {
      const top = y; y += 32;
      const w = Math.max(14, (r.v / max) * BW);
      return `<text x="0" y="${top + 12}" font-size="13" fill="currentColor">${r.name}</text>
        <rect x="0" y="${top + 17}" width="${w}" height="12" rx="4" fill="${r.weak ? 'currentColor' : '#0f7a45'}" opacity="${r.weak ? '.2' : '1'}"/>
        <text x="${w + 6}" y="${top + 27}" font-size="12.5" fill="currentColor" font-weight="700">${r.t}</text>`;
    }).join('');
    const H = y + footL.length * 17 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}">
      ${head}${body}
      ${footL.map((t, i) => `<text x="0" y="${y + 12 + i * 17}" font-size="13" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  /* ---- 図が1枚も無かったメーカー7章 ---- */

  cicHoshou: () => FIGURES.__hoshou('長州産業の保証（カタログの記載）', [
    { name: 'モジュール出力', years: 30 },
    { name: '構成機器', years: 15 },
    { name: '施工（雨漏り含む）', years: 10 },
  ], '「長州産業だけ」はカタログの表現。そのまま断定で言わない'),

  dmmYouryou: () => FIGURES.__youryou('DMMの蓄電池 容量（カタログの記載）', [
    { name: '21.5kWh', v: 21.5, t: '21.5' },
    { name: '14.3kWh', v: 14.3, t: '14.3' },
    { name: '7.1kWh', v: 7.1, t: '7.1' },
  ], 'サイクル寿命12,000は試験の実測値。保証値ではない'),

  kyoceraHoshou: () => FIGURES.__hoshou('京セラの保証（公式の記載）', [
    { name: '機器', years: 15, cond: '申込書を1年以内に出さないと1年になる' },
    { name: '容量', years: 15, cond: '未提出だと対象外' },
    { name: '自然災害', years: 10, cond: '未提出だと対象外' },
  ], '年数より先に、申込書が出ているかを確認する'),

  panaHoshou: () => FIGURES.__hoshou('パナソニックの保証（公式の記載）', [
    { name: 'モジュール出力', years: 25, cond: '10年で81%未満・25年で72%未満が対象' },
    { name: 'モジュール瑕疵', years: 15 },
    { name: 'システム機器瑕疵', years: 15 },
    { name: '自然災害補償', years: 15, cond: 'スタンドアロンタイプは対象外' },
  ], '部材で年数が違う。冷却ファン10年、リモコン液晶1年'),

  huaweiHoshou: () => FIGURES.__hoshou('HUAWEIの保証（公式の中で食い違っている）', [
    { name: 'パワコン（製品ページ）', years: 20, cond: 'よくある質問では「その他の製品は5年」' },
    { name: '蓄電池（製品ページ）', years: 15, cond: 'よくある質問では「LUNA2000は10年」' },
  ], '公式の中で分かれている。断定せず、保証書で確認してから答える'),

  hanwhaHoshou: () => FIGURES.__hoshou('ハンファのパネル製品保証（シリーズで倍以上違う）', [
    { name: 'Re.RISE-NBC', years: 30 },
    { name: 'Re.RISE-G3', years: 25 },
    { name: 'Q.TRON M-G2.4＋', years: 25 },
    { name: 'Re.RISE-S', years: 12 },
  ], '「ハンファのパネルは30年保証」とは言わない。型番で変わる'),

  eibsYouryou: () => FIGURES.__youryou('EIBS No.8 の蓄電池（公式の記載）', [
    { name: '2台・定格', v: 15.4, t: '15.4 kWh', weak: true },
    { name: '1台・定格', v: 7.7, t: '7.7 kWh', weak: true },
    { name: '1台・初期実効', v: 6.8, t: '6.8 kWh' },
  ], '定格と初期実効は別の数字。大きいほうだけを言わない'),

  /* ---- 残り4章（幅348で作る）---- */

  // L1-03 クーリングオフの起算日。「契約した日」と思い込んでいる人が多い
  coolingStart: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const note = WR('書面が欠けていたり記載が足りなければ、そもそも8日が始まらない。「もう過ぎました」と言う前に、書面を確認する。', W, 12.5);
    const warn = WR('「できません」と言うと、正しい書面を出し直した日から8日に戻る', W, 12.5);
    const H = 112 + warn.length * 17 + 8 + note.length * 16;
    const box = (x, y, w, t1, t2, on) => `
      <rect x="${x}" y="${y}" width="${w}" height="40" rx="8" fill="${on ? 'rgba(15,122,69,.1)' : 'var(--surface-2)'}" stroke="${on ? '#0f7a45' : 'currentColor'}" stroke-opacity="${on ? '1' : '.2'}" stroke-width="1.5"/>
      <text x="${x + w / 2}" y="${y + 17}" font-size="11.5" fill="currentColor" text-anchor="middle">${t1}</text>
      <text x="${x + w / 2}" y="${y + 33}" font-size="11.5" fill="${on ? '#0f7a45' : 'currentColor'}" font-weight="700" text-anchor="middle">${t2}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="クーリングオフの起算日">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">1日目はどこか</text>
      ${box(0, 22, (W - 16) / 2, '契約した日', '1日目ではない', false)}
      ${box((W + 16) / 2, 22, (W - 16) / 2, '書面を受け取った日', 'ここが1日目', true)}
      <text x="0" y="80" font-size="12" fill="currentColor">申込書面と契約書面のうち、早く受け取ったほうの日</text>
      <rect x="0" y="90" width="${W}" height="16" rx="5" fill="#0f7a45" opacity=".16"/>
      <text x="6" y="102" font-size="12" fill="currentColor" font-weight="700">1日目</text>
      <text x="${W - 6}" y="102" font-size="12" fill="currentColor" font-weight="700" text-anchor="end">8日目まで解除できる</text>
      ${warn.map((t, i) => `<text x="0" y="${124 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      ${note.map((t, i) => `<text x="0" y="${132 + warn.length * 17 + i * 16}" font-size="12.5" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  // L3-01 特商法の4つの柱。順番が訪問の流れと同じであることを見せる
  tokushoPillars: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [
      ['玄関先で', '氏名等の明示', '第3条', '社名・勧誘目的・商品を先に言う'],
      ['断られたら', '再勧誘の禁止', '第3条の2', '「結構です」で引く'],
      ['契約のとき', '書面の交付', '第4条・第5条', '申込書面と契約書面'],
      ['ぜんぶ通して', '禁止行為', '第6条', '嘘・黙り・威迫・誘い出し'],
    ];
    const H = 26 + rows.length * 40 + 42;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="特定商取引法の4つの規制">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">訪問の流れに沿って並んでいる</text>
      ${rows.map((r, i) => {
        const y = 22 + i * 40;
        return `<rect x="0" y="${y}" width="${W}" height="34" rx="8" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".18" stroke-width="1.5"/>
          <text x="10" y="${y + 15}" font-size="11.5" fill="currentColor" opacity=".6">${r[0]}</text>
          <text x="10" y="${y + 29}" font-size="13.5" fill="currentColor" font-weight="700">${r[1]}</text>
          <text x="${W - 10}" y="${y + 15}" font-size="11.5" fill="#0f7a45" font-weight="700" text-anchor="end">${r[2]}</text>
          <text x="${W - 10}" y="${y + 29}" font-size="11.5" fill="currentColor" opacity=".75" text-anchor="end">${r[3]}</text>`;
      }).join('')}
      <text x="0" y="${H - 22}" font-size="12" fill="#e11d48" font-weight="700">違反は指示・業務停止命令・業務禁止命令の対象</text>
      <text x="0" y="${H - 5}" font-size="12" fill="#e11d48">不実告知などは刑事罰。法人は1億円以下の罰金</text>
    </svg>`;
  },

  // L3-02 4つの禁止行為。「言った」だけでなく「言わなかった」も入ることを見せる
  kinshi4: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [
      ['事実と違うことを告げる', '不実告知', '価格・期間・品質・保証・権利'],
      ['わざと言わない', '事実不告知', '聞かれなかったから、は通らない'],
      ['威迫して困惑させる', '威迫困惑', '大声・取り囲む・帰らない'],
      ['目的を隠して誘い出す', '誘引', 'キャッチ・アポイントメント'],
    ];
    const foot = WR('高齢のお客様が理解できていない様子なら、ご家族の同席をお願いし、その場での契約は見送る。', W, 12.5);
    const H = 24 + rows.length * 38 + 14 + foot.length * 16;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="やってはいけない4つの行為">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">契約させるためでも、解除を妨げるためでも禁止</text>
      ${rows.map((r, i) => {
        const y = 20 + i * 38;
        return `<rect x="0" y="${y}" width="${W}" height="32" rx="8" fill="rgba(225,29,72,.06)" stroke="#e11d48" stroke-opacity=".45" stroke-width="1.5"/>
          <text x="10" y="${y + 14}" font-size="13" fill="currentColor" font-weight="700">${r[0]}</text>
          <text x="${W - 10}" y="${y + 14}" font-size="11.5" fill="#e11d48" font-weight="700" text-anchor="end">${r[1]}</text>
          <text x="10" y="${y + 27}" font-size="11.5" fill="currentColor" opacity=".75">${r[2]}</text>`;
      }).join('')}
      ${foot.map((t, i) => `<text x="0" y="${28 + rows.length * 38 + i * 16}" font-size="12.5" fill="currentColor">${t}</text>`).join('')}
    </svg>`;
  },

  // L3-04 起きたときの順番。お詫びが先、という社内マニュアルの順番そのもの
  jikoFlow: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const warn = WR('放置した誤りは不実告知として扱われえる。すぐ訂正し、上長に報告し、記録を残す。', W - 20, 12.5);
    const steps = [['1', 'まず入電・訪問', 'お詫びが1番先'], ['2', '正確な事実', '調べてから、ではない'],
                   ['3', '上司へ伝える', '抱え込まない'], ['4', '説明と謝罪', ''], ['5', '再発防止', '']];
    const boxH = 30 + warn.length * 17;
    const H = 26 + steps.length * 34 + boxH + 10;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="苦情が起きたときの順番">
      <text x="0" y="13" font-size="13" fill="currentColor" opacity=".65">順番が決まっている（社内マニュアル）</text>
      ${steps.map((st, i) => {
        const y = 22 + i * 34;
        return `<circle cx="13" cy="${y + 13}" r="12" fill="#0f7a45"/>
          <text x="13" y="${y + 18}" font-size="12.5" fill="#fff" font-weight="700" text-anchor="middle">${st[0]}</text>
          <text x="34" y="${y + 12}" font-size="13.5" fill="currentColor" font-weight="700">${st[1]}</text>
          ${st[2] ? `<text x="${W - 4}" y="${y + 12}" font-size="12" fill="#e11d48" font-weight="700" text-anchor="end">${st[2]}</text>` : ''}
          ${i < 4 ? `<line x1="13" y1="${y + 26}" x2="13" y2="${y + 34}" stroke="#0f7a45" stroke-width="2"/>` : ''}`;
      }).join('')}
      <rect x="0" y="${H - boxH - 4}" width="${W}" height="${boxH}" rx="8" fill="var(--surface-2)" stroke="#e11d48" stroke-width="1.5"/>
      <text x="10" y="${H - boxH + 13}" font-size="12.5" fill="#e11d48" font-weight="700">自分の説明の誤りに気づいたら</text>
      ${warn.map((t, i) => `<text x="10" y="${H - boxH + 31 + i * 17}" font-size="12.5" fill="currentColor">${t}</text>`).join('')}
    </svg>`;
  },

  /* ---- メーカー別（L2-21 ニチコン／L2-22 オムロン）の図 ----
     数値はすべて公式サイトの記載。公式の中で食い違っているものは、図でも断定しない。 */

  // ニチコンの3区分
  nichiconLine: () => FIGURES.__list('公式サイトの分け方（2026-12-20 参照）', [
    { t: '単機能蓄電システム', d: '蓄電池だけ', e: '充放電に特化したパワコン', c: '#94a3b8' },
    { t: 'ハイブリッド蓄電システム', d: '太陽光 ＋ 蓄電池', e: '1台のパワコンで2つを制御', c: '#2878d0' },
    { t: 'トライブリッド蓄電システム', d: '太陽光 ＋ 蓄電池 ＋ EV', e: '3つをまとめて直流で制御', c: '#0f7a45' },
  ], 'ハイブリッドにEVが加わるとトライブリッド。ここが言えれば説明は通る。'),

  nichiconCare: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const head = WR('公式の中で記載が分かれている。どちらかを選んで言い切らない', W, 12.5);
    const rows = [['V2Hの保証年数', '10年（V2Hの製品ページ）', '15年（トライブリッドの各ページ）'],
      ['累計販売台数', '25.6万台（2026年6月末）', '24.6万台（2026年3月末）'],
      ['V2Hのシェア', '90%（2022年度の調査）', '約80%（2025年の調査）']];
    const tail = WR('数字を出すなら基準日とセットで。分からなければ出さない。', W, 12);
    let y = 6 + head.length * 16;
    const body = rows.map(([t, a, b]) => {
      const al = WR(a, W - 24, 12), bl = WR(b, W - 24, 12);
      const top = y;
      const ha = 10 + al.length * 16, hb = 10 + bl.length * 16;
      y += 18 + ha + 4 + hb + 10;
      const box = (yy, h, lines) => `<rect x="0" y="${yy}" width="${W}" height="${h}" rx="7" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".2"/>
        ${lines.map((x, i) => `<text x="12" y="${yy + 17 + i * 16}" font-size="12" fill="currentColor">${x}</text>`).join('')}`;
      return `<text x="0" y="${top + 12}" font-size="13" fill="currentColor" font-weight="700">${t}</text>
        ${box(top + 18, ha, al)}${box(top + 18 + ha + 4, hb, bl)}`;
    }).join('');
    const H = y + 4 + tail.length * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="公式サイトの中で数値が分かれている項目">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      ${body}
      ${tail.map((t, i) => `<text x="0" y="${y + 12 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  omronPlat: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const head = WR('マルチ蓄電プラットフォーム KPBP-A（公式サイト 2026-12-20 参照）', W, 12);
    const t1 = WR('同じ機械で形を変えられる。お客様の事情に合わせられるのが売り。', W, 12);
    const t2 = WR('既設が他社製でも付くかは公式に記載なし。型番を見て確認する。', W, 12);
    const rows = [['全負荷対応型ハイブリッド', '停電時は家全体へ給電'],
      ['ハイブリッド', '停電時は決めた回路へ'], ['単機能', '既設の太陽光に後付け']];
    const y0 = 6 + head.length * 16;
    const y1 = y0 + 42;
    const H = y1 + rows.length * 38 + 10 + (t1.length + t2.length) * 16 + 8;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="オムロンのマルチ蓄電プラットフォームは1台で3通り">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      <rect x="0" y="${y0 + 2}" width="${W}" height="32" rx="9" fill="#0f7a45"/>
      <text x="${W / 2}" y="${y0 + 23}" font-size="13" fill="#fff" font-weight="700" text-anchor="middle">1つのプラットフォーム → 3通り</text>
      ${rows.map(([t, s2], i) => `
        <rect x="0" y="${y1 + i * 38}" width="${W}" height="32" rx="8" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".2"/>
        <text x="12" y="${y1 + i * 38 + 14}" font-size="12.5" fill="currentColor" font-weight="700">${t}</text>
        <text x="12" y="${y1 + i * 38 + 27}" font-size="11.5" fill="currentColor" opacity=".75">${s2}</text>`).join('')}
      ${t1.map((t, i) => `<text x="0" y="${y1 + rows.length * 38 + 8 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${y1 + rows.length * 38 + 12 + t1.length * 16 + i * 16}" font-size="12" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  omronOut: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [['単機能 ／ ハイブリッド', '2.0 kVA'], ['ハイブリッド（トランスユニット接続時）', '4.0 kVA']];
    const t1 = WR('トリプル蓄電システム（KPTP-B）は全負荷対応型で、自立出力6kVA（片相3kVA）と記載。', W, 12);
    const t2 = WR('公称容量と実効容量も別の数字。大きいほうだけを言わない。', W, 12);
    let y = 24;
    const body = rows.map(([t, v]) => {
      const tl = WR(t, W - 76, 12.5);
      const top = y; const h = 12 + tl.length * 16; y += h + 8;
      return `<rect x="0" y="${top}" width="${W}" height="${h}" rx="9" fill="var(--surface-2)" stroke="currentColor" stroke-opacity=".2"/>
        ${tl.map((x, i) => `<text x="12" y="${top + 18 + i * 16}" font-size="12.5" fill="currentColor" font-weight="700">${x}</text>`).join('')}
        <text x="${W - 12}" y="${top + 18}" font-size="13.5" fill="#0f7a45" font-weight="700" text-anchor="end">${v}</text>`;
    }).join('');
    const H = y + 6 + (t1.length + t2.length) * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="停電時の出力は構成で変わる">
      <text x="0" y="13" font-size="12.5" fill="#e11d48" font-weight="700">構成を言わずに数字だけ出さない</text>
      ${body}
      ${t1.map((t, i) => `<text x="0" y="${y + 12 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${y + 16 + t1.length * 16 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  /* L2-10 §6 専用。ここは「容量と出力は別物」の battery 図を貼っていたが、
     節の中身（シャープの機能）と合っていなかった。自動充電の引き金が肝なので、
     震度4以上・雷注意報という条件を色付きで出す。 */
  sharpKinou: () => FIGURES.__list('シャープの蓄電池でできること（カタログの範囲）', [
    { t: 'クラウドでつないで制御', d: 'HEMSサービスは COCORO ENERGY。', c: '#0f7a45' },
    { t: '蓄電池あんしん運転', d: 'AIが生活パターンから必要量を判断して充電する。',
      e: '自動で充電する引き金は、震度4以上の地震と、雷注意報の発令。', c: '#e11d48' },
    { t: 'EVダイレクト充放電', d: '太陽光・蓄電池・EVを直流のままつなぐ。', c: '#0f7a45' },
    { t: '給湯器の制御', d: '給湯器の制御にも対応。', c: '#0f7a45' },
  ], 'ここに書いたのはカタログにある範囲です。震度・注意報の条件は数字のまま言うこと。'),

  /* L2-12 §2 専用。同じく battery 図を流用していた節。
     5つの比較軸そのものと、言い間違えやすい2点（全負荷の意味・200V）を1枚に。 */
  hikaku5: () => FIGURES.__list('比べるときに揃える5つ', [
    { t: '1　容量（kWh）', d: 'ためられる量。', c: '#0f7a45' },
    { t: '2　出力（kW・kVA）', d: '同時に出せる量。容量が同じでも、ここが違えば使える家電が違う。', c: '#0f7a45' },
    { t: '3　全負荷か特定負荷か', d: '停電時に電気が届く範囲。',
      e: '「全負荷対応」は「家全体に電気が届く」であって「何でも動く」ではない。', c: '#e11d48' },
    { t: '4　200V対応の有無', d: '', e: '200V非対応なら、IHもエコキュートも動かない。', c: '#e11d48' },
    { t: '5　保証の年数と条件', d: '年数だけでなく、申請や施工の条件まで。', c: '#0f7a45' },
  ], '容量だけ並べても比較になりません。停電時にできることが変わるのは3と4です。'),

  /* L2-12 §8 専用。書面に書く社名の取り違えは、お客様の連絡先が分からなくなる形で効く。
     「よく言う呼び方」と「書面に書く社名」を並べて、違うものは赤で出す。 */
  shamei: () => FIGURES.__list('書面に書く社名（よくある取り違え）', [
    { t: 'オムロン', d: '口頭では「オムロンさん」で可。',
      e: '書面は オムロン ソーシアルソリューションズ株式会社。FA機器のオムロン株式会社とは別の会社。', c: '#e11d48' },
    { t: 'DMM', d: 'DMM.make / DMM.make smart。',
      e: '書面は 合同会社DMM.com。株式会社ではない。', c: '#e11d48' },
    { t: 'ハンファ', d: '日本法人はハンファジャパン株式会社。',
      e: 'ハンファQセルズジャパンは別の会社。混ぜない。', c: '#e11d48' },
    { t: '東芝（住宅用）', d: '住宅用の新規販売は終息。',
      e: '引き渡した側は 東芝エネルギーシステムズ株式会社、アフターを引き継いだのは 株式会社エクソル。', c: '#e11d48' },
  ], '確認できていない社名は、確認できるまで書かないこと。'),

  /* L1-01 §3 専用。本文は110字で折りたたまれるので、第2項が「くわしく読む」の
     中に隠れていた。守らないと違反になるほうが隠れるのは具合が悪い。図は
     たたまれないので、ここで2つの違いを出す。 */
  joukou32: () => FIGURES.__list('特商法 第3条の2は2つに分かれている', [
    { t: '第1項　努力義務', d: '勧誘に先立って、勧誘を受ける意思があるかを確認するよう「努めなければならない」。',
      e: '守らなくてもただちに違反ではない。ただし飛ばすと、あとが全部「勝手に始めた勧誘」になる。', c: '#0f7a45' },
    { t: '第2項　禁止', d: '契約しない意思を示した相手に、その契約の勧誘をしてはならない。',
      e: '守らなければ違反。担当者を変えても、日を改めても、会社として同じ扱い。', c: '#e11d48' },
  ], '「第3条の2＝努力義務」と覚えないこと。強さの違う決まりが1つの条文に入っています。'),

  /* L2-30 §1 専用。社名が長いので略されやすく、沿革の数字が公式の中で割れている。
     書面に書くものと、断定してはいけないものを分けて出す。 */
  neGaiyo: () => FIGURES.__list('ネクストエナジー（書面に書くこと／言わないこと）', [
    { t: 'ネクストエナジー・アンド・リソース㈱', d: '見積書・契約書・提案書にはこの表記で書く。',
      e: '本社は長野県駒ヶ根市赤穂11465番地6。代表取締役社長 伊藤 敦。', c: '#0f7a45' },
    { t: '設立と資本金は、公式の中で分かれている', d: '事業譲渡リリースの「当社の概要」は 設立2013年7月1日・資本金100百万円（2026年3月31日時点）。',
      e: '@Pressの企業ページは 設立2003年12月・資本金268,000千円。どちらかを断定しない。', c: '#e11d48' },
    { t: '「創業◯年」は使わない', d: '沿革の数字が割れているので、年数を自分の言葉で言うと食い違う。',
      e: '聞かれたら「公式の記載が分かれているので確認します」と言って持ち帰る。', c: '#e11d48' },
  ], '口頭で「ネクストエナジーさん」は構いません。書面だけは正式表記で。'),

  /* L2-30 §2 専用。訪問先で必ず聞かれる話なので、3件の譲渡先と効力発生日を1枚にする。
     伏せるのも煽るのもだめ、という線をここで見せる。 */
  neJouto: () => FIGURES.__list('事業譲渡（いずれも効力発生日は2027年2月1日・予定）', [
    { t: '住宅用ほか → エンバイオHD', d: '住宅用太陽光発電設備の開発・販売／産業用EPC／O&M／海外事業。契約2026年10月16日。',
      e: '東証スタンダード 6092。商品に係る保証対応は同グループの下で継続される予定、とリリースに明記。', c: '#0f7a45' },
    { t: '産業用ほか → ヴィクトン', d: '産業用の開発・販売（カーポートに係る販売事業を除く）とオフサイトPPA。契約2026年11月26日。',
      e: '東証スタンダード 3840。住宅用とは引き継ぎ先が別。混ぜて話さない。', c: '#0f7a45' },
    { t: 'オフグリッド → エンザパワー', d: '独立電源型の太陽光発電システムに係る事業。契約2026年12月9日。',
      e: 'ENZAPOWERホールディングスが新会社を設立予定。', c: '#0f7a45' },
    { t: 'まだ「予定」である', d: '株主総会の承認、建設業法に基づく承継認可、取引先の同意等が前提。',
      e: '確定した事実ではない。「もう移りました」とも「潰れます」とも言わない。', c: '#e11d48' },
  ], '伏せるのも、煽るのも、どちらもだめです。聞かれたら公式の記載のまま答えます。'),

  /* L2-30 §5 専用。このメーカーは「屋根の面ごとに別の機種を置ける」のが軸なので、
     面と機種と保証年数の対応を1枚で見せる。保証25年は漆黒だけ、を同じ図に入れる。 */
  neYane: () => FIGURES.__list('屋根の面ごとに置き分ける（2026年10月22日から混在設置に対応）', [
    { t: '大きな面 … 漆黒（SHIKKOKU）', d: 'NER108M490B-BF(D)　490W／変換効率24.5%／W1134×H1762×D30mm・21.5kg。',
      e: '両面ガラス構造のため、この機種だけ製品保証25年。リニア出力保証30年・経済損失補償10年。', c: '#0f7a45' },
    { t: '狭い面 … 狭小屋根向け', d: 'NER052M240F-NG 240W／21.7%（W768×H1435）、NER028M130F-NG 130W／21.1%（W768×H800）。',
      e: '製品保証15年・リニア出力保証30年。メインは「当社比 約56%の省面積」という前提つきの表現。', c: '#0f7a45' },
    { t: '北面 … 墨黒（BOKKOKU）', d: 'NER052M235F-NGAG 235W／21.3%、NER028M125F-NGAG 125W／20.3%。光沢度1.8（60度）。',
      e: '光沢度は同社がJIS Z 8741に準拠して測った参考値。第三者機関の値ではない。', c: '#0f7a45' },
    { t: '墨黒225Wは、まだ納品が始まっていない', d: 'NER048M225H-NGAG 225W／22.5%／光沢度1.5。',
      e: '受注開始2027年3月4日、納品2027年4月上旬から（予定）。「もう入ります」と言わない。', c: '#e11d48' },
  ], '載るかどうかは設計で決まります。その場で枚数を確定しないこと。'),

  /* L2-31 §1 専用。お客様に「この紙は何ですか」と聞かれる場面があるので、
     単線結線図が申込書類の束の中のどこに座っているかを先に出す。 */
  renkeiShorui: () => FIGURES.__list('低圧の系統連系で出す書類（東北電力ネットワークの様式）', [
    { t: 'PCS様式1　単線結線図', d: 'どの機器がどの順でつながるかを1本線で描いた図。引込口配線・屋内配線の亘長と太さも書く。',
      e: 'この章で読めるようになるのがこれ。作るのは施工側。', c: '#0f7a45' },
    { t: 'PCS様式3　電圧上昇簡易計算書', d: '屋内配線で電圧がどれだけ上がるかを計算する紙。',
      e: '様式1に書いた亘長と太さが、そのままここに効く。', c: '#0f7a45' },
    { t: 'PCS様式2・様式4・様式5', d: '様式2は保護継電器整定一覧表、様式4は出力制御機能付PCS仕様等確認書、様式5はその他資料。様式4は電力会社の指令による出力制御のためのもので、電圧上昇抑制とは別の話。',
      e: '2つを混ぜて説明しない。', c: '#0f7a45' },
    { t: '認証証明書（写）', d: 'PCSが認証品か非認証品かで、必要な書類が変わる。',
      e: '非認証品のときは単線結線図にも「非認証品」と記載する。', c: '#e11d48' },
  ], '様式も記載項目も電力会社ごとに違います。申込先の最新様式を見ること。'),

  /* L2-31 §2 専用。1本線でどうつながるかを、図そのもので見せる。
     線の向きは「パネル→パワコン→分電盤→計器→引込」で、戻る電気の向きに合わせる。 */
  tansenZu: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const box = [
      ['パネル', '直流'], ['パワコン', '直流→交流'], ['分電盤', '主開閉器'], ['電力量計', '売電／買電'], ['引込口', '電線路へ'],
    ];
    const BH = 30, GAP = 9;
    const tail = WR('屋内配線の亘長（長さ）と太さを、この図に書きます。パワコンと分電盤の間が長いほど、パワコンの手元の電圧は上がります。', W - 4, 12);
    const note = WR('九州電力の参考資料は「解列箇所（遮断器種別・容量）、パワコン等の発電設備、分電盤、負荷、計器、変圧器等を明記したもの」としています。', W - 4, 11.5);
    const H = 22 + box.length * (BH + GAP) + 10 + tail.length * 16 + 8 + note.length * 15 + 6;
    let y = 22;
    const body = box.map(([n, sub], i) => {
      const top = y; y += BH + GAP;
      const arrow = i < box.length - 1
        ? `<path d="M${W / 2} ${top + BH} l0 ${GAP - 2}" stroke="#0f7a45" stroke-width="2"/>
           <path d="M${W / 2 - 3.5} ${top + BH + GAP - 5} l3.5 4 3.5-4" fill="none" stroke="#0f7a45" stroke-width="2"/>` : '';
      return `<rect x="0" y="${top}" width="${W}" height="${BH}" rx="8" fill="var(--surface-2)" stroke="var(--border)"/>
        <text x="12" y="${top + 19}" font-size="13" fill="currentColor" font-weight="700">${n}</text>
        <text x="${W - 12}" y="${top + 19}" font-size="11.5" fill="currentColor" opacity=".6" text-anchor="end">${sub}</text>
        ${arrow}`;
    }).join('');
    const yT = y + 6;
    const yN = yT + tail.length * 16 + 8;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="単線結線図に並ぶもの">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">電気が戻っていく向きに並べたところ</text>
      ${body}
      ${tail.map((t, i) => `<text x="0" y="${yT + i * 16}" font-size="12" fill="currentColor" font-weight="700">${t}</text>`).join('')}
      ${note.map((t, i) => `<text x="0" y="${yN + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  /* L2-31 §5 専用。101±6V・整定値の式・2%・75%を1枚にまとめる。
     数字の出どころが会社ごとに違うので、どれが誰の資料かを行ごとに書く。 */
  avrShikii: () => FIGURES.__list('電圧の決まりと、整定値の決め方', [
    { t: '低圧は 101V±6V ／ 202V±20V', d: '関西電力の資料が、電気事業法第26条・電気事業法施行規則第44条を根拠として挙げている。',
      e: '100Vの標準電圧なら 95V〜107V。上限は107V。', c: '#0f7a45' },
    { t: '整定値＝107V＋屋内配線の上昇分', d: '電圧規制点からパワコンまでの屋内配線で上がる分を足して決める（関西電力）。',
      e: 'ダイヤゼブラ電機の単相パワコンは出荷値109V、設定範囲107〜112V（0.5V刻み）。', c: '#0f7a45' },
    { t: 'ΔVが標準電圧の2%を超えたら', d: '東北電力ネットワークは、屋内配線の太物化や、屋内配線長が短くなるようPCS設置場所の変更等を検討するとしている。',
      e: 'パワコンの置き場所は、音と放熱だけで決まる話ではない。', c: '#0f7a45' },
    { t: '「75%は配線が原因」とは言わない', d: '関西電力の資料の75%程度は、H25年度（2013年度）に申出を受けて対応した分の内訳。',
      e: '全国の最新統計ではない。年度を落として言わないこと。', c: '#e11d48' },
    { t: '整定値を上げれば済む話でもない', d: 'ダイヤゼブラ電機は、整定値を高くすると屋内の電圧が上昇し、家庭内の電気機器の寿命低下などを引き起こす恐れがある、としている。',
      e: '引き上げは隣接のお客様の供給電圧が適正範囲を逸脱しない範囲で。協議の窓口は販売店。', c: '#e11d48' },
  ], '電圧上昇抑制は自動で解除されます。「絶対に起きません」とは言えません。'),

  /* L2-32 §1 専用。電気代がどこで積み上がるかを、動かせる／動かせないで塗り分ける。
     「会社を変えたのに下がらない」に答えるための図。 */
  genkaStack: () => FIGURES.__list('電気代が積み上がるところ', [
    { t: '発電（燃料代・設備）', d: '日本は発電電力量の67.5%を火力でまかなっている（2024年度確報）。燃料は輸入。',
      e: '相場と為替で動く。会社を変えても動かない。', c: '#e11d48' },
    { t: '卸電力市場（JEPX）', d: '1日48コマ、30分ごとに約定。足りないコマは買い入札の価格で決まる。',
      e: '市場連動型のプランは、ここに直結している。', c: '#e11d48' },
    { t: '送配電（託送料金）', d: '2023年度からレベニューキャップ制度。2024年度から発電側課金。',
      e: 'どの小売会社から買っても同じように乗る。', c: '#e11d48' },
    { t: '容量市場の拠出金', d: '実需給年度の4年前に押さえた供給力の費用を、小売各社が負担する。',
      e: '最初の実需給年度は2024年度。', c: '#e11d48' },
    { t: '再エネ賦課金', d: '国が年度ごとに単価を決める。2026年度は4.18円/kWh。',
      e: '会社もプランも関係なく、全員が同じ単価を払う。', c: '#e11d48' },
    { t: '小売（基本料金・電力量料金）', d: '2016年4月の全面自由化で選べるようになったのは、ここだけ。',
      e: '乗り換えで動くのはこの部分。', c: '#0f7a45' },
  ], '「会社を変えたのに下がらない」の多くは、赤の部分の話をしています。'),

  /* L2-32 §2 専用。火力が3分の2という事実を、棒の長さで出す。
     内訳（LNG・石炭・石油）は確報の概要で確認していないので、出さない。 */
  dengenMix: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [
      ['火力（バイオマスを除く）', 67.5, '#e11d48'],
      ['再生可能エネルギー（水力を含む）', 23.1, '#0f7a45'],
      ['原子力', 9.4, '#6b7280'],
    ];
    const RH = 42, BAR = 13;
    const foot = WR('資源エネルギー庁「令和6年度（2024年度）エネルギー需給実績（確報）」2026年4月14日公表。発電電力量9,911億kWh、非化石電源比率32.5%。火力の内訳はこの資料の概要では確認していません。', W - 4, 11.5);
    const H = 24 + rows.length * RH + 8 + foot.length * 15 + 6;
    let y = 24;
    const body = rows.map(([n, v, c]) => {
      const top = y; y += RH;
      return `<text x="0" y="${top + 11}" font-size="12.5" fill="currentColor" font-weight="700">${n}</text>
        <text x="${W}" y="${top + 11}" font-size="12.5" fill="${c}" font-weight="700" text-anchor="end">${v}%</text>
        <rect x="0" y="${top + 18}" width="${W}" height="${BAR}" rx="6" fill="var(--surface-2)"/>
        <rect x="0" y="${top + 18}" width="${(W * v / 100).toFixed(1)}" height="${BAR}" rx="6" fill="${c}"/>`;
    }).join('');
    const yF = y + 10;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="2024年度の電源構成">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">2024年度の発電電力量の構成</text>
      ${body}
      ${foot.map((t, i) => `<text x="0" y="${yF + i * 15}" font-size="11.5" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  /* L2-32 §3 専用。「原油が下がったのに安くならない」に答えるための、時間のずれの図。 */
  nenryoChosei: () => FIGURES.__list('燃料費調整が明細に出るまで', [
    { t: '① 3〜5か月前の3か月分', d: 'その期間の貿易統計価格から、平均（実績）燃料価格を出す。',
      e: 'いまの相場ではない。', c: '#0f7a45' },
    { t: '② 基準燃料価格との差', d: '料金改定のときに決めた基準燃料価格と比べて、差を出す。',
      e: '基準より安ければマイナス調整になる。', c: '#0f7a45' },
    { t: '③ 基準単価で円に直す', d: '平均燃料価格が1,000円/kl動いたときの1kWhあたりの変動額が基準単価。',
      e: '基準単価は会社ごとに違う。', c: '#0f7a45' },
    { t: '④ 2か月後の明細に乗る', d: '算定した単価は、2か月後の電気料金に反映される。',
      e: '「ニュースで下がったのに安くならない」はここ。', c: '#0f7a45' },
    { t: '上限があるかはプラン次第', d: '規制料金には上限がある（東京電力の例では基準燃料価格86,100円の1.5倍＝129,200円）。自由料金では設定されていない場合がある。',
      e: '一般論で「上限があるので大丈夫」と言わない。約款で確認する。', c: '#e11d48' },
  ], '会社・プランで基準値も上限も違います。その方の約款を見てから答えます。'),

  /* ============ L2-33 メーカーの来歴 ============ */

  /* 公式の年表に載っている年だけを並べる。
     ここに無い会社（Qセルズ・ダイヤゼブラ・DMM など）は、年が公式に無いので入れない。
     入れた瞬間に、推測の年号を教えることになる。 */
  nenpyoSolar: () => {
    const W = FIGW, WR = FIGURES.__wrapT, YX = 38;
    const rows = [
      ['1959', 'シャープ　太陽電池の研究開発を開始', '#0f7a45'],
      ['1964', 'シャープ　太陽電池量産ラインを設置', '#0f7a45'],
      ['1975', '京セラ　太陽電池の研究・開発をスタート', '#0f7a45'],
      ['1976', 'シャープ　衛星「うめ」に太陽電池を搭載', '#0f7a45'],
      ['1980', '長州産業　会社設立（住宅関連機器の製造販売）', '#6b7280'],
      ['1987', 'HUAWEI　中国・深センに設立（交換機の輸入）', '#6b7280'],
      ['1998', '長州産業　太陽光発電システムの販売開始', '#0f7a45'],
      ['2001', 'カナディアン・ソーラー　カナダで創業', '#6b7280'],
      ['2009', '長州産業　太陽電池モジュールの生産開始', '#0f7a45'],
      ['2012', 'ニチコン　家庭用蓄電とV2Hを市場導入', '#0f7a45'],
      ['2019', '京セラ　クレイ型リチウムイオン蓄電池を開発', '#0f7a45'],
    ];
    const L = rows.map(([y, t, c]) => ({ y, c, t: WR(t, W - YX - 4, 12) }));
    const foot = WR('緑は太陽光・蓄電池に関わる出来事、灰色は会社そのものの設立。各社の公式年表・公式サイトの記載。', W - 4, 11);
    let yy = 22;
    const body = L.map(r => {
      const top = yy, h = r.t.length * 16 + 6;
      yy += h;
      return `<rect x="0" y="${top - 1}" width="3" height="${h - 5}" rx="1.5" fill="${r.c}"/>
        <text x="8" y="${top + 11}" font-size="12" fill="${r.c}" font-weight="700">${r.y}</text>
        ${r.t.map((t, i) => `<text x="${YX}" y="${top + 11 + i * 16}" font-size="12" fill="currentColor">${t}</text>`).join('')}`;
    }).join('');
    const H = yy + 10 + foot.length * 14;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="メーカーが太陽光に関わり始めた年">
      <text x="0" y="12" font-size="12.5" fill="currentColor" opacity=".65">公式に書かれている年だけを並べたもの</text>
      ${body}
      ${foot.map((t, i) => `<text x="0" y="${yy + 20 + i * 14}" font-size="11" fill="currentColor" opacity=".65">${t}</text>`).join('')}
    </svg>`;
  },

  choshuAyumi: () => FIGURES.__list('長州産業の沿革（公式の記載）', [
    { t: '1980年　会社設立', d: '住宅関連機器の製造販売を目的として会社設立。',
      e: '沿革に「創業」の語はない。「設立1980年」と言う。', c: '#6b7280' },
    { t: '1981年　給湯機器の生産', d: '太陽熱温水器、ソーラーシステム、焼却兼用風呂釜、石油瞬間給湯器。',
      e: 'もともとは「お湯」の会社。', c: '#6b7280' },
    { t: '1998年　太陽光の販売開始', d: '太陽光発電システムの販売開始。', c: '#0f7a45' },
    { t: '2009年　モジュール生産', d: '多結晶タイプで生産開始。2010年に単結晶タイプの販売開始。', c: '#0f7a45' },
    { t: '2011年　太陽光発電工場', d: '工場竣工。太陽電池モジュール製造ライン増設。', c: '#0f7a45' },
    { t: '2015年　自社開発モジュール', d: 'ヘテロ接合構造セルの販売開始。2023年に製造ライン増設。', c: '#0f7a45' },
  ], '「CIC」が何の略かは、公式サイトでは確認できていません。'),

  ienaiKaisha: () => FIGURES.__steps('創業年・参入年を公式で確認できていない会社', [
    { n: '×', on: false, t: 'ハンファQセルズ', d: '会社情報のページに到達できず。創業年を言わない。' },
    { n: '×', on: false, t: 'ダイヤゼブラ電機', d: '公式サイトに到達できず。「旧 田淵電機」までにする。' },
    { n: '×', on: false, t: 'DMM（DMM.make）', d: '蓄電池事業の沿革が見つからない。' },
    { n: '×', on: false, t: '三洋電機のHIT', d: '開発・実用化の年を公式で確認できていない。' },
    { n: '×', on: false, t: 'オムロン ソーシアルソリューションズ', d: '設立年を確認できていない。オムロンの1933年は別会社の年。' },
    { n: '△', on: false, t: 'ネクストエナジー', d: '公式の中で設立が2013年7月と2003年12月に分かれている。どちらも断定しない。' },
  ], [
    { t: '年号を聞かれて分からないのは恥ではありません。「確認してお答えします」で十分です。' },
    { t: '比較記事に書いてある年号を、そのままお客様に言わないこと。出典が確かめられません。', red: true },
  ]),

  rirekiKoma: () => FIGURES.__komaSvg('来歴の使い方をまちがえる4コマ', '年数を安心に言い換えてしまう場面', [
    { who: 'cust', say: ['この会社、10年後も', 'ありますかね'], mood: 'ok' },
    { who: 'me', say: ['創業50年の会社ですから、', '潰れませんよ'], mood: 'sweat', bad: true,
      note: '年数は保証ではない。根拠のない安心を売っている。' },
    { scene: 'その3年後', who: 'cust', say: ['パネルの出力が', '落ちてきたんですが'], mood: 'angry' },
    { who: 'me', say: ['保証の条件を', '確認します…'], mood: 'down', bad: true,
      note: '最初に言うべきだったのは年数ではなく、保証の年数・対象・条件と窓口。' },
  ]),

  rirekiTsukaikata: () => FIGURES.__steps('来歴の使い方は3つだけ', [
    { n: '1', t: '自社が扱うメーカーの来歴は、公式の範囲で言ってよい',
      d: '長州産業は1998年から、京セラは1975年から、シャープは1959年から。公式に書いてある。' },
    { n: '2', t: '他社の来歴で不安を煽らない', on: false,
      d: '「あそこは新しい会社だから」「あそこはもう撤退する」は特商法上の問題になりえる。聞かれたら公式発表の範囲で答える。' },
    { n: '3', t: '年数を保証の代わりにしない', on: false,
      d: '答えるべきは、保証の年数・対象・条件と、窓口がどこか。' },
  ], [
    { t: '年数・社名の国籍・生産地。この3つは、どれも安心の代わりになりません。', red: true },
  ]),

  /* ============ L2-34 シェア ============ */

  youtoWariai: () => FIGURES.__bars('2025年度の国内出荷 6,186MW の用途別', [
    { n: '非住宅', v: 73.7, c: '#6b7280', s: '4,556,721kW。うち売電目的500kW以上の発電事業用が2,523,582kW。' },
    { n: '住宅', v: 26.3, c: '#0f7a45', s: '1,629,012kW。訪問先の屋根はここ。' },
  ], '太陽光発電協会「日本における太陽電池出荷統計 2025年度第4四半期」2026年5月29日公表。国内に出ているパネルの4分の3は、家の屋根ではないところに載っています。'),

  /* L2-34 §3 専用。この章の核心。
     「国内シェアは外国メーカーが7割」も「住宅は日本メーカーが6割」も、
     どちらも正しい。違うのは用途。棒の長さで一度に見せる。 */
  shareYouto: () => FIGURES.__bars('2025年度の国内出荷に占める日本企業の割合', [
    { n: '住宅用', v: 61.5, c: '#0f7a45', s: '1,001,261kW ÷ 1,629,012kW' },
    { n: '国内出荷 全体', v: 29.4, c: '#6b7280', s: '1,816,598kW ÷ 6,186,052kW' },
    { n: '非住宅用', v: 17.9, c: '#e11d48', s: '815,018kW ÷ 4,556,721kW' },
    { n: 'うち発電事業用（500kW以上）', v: 12.9, c: '#e11d48', s: '324,376kW ÷ 2,523,582kW' },
  ], '同じ「国内シェア」でも、どの用途の話かで倍以上違います。数字を言うときは、年度と用途を一緒に言います。'),

  seisanchi: () => FIGURES.__bars('2025年度の総出荷 6,215MW の生産地別', [
    { n: '海外生産', v: 95.4, c: '#e11d48', s: '5,925,489kW' },
    { n: '国内生産', v: 4.2, c: '#0f7a45', s: '260,563kW。これは日本企業の国内生産と同じ数字で、日本で作られたモジュールはすべて日本企業のものでした。' },
  ], '日本企業の出荷のなかで見ても、国内生産は1,845,104kWのうち260,563kW、14%ほどです。「日本メーカーだから国産」ではありません。'),

  sekaiShukei: () => FIGURES.__list('2025年（暦年）の世界出荷。集計元で数字が違う', [
    { t: 'InfoLink Consulting', d: '上場メーカーのみの集計。合計536GW、上位4社で約58%。',
      e: 'JinkoSolarとLONGiが同率1位（80〜90GW）。', c: '#0f7a45' },
    { t: 'Enerdata', d: '上位40社を追った集計。合計643GW、前年比6%減。',
      e: 'LONGi 87GWが1位、JinkoSolar 86GWが2位。', c: '#0f7a45' },
    { t: '合計も順位も食い違う', d: 'どちらも調査会社の集計で、官公庁の統計ではない。',
      e: '集計の対象が違うので、単純に比べられない。', c: '#e11d48' },
  ], '「世界1位の◯◯」とは言いません。言うなら「◯◯の集計では上位」までです。'),

  shareNG: () => FIGURES.__list('シェアの数字の言い方', [
    { t: '○ 年度・用途・出典つき', d: '「2025年度の住宅用の国内出荷では、日本企業が6割です」',
      e: 'ここまで言えば誤解されない。', c: '#0f7a45' },
    { t: '× 国内シェアNo.1', d: '年・対象・集計元を示せない。景品表示法で問題になりえる。', c: '#e11d48' },
    { t: '× 世界1位の◯◯', d: '集計元で合計も順位も違う。「◯◯の集計では上位」までにする。', c: '#e11d48' },
    { t: '× シェア1位だから高品質', d: '出荷量は売れた量であって、品質の指標ではない。', c: '#e11d48' },
    { t: '× 業界の数字では…', d: '出典をぼかすと根拠を示せなくなる。統計の名前を言う。', c: '#e11d48' },
  ], 'シェアは市場の様子を説明するために使うもので、商品を推すために使うものではありません。'),

  /* ===== L2-35：いくらかかるか（設置費用と維持費） =====
     数字はすべて 2026年2月5日の調達価格等算定委員会の意見による。
     「相場」と「国の想定値」を同じ図に並べているのは、この2つを混ぜた
     説明がいちばん多いため。棒の長さで差が見えるようにしてある。 */

  sochiHiyou: () => FIGURES.__kingaku('住宅用（10kW未満・新築）のシステム費用／2025年に設置された案件', [
      { n: '中央値（ちょうど真ん中）', v: '29.4', c: '#0f7a45' },
      { n: '平均値（単純平均）', v: '28.9', s: '内訳は太陽光パネルが約47%、工事費が約29%' },
      { n: '上位30%の水準', v: '25.6', c: '#64748b' },
      { n: '2026年度の想定値', v: '25.5', c: '#64748b', s: '売電単価を決めるための前提値。相場ではない' },
    ], '万円/kW', 32, '出典：調達価格等算定委員会「令和8年度以降の調達価格等に関する意見」（2026年2月5日）'),

  souteiVsSoba: () => FIGURES.__list('同じ資料に出てくる2つの数字', [
      { t: '29.4万円/kW ＝ 実際に建った案件の中央値', c: '#0f7a45',
        d: '2025年に設置された住宅用（新築）の定期報告データ。5kWなら147万円前後。',
        e: 'お客様に「相場」として言えるのはこちら' },
      { t: '25.5万円/kW ＝ 2026年度の想定値', c: '#64748b',
        d: '上位30%の水準（25.6万円/kW）に合わせて置かれている、売電単価の計算前提。',
        e: '相場として出すと、中央値より4万円/kW安い数字になる' },
    ], '想定値を相場として言わない'),

  yotoBetsuHiyou: () => FIGURES.__kingaku('2025年に設置された案件のシステム費用（中央値）', [
      { n: '住宅用 10kW未満（新築）', v: '29.4' },
      { n: '事業用 10kW以上（地上設置）', v: '19.7', c: '#2563eb' },
      { n: '事業用 10kW以上（屋根設置）', v: '18.5', c: '#2563eb' },
    ], '万円/kW', 32, '規模が大きいほど1kWあたりは下がる。住宅用の相場を法人に、事業用の相場を住宅に出さない'),

  ijihi: () => FIGURES.__list('維持費の相場（5kWの設備を想定したヒアリング結果）', [
      { t: '定期点検：1回あたり 約3.8万円程度',
        d: '発電量の維持と安全性の確保の観点から、3〜5年ごとに1回程度が推奨されている。',
        e: '20年なら4〜6回ぶん' },
      { t: 'パワーコンディショナ：38.4万円程度',
        d: '20年間で一度は交換されるとされている。',
        e: '「20年もつ」ではなく「20年のあいだに1回替える」' },
      { t: 'kWあたりに換算すると 約5,740円/kW/年',
        d: '2026年度の想定値3,000円/kW/年を上回る水準。', c: '#e11d48',
        e: '試算に維持費を入れるなら、この水準を見ておく' },
    ], '出典：太陽光発電協会へのヒアリング（調達価格等算定委員会 2026年2月5日）'),

  zeroEn: () => FIGURES.__steps('「実績は1,045円/kW/年」という数字の読み方', [
      { n: '1', t: '定期報告データの平均は1,045円/kW/年',
        d: '2025年設置案件。想定値3,000円/kW/年を下回っている。' },
      { n: '2', t: 'ただしデータの88%が0円', on: false,
        d: '資料は「対象年に点検費用や修繕費用が発生していない案件が多く存在する可能性」と注記している。' },
      { n: '3', t: 'つまり「その年は払っていない」', on: false,
        d: '点検しなかった年は0円で報告される。かからないという意味ではない。' },
    ], [{ t: '「実績では年1,000円しかかかりません」は、注記を落とした使い方', red: true }]),

  mitsumoriMore: () => FIGURES.__steps('見積に入っていないものを、こちらから先に言う', [
      { n: '1', t: '定期点検の費用', d: '3〜5年ごと・1回約3.8万円程度。' },
      { n: '2', t: 'パワコンの交換費用', d: '20年のあいだに一度・38.4万円程度。' },
      { n: '3', t: '足場・屋根の補修', d: '屋根の状態は現地を見るまで確定しない。' },
      { n: '4', t: '分電盤の交換・付帯工事', d: '必要な場合に発生する。' },
      { n: '5', t: '申請費用と、保証の範囲・年数', d: 'どこまで込みかを揃えないと他社と比べられない。' },
    ], [{ t: 'あとから出てくると、金額の大小に関わらず「聞いていない」になる', red: true }]),

  sobaKoma: () => FIGURES.__komaSvg('相場より安い、と言ってしまったときの4コマ', '総額だけ安くしても、抜けていれば後で出てくる', [
      { who: 'cust', say: ['他社より高くない？','相場っていくらなの'] },
      { who: 'rep', mood: 'sweat', say: ['相場は25万円台ですから、','うちは十分お安いです'], note: '25.5万円は国の想定値。相場ではない', bad: true },
      { who: 'cust', mood: 'angry', scene: '4年目・点検の案内が届いて', say: ['点検で4万円？','聞いてないよ'], note: '安さを言ったぶん、抜けが目立つ', bad: true },
      { who: 'rep', say: ['去年設置された住宅用の真ん中は','29.4万円/kWです。点検は3〜5年に','1回で約3.8万円、別途かかります'], note: '相場も維持費も、出どころのある数字で先に言う' },
    ]),

  sobaNG: () => FIGURES.__list('相場の数字の言い方', [
      { t: '「2025年設置の中央値で29.4万円/kW」',
        e: '○ 年と対象と数字が揃っている' },
      { t: '「国が実際の設置報告を集計した数字です」',
        e: '○ 出どころを言っている' },
      { t: '「相場は25万円台です」', c: '#e11d48',
        e: '× 想定値を相場と言っている' },
      { t: '「設備は毎年安くなっています」', c: '#e11d48',
        e: '× 2023年度以降はやや増加傾向と資料にある' },
      { t: '「来年から上がるので今のうちです」', c: '#e11d48',
        e: '× 根拠のない急かし方。断定的判断の提供になりうる' },
    ], '数字を出すときは、年と対象を必ず付ける'),

  /* ===== L2-36：いくら返るか（売電・自家消費・回収） =====
     baidenKaidan は、24円が4年で切れることを1枚で見せるための図。
     棒グラフにすると「24円の年」と「8.3円の年」が同じ太さに見えて、
     何年続くのかが落ちる。年の幅を持たせた階段にしてある。 */

  baidenKaidan: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const lab = '2026年度に認定を受けた住宅用（10kW未満）の売電単価';
    const labL = WR(lab, W, 12.5);
    const PX = 30, PR = 6, CH = 96, YMAX = 30;            // 左の目盛りぶんを空ける
    const top = 6 + labL.length * 16;
    const bw = W - PX - PR;
    /* 1〜10年目をFITの10年、11〜14年目を卒FIT後として14年ぶん描く。
       幅は年数に比例させる。4年と6年の違いが幅で分かるようにするため。 */
    const segs = [
      { y0: 0, y1: 4, v: 24, c: '#0f7a45', t: '24円' },
      { y0: 4, y1: 10, v: 8.3, c: '#2563eb', t: '8.3円' },
      { y0: 10, y1: 14, v: 10.0, c: '#64748b', t: '10円前後' },
    ];
    const X = (yr) => PX + bw * yr / 14;
    const Y = (v) => top + CH - CH * v / YMAX;
    const jika = 27.45;
    const bars = segs.map(s => {
      const x = X(s.y0), w = X(s.y1) - x, yy = Y(s.v);
      return `<rect x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${w.toFixed(1)}" height="${(top + CH - yy).toFixed(1)}" fill="${s.c}" opacity=".88"/>
        <text x="${(x + w / 2).toFixed(1)}" y="${(yy - 4).toFixed(1)}" font-size="11.5" fill="${s.c}" font-weight="700" text-anchor="middle">${s.t}</text>`;
    }).join('');
    const notes = [
      '1〜4年目 24円／5〜10年目 8.3円（調達期間10年）',
      '11年目以降は卒FIT。2025年12月時点の買取メニューは平均10.0円・中央値9.5円',
      '自家消費の便益27.45円/kWh（2026年度の想定値）を点線で示した',
    ].flatMap(t => WR(t, W, 11));
    return `<svg viewBox="0 0 ${W} ${top + CH + 34 + notes.length * 14}" width="100%" role="img" aria-label="${lab}">
      ${labL.map((t, i) => `<text x="0" y="${12 + i * 16}" font-size="12.5" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      <line x1="${PX}" y1="${top + CH}" x2="${W - PR}" y2="${top + CH}" stroke="currentColor" opacity=".3"/>
      <text x="0" y="${Y(YMAX) + 10}" font-size="10" fill="currentColor" opacity=".5">30円</text>
      <text x="0" y="${top + CH}" font-size="10" fill="currentColor" opacity=".5">0円</text>
      ${bars}
      <line x1="${PX}" y1="${Y(jika).toFixed(1)}" x2="${W - PR}" y2="${Y(jika).toFixed(1)}" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="${W - PR}" y="${(Y(jika) - 4).toFixed(1)}" font-size="11" fill="#e11d48" font-weight="700" text-anchor="end">使う電気 27.45円</text>
      ${[4, 10].map(yr => `<text x="${X(yr).toFixed(1)}" y="${top + CH + 13}" font-size="10" fill="currentColor" opacity=".5" text-anchor="middle">${yr}年</text>`).join('')}
      <text x="${(W - PR).toFixed(1)}" y="${top + CH + 13}" font-size="10" fill="currentColor" opacity=".5" text-anchor="end">14年</text>
      ${notes.map((t, i) => `<text x="0" y="${top + CH + 30 + i * 14}" font-size="11" fill="currentColor" opacity=".7">${t}</text>`).join('')}
    </svg>`;
  },

  tanikaKurabe: () => FIGURES.__kingaku('1kWhあたり、使うといくら・売るといくら（2026年度）', [
      { n: '自宅で使う（自家消費の便益）', v: '27.45', c: '#e11d48',
        s: '大手電力の直近10年の家庭用電気料金単価に消費税10%を加味した想定値' },
      { n: '売る（運転開始から4年目まで）', v: '24', s: 'FIT調達価格' },
      { n: '売る（卒FIT後の買取メニュー）', v: '10.0', c: '#64748b', s: '2025年12月時点の平均。中央値は9.5円' },
      { n: '売る（5〜10年目）', v: '8.3', c: '#2563eb', s: 'FIT調達価格。5年目から3分の1になる' },
    ], '円/kWh', 30, '5年目からは、使うほうが売るより3倍以上の価値になる'),

  sotsufitJouken: () => FIGURES.__list('卒FIT後の「10円」に付いている条件', [
      { t: '買取メニュー：平均10.0円・中央値9.5円',
        d: '2025年12月時点に各小売電気事業者が公表している買取メニューを、国が集計したもの。',
        e: '2024年12月末時点の確認でも中央値は9.5円/kWh' },
      { t: '10円/kWh水準以上は、条件付きが比較的多い', c: '#e11d48',
        d: '資料は「当該小売電気事業者による電気供給とのセット販売や、蓄電池併設等の条件付きであることが比較的多い」と記載している。',
        e: '× 「卒FIT後も10円で売れます」は条件を落とした言い方' },
      { t: '言うなら、条件ごと言う',
        e: '○ 「いまは9円台から10円くらいですが、その会社から電気を買うことや蓄電池を付けることが条件になっているものが多いです」' },
    ], '2026・2027年度の想定値は10.0円/kWhで据え置かれている'),

  zenteiAtai: () => FIGURES.__list('国が置いている前提と、実績', [
      { t: '設備利用率：想定13.7％／実績14.1％',
        d: '2025年1〜8月のシングル発電案件の平均。過去4年の平均は14.2％。',
        e: '5kWなら年6,000kWh前後が目安になる水準' },
      { t: '余剰売電比率：想定70.0％／実績64.8％',
        d: '中央値は60.7％。発電したうち売っているのが6割強、残りが自家消費。',
        e: '自家消費は3〜4割というのが実績' },
      { t: '運転年数：20年',
        d: '外壁や屋根の塗り替え等が想定されることから20年としている。',
        e: '「30年もちます」の根拠には使えない' },
      { t: 'IRR（税引前）：3.2％', c: '#64748b',
        d: '国はこの利回りで成り立つ前提で売電単価を決めている。',
        e: '「儲かりますか」への、いちばん正直な答えの土台' },
    ], '出典：調達価格等算定委員会（2026年2月5日）と、その別紙'),

  kaishuShiki: () => FIGURES.__steps('回収年数を出すときに、分子と分母に何を入れるか', [
      { n: '1', t: '分子：初期費用（出ていくお金を全部）',
        d: '本体＋工事＋足場＋付帯工事＋申請費用。補助金が確定しているならそのぶんを引く。' },
      { n: '2', t: '分母：1年あたりの効果（入ってくるお金）',
        d: '自家消費で減る電気代＋売電収入。売電は5年目から8.3円に下がるので、年ごとに分けて置く。' },
      { n: '3', t: '分母から維持費を引く',
        d: '点検とパワコン交換。年あたりに均して引く。ここを引かない試算は、必ず短く出る。' },
      { n: '4', t: '前提を全部、紙に書いて渡す', on: false,
        d: '使った単価・使用量・発電量・年数。口頭だけで済ませない。' },
    ], [{ t: '出た年数は「この前提での計算」であって、約束ではない', red: true }]),

  kaishuKoma: () => FIGURES.__komaSvg('何年で元が取れますか、への4コマ', '24円は4年で終わる。そこを言わないと5年目に揉める', [
      { who: 'cust', say: ['何年で元が','取れるの'] },
      { who: 'rep', mood: 'sweat', say: ['売電が24円ありますから、','10年かからず取れますよ'], note: '24円は4年目まで。5年目から8.3円', bad: true },
      { who: 'cust', mood: 'angry', scene: '5年目・検針票を見て', say: ['売電が3分の1に','減ってるんだけど'], note: '制度どおりでも、聞いていなければ苦情になる', bad: true },
      { who: 'rep', say: ['売電は4年目までが24円、','5年目から8.3円です。','前提を書いてお渡しします'], note: '下がる年と下がる額を、契約前に言う' },
    ]),

  okaneKakunin: () => FIGURES.__list('自分で確定させないと言えないこと', [
      { t: '補助金の金額と締切', c: '#e11d48',
        d: '国と自治体で別の制度。予算に達した時点で受付が終わる制度があり、着工前の申請が条件のものもある。',
        e: '△ 「いま出ている制度を確認してご連絡します」まで' },
      { t: '税金の結論', c: '#e11d48',
        d: '給与所得者で、給与・退職以外の所得の合計が20万円以下なら原則として確定申告は要らない（国税庁No.1900）。ただし還付を受ける申告をするなら20万円以下も申告が要り、住民税の申告は別。固定資産税は市区町村の判断。',
        e: '△ 「このあたりは税務署と市区町村にご確認ください」まで' },
      { t: 'ローンの支払総額', c: '#e11d48',
        d: '月々の額だけ示すのは不十分。金利・期間・支払総額を伝える。',
        e: '△ 条件が確定してから、総額で伝える' },
    ], '確定していないものを「出ます」「かかりません」と言わない'),

  makerMap: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [
      ['長州産業', '太陽光・蓄電池', 'カタログの事実で言う'],
      ['シャープ', '太陽光・蓄電池', 'カタログの事実で言う'],
      ['DMM', '太陽光・蓄電池', 'カタログの事実で言う'],
      ['ニチコン', '蓄電池・V2H', '告知2件あり／保証は要確認'],
      ['オムロン', '蓄電池', '告知1件あり／出力は構成で変わる'],
      ['京セラ', '太陽光・蓄電池', '告知2件あり／保証は申込書が条件'],
      ['パナソニック', '太陽光・蓄電池', '10年半で点検停止の表示'],
      ['HUAWEI', 'パワコン・蓄電池', '公式に住宅用パネルの掲載なし／保証は要確認'],
      ['ハンファ', '太陽光・蓄電池', 'シリーズで保証が違う／他社製も扱う'],
      ['ダイヤゼブラ', '蓄電池（EIBS）', '旧田淵電機／停電時200Vに制約あり'],
      ['ネクストエナジー', '太陽光・蓄電池', '章は未作成（教材側の都合）'],
    ];
    let y = 6 + FIGURES.__wrapT('各社の公式サイト・カタログの記載にもとづく（2026-12 参照）', FIGW, 12).length * 16;
    const body = rows.map(([a, b, c]) => {
      const red = /告知|要確認|掲載なし/.test(c);
      const cl = WR(c, W - 8, 12);
      const top = y; y += 20 + cl.length * 15 + 8;
      return `<line x1="0" y1="${top}" x2="${W}" y2="${top}" stroke="currentColor" stroke-opacity=".12"/>
        <text x="0" y="${top + 16}" font-size="13" fill="currentColor" font-weight="700">${a}</text>
        <text x="${W}" y="${top + 16}" font-size="11.5" fill="currentColor" opacity=".7" text-anchor="end">${b}</text>
        ${cl.map((t, i) => `<text x="0" y="${top + 31 + i * 15}" font-size="12" fill="${red ? '#e11d48' : 'currentColor'}" opacity="${red ? '1' : '.8'}">${t}</text>`).join('')}`;
    }).join('');
    const hd = WR('各社の公式サイト・カタログの記載にもとづく（2026-12 参照）', W, 12);
    return `<svg viewBox="0 0 ${W} ${y + 4}" width="100%" role="img" aria-label="取扱メーカーと、それぞれで押さえること">
      ${hd.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}
    </svg>`;
  },

  shobunWhy: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const t1 = WR('社名は公表されている事実。ただし処分はその時点のもので、その後は公表文に書かれていない。', W, 12);
    const t2 = WR('お客様には、よそがどうかではなく、自社が何をするかで答える。', W, 12);
    const box = (y, t, a, b, c) => `
      <rect x="0" y="${y}" width="${W}" height="76" rx="10" fill="var(--surface-2)" stroke="${c}" stroke-width="1.5"/>
      <text x="14" y="${y + 22}" font-size="13" fill="${c}" font-weight="700">${t}</text>
      <text x="14" y="${y + 43}" font-size="12.5" fill="currentColor">${a}</text>
      <text x="14" y="${y + 62}" font-size="12" fill="currentColor" opacity=".8">${b}</text>`;
    const H = 180 + (t1.length + t2.length) * 16 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="処分事例は自分がやらないために読む">
      ${box(2, 'この章の使い方', '自分が同じことをしないため', '社内の学習用に読む', '#0f7a45')}
      ${box(88, 'やってはいけない使い方', '他社を名指しで「あそこは危ない」', '不正競争防止法・信用毀損の問題', '#e11d48')}
      ${t1.map((t, i) => `<text x="0" y="${184 + i * 16}" font-size="12" fill="currentColor" opacity=".85">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${190 + t1.length * 16 + i * 16}" font-size="12" fill="currentColor" opacity=".85">${t}</text>`).join('')}
    </svg>`;
  },

  shobunCount: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const d = [['解除・クーリングオフに関するもの', 8], ['不実告知（法6条）', 7], ['書面の不備・不交付（法4条・5条）', 5],
               ['勧誘目的の不明示（法3条）', 3], ['債務の履行拒否・遅延（法7条）', 3]];
    const head = WR('今回集めた9件に含まれていた違反（重複あり）。全体の傾向ではない', W, 12);
    const tail = WR('この9件では、処分の理由は契約のあとの手続きに集中していた。', W, 12.5);
    const BW = (W - 42) / 8;        // 最大8件ぶんの幅
    let y = 6 + head.length * 16;
    const body = d.map(([t, n], i) => {
      const top = y; y += 36;
      return `<text x="0" y="${top + 12}" font-size="12.5" fill="currentColor" ${i === 0 ? 'font-weight="700"' : ''}>${t}</text>
        <rect x="0" y="${top + 18}" width="${n * BW}" height="14" rx="4" fill="${i === 0 ? '#e11d48' : '#0f7a45'}" opacity="${i === 0 ? '1' : '.75'}"/>
        <text x="${n * BW + 6}" y="${top + 30}" font-size="12" fill="currentColor" font-weight="700">${n}件</text>`;
    }).join('');
    const H = y + 6 + tail.length * 17 + 4;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="集めた9件の処分に含まれていた違反の類型">
      ${head.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      ${body}
      ${tail.map((t, i) => `<text x="0" y="${y + 12 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },

  tettai3: () => FIGURES.__list('「撤退した」は3通りの意味で使われる。混ぜて答えると嘘になる', [
    { t: '生産撤退　作るのをやめた', e: '売るのは続けていることがある', c: '#f59e0b' },
    { t: '事業撤退　事業そのものをやめた', e: '保証とアフターがどうなるかを確認', c: '#e11d48' },
    { t: '販売終了　その製品を売るのをやめた', e: '後継機があることが多い', c: '#2878d0' },
  ], 'パナソニックの公式発表は「生産から撤退、販売は継続」。ここを分けて言える。'),

  tettaiMap: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const rows = [
      ['パナソニック', '2021.02.01', '太陽電池の生産', '販売は継続（国内は生産委託）'],
      ['三菱電機', '2019.11.15', '自社ブランドの製造・販売', '保証・アフターは従来どおり'],
      ['東芝', '2023.02.03', '住宅用の新規販売', 'アフターはエクソルへ移管'],
      ['ソーラーフロンティア', '2021.10.12', '国富工場での自社生産', '販売・O&M・リサイクルは継続'],
    ];
    const tail = WR('公式に理由が書かれている3社は、いずれも価格競争を挙げている。製品の欠陥ではない。', W, 12);
    let y = 22;
    const body = rows.map(([n, d2, stop, go]) => {
      const sl = WR('やめた：' + stop, W - 8, 12), gl = WR('続いている：' + go, W - 8, 12);
      const top = y; y += 22 + (sl.length + gl.length) * 16 + 10;
      return `<line x1="0" y1="${top}" x2="${W}" y2="${top}" stroke="currentColor" stroke-opacity=".12"/>
        <text x="0" y="${top + 17}" font-size="13" fill="currentColor" font-weight="700">${n}</text>
        <text x="${W}" y="${top + 17}" font-size="11.5" fill="currentColor" opacity=".6" text-anchor="end">${d2}</text>
        ${sl.map((t, i) => `<text x="0" y="${top + 34 + i * 16}" font-size="12" fill="#e11d48">${t}</text>`).join('')}
        ${gl.map((t, i) => `<text x="0" y="${top + 34 + sl.length * 16 + i * 16}" font-size="12" fill="#0f7a45">${t}</text>`).join('')}`;
    }).join('');
    const H = y + tail.length * 16 + 6;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="撤退した4社が何をやめて何を続けているか">
      <text x="0" y="13" font-size="12.5" fill="currentColor" opacity=".65">各社の公式発表より。やめた範囲が会社ごとに違う</text>
      ${body}
      ${tail.map((t, i) => `<text x="0" y="${y + 10 + i * 16}" font-size="12" fill="currentColor" opacity=".8">${t}</text>`).join('')}
    </svg>`;
  },

  tosan: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const d = [[2015, 60], [2016, 65], [2017, 73], [2018, 78], [2019, 86], [2020, 54]];
    const max = 95, x0 = 18, y0 = 140, w = W - 40, h = 96;
    const px = i => x0 + i * (w / (d.length - 1));
    const py = v => y0 - (v / max) * h;
    const t1 = WR('2019年度は過去10年で最多の86件。2020年度は54件に減ったが、負債総額は461億3,500万円で過去最大。', W - 4, 12);
    const t2 = WR('原因の約7割は販売不振（2020年度は54件中37件）。出典は2021年4月公表のため、最新年度ではない。', W, 12);
    const warn = WR('この数字は契約を急がせる材料にしない。聞かれたときに事実で答えるためのもの。', W - 24, 12);
    const yT = y0 + 34;
    const yW = yT + (t1.length + t2.length) * 16 + 10;
    const boxH = 26 + warn.length * 16;
    const H = yW + boxH + 6;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="太陽光関連事業者の倒産件数の推移">
      <text x="0" y="13" font-size="11.5" fill="currentColor" opacity=".65">出典：東京商工リサーチ TSRデータインサイト（年度）</text>
      <line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="currentColor" stroke-opacity=".25"/>
      <polyline points="${d.map((p, i) => px(i) + ',' + py(p[1])).join(' ')}" fill="none" stroke="#e11d48" stroke-width="2.5"/>
      ${d.map((p, i) => `<circle cx="${px(i)}" cy="${py(p[1])}" r="4" fill="${p[1] === 86 ? '#e11d48' : 'var(--surface)'}" stroke="#e11d48" stroke-width="2"/>
        <text x="${px(i)}" y="${py(p[1]) - 10}" font-size="11.5" fill="currentColor" font-weight="700" text-anchor="middle">${p[1]}</text>
        <text x="${px(i)}" y="${y0 + 16}" font-size="11" fill="currentColor" opacity=".7" text-anchor="middle">${p[0]}</text>`).join('')}
      ${t1.map((t, i) => `<text x="0" y="${yT + i * 16}" font-size="12" fill="currentColor" font-weight="700">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${yT + 4 + t1.length * 16 + i * 16}" font-size="12" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
      <rect x="0" y="${yW}" width="${W}" height="${boxH}" rx="8" fill="var(--surface-2)" stroke="#e11d48" stroke-width="1.5"/>
      <text x="12" y="${yW + 17}" font-size="12" fill="#e11d48" font-weight="700">やってはいけない使い方</text>
      ${warn.map((t, i) => `<text x="12" y="${yW + 34 + i * 16}" font-size="12" fill="currentColor">${t}</text>`).join('')}
    </svg>`;
  },

  sharp16: () => {
    const W = FIGW, WR = FIGURES.__wrapT;
    const t1 = WR('理由は基幹部品が生産終了で入手できないこと。モジュール出力20年保証の機種は20年。', W, 12);
    const t2 = WR('年数を調べずに「もう直せません」と言わない。まず保証書で設置年を確認する。', W, 12.5);
    const hd = WR('シャープエネルギーソリューション 2024年10月の告知より', W, 12);
    const BW = (W - 10) / 2, dy = (hd.length - 1) * 16;
    const H = 136 + dy + t1.length * 16 + t2.length * 17;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="設置からの年数で受けられるサービスが変わる">
      ${hd.map((t, i) => `<text x="0" y="${13 + i * 16}" font-size="12" fill="currentColor" opacity=".65">${t}</text>`).join('')}
      <rect x="0" y="${24 + dy}" width="${BW}" height="32" rx="8" fill="#0f7a45"/>
      <text x="${BW / 2}" y="${44 + dy}" font-size="12" fill="#fff" font-weight="700" text-anchor="middle">保証期間内のあいだ</text>
      <rect x="${BW + 10}" y="${24 + dy}" width="${BW}" height="32" rx="8" fill="var(--surface-2)" stroke="#e11d48" stroke-width="1.5"/>
      <text x="${BW + 10 + BW / 2}" y="${44 + dy}" font-size="12" fill="#e11d48" font-weight="700" text-anchor="middle">原則16年を超えると</text>
      <text x="0" y="${74 + dy}" font-size="11.5" fill="currentColor" opacity=".85">これまでどおりの窓口</text>
      <text x="${BW + 10}" y="${74 + dy}" font-size="11.5" fill="currentColor" opacity=".85">原則アフター終了</text>
      <text x="${BW + 10}" y="${90 + dy}" font-size="11.5" fill="currentColor" opacity=".85">まず販売店、次にSSM店</text>
      <line x1="0" y1="${104 + dy}" x2="${W}" y2="${104 + dy}" stroke="currentColor" stroke-opacity=".15"/>
      ${t1.map((t, i) => `<text x="0" y="${122 + dy + i * 16}" font-size="12" fill="currentColor" opacity=".85">${t}</text>`).join('')}
      ${t2.map((t, i) => `<text x="0" y="${132 + dy + t1.length * 16 + i * 17}" font-size="12.5" fill="#e11d48" font-weight="700">${t}</text>`).join('')}
    </svg>`;
  },
};

/* ============================================================
   商材別カリキュラム

   研修はSTEP順に並ぶが、現場は商材で動く。
   「今日は太陽光で行く」「蓄電池を聞かれた」というときに、
   左のコーナーからその商材の章だけを開けるようにする。
   段の縛り（読める段まで）はそのまま効く。開いていない章は押せない。
   ============================================================ */
let CURRI = null;

async function loadCurri() {
  const box = document.getElementById('lbCurriList');
  if (!box) return;
  try { const d = await API.curricula(); CURRI = d.rows || []; }
  catch (e) { box.innerHTML = `<div class="muted" style="padding:8px 10px;font-size:11.5px">読み込めませんでした</div>`; return; }
  if (!CURRI.length) { document.getElementById('lbCurri')?.style.setProperty('display', 'none'); return; }
  box.innerHTML = CURRI.map(c => {
    const done = c.openCount > 0 && c.readCount >= c.openCount;
    return `<button class="lb-item${done ? ' cu-done' : ''}" onclick="curriOpen('${c.key}')" title="${lsEsc(c.lead)}">
      ${CURRI_ICON[c.key] || CURRI_ICON.__}
      <span>${lsEsc(c.name)}<span class="cu-n">${c.openCount ? `${c.readCount}/${c.openCount}章　約${c.minutes}分` : 'まだ開きません'}</span></span>
    </button>`;
  }).join('');
}

const CURRI_ICON = {
  solar: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><rect x="3" y="8" width="18" height="11" rx="1"/><path d="M3 12h18M9 8v11M15 8v11M12 2v3M5.5 4.5l1.5 2M18.5 4.5 17 6.5"/></svg>`,
  battery: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2"/><path d="M11 9.5 9 12.5h2.6L10.6 15"/></svg>`,
  power: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>`,
  seido: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/></svg>`,
  maker: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><path d="M3 21V9l5 3V9l5 3V9l5 3v9z"/><path d="M7 21v-4M12 21v-4M17 21v-4"/></svg>`,
  risk: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><path d="M12 3 2 20h20z"/><path d="M12 9v5M12 17h.01"/></svg>`,
  law: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><path d="M12 3v18M4 7h16M7 7l-3 6h6zM17 7l-3 6h6z"/></svg>`,
  __: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><circle cx="12" cy="12" r="9"/></svg>`,
};

async function curriOpen(key) {
  if (!CURRI) { try { CURRI = (await API.curricula()).rows || []; } catch (e) { alert(e.message); return; } }
  const c = CURRI.find(x => x.key === key); if (!c) return;
  if (typeof nav === 'function') await nav('training');
  await new Promise(r => setTimeout(r, 60));
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  trClaim();   // nav() が始めた読み込みに上書きされないよう、ここで券を取る
  trHero(false);
  const left = c.items.filter(x => !x.open);
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <button onclick="nav('training')" aria-label="研修の画面に戻る"
      style="padding:11px 15px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);cursor:pointer">← 研修へ</button>
    <h2 style="font-size:20px;font-weight:700;color:var(--text);margin:12px 0 0;line-height:1.45">${lsEsc(c.name)}</h2>
    <div class="muted" style="font-size:13px;margin-top:4px;line-height:1.7">${lsEsc(c.lead)}</div>
    <div class="muted" style="font-size:11.5px;margin-top:6px">読める章 ${c.openCount}／${c.total}　・　読み終えた ${c.readCount}章　・　合計 約${c.minutes}分</div>

    <div class="fo-stagger" style="margin-top:16px">
      ${c.items.filter(x => x.open).map((x, i) => `<button onclick="trLesson('${lsEsc(x.code)}')"
        style="display:block;width:100%;text-align:left;margin-top:8px;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface);cursor:pointer">
        <div style="display:flex;gap:9px;align-items:baseline">
          <span class="muted" style="font-size:11.5px;font-weight:700;flex:none">${i + 1}</span>
          <span style="font-size:14px;font-weight:700;color:var(--text);line-height:1.5;flex:1;min-width:0">${lsEsc(x.title)}</span>
          ${x.read ? `<span style="font-size:10.5px;font-weight:700;color:var(--primary);flex:none">読了</span>` : ''}
        </div>
        <div class="muted" style="font-size:11px;margin-top:3px;padding-left:21px">STEP${x.step}　${lsEsc(x.code)}　約${x.minutes}分　・　${x.sections}項目${x.quiz ? `　・　確認問題 ${x.quiz}問` : ''}</div>
      </button>`).join('')}
    </div>

    ${left.length ? `<div style="margin-top:18px;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)">
      <div style="font-size:12.5px;font-weight:700;color:var(--text)">まだ開かない章（${left.length}）</div>
      <div class="muted" style="font-size:12px;margin-top:4px;line-height:1.8">${left.map(x => `STEP${x.step} ${lsEsc(x.title)}`).join('<br>')}</div>
      <div class="muted" style="font-size:11.5px;margin-top:6px">前の段に合格すると開きます。</div>
    </div>` : ''}
  </div>`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.curriOpen = curriOpen; window.loadCurri = loadCurri;

/* ============================================================
   メーカーごとの特徴（早見）

   玄関先で「このメーカーは何が違うの」と聞かれたとき、章を頭から
   読み直す時間はない。社名・ひとこと・言ってよいこと・気をつけること
   の4つだけを出す。中身は章から取っているので、ここだけ直さない。

   段の縛りは章と同じ。読めない段のメーカーは名前とひとことまでで、
   中身はサーバーが返さない（画面で隠すだけだと通信を見れば読める）。
   ============================================================ */
let MAKERS_C = null;

async function loadMakers() {
  const box = document.getElementById('lbMakerList');
  if (!box) return;
  try { const d = await API.makers(); MAKERS_C = d.rows || []; }
  catch (e) { box.innerHTML = `<div class="muted" style="padding:8px 10px;font-size:11.5px">読み込めませんでした</div>`; return; }
  if (!MAKERS_C.length) { document.getElementById('lbMaker')?.style.setProperty('display', 'none'); return; }
  const open = MAKERS_C.filter(m => m.open).length;
  box.innerHTML =
    `<button class="lb-item" onclick="makerAll()" title="扱うメーカーを横に並べて見る">
      ${MK_ICON}<span>ぜんぶ並べて見る<span class="mk-n">${open}／${MAKERS_C.length}社ぶん読めます</span></span>
    </button>` +
    MAKERS_C.map(m => `<button class="lb-item${m.open ? '' : ' mk-locked'}"${m.open ? ` onclick="makerOpen('${m.key}')"` : ' disabled aria-disabled="true"'}
      title="${lsEsc(m.open ? m.gist : 'STEP' + m.step + 'を通すと開きます')}">
      <span>${lsEsc(m.call)}<span class="mk-n">${lsEsc(m.open ? m.gist : 'STEP' + m.step + 'を通すと開きます')}</span></span>
    </button>`).join('');
}

const MK_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none"><rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="13" width="7" height="7" rx="1"/><rect x="14" y="13" width="7" height="7" rx="1"/></svg>`;

async function mkRows() {
  if (!MAKERS_C) { try { MAKERS_C = (await API.makers()).rows || []; } catch (e) { alert(e.message); return null; } }
  return MAKERS_C;
}

/* 見出しの行。社名・口頭での呼び方・扱い・章へのボタン。 */
function mkHead(m) {
  return `<div style="display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap">
      <div style="flex:1;min-width:200px">
        <div class="muted" style="font-size:11.5px">書面に書く社名</div>
        <div style="font-size:15px;font-weight:700;color:var(--text);line-height:1.5;margin-top:2px">${lsEsc(m.name)}</div>
        <div class="muted" style="font-size:12px;margin-top:4px">口頭では「${lsEsc(m.call)}さん」で構いません　・　${lsEsc(m.tag)}</div>
      </div>
      <button onclick="trLesson('${lsEsc(m.code)}')" class="fo-btn" style="padding:11px 17px;min-height:44px;font-size:13px;flex:none">章をひらく</button>
    </div>`;
}

/* 言ってよいこと／気をつけること。緑と赤で分ける（図の配色と揃える）。 */
function mkLists(m) {
  const ul = (rows, color, label, lead) => `<section style="margin-top:14px">
    <div style="font-size:13px;font-weight:700;color:${color}">${label}</div>
    <div class="muted" style="font-size:11.5px;margin-top:2px;line-height:1.6">${lead}</div>
    <div style="margin-top:8px">${(rows || []).map(t => `<div style="display:flex;gap:9px;margin-top:7px">
      <span style="flex:none;width:3px;border-radius:2px;background:${color};opacity:.85"></span>
      <span style="font-size:13px;line-height:1.95;color:var(--text)">${lsEm(t)}</span>
    </div>`).join('')}</div>
  </section>`;
  return ul(m.says, '#0f7a45', '言ってよいこと', '公式の記載があるもの。そのまま言えます。') +
    ul(m.care, '#e11d48', '気をつけること', '断定すると事実と違うもの。聞かれたら「確認します」で持ち帰ります。');
}

async function makerOpen(key) {
  const rows = await mkRows(); if (!rows) return;
  const m = rows.find(x => x.key === key); if (!m || !m.open) return;
  if (typeof nav === 'function') await nav('training');
  await new Promise(r => setTimeout(r, 60));
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  trClaim();   // nav() が始めた読み込みに上書きされないよう、ここで券を取る
  trHero(false);
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <button onclick="nav('training')" aria-label="研修の画面に戻る"
      style="padding:11px 15px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);cursor:pointer">← 研修へ</button>
    <h2 style="font-size:20px;font-weight:700;color:var(--text);margin:12px 0 0;line-height:1.45">${lsEsc(m.call)}</h2>
    <div style="font-size:13.5px;margin-top:5px;line-height:1.85;color:var(--text)">${lsEm(m.gist)}</div>
    <div style="margin-top:14px;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)">${mkHead(m)}</div>
    ${mkLists(m)}
    <div class="muted" style="font-size:11.5px;margin-top:16px;line-height:1.8">ここに書いてあることは、すべて「${lsEsc(m.title)}」（${lsEsc(m.code)}）から取っています。数字の出どころは章の出典をご覧ください。</div>
  </div>`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* 横に並べて見る。どのメーカーを出すか迷ったときの入口。
   読めない段のメーカーは、ひとことまでで止める。 */
async function makerAll() {
  const rows = await mkRows(); if (!rows) return;
  if (typeof nav === 'function') await nav('training');
  await new Promise(r => setTimeout(r, 60));
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  trClaim();   // nav() が始めた読み込みに上書きされないよう、ここで券を取る
  trHero(false);
  const card = m => `<div style="margin-top:9px;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface)">
    <div style="display:flex;gap:9px;align-items:baseline;flex-wrap:wrap">
      <span style="font-size:14.5px;font-weight:700;color:var(--text)">${lsEsc(m.call)}</span>
      <span class="muted" style="font-size:11px">${lsEsc(m.tag)}</span>
      ${m.read ? `<span style="font-size:10.5px;font-weight:700;color:var(--primary)">読了</span>` : ''}
    </div>
    <div style="font-size:13px;margin-top:5px;line-height:1.85;color:var(--text)">${lsEm(m.gist)}</div>
    <div class="muted" style="font-size:11.5px;margin-top:5px">${lsEsc(m.name)}</div>
    ${m.open ? `<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <button onclick="makerOpen('${m.key}')" style="padding:10px 15px;min-height:42px;font-size:12.5px;border:1px solid var(--border);border-radius:9px;background:var(--surface-2);color:var(--text);font-weight:600;cursor:pointer">言ってよいこと／気をつけること（${(m.says || []).length}／${(m.care || []).length}）</button>
      <button onclick="trLesson('${lsEsc(m.code)}')" style="padding:10px 15px;min-height:42px;font-size:12.5px;border:1px solid var(--border);border-radius:9px;background:var(--surface-2);color:var(--text);cursor:pointer">章をひらく</button>
    </div>` : `<div class="muted" style="font-size:11.5px;margin-top:8px">STEP${m.step}を通すと開きます。</div>`}
  </div>`;
  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <button onclick="nav('training')" aria-label="研修の画面に戻る"
      style="padding:11px 15px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);cursor:pointer">← 研修へ</button>
    <h2 style="font-size:20px;font-weight:700;color:var(--text);margin:12px 0 0;line-height:1.45">メーカーごとの特徴</h2>
    <div class="muted" style="font-size:13px;margin-top:4px;line-height:1.7">扱うメーカーを横に並べたものです。1社の型に合わせなくてよいこと自体が、お客様にとっての価値です。どれが向くかは屋根と使い方で変わります。</div>
    <div style="margin-top:14px;padding:12px 14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)">
      <div style="font-size:12.5px;font-weight:700;color:#e11d48">このページの使い方</div>
      <div class="muted" style="font-size:12px;margin-top:4px;line-height:1.85">比べるときは 容量（kWh）・出力（kW／kVA）・全負荷か特定負荷か・200V対応の有無・保証の年数と条件 の5つを揃えます。揃えずに並べても比較になりません。価格の資料の数字は、ここにもお客様の前にも出しません。</div>
    </div>
    <div class="fo-stagger" style="margin-top:12px">${rows.map(card).join('')}</div>
  </div>`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.makerOpen = makerOpen; window.makerAll = makerAll; window.loadMakers = loadMakers;

/* ============================================================
   勉強コーナー

   章を順に読む以外の入口を足す。
     ・探す … 読める章を横断して探す。どの章か分からないときに使う
     ・用語集 … 玄関先で説明が要る言葉を、教材の説明つきで並べる
   どちらも決定論で、AIが止まっていても使える。
   ============================================================ */
function studyTools() {
  return `<section aria-labelledby="stHead" style="margin-top:16px;padding:16px;border:1px solid var(--border);border-radius:14px;background:var(--surface-2)">
    <h3 id="stHead" style="font-size:14.5px;font-weight:700;color:var(--text);margin:0">勉強コーナー</h3>
    <div class="muted" style="font-size:12px;margin-top:3px;line-height:1.7">章をまたいで探せます。どの章に書いてあるか分からないときに使ってください。</div>
    <div style="display:flex;gap:8px;margin-top:11px;flex-wrap:wrap">
      <input id="stQ" placeholder="例：クーリングオフ 起算日" onkeydown="if(event.key==='Enter')stSearch()"
        style="flex:1;min-width:180px;padding:11px 13px;min-height:46px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-size:14px">
      <button class="fo-btn" onclick="stSearch()" style="padding:11px 20px;min-height:46px;font-size:14px">探す</button>
    </div>
    <div style="display:flex;gap:8px;margin-top:9px;flex-wrap:wrap">
      <button onclick="stGlossary()" style="padding:11px 16px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">用語集をひらく</button>
      ${['全負荷と特定負荷', '燃料費調整額', '卒FIT', '重塩害'].map(w =>
        `<button onclick="stSearch('${w}')" style="padding:11px 15px;min-height:44px;font-size:12.5px;border:1px solid var(--border);border-radius:999px;background:var(--surface);color:var(--muted);cursor:pointer">${w}</button>`).join('')}
    </div>
    <div id="stOut" aria-live="polite"></div>
  </section>`;
}

async function stSearch(preset) {
  const out = document.getElementById('stOut'); if (!out) return;
  const el = document.getElementById('stQ');
  if (preset && el) el.value = preset;
  const q = (el || {}).value || '';
  if (!String(q).trim()) { out.innerHTML = `<div class="muted" style="margin-top:11px;font-size:12.5px">探したい言葉を入れてください。</div>`; if (el) el.focus(); return; }
  out.innerHTML = `<div class="muted" role="status" style="margin-top:11px;font-size:12.5px">探しています…</div>`;
  let d; try { d = await API.studySearch(q); } catch (e) { out.innerHTML = `<div style="margin-top:11px;font-size:12.5px;color:#e11d48">${lsEsc(e.message)}</div>`; return; }
  const rows = d.rows || [];
  if (!rows.length) {
    out.innerHTML = `<div style="margin-top:11px;padding:12px 13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:12.5px;line-height:1.8;color:var(--text)">
      「${lsEsc(q)}」は、いま読める章の中では見つかりませんでした。別の言い方で探すか、「人に質問する」から送ってください。</div>`;
    return;
  }
  out.innerHTML = `<div style="margin-top:11px">
    <div class="muted" style="font-size:12px">${rows.length}件</div>
    ${rows.map(r => `<button onclick="trLesson('${lsEsc(r.code)}')" style="display:block;width:100%;text-align:left;margin-top:8px;padding:12px 13px;border:1px solid var(--border);border-radius:11px;background:var(--surface);cursor:pointer">
      <div style="display:flex;gap:7px;align-items:baseline;flex-wrap:wrap">
        <span style="font-size:10.5px;font-weight:700;color:var(--on-primary,#fff);background:var(--primary);border-radius:999px;padding:2px 8px">${lsEsc(r.kind)}</span>
        <span class="muted" style="font-size:11.5px">STEP${r.step}　${lsEsc(r.chapter)}</span>
      </div>
      <div style="font-size:13.5px;font-weight:700;color:var(--text);margin-top:5px;line-height:1.65">${lsEsc(r.title)}</div>
      <div class="muted" style="font-size:12.5px;margin-top:4px;line-height:1.8">${lsEsc(r.text)}</div>
      ${r.talk ? `<div style="font-size:12.5px;color:var(--text);margin-top:5px;padding:8px 10px;border-left:2px solid var(--primary);line-height:1.8">現場での言い方：${lsEsc(r.talk)}</div>` : ''}
    </button>`).join('')}
  </div>`;
}

async function stGlossary() {
  const out = document.getElementById('stOut'); if (!out) return;
  out.innerHTML = `<div class="muted" role="status" style="margin-top:11px;font-size:12.5px">用語集を開いています…</div>`;
  let d; try { d = await API.glossary(); } catch (e) { out.innerHTML = `<div style="margin-top:11px;font-size:12.5px;color:#e11d48">${lsEsc(e.message)}</div>`; return; }
  const rows = d.rows || [];
  if (!rows.length) { out.innerHTML = `<div class="muted" style="margin-top:11px;font-size:12.5px">まだ用語集を出せません。章を読み進めると増えます。</div>`; return; }
  out.innerHTML = `<div style="margin-top:11px">
    <div class="muted" style="font-size:12px">${rows.length}語　説明は教材から引いています。出どころの章も出します。</div>
    ${rows.map(r => `<details style="margin-top:8px;border:1px solid var(--border);border-radius:11px;background:var(--surface)">
      <summary style="padding:12px 13px;min-height:46px;display:flex;align-items:center;gap:8px;cursor:pointer;list-style:none">
        <span style="font-size:14px;font-weight:700;color:var(--text)">${lsEsc(r.term)}</span>
        <span class="muted" style="font-size:11px;margin-left:auto">${lsEsc(r.where.code)}</span>
      </summary>
      <div style="padding:0 13px 13px">
        <div style="font-size:13px;color:var(--text);line-height:1.9">${lsEsc(r.body)}</div>
        ${r.talk ? `<div style="font-size:12.5px;color:var(--text);margin-top:6px;padding:8px 10px;border-left:2px solid var(--primary);line-height:1.8">現場での言い方：${lsEsc(r.talk)}</div>` : ''}
        <button onclick="trLesson('${lsEsc(r.where.code)}')" style="margin-top:9px;padding:11px 15px;min-height:44px;font-size:12.5px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--primary);font-weight:600;cursor:pointer">${lsEsc(r.where.chapter)} を開く</button>
      </div>
    </details>`).join('')}
  </div>`;
}
window.stSearch = stSearch; window.stGlossary = stGlossary;

/* 教材の目次（読み物）→ 1章を開く。一問一答はその後ろに置く。 */
function lessonList(d) {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const ls = d.lessons || [];
  if (!ls.length) return '';
  const mins = ls.reduce((n, l) => n + (l.minutes || 0), 0);
  return `<div class="fo-stagger" style="margin-top:16px">
    <div style="font-size:14px;font-weight:700;color:var(--text)">読むもの（${ls.length}章・合計 約${mins}分）</div>
    <div class="muted" style="font-size:12px;margin-top:2px">なぜそうなのか、現場で何と言うのか。ここを読んでから一問一答で確かめてください。</div>
    ${ls.map((l, i) => `<button onclick="trLesson('${esc(l.code)}')" style="display:block;width:100%;text-align:left;margin-top:8px;padding:13px 15px;border:1px solid var(--border);border-radius:12px;background:var(--surface);cursor:pointer">
      <div style="display:flex;gap:10px;align-items:baseline">
        <span class="muted" style="font-size:11.5px;font-weight:700;flex:none">${i + 1}</span>
        <span style="font-size:14px;font-weight:700;color:var(--text)">${esc(l.title)}</span>
      </div>
      <div class="muted" style="font-size:12px;margin-top:3px;padding-left:22px;line-height:1.6">${esc(l.aim)}</div>
      <div class="muted" style="font-size:11px;margin-top:3px;padding-left:22px">約${l.minutes}分 ・ ${l.sections}項目${l.quiz ? ` ・ 関連する問題 ${l.quiz}問` : ''}${l.videos ? ` ・ <span style="color:var(--primary);font-weight:700">動画${l.videos}本</span>` : ''}</div>
    </button>`).join('')}
  </div>`;
}

/* 1章を読む */
/* ============================================================
   教材の1章

   並び：学習目標 → 動画 → 本文（短い説明＋図。長い所は開いて読む）
         → 具体例（言い方） → AI先生 → 確認問題 → 結果

   新人が「次に何をするか」を考えなくて済むよう、最後まで一本道にする。
   確認問題は**練習**で、本試験の合否にも営業解禁にも効かない。
   ============================================================ */
const LS = { code: null, data: null, quiz: null, idx: 0, answers: [], sensei: null, busy: false };

function lsEsc(t) { return String(t == null ? '' : t).replace(/</g, '&lt;'); }

/* 図が列幅に収まっているかを見て、はみ出しているものにだけ案内を出す。
   収まっている図に「横に送れます」と出すと、嘘の案内になる。 */
/* 列の幅に収まるように作った図（幅380以下）は引き伸ばさない。
   最低幅520pxは、560で作った古い図の文字を読める大きさに保つためのもの。
   新しく作る図は列の幅で作るので、この縛りは要らない。 */
function figIsNarrow(svg) {
  const m = String(svg).match(/viewBox="0 0 (\d+)/);
  return !!m && +m[1] <= 380;
}

function figMarkOverflow(root) {
  (root || document).querySelectorAll('.fig-wrap').forEach(w => {
    const box = w.querySelector('.ls-fig'); if (!box) return;
    const over = box.scrollWidth > box.clientWidth + 2;
    w.classList.toggle('fig-over', over);
    if (!over) return;
    const upd = () => w.classList.toggle('fig-end', box.scrollLeft + box.clientWidth >= box.scrollWidth - 4);
    if (!box.__figBound) { box.__figBound = true; box.addEventListener('scroll', upd, { passive: true }); }
    upd();
  });
}
window.addEventListener('resize', () => figMarkOverflow());
function lsEm(t) { return lsEsc(t).replace(/\*\*([^*]+)\*\*/g, '<b style="color:var(--text)">$1</b>'); }

async function trLesson(code) {
  trHero(false);
  const wrap = document.getElementById('trWrap'); if (!wrap) return;
  trClaim();   // 研修トップの読み込みが戻ってきても、章を上書きさせない
  wrap.innerHTML = `<div class="fo-card muted" style="padding:20px" role="status">開いています…</div>`;
  let d; try { d = await API.trainingLesson(code); }
  catch (e) { wrap.innerHTML = `<div class="fo-card" style="padding:20px;color:#e11d48" role="alert">${lsEsc(e.message)}</div>`; return; }
  LS.code = code; LS.data = d; LS.quiz = null; LS.idx = 0; LS.answers = []; LS.sensei = null;
  lsRender();
  window.scrollTo(0, 0);
}

/* 長い本文は畳む。全部出すと、読む前に諦める。 */
function lsBody(text) {
  const t = String(text || '');
  const LIMIT = 110;

  /* やってはいけないこと・言ってはいけないことが書いてある節は、たたまない。

     110字で切って残りを「くわしく読む」に入れる作りにしたところ、
     「第2項は再勧誘の禁止で、守らなければ違反になります」のような、
     いちばん読ませたい一文が開かないと見えない状態になっていた。
     全37章で28箇所あった。短くして情報を削るより、この種の節だけ
     全文を出すほうがいい。読む負担が増えるのは、増やすべきところだけ。 */
  /* 語を足した。前は「言わないこと」「出さないこと」のように、禁止の言い回しを
     1つずつ並べていたので、「話さないこと」「広げない」「決めつけない」のような
     同じ意味の書き方がすり抜けて、注意書きが「くわしく読む」の中に残っていた。
     この教材の文体では禁止は「〜ないこと。」で閉じるので、その形ごと拾う。
     110字超の節146のうち、折りたたまれるのは106→89に減るだけで、
     注意書きが隠れる節は13→0になる。 */
  const MUST_READ = /禁止|違反|してはならない|言ってはいけない|行政処分|無効|根拠が|確認してから|ないこと。|ないこと\*|言わない|断定|広げない|決めつけ|事実と違う|取り違え|とは言えません|しか行えません|触らない|安請け合い|恐れがあ/;
  if (t.length <= LIMIT || MUST_READ.test(t)) return `<div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:7px">${lsEm(t)}</div>`;
  /* ** の対の途中で切らない。cut / mid / tailLine は別々に lsEm に渡すので、
     「**…です。**同じ…」のような対をまたいで切ると、閉じ側の ** が本文に残り、
     「**同じ「国内シェア」でも…」と記号がそのまま画面に出る。
     境目までに出てきた ** の数が偶数なら、その境目は対の外にある。 */
  const even = (s) => ((s.match(/\*\*/g) || []).length % 2 === 0);
  /* from から後ろ向きに句点を探し、対の外に落ちる最初の位置を返す。無ければ -1。 */
  const cutAt = (s, from, min) => {
    for (let i = s.lastIndexOf('。', from); i > min; i = s.lastIndexOf('。', i - 1))
      if (even(s.slice(0, i + 1))) return i;
    return -1;
  };

  // 句点で切って、最初のひとまとまりだけ先に見せる
  const p = cutAt(t, LIMIT - 1, 40);
  /* 切れる句点が無い節は畳まない。文の途中で切ると、
     「大きいほど良い、という売り方はしません。」が
     「という売り方は」で切れて、意味が反対に読めてしまう。 */
  if (p < 0) return `<div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:7px">${lsEm(t)}</div>`;
  const cut = t.slice(0, p + 1);

  /* 最後の一文は畳まない。
     この教材の節は、事実を並べたあと最後の一文で「だからこうする」を言う形で
     書いてある。頭だけ見せて残りを畳む作りだと、そのいちばん読ませたい一文が
     いつも「くわしく読む」の中に入る。禁止の語を並べて拾う方法だと、
     「現地を見る前に確定しません。」「数字を出すなら基準日とセットで、
     分からなければ出しません。」のような書き方がすり抜け続けた。
     語を増やして追いかけるのをやめて、置き場所で決める。 */
  const body = t.slice(cut.length);
  /* 末尾の ** を外してから最後の句点を探す。つけたままだと
     「**…売り方はしません。**」の句点が末尾と見なされず、
     その一文ごと畳まれる側に入ってしまう。 */
  const endLen = body.replace(/[*\s]+$/, '').length;
  // cut が対の外で終わっているので、残りは body だけ見れば偶奇が分かる
  const q = cutAt(body, endLen - 2, 0);
  const mid = q > 0 ? body.slice(0, q + 1) : '';
  const tailLine = q > 0 ? body.slice(q + 1) : body;
  if (!mid) return `<div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:7px">${lsEm(t)}</div>`;

  return `<div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:7px">${lsEm(cut)}</div>
    <details style="margin-top:4px">
      <summary style="font-size:13px;color:var(--primary);font-weight:600;cursor:pointer;padding:12px 0;min-height:44px;display:flex;align-items:center;list-style:none">くわしく読む</summary>
      <div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:4px">${lsEm(mid)}</div>
    </details>
    <div style="font-size:13.5px;line-height:2;color:var(--text);margin-top:4px">${lsEm(tailLine)}</div>`;
}

function lsRender() {
  const wrap = document.getElementById('trWrap'); if (!wrap || !LS.data) return;
  const d = LS.data;

  const videos = (d.videos || []).length ? `<section aria-label="動画で見る" style="margin-top:20px">
      <h3 style="font-size:14.5px;font-weight:700;color:var(--text);margin:0">動画で見る（任意）</h3>
      <div class="muted" style="font-size:12px;margin-top:3px;line-height:1.7">動画は参考です。上の「読む目安」の時間には含んでいません。見なくても確認問題は解けます。</div>
      ${(d.videos || []).map(v => `<div style="margin-top:10px">
        ${v.title ? `<div style="font-size:12.5px;font-weight:600;color:var(--text);margin-bottom:5px">${lsEsc(v.title)}</div>` : ''}
        ${v.noEmbed
          /* 発信元が埋め込みを許可していない動画。iframeに入れると黒画面になるので、開くリンクにする。 */
          ? `<a href="https://www.youtube.com/watch?v=${lsEsc(v.yt)}" target="_blank" rel="noopener noreferrer"
               style="display:flex;align-items:center;gap:10px;padding:13px 14px;min-height:60px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2);text-decoration:none">
               <span aria-hidden="true" style="flex:0 0 34px;height:34px;border-radius:8px;background:#FF0000;display:flex;align-items:center;justify-content:center">
                 <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>
               <span style="flex:1;min-width:0">
                 <span style="display:block;font-size:12.5px;font-weight:700;color:var(--text)">YouTubeで見る（別のタブが開きます）</span>
                 <span style="display:block;font-size:11px;color:var(--muted);margin-top:1px">この動画は発信元の設定で、アプリの中では再生できません</span>
               </span></a>`
          : `<div style="position:relative;padding-top:56.25%;border-radius:12px;overflow:hidden;background:#000">
               <iframe src="https://www.youtube-nocookie.com/embed/${lsEsc(v.yt)}?rel=0" title="${lsEsc(v.title || '解説動画')}"
                 style="position:absolute;inset:0;width:100%;height:100%;border:0" allowfullscreen loading="lazy"
                 allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture"></iframe>
             </div>`}</div>`).join('')}
    </section>` : '';

  // 本文。短い説明＋図を先に、長い所は「くわしく読む」で開く。
  const secs = (d.sections || []).map((s, i) => `
    <section style="margin-top:22px">
      <h3 style="font-size:15px;font-weight:700;color:var(--text);line-height:1.5;margin:0">${i + 1}　${lsEsc(s.h)}</h3>
      ${s.figure && FIGURES[s.figure] ? (() => { const svg = FIGURES[s.figure](); return `<div class="fig-wrap">
        <div role="img" aria-label="${lsEsc(s.h)}の図" class="ls-fig${/^koma/.test(s.figure) ? ' koma' : ''}${figIsNarrow(svg) ? ' narrow' : ''}" style="margin-top:12px;padding:14px;border:1px solid var(--border);border-radius:12px;color:var(--text)">${svg}</div>
        <div class="fig-hint"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>横に送ると続きがあります</div>
      </div>`; })() : ''}
      ${lsBody(s.body)}
      ${s.talk ? `<div style="margin-top:12px;padding:12px 14px;border-left:3px solid var(--primary);background:var(--primary-soft);border-radius:0 10px 10px 0">
        <div style="font-size:11px;font-weight:700;color:var(--primary)">具体例　現場での言い方</div>
        <div style="font-size:13.5px;line-height:1.85;color:var(--text);margin-top:3px">${lsEsc(s.talk)}</div></div>` : ''}
    </section>`).join('');

  wrap.innerHTML = `<div class="fo-card" style="padding:20px">
    <button onclick="trStudy(${d.step})" aria-label="教材の目次に戻る"
      style="padding:11px 15px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--text);cursor:pointer">← 教材の目次へ</button>

    <h2 style="font-size:20px;font-weight:700;color:var(--text);margin:12px 0 0;line-height:1.45">${lsEsc(d.title)}</h2>
    <div class="muted" style="font-size:11.5px;margin-top:4px">読む目安 約${d.minutes || 3}分　・　確認問題 ${(d.quiz || []).length}問</div>

    <section aria-label="学習目標" style="margin-top:10px;padding:12px 14px;border-radius:10px;background:var(--surface-2);border-left:3px solid var(--primary)">
      <div style="font-size:11px;font-weight:700;color:var(--primary)">学習目標</div>
      <div style="font-size:13.5px;color:var(--text);margin-top:3px;line-height:1.7">${lsEsc(d.aim)}</div>
    </section>

    ${videos}
    ${secs}

    <div id="lsSensei" style="margin-top:26px"></div>

    <section aria-label="参照した資料" style="margin-top:22px;padding-top:12px;border-top:1px solid var(--border)">
      <div class="muted" style="font-size:11px;font-weight:700">この章が根拠にしている資料</div>
      ${(d.sources || []).length
        ? (d.sources || []).map(x => `<div class="muted" style="font-size:11px;margin-top:3px">・${lsEsc(x.name)}（${lsEsc(x.kind)}　更新日：${x.updated ? lsEsc(x.updated) : '記載なし'}）</div>`).join('')
        : `<div class="muted" style="font-size:11px;margin-top:3px">${lsEsc(d.source || '')}</div>`}
    </section>

    <div id="lsQuiz" style="margin-top:22px"></div>

    <div id="lsFoot" style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="fo-btn" style="padding:11px 20px;min-height:46px;font-size:14px" onclick="lsStartQuiz()">確認問題にすすむ・${(d.quiz || []).length}問</button>
      <button onclick="trAsk('教材が分からない')" style="padding:11px 18px;min-height:46px;font-size:13.5px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer">人に質問する</button>
    </div>
  </div>`;
  lsSenseiBox();
  figMarkOverflow(wrap);     // はみ出している図にだけ、横に送れることを出す
}


/* ---- AI先生 ----
   4つの入口。押すだけで進めるよう、何を聞けばいいかは考えさせない。
   ・つながらないときは、つながらないと書く。それらしい答えを作らない。
   ・出典は資料名と更新日まで出す。
   ・ここでの評価は本試験の合否にも営業解禁にも効かない（毎回そう書く）。 */
const SENSEI_MODES = [
  { key: 'explain', label: 'やさしく説明', icon: '解', hint: 'いまの章をかみくだいて言い直します' },
  { key: 'talk',    label: 'お客様への伝え方', icon: '話', hint: '玄関先で実際に言う言葉に直します' },
  { key: 'check',   label: '理解をチェック', icon: '問', hint: '2〜3問出します（練習・成績に残りません）' },
  { key: 'ask',     label: '自由に質問', icon: '聞', hint: '分からないところをそのまま聞けます' },
];
/* AIが止まっているときの入口。できることが変わるので、名前も変える。
   「やさしく説明」と出しておいて本文をそのまま返すと、約束と中身が食い違う。 */
const SENSEI_MODES_OFF = [
  { key: 'explain', label: '章の中身を出す', icon: '章', hint: 'この章に書いてあることを順に出します' },
  { key: 'talk',    label: '現場での言い方', icon: '話', hint: '教材に載っている、そのまま言える例を並べます' },
  { key: 'check',   label: '理解をチェック', icon: '問', hint: '同じ分野から5問出します（練習・成績に残りません）' },
  { key: 'ask',     label: '教材から探す', icon: '探', hint: '書いた言葉を、章と確認問題の中から探します' },
];

function lsSenseiBox() {
  const box = document.getElementById('lsSensei'); if (!box) return;
  const off = window.__senseiReady === false;
  const MODES = off ? SENSEI_MODES_OFF : SENSEI_MODES;
  box.innerHTML = `<section aria-labelledby="senseiHead" style="border:1px solid var(--border);border-radius:14px;padding:16px;background:var(--surface-2)">
    <h3 id="senseiHead" style="font-size:14.5px;font-weight:700;color:var(--text);margin:0">${off ? '教材から調べる' : 'AI先生に聞く'}</h3>
    <div class="muted" style="font-size:11.5px;margin-top:3px;line-height:1.7">${off
      ? 'この章と、根拠になっている資料の中から探して出します。ここでのやり取りは練習です。試験の合否や営業解禁には影響しません。'
      : 'この章と、根拠になっている資料の範囲で答えます。ここでのやり取りは練習です。試験の合否や営業解禁には影響しません。'}</div>
    ${off ? `<div role="status" style="margin-top:12px;padding:11px 13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:12px;line-height:1.8;color:var(--muted)">
        いまAIが止まっているため、教材の中から探して出しています。言い換えや、教材に書いていないことへの答えはできません。そのときは「人に質問する」から送ってください。
      </div>` : ''}
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-top:12px">
        ${MODES.map(m => `<button onclick="lsSensei('${m.key}')" aria-label="${lsEsc(m.label)}。${lsEsc(m.hint)}"
          style="text-align:left;padding:11px 12px;min-height:62px;border:1px solid var(--border);border-radius:11px;background:var(--surface);color:var(--text);cursor:pointer">
          <span style="display:flex;align-items:center;gap:6px">
            <span aria-hidden="true" style="flex:none;width:19px;height:19px;border-radius:5px;background:var(--primary);color:var(--on-primary,#fff);font-size:10.5px;font-weight:700;display:flex;align-items:center;justify-content:center">${m.icon}</span>
            <span style="font-size:12.5px;font-weight:700">${lsEsc(m.label)}</span></span>
          <span style="display:block;font-size:10.5px;color:var(--muted);margin-top:4px;line-height:1.5">${lsEsc(m.hint)}</span>
        </button>`).join('')}
      </div>
      <div style="margin-top:10px">
        <label for="lsAsk" style="font-size:11.5px;color:var(--muted);font-weight:700">${off ? '探したい言葉を書いてから「教材から探す」を押します' : '自由に質問するときは、ここに書いてから「自由に質問」を押します'}</label>
        <textarea id="lsAsk" rows="2" placeholder="${off ? '例：クーリングオフ　起算日' : '例：全負荷と特定負荷の違いが分かりません'}"
          style="width:100%;margin-top:4px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-size:13px;line-height:1.7;font-family:inherit;resize:vertical"></textarea>
      </div>
    <div id="lsSenseiOut" aria-live="polite"></div>
  </section>`;
  if (LS.sensei) lsSenseiShow(LS.sensei);
}

async function lsSensei(mode) {
  const out = document.getElementById('lsSenseiOut'); if (!out || LS.busy) return;
  const q = (document.getElementById('lsAsk') || {}).value || '';
  if (mode === 'ask' && !String(q).trim()) {
    out.innerHTML = `<div role="status" style="margin-top:12px;padding:11px 13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:12.5px;color:var(--text)">聞きたいことを上の欄に書いてから、もう一度押してください。</div>`;
    const el = document.getElementById('lsAsk'); if (el) el.focus();
    return;
  }
  LS.busy = true;
  out.innerHTML = `<div role="status" style="margin-top:12px;padding:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:12.5px;color:var(--muted)">考えています…</div>`;
  let r; try { r = await API.sensei(LS.code, mode, q); }
  catch (e) { r = { ok: false, why: 'AIにつながりませんでした。教材と確認問題はそのまま使えます。' }; }
  LS.busy = false;
  LS.sensei = r;
  CK.picked = {};          // 前の回の選択を持ち越さない
  lsSenseiShow(r);
}

function lsSenseiShow(r) {
  const out = document.getElementById('lsSenseiOut'); if (!out) return;
  if (!r.ok) {
    out.innerHTML = `<div role="alert" style="margin-top:12px;padding:12px 13px;border:1px solid var(--notice-border,#fcd34d);border-radius:10px;background:var(--notice-bg,#fffbeb);font-size:12.5px;line-height:1.8;color:var(--notice-text,#92400e)">
      <b>${lsEsc(r.why || 'AIにつながりませんでした')}</b><br>
      教材と確認問題はそのまま使えます。急ぐときは「人に質問する」から送ってください。</div>`;
    return;
  }
  const src = (r.sources || []).map(x =>
    `<div class="muted" style="font-size:11px;margin-top:2px">・${lsEsc(x.name)}（更新日：${x.updated ? lsEsc(x.updated) : '記載なし'}${x.updated ? '' : '　' + lsEsc(x.updatedNote || '')}）</div>`).join('');
  // 理解チェックは解いて採点する（100点満点）。正解は画面に来ていない。
  const qs = (r.questions || []).length ? `
    <div id="ckBox" style="margin-top:12px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:12px;font-weight:700;color:var(--text)">理解チェック　${r.questions.length}問</span>
        <span class="muted" style="font-size:10.5px;border:1px solid var(--border);border-radius:999px;padding:2px 8px">100点満点・練習</span>
      </div>
      ${r.questions.map((q, i) => `
        <div class="ck-q" data-n="${i}" style="margin-top:11px;padding:12px 13px;border-radius:11px;background:var(--surface-2)">
          <div style="display:flex;gap:7px;align-items:baseline">
            <span style="flex:none;font-size:12px;font-weight:700;color:var(--primary)">${i + 1}</span>
            <span style="flex:1;font-size:13.5px;font-weight:600;color:var(--text);line-height:1.75">${lsEsc(q.q)}</span>
            <span class="muted" style="flex:none;font-size:10.5px">${q.point}点</span>
          </div>
          <div role="radiogroup" aria-label="選択肢" style="display:flex;flex-direction:column;gap:6px;margin-top:9px">
            ${q.choices.map((c, j) => `<button type="button" class="ck-c" data-n="${i}" data-j="${j}" onclick="ckPick(${i},${j})"
              style="text-align:left;padding:10px 12px;min-height:44px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-size:13px;line-height:1.6;cursor:pointer">${lsEsc(c)}</button>`).join('')}
          </div>
          <div class="ck-fb"></div>
        </div>`).join('')}
      <button class="fo-btn" id="ckGo" onclick="ckGrade('${lsEsc(r.checkId || '')}')"
        style="margin-top:13px;width:100%;min-height:48px;font-size:14.5px;font-weight:700">採点する</button>
      <div class="muted" style="font-size:11px;margin-top:7px;text-align:center">ここでの点は練習です。試験の合否には使われません。</div>
    </div>` : '';

  out.innerHTML = `<div style="margin-top:12px;padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:7px">
      <span aria-hidden="true" style="flex:none;width:20px;height:20px;border-radius:6px;background:var(--primary);color:var(--on-primary,#fff);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center">先</span>
      <span style="font-size:12px;font-weight:700;color:var(--text)">${lsEsc(r.modeLabel || '')}</span>
      <span style="font-size:10.5px;color:var(--muted);border:1px solid var(--border);border-radius:999px;padding:2px 8px">練習</span>
    </div>
    ${r.grounded === false ? `<div style="margin-top:10px;padding:10px 12px;border:1px solid var(--notice-border,#fcd34d);border-radius:9px;background:var(--notice-bg,#fffbeb);font-size:12px;line-height:1.8;color:var(--notice-text,#92400e)">
      <b>この教材と資料には、答えの根拠が見つかりませんでした。</b>${r.confirmWith ? `<br>確認先：${lsEsc(r.confirmWith)}` : ''}</div>` : ''}
    <div style="font-size:13.5px;line-height:1.95;color:var(--text);margin-top:10px">${lsEsc(r.answer).replace(/\n/g, '<br>')}</div>
    ${(r.passages || []).length ? `<div style="margin-top:11px">
      ${r.passages.map(p => `<div style="margin-top:9px;padding:11px 13px;border-left:3px solid var(--primary);background:var(--surface-2);border-radius:0 10px 10px 0">
        <div class="muted" style="font-size:10.5px;font-weight:700">${lsEsc(p.kind)}</div>
        ${p.title ? `<div style="font-size:13px;font-weight:700;color:var(--text);margin-top:2px;line-height:1.7">${lsEsc(p.title)}</div>` : ''}
        ${p.text ? `<div style="font-size:13px;color:var(--text);margin-top:4px;line-height:1.9">${lsEsc(p.text)}</div>` : ''}
        ${p.talk ? `<div style="font-size:12.5px;color:var(--text);margin-top:5px;padding:8px 10px;border-left:2px solid var(--border);line-height:1.8">現場での言い方：${lsEsc(p.talk)}</div>` : ''}
      </div>`).join('')}
      ${r.fallback ? `<div style="margin-top:10px;text-align:center"><button onclick="trAsk('教材に書いていないことを聞きたい')" style="padding:11px 18px;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">人に質問する</button></div>` : ''}
    </div>` : ''}
    ${qs}
    ${r.detail ? `<details style="margin-top:9px">
      <summary style="font-size:12.5px;color:var(--primary);font-weight:600;cursor:pointer;padding:6px 0;min-height:32px">くわしい説明を読む</summary>
      <div style="font-size:13px;line-height:1.95;color:var(--text);margin-top:4px">${lsEsc(r.detail).replace(/\n/g, '<br>')}</div>
    </details>` : ''}
    ${(r.sources || []).length ? `<div style="margin-top:11px;padding-top:9px;border-top:1px solid var(--border)">
      <div class="muted" style="font-size:10.5px;font-weight:700">根拠にした資料</div>${src}</div>` : ''}
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button onclick="lsReport('${lsEsc(r.id || '')}')" aria-label="この回答に誤りがあることを報告する"
        style="padding:7px 12px;min-height:36px;font-size:11.5px;border:1px solid var(--border);border-radius:9px;background:var(--surface);color:var(--muted);cursor:pointer">内容が違うと思う</button>
      <span class="muted" style="font-size:10.5px">この回答は練習用です。試験の合否には使われません。</span>
    </div>
  </div>`;
}

/* ---- 理解チェック（100点満点）----
   選ぶのは画面、採点はサーバ。正解は画面に来ていないので、見ても分からない。 */
const CK = { picked: {} };

function ckPick(n, j) {
  CK.picked[n] = j;
  document.querySelectorAll(`.ck-c[data-n="${n}"]`).forEach(b => {
    const on = Number(b.dataset.j) === j;
    b.style.borderColor = on ? 'var(--primary)' : 'var(--border)';
    b.style.borderWidth = on ? '2px' : '1px';
    b.style.background = on ? 'var(--primary-soft)' : 'var(--surface)';
    b.style.fontWeight = on ? '700' : '400';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const go = document.getElementById('ckGo');
  const total = document.querySelectorAll('.ck-q').length;
  const done = Object.keys(CK.picked).length;
  if (go) go.textContent = done >= total ? '採点する' : `採点する（あと${total - done}問）`;
}

async function ckGrade(checkId) {
  const box = document.getElementById('ckBox'); if (!box || !checkId) return;
  const total = box.querySelectorAll('.ck-q').length;
  const answers = Array.from({ length: total }, (_, i) => (i in CK.picked ? CK.picked[i] : -1));
  const go = document.getElementById('ckGo');
  if (go) { go.disabled = true; go.textContent = '採点しています…'; }

  let r; try { r = await API.senseiCheckGrade(checkId, answers); }
  catch (e) { r = { ok: false, why: e.message }; }
  if (!r.ok) {
    if (go) { go.disabled = false; go.textContent = '採点する'; }
    box.insertAdjacentHTML('beforeend', `<div role="alert" style="margin-top:10px;font-size:12.5px;color:#e11d48">${lsEsc(r.why)}</div>`);
    return;
  }

  // 問題ごとに正誤と理由を出す
  r.items.forEach(it => {
    const q = box.querySelector(`.ck-q[data-n="${it.n}"]`); if (!q) return;
    q.querySelectorAll('.ck-c').forEach(b => {
      b.disabled = true;
      const isAns = b.textContent === it.answer;
      const isMine = b.textContent === it.chosen;
      if (isAns) { b.style.borderColor = 'var(--primary)'; b.style.borderWidth = '2px'; b.style.background = 'var(--primary-soft)'; b.style.fontWeight = '700'; }
      else if (isMine) { b.style.borderColor = '#e11d48'; b.style.borderWidth = '2px'; b.style.background = '#fff1f2'; }
      else { b.style.opacity = '.45'; }
    });
    const col = it.correct ? 'var(--primary)' : '#e11d48';
    q.querySelector('.ck-fb').innerHTML = `
      <div style="display:flex;align-items:center;gap:7px;margin-top:9px">
        <span aria-hidden="true" style="flex:none;width:19px;height:19px;border-radius:50%;background:${col};color:#fff;
          display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700">${it.correct ? '✓' : '✕'}</span>
        <span style="font-size:12px;font-weight:700;color:${col}">${it.correct ? `正解　+${it.point}点` : (it.chosen ? '不正解　0点' : '無回答　0点')}</span>
      </div>
      ${it.why ? `<div class="muted" style="font-size:12px;margin-top:5px;line-height:1.8">${lsEsc(it.why)}</div>` : ''}`;
  });

  const col = r.score >= 80 ? 'var(--primary)' : r.score >= 60 ? '#f59e0b' : '#e11d48';
  const say = r.score === 100 ? '満点。ここは分かっています。あとは玄関で言えるかどうかです。'
    : r.score >= 80 ? '通る水準です。落とした1つを潰してください。'
    : r.score >= 60 ? 'まだ穴があります。読み直してからもう一度。'
    : '覚え直しです。章を読んでから受け直してください。';

  box.insertAdjacentHTML('beforeend', `
    <div aria-live="polite" class="fo-result${r.score >= 60 ? '' : ' fail'}"
      style="margin-top:14px;padding:15px;border:1px solid ${col};border-radius:13px;background:var(--surface)">
      <div style="display:flex;align-items:baseline;gap:9px;flex-wrap:wrap">
        <span style="font-size:30px;font-weight:800;color:${col};line-height:1">${r.score}</span>
        <span style="font-size:14px;font-weight:700;color:var(--muted)">/ 100点</span>
        <span style="margin-left:auto;font-size:12px;font-weight:700;color:${col}">${lsEsc(r.band)}</span>
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:5px">${r.hit} / ${r.total}問 正解${r.best > r.score ? `　・　これまでの最高 ${r.best}点` : ''}</div>
      <div class="fo-bar" style="height:6px;border-radius:3px;background:var(--surface-2);margin-top:9px;overflow:hidden">
        <i style="background:${col};width:${r.score}%"></i></div>
      <div style="display:flex;gap:9px;align-items:flex-start;margin-top:12px;padding-top:11px;border-top:1px solid var(--border)">
        <img src="/assets/rumina.png" alt="" aria-hidden="true"
          style="flex:none;width:32px;height:32px;border-radius:50%;object-fit:cover;object-position:top;border:1px solid var(--border)">
        <div style="flex:1;min-width:0">
          <div class="muted" style="font-size:10.5px;font-weight:700">Rumina 鬼教官</div>
          <div style="font-size:12.5px;color:var(--text);margin-top:2px;line-height:1.75">${lsEsc(say)}</div>
        </div>
      </div>
      <button class="fo-btn ghost" onclick="lsSensei('check')" style="margin-top:12px;width:100%;min-height:44px;font-size:13px">別の問題でもう一度</button>
    </div>`);
  if (go) go.remove();
  CK.picked = {};
}

window.ckPick = ckPick; window.ckGrade = ckGrade;

async function lsReport(id) {
  if (!id) return;
  const why = prompt('どこが違うと思いましたか。分かる範囲で結構です。');
  if (why == null) return;
  try { await API.senseiReport(id, why); alert('報告しました。管理者が確認します。'); }
  catch (e) { alert('報告を送れませんでした：' + e.message); }
}

/* ---- 確認問題（練習）----
   本試験ではない。合否にも営業解禁にも効かない。

   **1問ごとにその場で答え合わせする**。
   まとめて採点すると、結果を見るころには何を考えて選んだか忘れている。
   選んだ直後に「合っていたか・なぜか・現場では何と言うか」を出すほうが残る。

   続けて正解すると数が伸びる。Ruminaが一言返す。
   甘やかさないが、できたところは認める。 */

const RUMINA_OK = [
  'いいです。それが言えれば玄関は通ります。',
  'そこ、現場で一番外す人が多いところです。',
  '正解。言葉で言えるまで繰り返してください。',
  '合っています。次も落ち着いて。',
  'そのとおり。覚えたではなく、言えるにしてください。',
];
const RUMINA_NG = [
  'ここは落とせません。もう一度読んでください。',
  '惜しくありません。玄関では一発で決まります。',
  '違います。理由のほうを覚えてください。',
  '覚え直し。言い回しごと持っていってください。',
];
const RUMINA_LAW_NG = 'ここは法令に関わります。1問も落とせないところです。';
const pick = (a, i) => a[i % a.length];

function lsQuizRender() {
  const box = document.getElementById('lsQuiz'); if (!box || !LS.quiz) return;
  const q = LS.quiz.questions[LS.idx];
  const total = LS.quiz.questions.length;
  const left = total - LS.idx;
  box.innerHTML = `<section aria-label="確認問題" style="border:1px solid var(--primary);border-radius:14px;padding:16px;background:var(--surface)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <h2 style="font-size:13px;font-weight:700;color:var(--text);margin:0">確認問題　${LS.idx + 1} / ${total}</h2>
      <div style="display:flex;gap:6px;align-items:center">
        ${LS.streak >= 2 ? `<span style="font-size:10.5px;font-weight:700;color:var(--on-primary,#fff);background:var(--primary);border-radius:999px;padding:3px 9px">${LS.streak}問 連続正解</span>` : ''}
        <span class="muted" style="font-size:10.5px;border:1px solid var(--border);border-radius:999px;padding:2px 8px">練習・成績に残りません</span>
      </div>
    </div>
    <div class="fo-bar" role="progressbar" aria-label="確認問題の進み" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${LS.idx}"
      style="height:5px;border-radius:3px;background:var(--surface-2);margin-top:8px;overflow:hidden">
      <i style="background:var(--primary);width:${Math.round(LS.idx / total * 100)}%"></i></div>
    <div id="lsQText" style="font-size:15.5px;font-weight:600;color:var(--text);margin-top:14px;line-height:1.75">${lsEsc(q.question)}</div>
    <div role="radiogroup" aria-labelledby="lsQText" style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
      ${q.choices.map((ch, i) => `<button class="q-choice" role="radio" aria-checked="false" onclick="lsAnswer(${i})"
        style="text-align:left;padding:13px 15px;min-height:50px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);font-size:14.5px;cursor:pointer;line-height:1.6">${lsEsc(ch)}</button>`).join('')}
    </div>
    <div class="muted" style="font-size:12px;margin-top:10px">残り ${left}問</div>
  </section>`;
}

/* 選んだ直後に答え合わせして、その場で見せる。 */
async function lsAnswer(i) {
  if (!LS.quiz || LS.checking) return;
  LS.checking = true;
  const q = LS.quiz.questions[LS.idx];
  const chosen = q.choices[i];
  // 押した選択肢に印をつける（正誤はまだ出さない。先に色を出すと答えが読めてしまう）
  const btns = document.querySelectorAll('#lsQuiz .q-choice');
  btns.forEach((b, n) => { b.disabled = true; if (n === i) b.classList.add('picked'); b.style.opacity = n === i ? '1' : '.5'; });

  let r; try { r = await API.lessonCheck(LS.code, q.code, chosen); }
  catch (e) { r = { ok: false, why: e.message }; }
  LS.checking = false;
  if (!r.ok) { lsQuizRender(); return; }

  LS.answers.push({ code: q.code, choiceText: chosen });
  LS.streak = r.correct ? (LS.streak || 0) + 1 : 0;
  if (r.correct) LS.hit = (LS.hit || 0) + 1;
  lsFeedback(q, chosen, r);
}

function lsFeedback(q, chosen, r) {
  const box = document.getElementById('lsQuiz'); if (!box) return;
  const total = LS.quiz.questions.length;
  const last = LS.idx + 1 >= total;
  const say = r.correct ? pick(RUMINA_OK, LS.idx) : (r.isLaw ? RUMINA_LAW_NG : pick(RUMINA_NG, LS.idx));
  const col = r.correct ? 'var(--primary)' : '#e11d48';

  box.innerHTML = `<section aria-label="答え合わせ" aria-live="polite" class="fo-result${r.correct ? '' : ' fail'}"
      style="border:1px solid ${col};border-radius:14px;padding:16px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:9px">
      <span aria-hidden="true" style="flex:none;width:28px;height:28px;border-radius:50%;background:${col};color:#fff;
        display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700">${r.correct ? '✓' : '✕'}</span>
      <div style="font-size:17px;font-weight:700;color:${col}">${r.correct ? '正解' : '不正解'}</div>
      ${LS.streak >= 2 ? `<span style="margin-left:auto;font-size:10.5px;font-weight:700;color:var(--on-primary,#fff);background:var(--primary);border-radius:999px;padding:3px 9px">${LS.streak}問 連続</span>` : ''}
    </div>

    <div style="margin-top:12px;padding:12px 13px;border-radius:10px;background:var(--surface-2)">
      <div class="muted" style="font-size:11px;font-weight:700">あなたの答え</div>
      <div style="font-size:13px;color:var(--text);margin-top:2px;line-height:1.7">${lsEsc(chosen)}</div>
      ${r.correct ? '' : `<div class="muted" style="font-size:11px;font-weight:700;margin-top:9px">正しくは</div>
        <div style="font-size:13.5px;color:var(--text);margin-top:2px;line-height:1.7;font-weight:700">${lsEsc(r.answer)}</div>`}
    </div>

    ${r.explanation ? `<div style="font-size:13px;line-height:1.95;color:var(--text);margin-top:11px">${lsEsc(r.explanation)}</div>` : ''}
    ${r.talkExample ? `<div style="margin-top:11px;padding:11px 13px;border-left:3px solid var(--primary);background:var(--primary-soft);border-radius:0 10px 10px 0">
      <div style="font-size:11px;font-weight:700;color:var(--primary)">現場ではこう言う</div>
      <div style="font-size:13px;line-height:1.85;color:var(--text);margin-top:3px">${lsEsc(r.talkExample)}</div></div>` : ''}

    <div style="display:flex;gap:9px;align-items:flex-start;margin-top:13px;padding-top:12px;border-top:1px solid var(--border)">
      <img src="/assets/rumina.png" alt="" aria-hidden="true"
        style="flex:none;width:34px;height:34px;border-radius:50%;object-fit:cover;object-position:top;border:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div class="muted" style="font-size:10.5px;font-weight:700">Rumina 鬼教官</div>
        <div style="font-size:12.5px;color:var(--text);margin-top:2px;line-height:1.75">${lsEsc(say)}</div>
      </div>
    </div>

    <button class="fo-btn" onclick="lsNext()" style="margin-top:14px;width:100%;min-height:48px;font-size:14.5px;font-weight:700">
      ${last ? '結果を見る' : `次の問題へ（残り ${total - LS.idx - 1}問）`}</button>
  </section>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function lsNext() {
  LS.idx++;
  if (LS.idx < LS.quiz.questions.length) lsQuizRender();
  else lsQuizFinish();
}

async function lsStartQuiz() {
  const box = document.getElementById('lsQuiz'); if (!box) return;
  box.innerHTML = `<div class="muted" style="padding:14px" role="status">用意しています…</div>`;
  let q; try { q = await API.lessonQuiz(LS.code); }
  catch (e) { box.innerHTML = `<div style="padding:14px;color:#e11d48" role="alert">${lsEsc(e.message)}</div>`; return; }
  if (!q.ok) { box.innerHTML = `<div class="muted" style="padding:14px">${lsEsc(q.why)}</div>`; return; }
  LS.quiz = q; LS.idx = 0; LS.answers = []; LS.streak = 0; LS.hit = 0; LS.checking = false;
  const foot = document.getElementById('lsFoot'); if (foot) foot.style.display = 'none';
  lsQuizRender();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function lsQuizFinish() {
  const box = document.getElementById('lsQuiz'); if (!box) return;
  box.innerHTML = `<div class="muted" style="padding:14px" role="status">まとめています…</div>`;
  let r; try { r = await API.lessonQuizGrade(LS.code, LS.answers); }
  catch (e) { box.innerHTML = `<div style="padding:14px;color:#e11d48" role="alert">${lsEsc(e.message)}</div>`; return; }
  if (!r.ok) { box.innerHTML = `<div class="muted" style="padding:14px">${lsEsc(r.why)}</div>`; return; }

  const okList = (r.detail || []).filter(x => x.correct);
  const ngList = (r.detail || []).filter(x => !x.correct);
  const next = r.allCorrect
    ? (r.nextIsExam
        ? { label: 'この段のテストを受ける', fn: `nav('training')`, note: 'この段の教材は全部読み終わりました' }
        : r.next ? { label: `第${r.next.no}章にすすむ・約${r.next.minutes}分`, fn: `trLesson('${r.next.code}')`, note: lsEsc(r.next.title) }
                 : { label: '研修トップへ', fn: `nav('training')`, note: '' })
    : { label: '教材を読み直す', fn: `trLesson('${r.code || LS.code}')`, note: '間違えたところを読み直してから、もう一度', sub: { label: 'そのまま確認問題をやり直す', fn: 'lsStartQuiz()' } };
  const say = r.allCorrect ? 'ここは大丈夫です。玄関で言えるかどうかは、また別です。'
    : ngList.length === 1 ? 'あと1つ。そこだけ潰せば通ります。'
    : `${ngList.length}つ残っています。読み直してからもう一度。`;

  // 落とした数だけ本文が伸びて、次の行動が画面のずっと下になる。上にも同じボタンを置く。
  const topCta = `<button class="fo-btn" onclick="${next.fn}" style="margin-top:12px;width:100%;min-height:48px;font-size:14.5px;font-weight:700">${lsEsc(next.label)}</button>`;
  box.innerHTML = `<section aria-label="確認問題の結果" style="border:1px solid ${r.allCorrect ? 'var(--primary)' : '#f59e0b'};border-radius:14px;padding:16px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:8px">
      <span aria-hidden="true" style="flex:none;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:#fff;background:${r.allCorrect ? 'var(--primary)' : '#f59e0b'}">${r.allCorrect ? '✓' : '！'}</span>
      <div style="font-size:16px;font-weight:700;color:var(--text)">${r.allCorrect ? 'この章は大丈夫です' : 'もう少しです'}</div>
      <div style="margin-left:auto;font-size:14px;font-weight:700;color:var(--text)">${r.correct} / ${r.total}</div>
    </div>

    <div style="margin-top:14px">
      <div style="font-size:12px;font-weight:700;color:var(--primary)">できるようになったこと　${okList.length}件</div>
      ${okList.length ? okList.map(x => `<div style="display:flex;gap:7px;margin-top:5px">
          <span aria-hidden="true" style="flex:none;color:var(--primary);font-weight:700">✓</span>
          <span style="font-size:12.5px;color:var(--text);line-height:1.7">${lsEsc(x.question || '')}</span></div>`).join('')
        : '<div class="muted" style="font-size:12.5px;margin-top:4px">まだありません</div>'}
    </div>

    ${ngList.length >= 3 ? topCta : ''}

    ${ngList.length ? `<div style="margin-top:14px">
      <div style="font-size:12.5px;font-weight:700;color:#b45309">まだ言えないこと　${ngList.length}件</div>
      ${ngList.map(x => `<div style="margin-top:8px;padding:11px 13px;border-left:3px solid #f59e0b;background:var(--surface-2);border-radius:0 10px 10px 0">
        ${x.question ? `<div style="font-size:12.5px;font-weight:700;color:var(--text);line-height:1.7">${lsEsc(x.question)}</div>` : ''}
        <div style="font-size:13px;color:var(--text);margin-top:4px"><b>正しくは：</b>${lsEsc(x.answer)}</div>
        <div class="muted" style="font-size:12px;margin-top:4px;line-height:1.8">${lsEsc(x.explanation)}</div>
        ${x.talkExample ? `<div style="font-size:12px;color:var(--text);margin-top:4px">現場ではこう言う：${lsEsc(x.talkExample)}</div>` : ''}
      </div>`).join('')}
    </div>` : ''}

    <div style="display:flex;gap:9px;align-items:flex-start;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">
      <img src="/assets/rumina.png" alt="" aria-hidden="true"
        style="flex:none;width:34px;height:34px;border-radius:50%;object-fit:cover;object-position:top;border:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div class="muted" style="font-size:10.5px;font-weight:700">Rumina 鬼教官</div>
        <div style="font-size:12.5px;color:var(--text);margin-top:2px;line-height:1.75">${lsEsc(say)}</div>
      </div>
    </div>

    <div style="margin-top:14px;padding-top:13px;border-top:1px solid var(--border)">
      <div style="font-size:12px;font-weight:700;color:var(--muted)">次の行動</div>
      ${next.note ? `<div class="muted" style="font-size:12px;margin-top:3px">${next.note}</div>` : ''}
      <button class="fo-btn" onclick="${next.fn}" style="margin-top:9px;width:100%;min-height:48px;font-size:14.5px;font-weight:700">${lsEsc(next.label)}</button>
      ${next.sub ? `<button onclick="${next.sub.fn}" style="margin-top:8px;width:100%;min-height:46px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-weight:600;cursor:pointer">${lsEsc(next.sub.label)}</button>` : ''}
      <button onclick="trStudy(${LS.data.step})" style="margin-top:8px;width:100%;min-height:44px;font-size:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer">教材の目次へ</button>
    </div>
    <div class="muted" style="font-size:10.5px;margin-top:10px;text-align:center">ここは練習です。STEP1〜4の合否と営業解禁には影響しません。</div>
  </section>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

window.trLesson = trLesson; window.lsSensei = lsSensei; window.lsReport = lsReport;
window.lsStartQuiz = lsStartQuiz; window.lsAnswer = lsAnswer; window.lsNext = lsNext;

/* 章に動画を貼る（owner）。どれを貼るかは会社が決めること。こちらでは選ばない。 */
async function loadLessonVideos() {
  const esc = t => String(t == null ? '' : t).replace(/</g, '&lt;');
  const box = document.getElementById('traVideo'); if (!box) return;
  let d; try { d = await API.adminLessons(); } catch (e) { box.innerHTML = ''; return; }
  const rows = d.rows || [];
  const STEPN = { 1: 'STEP1 玄関先の線', 2: 'STEP2 商材の知識', 3: 'STEP3 法令' };
  const byStep = {};
  for (const r of rows) (byStep[r.step] ||= []).push(r);
  box.innerHTML = card(`<div class="p-4">
    <div class="font-semibold text-neutral-800">教材に動画を貼る</div>
    <div class="text-[12px] text-neutral-500 mt-0.5">YouTubeのURLを入れると、その章の先頭に埋め込まれます。どの動画を使うかは会社の判断です。社外の動画を貼るときは内容を確認してから貼ってください。</div>
    ${Object.entries(byStep).map(([st, ls]) => `
      <div class="mt-3">
        <div class="text-[12px] font-bold text-emerald-700">${STEPN[st] || 'STEP' + st}</div>
        ${ls.map(l => `<div class="border-t border-neutral-200 py-2.5">
          <div class="text-[13px] text-neutral-800 font-semibold">${esc(l.title)}</div>
          ${(l.videos || []).map(v => `<div class="flex items-center gap-2 mt-1.5">
            <span class="text-[11px] font-mono text-neutral-500">${esc(v.yt)}</span>
            <span class="text-[12px] text-neutral-700 truncate">${esc(v.title || '')}</span>
            <button onclick="traDelVideo('${esc(l.code)}','${esc(v.yt)}')" class="ml-auto text-[11px] text-rose-600 underline">外す</button>
          </div>`).join('')}
          <div class="flex gap-2 mt-2 flex-wrap">
            <input id="vu_${esc(l.code)}" placeholder="YouTubeのURL" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12px] flex-1 min-w-[180px]">
            <input id="vt_${esc(l.code)}" placeholder="見出し（任意）" class="border border-neutral-200 rounded-lg px-3 py-1.5 text-[12px] w-40">
            <button onclick="traAddVideo('${esc(l.code)}')" class="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-[12px] font-semibold text-neutral-700">貼る</button>
          </div>
        </div>`).join('')}
      </div>`).join('')}
  </div>`);
}
async function traAddVideo(code) {
  const u = (document.getElementById('vu_' + code) || {}).value || '';
  const t = (document.getElementById('vt_' + code) || {}).value || '';
  try { const r = await API.setLessonVideo(code, u, t); if (!r.ok) { alert(r.why || '貼れませんでした'); return; } loadLessonVideos(); }
  catch (e) { alert(e.message); }
}
async function traDelVideo(code, yt) {
  try { await API.delLessonVideo(code, yt); loadLessonVideos(); } catch (e) { alert(e.message); }
}

/* 全部まとめて確認済みにする。仮確認は記録を分ける。 */
async function traVerifyAll2(provisional) {
  const name = (document.getElementById('vaName') || {}).value || '';
  const msg = document.getElementById('vaMsg');
  if (!name.trim()) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = '確認者名を入れてください。'; return; }
  if (!provisional && !confirm(`${name} さんの名前で、すべての問題を確認済みにします。\n監査ログに残ります。よろしいですか。`)) return;
  try {
    const r = await API.verifyAll(name, provisional);
    if (!r.ok) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = r.why || '失敗しました'; return; }
    msg.className = 'text-[12px] mt-2 text-emerald-700';
    msg.textContent = provisional
      ? `${r.count}問を仮確認で開けました（確認者：${r.verifiedBy}）。中身を読んだら、取り消してから本確認してください。`
      : `${r.count}問を確認済みとして記録しました。`;
    loadTrainingQuestions(window.__traType || 'must30');
    loadTrainingAdmin();
  } catch (e) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = e.message; }
}
async function traUndoProvisional() {
  const msg = document.getElementById('vaMsg');
  if (!confirm('仮確認で開けたものを、すべて未確認に戻します。本確認したものには触れません。')) return;
  try {
    const r = await API.undoProvisional();
    msg.className = 'text-[12px] mt-2 text-neutral-700';
    msg.textContent = `${r.count}問を未確認に戻しました。`;
    loadTrainingQuestions(window.__traType || 'must30');
    loadTrainingAdmin();
  } catch (e) { msg.className = 'text-[12px] mt-2 text-rose-600'; msg.textContent = e.message; }
}

/* 数字を0から数え上げる。結果を目で追えるようにするためだけの演出。
   動きを嫌う設定なら、即座に確定値を入れる。 */
function countUp(el, to, ms = 650) {
  if (!el) return;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !to) { el.textContent = String(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - p, 3);              // 終わりに向けてゆっくり止まる
    el.textContent = String(Math.round(to * e));
    if (p < 1) requestAnimationFrame(step); else el.textContent = String(to);
  };
  requestAnimationFrame(step);
}
