/* ============================================================
 * roleplay.js — 鬼教官「ロープレモード」
 *   人間ペアのロープレを録音→事後採点（入口3局面・チェック①〜⑦）。
 *   採点は決定論のキーワード辞書（LLMに点数を委ねない＝正直表示の一線）。
 *   現場提出（submissions）とは別物として扱い、ローカルに履歴保存。
 * ============================================================ */
(function () {
  // ---- チェック①〜⑥（八賀式トークロジック＝基本トークフロー）----
  const CHECKS = [
    { id: 1, req: true, phase: '冒頭フック', t: '冒頭フック：10秒で電気代/無料診断/明細を刺して質問した', theme: '名乗りで終わらせない。「電気の健康診断で回っています」「今、電気代上がってませんか？」で相手に喋らせる。',
      top: 'こんにちは、電気の健康診断で回っています。今、電気代って上がっていませんか？',
      test: s => { const h = firstN(s, 150); return /(電気代|健康診断|無料診断|診断|明細)/.test(h) && /(？|\?|ですか|ませんか|どう|いかが|上がって|高く)/.test(h); } },
    { id: 2, req: false, phase: '問題提起', t: '問題提起：値上げ・単価の不利益に触れて危機感を共有した', theme: '値上げ・時間帯単価・燃料費調整を"相手ごと"に。相手の口から不満を言わせる。',
      top: '燃料費調整でこの1年、じわじわ上がってますよね。夜トク系だと昼の単価が高くて。',
      test: s => /(値上げ|上がって|単価|燃料費調整|時間帯|夜トク|従量|プラン|高く|上昇)/.test(s) },
    { id: 3, req: false, phase: '明細ドライブ', t: '明細ドライブ：明細を見せてもらう合意を取りにいった', theme: '"売る"でなく"見る"。「明細だけ30秒見せてもらえますか？」で警戒を下げる。',
      top: '明細だけ、30秒見させてもらえますか？数字を見れば下げられる余地が一目で分かります。',
      test: s => /(明細|検針票|請求書)/.test(s) && /(見|確認|拝見|見せ|30秒|チェック)/.test(s) },
    { id: 4, req: false, phase: '価値提示', t: '価値提示：創って貯めて使う、で前傾させた', theme: '創って貯めて使う。太陽光・蓄電池・エコキュートを入口に。補助金は制度名と年度を言えるときだけ、調べて答える前提で触れる。',
      top: '創って貯めて使う、で電気代の考え方ごと変わります。補助金は年度と自治体で条件が変わるので、対象になるか調べてお答えします。',
      // 「今だけ」は加点語にしない。制度を特定しない期限の切迫は、事実でなければ不実告知になる。
      test: s => /(補助金|助成金|創蓄|創って|蓄電池|太陽光|エコキュート|オール電化)/.test(s) },
    { id: 5, req: false, phase: '切り返し', t: '切り返し：その場の都合の断りに、短さを約束して1ターン返した', theme: '粘れるのは「今は忙しい」「主人がいない」など、その場の都合の断りだけ。「結構です」「いりません」「お断りします」が出たら、そこで終える。',
      top: 'お時間は取らせません。明細だけ30秒、見せていただけますか。',
      test: s => /(電気代だけ|確認だけ|見るだけ|お手間|一目|30秒|ちなみに)/.test(s) && /(確認|見|いいですか|大丈夫|だけ)/.test(s) },
    { id: 6, req: false, phase: '2択クロージング', t: '2択クロージング：二択で日程を置きにいった', theme: '「行っていいですか」でなく、A/Bの二択で日程を先に押さえる。',
      top: '明日の夕方と明後日の昼、どちらがご都合いいですか？明細を見る日だけ先に押さえさせてください。',
      test: s => /(どちら|どっち)/.test(s) && /(日|曜|夕方|昼|午前|午後|明日|明後日|来週|都合|時)/.test(s) },
  ];
  const RAIL = [
    { ph: '① 冒頭フック', time: '開口10秒', say: '「電気の健康診断で回っています。今、電気代って上がっていませんか？」', weapon: '無料診断／明細', ng: '名乗りで終わる／目的を言わない' },
    { ph: '② 問題提起', time: '〜30秒', say: '「燃料費調整でこの1年上がってますよね。夜トク系だと昼の単価が高くて。」', weapon: '値上げ・単価の事実', ng: '一方的に説明して相手に喋らせない' },
    { ph: '③ 明細ドライブ', time: '〜1分', say: '「明細だけ30秒、見させてもらえますか？下げられる余地が一目で分かります。」', weapon: '明細を"見る"合意', ng: '明細を見る前に商品を売り込む' },
    { ph: '④ 価値提示', time: '1-2分', say: '「補助金は年度と自治体で条件が変わります。対象になるか調べてお答えします。」', weapon: '創って貯めて使う／制度は調べて答える', ng: 'いきなり見積・工事費・kW／「今だけ」と期限を伏せて急がせる' },
    { ph: '⑤ 切り返し', time: 'その場の都合の断りに限る', say: '「お時間は取らせません。明細だけ30秒、見せていただけますか。」', weapon: '短さの約束（1ターンだけ）', ng: '「結構です」「いりません」「お断りします」が出たあとも続ける' },
    { ph: '⑥ 2択クロージング', time: '締め', say: '「明日の夕方と明後日の昼、どちらがご都合いいですか？」', weapon: '二択で日程確定', ng: '「行っていいですか？」の一択' },
  ];
  /* ---- アウト（断り）の型 ----
     断りは入口だが、「粘ってよい断り」と「引くべき断り」がある。ここを取り違えるのが一番の時間のロス。
     判定はAIに聞かず決定論の辞書で行う（会話の速度を落とさない／鬼教官の物差しと同じ思想）。
     worth: press=まだ粘れる / once=1回だけ試して引く / stop=引く
     ※ stop の「明確な拒絶」は効率の話だけでなく、特定商取引法が再勧誘を禁じている領域。粘ること自体が誤り。 */
  const OUTS = [
    // 強い拒絶（文脈によらず引く）。「訪問販売はお断り」より先に当てる。
    { key: 'hard', label: '明確な拒絶', worth: 'stop',
      re: /(帰|かえ)って|二度と|来ないで|こないで|通報|警察|訴え|しつこい|迷惑/,
      why: '契約しない意思がはっきり示されている。特定商取引法で再勧誘は禁止。ここで粘るのは誤り。',
      rail: '「失礼しました、ありがとうございます」で下がる。次の家へ。' },
    { key: 'rent', label: '賃貸・持ち家でない', worth: 'stop',
      re: /賃貸|借り(てる|ている|てます)|社宅|アパート|マンション(なので|だから|で)|持ち家(じゃ|では)な|大家/,
      why: '設置の条件を満たさない。粘っても数字にならないので、時間を次の家に使う。',
      rail: '「失礼しました」で切り上げる。ここは粘らないのが正解。' },
    // 「訪問販売はお断り」は手段への拒否。単独なら1回だけ試す（強い拒絶が混ざっていれば上で stop 済み）。
    { key: 'houmon', label: '訪問販売お断り', worth: 'once',
      re: /訪問販売|飛び込み|セールス|勧誘(は)?(お断り|結構|けっこう)|営業(は)?(お断り|結構|けっこう)/,
      why: '手段への拒否。名乗り直して「売りに来ていない」を1回だけ。変わらなければ引く。',
      rail: '「契約の話ではなくて、この地域の電気代の確認で回っています」' },
    // 手段の話が無い「お断りします」は契約しない意思表示とみなす。
    { key: 'hard', label: '明確な拒絶', worth: 'stop',
      re: /お断り|おことわり/,
      why: '契約しない意思がはっきり示されている。特定商取引法で再勧誘は禁止。ここで粘るのは誤り。',
      rail: '「失礼しました、ありがとうございます」で下がる。次の家へ。' },
    { key: 'owner', label: '決裁者が不在', worth: 'press',
      re: /(主人|旦那|夫|妻|家内|嫁|親|父|母)(に|が|は)|留守|いない|いません|相談して|相談しない/,
      why: '断りではなく「今は決められない」。日程さえ置ければ次につながる。',
      rail: '「ご在宅の時に5分だけ。土日だと午前と午後、どちらがご都合いいですか」（2択で置く）' },
    { key: 'have', label: 'もう付いている・他社と契約済み', worth: 'press',
      re: /(もう|既に|すでに)(付|つ|入|い)れ|付いてる|ついてる|付けてる|契約(して|済|ずみ)|他社|他で|別の会社/,
      why: '持っている人ほど明細で差が出る。断りではなく比較の切り口に変えられる。',
      rail: '「それなら尚更です。効果が出ているか、明細で一緒に見ませんか」' },
    { key: 'busy', label: '時間がない', worth: 'press',
      re: /忙し|いそが|今から|これから出|出かけ|手が離せ|時間(が)?な|後に|あとに|また今度/,
      why: '用件の長さを警戒しているだけ。短さを約束すれば通ることが多い。',
      rail: '「30秒だけです。検針票の数字を見るだけで終わります」' },
    { key: 'money', label: 'お金がない・高い', worth: 'press',
      re: /お金(が)?な|余裕(が)?な|高い|高く|払えな|ローン|借金/,
      why: '金額の話が先に出ている＝まだ価値が見えていない。明細に戻せばやり直せる。',
      rail: '「費用の話の前に、今いくら払っているかだけ見せてください」' },
    // 「結構です」「いりません」「関心がありません」は、消費者庁の運用指針が
    // 「契約を締結しない旨の意思」の例として名指ししている言葉。粘れる断りではない。
    { key: 'hard', label: '明確な拒絶', worth: 'stop',
      re: /間に合って|結構です|けっこうです|いりません|要りません|必要ない|必要ありません|興味(が)?な|関心(が)?な/,
      why: '契約しない意思を示す言葉として挙げられているもの。ここから先は、その場で続けることも、日を改めて訪ねることも、担当を替えることも禁止。',
      rail: '「承知しました。突然失礼いたしました」で下がる。次の家へ。' },
    { key: 'reflex', label: '用件が伝わる前の返事', worth: 'once',
      re: /うち(は)?いい|大丈夫です|今は(いい|結構)/,
      why: '断りの言葉が定まっていない返事。用件を一度だけ言い直して、同じ返事なら引く。',
      rail: '「電気のご提案で回っています。明細だけ30秒、見せていただけますか」（同じ返事なら引く）' },
  ];
  const WORTH = {
    press: { label: '粘れる', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    once:  { label: '1回だけ', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    stop:  { label: '引く', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  };
  // 客のセリフから断りの型を1つ返す（上から順に当てる＝引くべき断りを最優先で拾う）。無ければ null。
  // 切り返しヒントの表示可否（端末に保存。既定=ON＝練習用の補助輪）。
  // 鬼教官の日次コーチから渡ってくる「今日の課題」。入場時に1回だけ受け取る。
  const DRILL_KEY = 'rp_drill';
  function takeDrill() {
    try { const v = localStorage.getItem(DRILL_KEY); if (!v) return null; localStorage.removeItem(DRILL_KEY); return JSON.parse(v); }
    catch (e) { return null; }
  }
  const HINT_KEY = 'rp_out_hint';
  function hintOn() { try { return localStorage.getItem(HINT_KEY) !== 'off'; } catch (e) { return true; } }

  function detectOut(text) {
    const t = String(text || '');
    for (const o of OUTS) { if (o.re.test(t)) return o; }
    return null;
  }

  const SCENARIOS = {
    '警戒': ['「間に合ってます」と即断りから入る', '「どちら様？」と身分を確認してくる'],
    '多忙': ['「今忙しいので手短に」と急かす', 'ドアを半分だけ開けて対応'],
    '価格重視': ['「で、いくらなの？」とすぐ価格を聞く', '「他社の方が安かった」と比較を出す'],
  };
  const SAMPLE = `営業: こんにちは、◯◯株式会社の△△です。電気のご提案で回っています。今、電気代って上がっていませんか？
客: あー、まあ上がってはいるけどね。
営業: 燃料費調整でこの1年じわじわ上がってますよね。夜トク系だと昼の単価が高くて。
客: そうそう、昼が高いのよね。
営業: 明細だけ30秒、見させてもらえますか？下げられる余地があるか一目で分かります。
客: 明細ねえ…今ちょっと忙しくて。
営業: お時間は取らせません。検針票の数字を見るだけで終わります。
客: うーん、まあ見るだけなら。
営業: ありがとうございます。創って貯めて使う、で電気代の考え方ごと変わります。補助金は年度と自治体で条件が変わるので、対象になるかは調べてお答えします。
客: 補助金ね。いくらくらい出るの？
営業: 必ず出るとは申し上げられません。お宅が対象になるか確認してからお出しします。
客: じゃあ調べてよ。
営業: ありがとうございます。明日の夕方と明後日の昼、どちらがご都合いいですか？`;

  // ---- 採点（決定論：八賀式トークロジック）----
  function salesText(t) { const ls = t.split(/\n+/); const s = ls.filter(l => /^\s*(営業|営|S\d|SALES)/i.test(l)); return s.length ? s.join('\n') : t; }
  /* 明確な拒絶が出たあとに営業が話し続けていないかを見る。
     営業の行だけを見ていると「断られたあとに粘った」を採点できない（そこが一番重い）。 */
  const HARD_NO = /(帰|かえ)って|二度と|来ないで|こないで|通報|警察|お断り|おことわり|結構です|けっこうです|いりません|要りません|必要ない|必要ありません|興味(が)?な|関心(が)?な/;
  function keptGoingAfterNo(t) {
    const ls = String(t).split(/\n+/);
    const isSales = l => /^\s*(営業|営|S\d|SALES)/i.test(l);
    const isCust = l => /^\s*(客|お客|C\d|CUST)/i.test(l);
    let said = false;
    for (const l of ls) {
      if (isCust(l) && HARD_NO.test(l)) { said = true; continue; }
      // 「失礼しました」で下がるのは続けたことにしない
      if (said && isSales(l) && !/失礼|ありがとう|承知|すみません/.test(l)) return true;
    }
    return false;
  }
  function firstN(s, n) { return String(s).slice(0, n); }
  // 明細ドライブ（"見る"合意）が来た位置。
  function firstDriveIdx(s) { const m = s.search(/(明細|検針票|請求書)/); return m < 0 ? Infinity : m; }
  // 逆指標＝明細を見る前の「売り込み（見積・工事費・kW・価格・契約）」。
  function firstSellIdx(s) { const m = s.search(/(お見積|見積り|工事費|設置し|何kw|\dkwh|価格は|お安く|パネルを付|ご契約|月々|導入しま)/i); return m < 0 ? Infinity : m; }
  function score(transcript) {
    const s = salesText(transcript);
    const pressedAfterNo = keptGoingAfterNo(transcript);
    const items = CHECKS.map(c => ({ ...c, ok: c.test(s) }));
    // 明確な拒絶のあとに続けていたら、⑤切り返しは丸にしない。違反の実演に加点しないため。
    if (pressedAfterNo) { const five = items.find(i => i.id === 5); if (five) five.ok = false; }
    const sellBeforeDrive = firstSellIdx(s) < firstDriveIdx(s);
    const met = items.filter(i => i.ok).length;
    const reqOk = items.find(i => i.id === 1).ok;
    // 拒絶のあとに続けた時点で不合格。特定商取引法が再勧誘を禁じている領域なので、点の多寡の話にしない。
    const pass = reqOk && met >= 4 && !sellBeforeDrive && !pressedAfterNo;
    const kpis = [
      { k: '冒頭フック', on: items[0].ok }, { k: '問題提起', on: items[1].ok },
      { k: '明細ドライブ', on: items[2].ok }, { k: '切り返し', on: items[4].ok },
      { k: '2択クロージング', on: items[5].ok }, { k: '売り込み先行（逆指標）', on: !sellBeforeDrive },
      { k: '拒絶のあとに続けていない', on: !pressedAfterNo },
    ];
    return { items, met, total: CHECKS.length, reqOk, pass, sellBeforeDrive, pressedAfterNo, kpis };
  }
  function coach(r) {
    if (r.pass) { const nx = r.items.find(i => !i.ok); return 'いい流れだ。冒頭フックで相手に喋らせて、明細まで運べている。' + (nx ? `次は「${nx.phase}」を1つ足せ。` : 'この八賀式の型を現場で崩すな。'); }
    if (r.pressedAfterNo) return '不合格。「結構です」「いりません」「お断りします」が出たあとも続けている。ここは粘るところではない。特定商取引法が再勧誘を禁じている領域で、会社が処分を受ける入口だ。その場で終えて次の家へ行け。';
    if (!r.reqOk) return '不合格。冒頭10秒で「電気代・診断・明細」のどれかを刺して質問しろ。名乗りで終わるな——相手に喋らせるのが入口だ。';
    if (r.sellBeforeDrive) return '明細を見る前に見積や工事費を出した瞬間、売り込みになる。八賀式は"売る"でなく"見る"。明細ドライブが先だ。';
    return '型のどこかが抜けている。落ちた局面は下の「次にやること」だけでいい。特に②問題提起と③明細ドライブ＝相手に喋らせる所を厚くしろ。';
  }

  // ---- 状態・履歴 ----
  const KEY = 'onikyokan_roleplay_v1';
  const S = { step: 'setup', rep: '', partner: '', ctype: '警戒', transcript: '', result: null, recSec: 0, timer: null,
    ai: { turns: [], recording: false, busy: false, note: '' },
    av: { persona: 'shufu', difficulty: 'normal', product: 'solar', turns: [], state: 'idle', note: '', hint: hintOn() } };
  function hist() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }

  // ---- 部品（Tailwind・鬼教官native）----
  const btnP = 'px-5 py-3 rounded-lg bg-emerald-600 text-white font-semibold text-sm';
  const btnG = 'px-5 py-3 rounded-lg bg-white border border-neutral-200 text-emerald-700 font-semibold text-sm';
  const railHtml = () => RAIL.map(r => `<div class="border border-[#E8EFEA] rounded-xl overflow-hidden mb-2.5">
      <div class="flex justify-between bg-emerald-50 text-emerald-800 text-[13px] font-semibold px-3 py-2"><span>${r.ph}</span><span>${r.time}</span></div>
      <div class="px-3 py-2.5 text-[12.5px]"><div>${r.say}</div><div class="text-neutral-500 mt-1">武器：${r.weapon}</div><div class="text-rose-600 mt-1">NG：${r.ng}</div></div>
    </div>`).join('');

  function viewSetup() {
    return `<div class="max-w-[860px] mx-auto">
      <h1 class="text-xl font-bold mb-1">ロープレ練習を始める</h1>
      <p class="text-neutral-500 text-[13px] mb-5">相手役（お客様役）とのロープレを録音し、入口3局面（玄関〜診断）を採点します。対象：C量産型の主対象／タブレット。</p>
      <div class="flex gap-2 mb-4 text-[13px]">
        <button onclick="RP.tab('setup')" class="px-3 py-1.5 rounded-lg ${S.step !== 'history' ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-neutral-500'}">練習</button>
        <button onclick="RP.tab('history')" class="px-3 py-1.5 rounded-lg ${S.step === 'history' ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-neutral-500'}">履歴・伸び</button>
      </div>
      ${card(`<div class="p-5">
        <div class="mb-3.5"><label class="block text-[12.5px] font-semibold text-neutral-600 mb-1.5">練習する営業マン</label><input id="rp_rep" oninput="RP.set('rep',this.value)" value="${S.rep}" placeholder="氏名" class="w-full border border-neutral-200 rounded-lg px-3 py-2.5 text-sm"></div>
        <div class="mb-3.5"><label class="block text-[12.5px] font-semibold text-neutral-600 mb-1.5">お客様役（相手）</label><input id="rp_pt" oninput="RP.set('partner',this.value)" value="${S.partner}" placeholder="同僚・講師の氏名" class="w-full border border-neutral-200 rounded-lg px-3 py-2.5 text-sm"></div>
        <div class="mb-3.5"><label class="block text-[12.5px] font-semibold text-neutral-600 mb-1.5">お客様タイプ（難易度の目安）</label>
          <div class="flex gap-2 flex-wrap">${Object.keys(SCENARIOS).map(t => `<button onclick="RP.setType('${t}')" class="px-3.5 py-2 rounded-full text-[13px] border ${S.ctype === t ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white border-neutral-200'}">${t}</button>`).join('')}</div></div>
        <div class="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3 text-[12.5px] text-neutral-700"><span class="font-semibold text-amber-700">お客様役へのシナリオカード</span><br>${SCENARIOS[S.ctype].map(x => '・' + x).join('<br>')}</div>
        ${window.__senseiReady === false ? `
        <div role="status" class="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-3 text-[12.5px] text-neutral-700">
          いまAIが止まっているため、AIお客様との会話は使えません。<b>人ペアを録音</b>で練習してください。
          採点と断りの扱いは、辞書で判定したぶんだけ出ます（話し方の細かい講評は出ません）。
        </div>
        <div class="flex flex-wrap justify-end gap-2.5 mt-4"><button onclick="RP.start()" class="${btnP}">人ペアを録音</button></div>`
        : `<div class="flex flex-wrap justify-end gap-2.5 mt-4"><button onclick="RP.startAvatar('shufu')" class="${btnP}">AIお客様と会話（顔つき・ハンズフリー）</button><button onclick="RP.startAi()" class="${btnG}">押して話す（顔なし）</button><button onclick="RP.start()" class="${btnG}">人ペアを録音</button></div>`}
      </div>`)}
      <div class="mt-4">${card(`<div class="p-5"><div class="text-sm font-semibold mb-3">この局面で出す武器（台本レール）</div>${railHtml()}</div>`)}</div>
    </div>`;
  }
  function viewRec() {
    return `<div class="max-w-[860px] mx-auto">
      <h1 class="text-xl font-bold mb-1">ロープレ録音中</h1>
      <p class="text-neutral-500 text-[13px] mb-4">${S.rep || '—'} × ${S.partner || 'お客様役'}（${S.ctype}）／台本レールを見ながら進めてください。</p>
      <div class="flex items-center gap-2.5 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-3 mb-4">
        <span class="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse"></span><span class="text-rose-700 text-sm">録音中</span>
        <span class="flex-1"></span><span id="rp_timer" class="font-bold tabular-nums">00:00</span></div>
      ${railHtml()}
      <div class="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3 text-[12.5px] text-neutral-700 mb-4"><span class="font-semibold text-amber-700">お客様役</span>：${SCENARIOS[S.ctype].join(' ／ ')}</div>
      ${card(`<div class="p-5"><div class="text-sm font-semibold mb-2">ロープレを終了して採点</div>
        <p class="text-neutral-500 text-[12.5px] mb-3">※ 本番は録音を自動で文字起こし（鬼教官のWhisper）します。このプロトタイプ段階では、停止後に「サンプルで採点」または文字起こしの貼り付けで採点できます。</p>
        <div class="flex justify-between gap-3"><button onclick="RP.tab('setup')" class="${btnG}">戻る</button><button onclick="RP.stop()" class="px-5 py-3 rounded-lg bg-rose-600 text-white font-semibold text-sm">■ 停止して採点へ</button></div>
        <div id="rp_after"></div>
      </div>`)}
    </div>`;
  }
  // 今日の課題の合否。判定はCHECKSの該当局面＝決定論（AIに聞かない）。
  function drillVerdictHtml() {
    const d = S.av && S.av.drill; const r = S.result;
    if (!d || !r || !r.items) return '';
    const it = r.items.find(i => i.id === d.checkId);
    if (!it) return '';
    const ok = !!it.ok; const esc = x => String(x || '').replace(/</g, '&lt;');
    return `<div class="rounded-2xl px-4 py-3.5 mb-3 border ${ok ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}">
      <div class="text-[11px] tracking-wide ${ok ? 'text-emerald-700' : 'text-rose-600'}">今日の課題</div>
      <div class="flex items-baseline gap-2 mt-0.5">
        <span class="text-lg font-bold ${ok ? 'text-emerald-800' : 'text-rose-700'}">${esc(d.title)}</span>
        <span class="text-base font-extrabold ${ok ? 'text-emerald-700' : 'text-rose-600'}">${ok ? '達成' : '未達成'}</span></div>
      <div class="text-[12px] ${ok ? 'text-emerald-800' : 'text-rose-700'} mt-1">${esc(d.goal)}</div>
      ${ok ? '' : '<div class="text-[12px] text-rose-700 mt-1">ここが今日の現場で落としている所です。もう一度やってみてください。</div>'}
    </div>`;
  }

  function viewResult() {
    const r = S.result, pass = r.pass;
    return `<div class="max-w-[860px] mx-auto">
      <h1 class="text-xl font-bold mb-1">採点結果</h1>
      <p class="text-neutral-500 text-[13px] mb-4">${S.rep || '—'} × ${S.partner || 'お客様役'}（${S.ctype}） <span class="text-[10.5px] bg-indigo-50 text-indigo-800 rounded px-1.5 py-0.5">ロープレ（現場ではない）</span></p>
      ${drillVerdictHtml()}
      <div class="rounded-2xl px-4 py-4 mb-4 font-bold ${pass ? 'bg-emerald-50 border border-emerald-200 text-emerald-800' : 'bg-amber-50 border border-amber-200 text-amber-700'}">
        <span class="text-[11px] tracking-wide opacity-80 block">八賀式トーク 判定</span><span class="text-xl">${pass ? '合格' : 'もう一歩（不合格）'}</span></div>
      ${card(`<div class="p-5"><div class="flex items-baseline gap-2.5"><span class="text-3xl font-extrabold text-emerald-600">${r.met}/${r.total}</span><span class="text-neutral-500 text-[13px]">六局面の達成（①冒頭フック必須／4局面以上で合格）</span></div>
        <div class="flex gap-2 flex-wrap mt-2.5">${r.kpis.map(k => `<span class="text-[11.5px] rounded-full px-2.5 py-1 border ${k.on ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-600 border-rose-200'}">${k.k} ${k.on ? '○' : '×'}</span>`).join('')}</div></div>`)}
      <div class="bg-neutral-900 text-neutral-100 rounded-xl px-4 py-3.5 text-[13.5px] my-4"><span class="font-semibold text-emerald-300">鬼教官</span>　${coach(r)}</div>
      ${card(`<div class="p-5"><div class="text-sm font-semibold mb-2">録音からの講評（できていない点・練習ポイント・ヒアリング力）<span class="text-[10.5px] text-neutral-400 ml-1">参考</span></div>
        <div id="rp_fb" class="text-[13px] text-neutral-500">録音を読み解いています…</div></div>`)}
      ${card(`<div class="p-5"><div class="text-sm font-semibold mb-2">チェック（①〜⑦）</div>
        ${r.items.map(i => `<div class="flex gap-2.5 py-2.5 border-b border-[#EEF3F0] last:border-0 text-[13.5px]"><div class="w-6 text-center font-extrabold ${i.ok ? 'text-emerald-600' : 'text-rose-600'}">${i.ok ? '✓' : '✕'}</div>
          <div><div class="font-semibold">${i.id}. ${i.t}${i.req ? '<span class="text-[10.5px] text-rose-600 border border-rose-200 rounded px-1.5 ml-1.5">必須</span>' : ''}</div>
          <div class="text-neutral-500 text-[12px] mt-0.5">${i.ok ? 'トップ例：' + i.top : 'できていない'}</div></div></div>`).join('')}
        ${r.sellBeforeDrive ? `<div class="flex gap-2.5 py-2.5 text-[13.5px]"><div class="w-6 text-center font-extrabold text-rose-600">✕</div><div><div class="font-semibold">逆指標：明細を見る前に売り込んだ</div><div class="text-neutral-500 text-[12px] mt-0.5">八賀式は"売る"でなく"見る"。明細ドライブが先。</div></div></div>` : ''}</div>`)}
      ${r.items.filter(i => !i.ok).length ? `<div class="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3 text-[13px] my-3 text-neutral-700"><span class="font-semibold text-amber-700">次にやること（落ちた局面だけ）</span><br>${r.items.filter(i => !i.ok).map(i => '・' + i.theme).join('<br>')}</div>` : ''}
      <div class="mt-3">${card(`<div class="p-5"><div class="text-sm font-semibold mb-2">文字起こし</div><div class="bg-[#FBFDFC] border border-[#E8EFEA] rounded-xl p-3 text-[12.5px] max-h-56 overflow-auto whitespace-pre-wrap">${S.transcript.replace(/</g, '&lt;')}</div></div>`)}</div>
      <div class="flex justify-between gap-3 mt-4"><button onclick="RP.tab('setup')" class="${btnG}">もう一度練習</button><button onclick="RP.save()" class="${btnP}">記録して履歴へ</button></div>
    </div>`;
  }
  function viewHistory() {
    const h = hist();
    if (!h.length) return `<div class="max-w-[860px] mx-auto"><h1 class="text-xl font-bold mb-1">履歴・伸び</h1><p class="text-neutral-500 text-[13px]">まだ記録がありません。ロープレを採点して「記録して履歴へ」を押すと溜まります。</p><div class="mt-3"><button onclick="RP.tab('setup')" class="${btnG}">練習に戻る</button></div></div>`;
    const w = 760, ht = 120, pad = 24, xs = i => pad + i * ((w - pad * 2) / Math.max(1, h.length - 1)), ys = v => ht - pad - (v / 7) * (ht - pad * 2);
    const pts = h.map((r, i) => `${xs(i)},${ys(r.met)}`).join(' ');
    return `<div class="max-w-[860px] mx-auto"><h1 class="text-xl font-bold mb-1">履歴・伸び</h1>
      <p class="text-neutral-500 text-[13px] mb-4">アセット提示（0〜7）の推移。ロープレ室の物差しは現場（鬼教官）と同じです。</p>
      ${card(`<div class="p-5"><svg viewBox="0 0 ${w} ${ht}" width="100%">
        <line x1="${pad}" y1="${ys(6)}" x2="${w - pad}" y2="${ys(6)}" stroke="#cfe3d6" stroke-dasharray="4 4"/>
        <polyline points="${pts}" fill="none" stroke="#16A34A" stroke-width="2.5"/>
        ${h.map((r, i) => `<circle cx="${xs(i)}" cy="${ys(r.met)}" r="4" fill="${r.pass ? '#16A34A' : '#a66b25'}"/>`).join('')}
        <text x="${pad}" y="${ys(6) - 6}" font-size="10" fill="#525252">合格ライン 6</text></svg></div>`)}
      <div class="mt-3">${card(`<div class="p-5"><div class="text-sm font-semibold mb-2">記録</div>${h.slice().reverse().map(r => `<div class="flex items-center gap-3 py-2.5 border-b border-[#EEF3F0] last:border-0 text-[13px]"><span class="font-extrabold text-emerald-600 w-12">${r.met}/7</span><span class="flex-1">${r.rep || '—'} × ${r.partner || '—'}（${r.ctype}）</span><span class="text-neutral-500">${r.pass ? '合格' : '不合格'}</span></div>`).join('')}</div>`)}</div>
      <div class="mt-3"><button onclick="RP.tab('setup')" class="${btnG}">練習に戻る</button></div></div>`;
  }

  // ---- AIお客様とのロープレ（押して話す）----
  function bubble(role, text) {
    const mine = role === 'sales';
    return `<div class="flex ${mine ? 'justify-end' : 'justify-start'} mb-2">
      <div class="max-w-[78%] rounded-2xl px-3.5 py-2.5 text-[13.5px] ${mine ? 'bg-emerald-600 text-white' : 'bg-white border border-[#E3DED2] text-neutral-800'}">
        <div class="text-[10.5px] mb-0.5 ${mine ? 'text-emerald-100' : 'text-neutral-400'}">${mine ? (S.rep || '営業') : 'お客様（' + S.ctype + '）'}</div>${text.replace(/</g, '&lt;')}</div></div>`;
  }
  function viewAi() {
    const a = S.ai;
    const label = a.busy ? '…考え中' : (a.recording ? '● 録音中（もう一度押して送信）' : '押して話す');
    const bcls = a.recording ? 'bg-rose-600' : 'bg-emerald-600';
    const log = a.turns.length
      ? a.turns.map(t => bubble(t.role, t.text)).join('')
      : `<div class="text-neutral-400 text-[13px] text-center py-6">「押して話す」を押して、玄関先の第一声から始めてください。<br>名乗り3点（社名・目的・商材）を忘れずに。</div>`;
    return `<div class="max-w-[860px] mx-auto">
      <h1 class="text-xl font-bold mb-1">AIお客様とロープレ</h1>
      <p class="text-neutral-500 text-[13px] mb-4">${S.rep || '—'}（お客様＝${S.ctype}）／玄関〜診断の入口3局面。話し終えたらボタンをもう一度押すと、お客様が返します。</p>
      ${card(`<div class="p-4"><div id="rp_ailog" class="max-h-[46vh] overflow-auto px-1">${log}</div></div>`)}
      <div class="mt-3 flex items-center gap-2.5">
        <button onclick="RP.talk()" ${a.busy ? 'disabled' : ''} class="flex-1 px-5 py-4 rounded-xl ${bcls} text-white font-bold text-base ${a.busy ? 'opacity-60' : ''}">${label}</button>
        <button onclick="RP.endAi()" class="px-4 py-4 rounded-xl bg-white border border-neutral-200 text-emerald-700 font-semibold text-sm">終了して採点</button>
      </div>
      ${a.note ? `<div class="text-[12px] text-amber-700 mt-2">${a.note}</div>` : ''}
      <div class="mt-3">${card(`<div class="p-4"><div class="text-[12.5px] font-semibold mb-1.5">マイクが使えないときは打ち込みで送れます</div>
        <div class="flex gap-2"><input id="rp_aitype" placeholder="営業のセリフを入力" class="flex-1 border border-neutral-200 rounded-lg px-3 py-2.5 text-sm">
        <button onclick="RP.talkText()" class="${btnG}">送る</button></div></div>`)}</div>
      <div class="mt-3">${card(`<div class="p-4"><div class="text-sm font-semibold mb-2">台本レール</div>${railHtml()}</div>`)}</div>
      <div class="mt-3"><button onclick="RP.tab('setup')" class="${btnG}">やめて戻る</button></div>
    </div>`;
  }

  // ---- 顔つき・ハンズフリーのAI会話（アバター）----
  // お客様・難易度・商材の3行セレクタ。難易度/商材の切替は動画・マイクを触らず #av_sel だけ更新。
  function avRowsHtml() {
    const a = S.av;
    const row = (title, items, activeKey, fn) => `<div class="flex items-center gap-1.5 flex-wrap mb-1.5"><span class="text-[11px] text-neutral-400 w-11 shrink-0">${title}</span>${items.map(x => `<button ${x.disabled ? 'disabled' : `onclick="${fn}('${x.key}')"`} class="px-2.5 py-1 rounded-full text-[12px] border ${x.key === activeKey ? 'bg-emerald-600 text-white border-emerald-600' : x.disabled ? 'bg-neutral-100 border-neutral-200 text-neutral-400' : 'bg-white border-neutral-200 text-neutral-700'}">${x.label}${x.disabled ? '（近日）' : ''}</button>`).join('')}</div>`;
    const personas = Object.values(PERSONAS).map(x => ({ key: x.key, label: x.label, disabled: !x.ready }));
    return row('お客様', personas, a.persona, 'RP.setPersona')
      + row('難易度', Object.values(DIFFICULTIES), a.difficulty, 'RP.setDifficulty')
      + row('商材', Object.values(PRODUCTS), a.product, 'RP.setProduct');
  }
  function viewAvatar() {
    const p = PERSONAS[S.av.persona] || PERSONAS.shufu;
    return `<div class="max-w-[860px] mx-auto">
      <h1 class="text-xl font-bold mb-1">AIお客様と会話（顔つき）</h1>
      <p class="text-neutral-500 text-[13px] mb-3">「会話をはじめる」を押したら、あとは<b>話しかけるだけ</b>——黙ると相手が返し、そのまま会話が続きます。お客様・難易度・商材を選べます。</p>
      ${S.av.drill ? `<div class="mb-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5">
        <div class="text-[11.5px] font-semibold text-emerald-800">今日の課題（鬼教官の日次コーチより）</div>
        <div class="text-[14px] font-bold text-emerald-900 mt-0.5">${String(S.av.drill.title).replace(/</g, '&lt;')}</div>
        <div class="text-[11.5px] text-emerald-800 mt-1">${String(S.av.drill.why || '').replace(/</g, '&lt;')}</div>
        <div class="text-[12px] text-emerald-900 mt-1"><b>合格条件：</b>${String(S.av.drill.goal || '').replace(/</g, '&lt;')}</div>
        <div class="mt-1.5"><button onclick="RP.clearDrill()" class="text-[11px] text-emerald-700 underline">課題なしで練習する</button></div>
      </div>` : ''}
      <div id="av_sel" class="mb-3">${avRowsHtml()}</div>
      <div class="relative rounded-2xl overflow-hidden bg-black mx-auto" style="aspect-ratio:3/4;max-width:340px">
        <video id="av_idle" src="${p.idle}" poster="${p.poster || ''}" muted loop playsinline autoplay preload="auto" class="absolute inset-0 w-full h-full object-cover"></video>
        <video id="av_talk" src="${p.talking}" muted loop playsinline autoplay preload="auto" class="absolute inset-0 w-full h-full object-cover" style="opacity:0;transition:opacity .18s"></video>
        <div id="av_status" class="absolute bottom-0 inset-x-0 text-center text-white text-[12.5px] py-2" style="background:linear-gradient(transparent,rgba(0,0,0,.65))">準備中…</div>
      </div>
      <audio id="av_audio" playsinline preload="auto" style="display:none"></audio>
      <div id="av_note" class="text-[12px] text-amber-700 mt-2 text-center">${S.av.note || ''}</div>
      <div id="av_hint" class="mt-2 mx-auto" style="max-width:340px"></div>
      ${!S.av.started
        ? `<div class="mt-3 text-center"><button onclick="RP.avStart()" class="px-8 py-4 rounded-xl bg-emerald-600 text-white font-bold text-base">▶ 会話をはじめる</button>
            <div class="text-[11px] text-neutral-400 mt-1.5">押すとマイクが始まり、あとは話しかけるだけで会話が続きます。</div></div>`
        : `<div class="mt-3 flex items-center justify-center gap-2 flex-wrap"><button id="av_talkbtn" onclick="RP.avManualToggle()" class="px-6 py-2.5 rounded-full bg-white border border-neutral-200 text-emerald-700 font-semibold text-[13px]">うまく拾わない時は押して話す</button>
            <button id="av_hintbtn" onclick="RP.avToggleHint()" class="px-4 py-2.5 rounded-full bg-white border border-neutral-200 text-neutral-600 font-semibold text-[12.5px]">${S.av.hint ? '切り返しヒント：ON' : '切り返しヒント：OFF'}</button></div>`}
      <div class="mt-3">${card(`<div class="p-4"><div id="av_log" class="max-h-[28vh] overflow-auto px-1"><div class="text-neutral-400 text-[13px] text-center py-4">${S.av.started ? '話しかけてください。名乗り3点（社名・目的・商材）を忘れずに。' : '「会話をはじめる」を押してスタート。'}</div></div></div>`)}</div>
      ${S.av.started ? `<div class="mt-3">${card(`<div class="p-4"><div class="text-[12.5px] font-semibold mb-1.5">打ち込みでも送れます</div>
        <div class="flex gap-2"><input id="av_type" placeholder="営業のセリフを入力" class="flex-1 border border-neutral-200 rounded-lg px-3 py-2.5 text-sm">
        <button onclick="RP.avTalkText()" class="${btnG}">送る</button></div></div>`)}</div>` : ''}
      <div class="mt-3">${card(`<div class="p-4"><div class="text-sm font-semibold mb-2">台本レール</div>${railHtml()}</div>`)}</div>
      <div class="mt-3 flex justify-between gap-3">
        <button onclick="RP.avBack()" class="${btnG}">メニュー（他のモード）</button>
        <button onclick="RP.endAvatar()" class="${btnP}">終了して採点</button>
      </div>
    </div>`;
  }

  // ---- ビュー本体（鬼教官の VIEWS.roleplay から呼ばれる）----
  window.viewRoleplay = function () {
    if (S.step === 'history') return viewHistory();
    if (S.step === 'avatar') return viewAvatar();
    if (S.step === 'ai') return viewAi();
    if (S.step === 'rec') return viewRec();
    if (S.step === 'result') return viewResult();
    return viewSetup();
  };

  // ---- 録音（MediaRecorderがあれば実録音・無ければ計測のみ）----
  let mediaRec = null, chunks = [];
  // ---- AIロープレ用（1ターンごとに録音→送信）----
  let aiStream = null, aiRec = null, aiChunks = [];
  function blobB64(blob) { return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(blob); }); }
  // ja-JP の声を性別ヒントで選ぶ（環境で名前が違うので当たれば使う・無ければ既定）。
  function pickVoice(gender) {
    try {
      const all = window.speechSynthesis.getVoices() || [];
      const vs = all.filter(v => /ja[-_]?JP|Japanese|日本/i.test(v.lang + ' ' + v.name));
      if (!vs.length) return null;
      const fem = /(Kyoko|Female|女性|Haruka|Ayumi|Nanami|Sayaka|Mizuki|O-ren|Otome)/i;
      const mal = /(Otoya|Male|男性|Ichiro|Hattori|Daichi|Keita|Ryo)/i;
      if (gender === 'female') { const f = vs.find(v => fem.test(v.name)); if (f) return f; const nm = vs.find(v => !mal.test(v.name)); if (nm) return nm; }
      if (gender === 'male') { const m = vs.find(v => mal.test(v.name)); if (m) return m; }
      return vs[0];
    } catch (e) { return null; }
  }
  function speak(text, opts = {}) {
    try {
      if (!window.speechSynthesis) { if (opts.onend) setTimeout(opts.onend, 400); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP'; u.rate = opts.rate || 1.02;
      const v = pickVoice(opts.gender); if (v) u.voice = v;
      if (opts.onend) u.onend = opts.onend;
      window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
    } catch (e) { if (opts.onend) setTimeout(opts.onend, 400); }
  }
  function scrollLog() { const el = document.getElementById('rp_ailog'); if (el) el.scrollTop = el.scrollHeight; }

  // ---- 顔つき・ハンズフリー（アバター）用 ----
  // お客様（顔・声・UI）。性格の中身はサーバ(persona.mjs)側。
  const PERSONAS = {
    shufu: { key: 'shufu', label: '主婦', hint: '昼間の在宅主婦', gender: 'female', ttsVoice: 'aura-2-izanami-ja',
      idle: '/assets/roleplay/shufu/idle.mp4', talking: '/assets/roleplay/shufu/talking.mp4', poster: '/assets/roleplay/shufu/poster.png', ready: true },
    danna: { key: 'danna', label: '旦那', hint: '休日在宅の夫', gender: 'male', ttsVoice: 'aura-2-fujin-ja',
      idle: '/assets/roleplay/danna/idle.mp4', talking: '/assets/roleplay/danna/talking.mp4', poster: '/assets/roleplay/danna/poster.png', ready: true },
  };
  // 難易度（"強いお客様"はここで選ぶ）
  const DIFFICULTIES = {
    normal: { key: 'normal', label: 'ふつう' },
    hard: { key: 'hard', label: '手強い' },
    boss: { key: 'boss', label: '門前払い' },
  };
  // 商材（シナリオ）
  const PRODUCTS = {
    solar: { key: 'solar', label: '太陽光・蓄電池' },
    ecocute: { key: 'ecocute', label: 'エコキュート・オール電化' },
    shindan: { key: 'shindan', label: '電気の無料診断' },
  };
  let avStream = null, avRec = null, avChunks = [], avCtx = null, avAnalyser = null, avBuf = null;
  let avLoopOn = false, avRaf = null, avRecStart = 0, avLastLoud = 0, avMime = '', avManual = false;
  // 感度は開始時に周囲の雑音を測って自動調整する（固定だと騒音で"まだ喋ってる"と誤認して録りっぱなしになる）。
  let avSpeakTh = 0.05, avSilenceTh = 0.03;
  const SILENCE_MS = 800, REC_MAX_MS = 12000, MIN_REC_MS = 400;
  // ---- ストリーミング文字起こし（Deepgram live）。話しながら認識→止めた瞬間に即返答。失敗時はVADにフォールバック ----
  let dgWs = null, dgProc = null, dgSrc = null, dgGain = null, dgActive = false, dgFinal = '', dgKeepAlive = null;
  // 話し終わりと見なす無音の長さ。短いほど返しが速いが、短すぎると言い切る前に割り込む。
  const DG_ENDPOINT_MS = 400, DG_UTT_MS = 900;
  let avSrcNode = null;   // 現在再生中のTTS音源（WebAudio）。次の発話や終了で止める。
  // ---- 客の声の再生（PCMを届いたそばからWebAudioに並べる）----
  // <audio>+mp3 は「ある程度たまるまで鳴らない」ので、生PCMを直接鳴らして鳴り出しを最速にする。
  // あわせて通りの良い音にする補正（低域カット＋2.8kHz持ち上げ＋音量そろえ）を通す。
  let ttsChainIn = null, ttsCursor = 0, ttsSrcs = [], ttsTail = null, ttsEndTimer = null;
  const TTS_RATE = 24000;
  function ttsChain() {
    if (ttsChainIn && ttsChainIn.context === avCtx) return ttsChainIn;
    const hp = avCtx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 95;          // こもり・ノイズの元を落とす
    const pres = avCtx.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 2800; pres.Q.value = 0.9; pres.gain.value = 4.5;  // 子音の抜け＝声の通り
    // 小声/大声の差をならす（スマホでも聞き取れる）。強い口調でも波形が割れない値を実測で選定。
    const comp = avCtx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    const g = avCtx.createGain(); g.gain.value = 1.25;
    hp.connect(pres); pres.connect(comp); comp.connect(g); g.connect(avCtx.destination);
    ttsChainIn = hp; return hp;
  }
  function ttsReset() {
    try { for (const s of ttsSrcs) { try { s.stop(); } catch (e) {} } } catch (e) {}
    ttsSrcs = []; ttsCursor = 0; ttsTail = null;
    if (ttsEndTimer) { clearTimeout(ttsEndTimer); ttsEndTimer = null; }
  }
  // 受け取ったPCMの断片を並べて鳴らす。断片の境目で16bitが割れるので余りは持ち越す。
  function ttsPush(bytes) {
    if (!avCtx || !bytes || !bytes.length) return 0;
    let buf = bytes;
    if (ttsTail && ttsTail.length) { const j = new Uint8Array(ttsTail.length + bytes.length); j.set(ttsTail, 0); j.set(bytes, ttsTail.length); buf = j; ttsTail = null; }
    const usable = buf.length - (buf.length % 2);
    if (usable < buf.length) ttsTail = buf.slice(usable);
    if (usable <= 0) return 0;
    const dv = new DataView(buf.buffer, buf.byteOffset, usable);
    const n = usable / 2; const f32 = new Float32Array(n);
    for (let i = 0; i < n; i++) f32[i] = dv.getInt16(i * 2, true) / 32768;
    const ab = avCtx.createBuffer(1, n, TTS_RATE); ab.getChannelData(0).set(f32);
    const src = avCtx.createBufferSource(); src.buffer = ab; src.connect(ttsChain());
    const now = avCtx.currentTime;
    if (ttsCursor < now + 0.06) ttsCursor = now + 0.06;   // 足りなくなった時の途切れ防止に少しだけ先を取る
    src.start(ttsCursor); ttsCursor += ab.duration;
    ttsSrcs.push(src); src.onended = () => { const i = ttsSrcs.indexOf(src); if (i >= 0) ttsSrcs.splice(i, 1); };
    return ab.duration;
  }
  // 端末が録れる音声形式を選ぶ（iOS Safari は webm 非対応で mp4 になる。webm決め打ちだと文字起こしが失敗する）。
  function pickRecMime() {
    try {
      const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/aac', 'audio/ogg;codecs=opus', 'audio/ogg'];
      if (window.MediaRecorder && MediaRecorder.isTypeSupported) { for (const c of cands) { if (MediaRecorder.isTypeSupported(c)) return c; } }
    } catch (e) {}
    return '';
  }
  // サーバ(Deepgram)へ渡す拡張子。server.mjs/deepgram の MIME表に合わせる。
  function extForMime(m) { m = m || ''; if (/mp4|m4a|aac/i.test(m)) return 'm4a'; if (/ogg/i.test(m)) return 'ogg'; if (/wav/i.test(m)) return 'wav'; return 'webm'; }
  // iOSは最初のユーザー操作の中で一度発話しないと以後の自動読み上げが無音になる。無音で解錠する。
  function primeSpeech() { try { if (!window.speechSynthesis) return; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'ja-JP'; window.speechSynthesis.speak(u); } catch (e) {} }
  // 本物の声(OpenAI TTS)で喋らせる。<audio>にGETのストリーミングURLを差して、
  // 生成されたそばから鳴らす（待ちを最小化）。iOSは _avInit で <audio> を AudioContext に繋いで解錠済み。
  // 音声が取れないときはブラウザ読み上げにフォールバック。onstart=鳴り出し／onend=鳴り終わり。
  function speakServer(text, opts = {}) {
    const a = document.getElementById('av_audio');
    if (!a) { if (opts.onstart) opts.onstart(); speak(text, { gender: opts.gender, onend: opts.onend }); return; }
    let started = false, done = false, guard = null;
    const finish = () => { if (done) return; done = true; if (guard) clearTimeout(guard); if (opts.onend) opts.onend(); };
    const fallback = () => { if (started || done) return; if (guard) clearTimeout(guard); if (opts.onstart) opts.onstart(); speak(text, { gender: opts.gender, onend: finish }); };
    a.onplaying = () => { if (!started) { started = true; if (guard) clearTimeout(guard); if (opts.onstart) opts.onstart(); } };
    a.onended = finish;
    a.onerror = () => { if (started) finish(); else fallback(); };
    // 保険：音声が鳴り出しも失敗もせず固まった時、会話を止めないでブラウザ読み上げに切替える。
    guard = setTimeout(() => { if (!started && !done) fallback(); }, 4500);
    try {
      a.src = '/api/roleplay/tts?voice=' + encodeURIComponent(opts.voice || 'aura-2-izanami-ja') + '&text=' + encodeURIComponent(text);
      const pr = a.play(); if (pr && pr.catch) pr.catch(() => fallback());
    } catch (e) { fallback(); }
  }
  window.RP = {
    set(k, v) { S[k] = v; },
    setType(t) { S.ctype = t; render(); },
    tab(step) { S.step = step === 'history' ? 'history' : 'setup'; render(); window.scrollTo(0, 0); },
    start() {
      S.step = 'rec'; S.recSec = 0; render(); window.scrollTo(0, 0);
      S.timer = setInterval(() => { S.recSec++; const m = String(Math.floor(S.recSec / 60)).padStart(2, '0'), s = String(S.recSec % 60).padStart(2, '0'); const t = document.getElementById('rp_timer'); if (t) t.textContent = `${m}:${s}`; }, 1000);
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ audio: true }).then(st => { try { mediaRec = new MediaRecorder(st); chunks = []; mediaRec.ondataavailable = e => chunks.push(e.data); mediaRec.start(); } catch (e) {} }).catch(() => {});
      }
    },
    stop() {
      if (S.timer) { clearInterval(S.timer); S.timer = null; }
      try { if (mediaRec && mediaRec.state !== 'inactive') mediaRec.stop(); } catch (e) {}
      const after = document.getElementById('rp_after');
      if (after) after.innerHTML = `<div class="mt-4 pt-4 border-t border-[#E8EFEA]"><div class="text-sm font-semibold mb-2">文字起こしを採点</div>
        <p class="text-neutral-500 text-[12.5px] mb-2">本番は録音を自動で文字起こしします。ここではサンプル、または実際の文字起こしを貼り付けて採点します（「営業:」「客:」で話者を分けると精度が上がります）。</p>
        <textarea id="rp_tr" placeholder="ここに文字起こしを貼り付け" class="w-full border border-neutral-200 rounded-lg px-3 py-2.5 text-sm min-h-[120px]"></textarea>
        <div class="flex gap-2.5 mt-2.5"><button onclick="RP.scoreSample()" class="${btnG}">サンプルで採点</button><button onclick="RP.scorePaste()" class="${btnP}">この文字起こしで採点</button></div></div>`;
      after && after.scrollIntoView({ behavior: 'smooth' });
    },
    scoreSample() { S.transcript = SAMPLE; S.result = score(SAMPLE); S.step = 'result'; render(); window.scrollTo(0, 0); RP._loadFeedback(); },
    scorePaste() { const el = document.getElementById('rp_tr'); const t = (el && el.value.trim()) || SAMPLE; S.transcript = t; S.result = score(t); S.step = 'result'; render(); window.scrollTo(0, 0); RP._loadFeedback(); },
    save() { const h = hist(); h.push({ rep: S.rep, partner: S.partner, ctype: S.ctype, met: S.result.met, pass: S.result.pass }); localStorage.setItem(KEY, JSON.stringify(h)); S.step = 'history'; render(); window.scrollTo(0, 0); },
    // ロープレ道場を開いたら即・顔つき会話を開始する（設定画面を挟まない）。
    // マイク解錠は「ロープレ道場」タップのユーザー操作で成立する。他モードはメニューから。
    reset() {
      RP._avTeardown();
      const p = PERSONAS.shufu;
      const cur = S.av || {};
      const drill = takeDrill();
      S.av = { persona: p.key, difficulty: (drill && drill.difficulty) || cur.difficulty || 'normal', product: cur.product || 'solar',
        turns: [], state: 'idle', started: false, note: '', hint: hintOn(), drill: drill || null };
      S.step = 'avatar';
    },

    // ---- 顔つき・ハンズフリー会話（アバター）----
    startAvatar(personaKey) {
      RP._avTeardown();
      const p = PERSONAS[personaKey] || PERSONAS.shufu;
      if (!p.ready) { RP._avNote(p.label + 'は準備中です。'); return; }
      const cur = S.av || {};
      S.av = { persona: p.key, difficulty: cur.difficulty || 'normal', product: cur.product || 'solar', turns: [], state: 'idle', started: false, note: '', hint: hintOn() };
      S.step = 'avatar'; render(); window.scrollTo(0, 0);
    },
    // 1回押したら会話開始。この操作の中でマイク・音声を解錠し、以後はハンズフリーで続く。
    avStart() {
      if (S.av.started) return;
      S.av.started = true; S.av.state = 'idle'; render(); window.scrollTo(0, 0);
      try { ['av_idle', 'av_talk'].forEach(id => { const v = document.getElementById(id); if (v) { v.muted = true; const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } }); } catch (e) {}
      try { window.speechSynthesis && window.speechSynthesis.getVoices(); } catch (e) {}
      primeSpeech();
      setTimeout(() => RP._avInit(), 120);
    },
    setPersona(key) { RP.startAvatar(key); },   // 顔が変わるので作り直し
    setDifficulty(key) {
      if (!DIFFICULTIES[key] || S.av.difficulty === key) return;
      S.av.difficulty = key; S.av.turns = [];
      RP._avRenderChips(); RP._avRenderLog(); RP._avNote('難易度：' + DIFFICULTIES[key].label + '（会話をリセット）');
    },
    setProduct(key) {
      if (!PRODUCTS[key] || S.av.product === key) return;
      S.av.product = key; S.av.turns = [];
      RP._avRenderChips(); RP._avRenderLog(); RP._avNote('商材：' + PRODUCTS[key].label + '（会話をリセット）');
    },
    _avRenderChips() { const el = document.getElementById('av_sel'); if (el) el.innerHTML = avRowsHtml(); },
    async _avInit() {
      RP._avStatus();
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { RP._avNote('この端末はマイクに対応していません。下の入力欄で会話できます。'); return; }
      try { avStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (e) { RP._avNote('マイクが使えません。下の入力欄で会話できます。'); return; }
      // AudioContext（マイク解析＋<audio>再生の解錠に共用）
      try {
        avCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (avCtx.state === 'suspended') { try { await avCtx.resume(); } catch (e) {} }
        try { const a = document.getElementById('av_audio'); if (a && avCtx.createMediaElementSource) { avCtx.createMediaElementSource(a).connect(avCtx.destination); } } catch (e) {}
      } catch (e) {}
      // まずストリーミング（話しながら認識→止めた瞬間に返答）を試す。繋がればそれで進む。
      const streamOk = await RP._startStream();
      if (streamOk) { S.av.state = 'listening'; RP._avNote(''); RP._avStatus(); return; }
      // フォールバック：VAD＋録音バッチ（周囲雑音で感度を自動調整）。
      if (!window.MediaRecorder) { RP._avNote('この端末は録音に対応していません。下の入力欄で会話できます。'); return; }
      avMime = pickRecMime();
      try {
        if (!avCtx) { avCtx = new (window.AudioContext || window.webkitAudioContext)(); if (avCtx.state === 'suspended') { try { await avCtx.resume(); } catch (e) {} } }
        const src = avCtx.createMediaStreamSource(avStream);
        avAnalyser = avCtx.createAnalyser(); avAnalyser.fftSize = 512;
        src.connect(avAnalyser); avBuf = new Uint8Array(avAnalyser.fftSize);
      } catch (e) { RP._avNote('音声の解析を開始できませんでした。「話す」ボタンで会話できます。'); }
      try {
        if (avAnalyser) {
          const samples = []; const t0 = Date.now();
          while (Date.now() - t0 < 420) {
            avAnalyser.getByteTimeDomainData(avBuf);
            let s = 0; for (let i = 0; i < avBuf.length; i++) { const v = (avBuf[i] - 128) / 128; s += v * v; }
            samples.push(Math.sqrt(s / avBuf.length));
            await new Promise(r => setTimeout(r, 25));
          }
          samples.sort((a, b) => a - b);
          const noise = samples[Math.floor(samples.length / 2)] || 0.01;   // 中央値＝環境ノイズ
          avSpeakTh = Math.min(0.12, Math.max(0.03, noise * 3));
          avSilenceTh = Math.min(0.08, Math.max(0.018, noise * 1.8));
        }
      } catch (e) {}
      S.av.state = 'listening'; RP._avNote(''); RP._avStatus();
      avLoopOn = true; RP._avLoop();
    },
    // ---- ストリーミング（Deepgram live）----
    async _startStream() {
      try {
        if (!window.WebSocket || !avCtx || !avStream) return false;
        const tj = await (await fetch('/api/roleplay/stt-token', { method: 'POST' })).json().catch(() => null);
        if (!tj || !tj.ok || !tj.access_token) return false;
        const rate = Math.round(avCtx.sampleRate || 48000);
        const qp = 'model=nova-2&language=ja&encoding=linear16&sample_rate=' + rate + '&channels=1&interim_results=true&smart_format=true&punctuate=true&endpointing=' + DG_ENDPOINT_MS + '&utterance_end_ms=' + DG_UTT_MS + '&vad_events=true';
        const url = 'wss://api.deepgram.com/v1/listen?' + qp + '&access_token=' + encodeURIComponent(tj.access_token);
        const ws = new WebSocket(url); ws.binaryType = 'arraybuffer';
        dgFinal = '';
        const opened = await new Promise(resolve => {
          let settled = false;
          const to = setTimeout(() => { if (!settled) { settled = true; resolve(false); } }, 4000);
          ws.onopen = () => { if (settled) return; settled = true; clearTimeout(to); resolve(true); };
          ws.onerror = () => { if (settled) return; settled = true; clearTimeout(to); resolve(false); };
          ws.onclose = () => { if (settled) return; settled = true; clearTimeout(to); resolve(false); };
        });
        if (!opened) { try { ws.close(); } catch (e) {} return false; }
        dgWs = ws; dgActive = true;
        ws.onmessage = ev => RP._dgOnMessage(ev);
        ws.onerror = () => {};
        ws.onclose = () => { dgActive = false; };
        RP._dgStartCapture();
        // 客が喋っている間などは音声を送らないので、切れないようKeepAliveを送る。
        dgKeepAlive = setInterval(() => { try { if (dgWs && dgWs.readyState === 1 && S.av.state !== 'listening') dgWs.send(JSON.stringify({ type: 'KeepAlive' })); } catch (e) {} }, 5000);
        return true;
      } catch (e) { return false; }
    },
    _dgStartCapture() {
      try {
        dgSrc = avCtx.createMediaStreamSource(avStream);
        dgProc = avCtx.createScriptProcessor ? avCtx.createScriptProcessor(4096, 1, 1) : avCtx.createJavaScriptNode(4096, 1, 1);
        dgGain = avCtx.createGain(); dgGain.gain.value = 0;   // 無音でdestinationへ（processorを動かすため）
        dgProc.onaudioprocess = (e) => {
          if (!dgWs || dgWs.readyState !== 1) return;
          if (S.av.state !== 'listening') return;             // 考え中/客の発話中は送らない＝エコー防止
          const f32 = e.inputBuffer.getChannelData(0);
          const i16 = new Int16Array(f32.length);
          for (let i = 0; i < f32.length; i++) { let s = f32[i]; s = s < -1 ? -1 : s > 1 ? 1 : s; i16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF; }
          try { dgWs.send(i16.buffer); } catch (er) {}
        };
        dgSrc.connect(dgProc); dgProc.connect(dgGain); dgGain.connect(avCtx.destination);
      } catch (e) {}
    },
    _dgOnMessage(ev) {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'Results') {
        if (S.av.state !== 'listening') return;               // 処理中/発話中の結果は無視
        const alt = m.channel && m.channel.alternatives && m.channel.alternatives[0];
        const tr = (alt && alt.transcript || '').trim();
        if (m.is_final) { if (tr) dgFinal = (dgFinal + ' ' + tr).trim(); RP._dgLive(dgFinal); }
        else { RP._dgLive((dgFinal + ' ' + tr).trim()); }
        if (m.speech_final) RP._dgTurnEnd();
      } else if (m.type === 'UtteranceEnd') {
        if (S.av.state === 'listening') RP._dgTurnEnd();
      }
    },
    _dgLive(t) { const el = document.getElementById('av_status'); if (el && S.av.state === 'listening') el.textContent = t ? ('聞き取り中… ' + t.slice(-40)) : 'どうぞ話しかけてください（聞いています）'; },
    _dgTurnEnd() {
      const text = (dgFinal || '').trim(); dgFinal = '';
      if (!text || text.length < 2) { RP._dgLive(''); return; }
      RP._avReply(text);   // processing→speaking→listening。listening外では音声を送らない。
    },
    _dgTeardown() {
      try { if (dgKeepAlive) clearInterval(dgKeepAlive); } catch (e) {} dgKeepAlive = null;
      try { if (dgProc) { dgProc.disconnect(); dgProc.onaudioprocess = null; } } catch (e) {} dgProc = null;
      try { if (dgGain) dgGain.disconnect(); } catch (e) {} dgGain = null;
      try { if (dgSrc) dgSrc.disconnect(); } catch (e) {} dgSrc = null;
      try { if (dgWs) { if (dgWs.readyState === 1) dgWs.send(JSON.stringify({ type: 'CloseStream' })); dgWs.close(); } } catch (e) {} dgWs = null;
      dgActive = false; dgFinal = '';
    },
    _avLoop() {
      if (!avLoopOn) return;
      let rms = 0;
      try { avAnalyser.getByteTimeDomainData(avBuf); let s = 0; for (let i = 0; i < avBuf.length; i++) { const v = (avBuf[i] - 128) / 128; s += v * v; } rms = Math.sqrt(s / avBuf.length); } catch (e) {}
      const now = Date.now();
      if (S.av.state === 'listening') {
        if (rms > avSpeakTh) RP._avStartRec();
      } else if (S.av.state === 'recording') {
        if (rms > avSilenceTh) avLastLoud = now;
        if (!avManual && now - avRecStart > MIN_REC_MS && now - avLastLoud > SILENCE_MS) RP._avStopRec();
        else if (now - avRecStart > REC_MAX_MS) RP._avStopRec();   // 手動でも安全上限で止める
      }
      avRaf = setTimeout(() => RP._avLoop(), 60);
    },
    _avStartRec() {
      try {
        avRec = avMime ? new MediaRecorder(avStream, { mimeType: avMime }) : new MediaRecorder(avStream);
        avChunks = [];
        avRec.ondataavailable = e => { if (e.data && e.data.size) avChunks.push(e.data); };
        avRec.onstop = () => RP._avProcess();
        avRec.start(); S.av.state = 'recording'; avRecStart = Date.now(); avLastLoud = Date.now(); RP._avStatus();
      } catch (e) { S.av.state = 'listening'; }
    },
    _avStopRec() {
      if (S.av.state !== 'recording') return;
      S.av.state = 'processing'; RP._avStatus();
      try { avRec.stop(); } catch (e) { S.av.state = 'listening'; RP._avStatus(); }
    },
    avManualToggle() {
      if (dgActive) { RP._avNote('そのまま話しかけてください（自動で聞き取っています）。'); return; }
      if (!avStream) { RP._avNote('マイクが使えません。下の入力欄で会話できます。'); return; }
      if (S.av.state === 'speaking' || S.av.state === 'processing') return;
      if (S.av.state === 'recording') { avManual = false; RP._avStopRec(); }
      else { avManual = true; RP._avStartRec(); }
    },
    async _avProcess() {
      avManual = false;
      try {
        const mt = (avRec && avRec.mimeType) || avMime || 'audio/webm';
        const blob = new Blob(avChunks, { type: mt });
        if (blob.size < 2500) { S.av.state = 'listening'; RP._avStatus(); return; }   // ノイズ/短すぎ
        const b64 = await blobB64(blob);
        const r = await fetch('/api/roleplay/stt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio: b64, ext: extForMime(mt) }) });
        const j = await r.json();
        const text = ((j && j.ok && j.text) || '').trim();
        if (!text || text.length < 2) { S.av.state = 'listening'; RP._avNote('うまく聞き取れませんでした。もう一度どうぞ。'); RP._avStatus(); return; }
        RP._avNote('');
        await RP._avReply(text);
      } catch (e) { S.av.state = 'listening'; RP._avStatus(); }
    },
    async _avReply(salesLine) {
      RP._avClearHint();
      S.av.turns.push({ role: 'sales', text: salesLine }); RP._avRenderLog();
      S.av.state = 'processing'; RP._avStatus();
      const history = S.av.turns.slice(0, -1).map(t => ({ role: t.role, text: t.text }));
      const pv = PERSONAS[S.av.persona] || PERSONAS.shufu;
      // まず1往復版（返答と声が同じストリームで来る＝待ちが最短）。使えなければ従来の2往復へ。
      if (await RP._avSayStream(pv, history, salesLine)) return;
      let reply = '';
      try {
        const r = await fetch('/api/roleplay/reply', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ persona: S.av.persona, difficulty: S.av.difficulty, product: S.av.product, history, salesText: salesLine,
            drill: S.av.drill ? S.av.drill.customerRule : undefined }) });
        const j = await r.json();
        reply = ((j && j.ok && j.reply) || '').trim();
      } catch (e) {}
      if (!reply) { S.av.note = 'お客様の返答を作れませんでした（AIお客様が未設定かも）。'; RP._avNote(S.av.note); S.av.state = 'listening'; RP._avStatus(); return; }
      S.av.turns.push({ role: 'customer', text: reply }); RP._avRenderLog();
      RP._avHint(reply);
      const p = PERSONAS[S.av.persona] || PERSONAS.shufu;
      S.av.state = 'processing'; RP._avStatus();   // 声を用意する間は「考え中」
      speakServer(reply, {
        voice: p.ttsVoice, gender: p.gender,
        onstart: () => { S.av.state = 'speaking'; RP._avShowTalking(true); RP._avStatus(); },
        onend: () => { RP._avShowTalking(false); if (S.av.state === 'speaking') { S.av.state = 'listening'; RP._avStatus(); } },
      });
    },
    /* 返答生成と声を1本のストリームで受ける。1文できた時点で鳴り始めるので待ちが短い。
       枠組み＝[1byte種別][4byte長さ][中身]。使えない時は false を返して従来経路に任せる。 */
    async _avSayStream(p, history, salesLine) {
      if (!avCtx || !window.fetch || !window.TextDecoder) return false;
      let r;
      try {
        r = await fetch('/api/roleplay/say', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ persona: S.av.persona, difficulty: S.av.difficulty, product: S.av.product, history, salesText: salesLine, voice: p.ttsVoice,
            drill: S.av.drill ? S.av.drill.customerRule : undefined }) });
      } catch (e) { return false; }
      if (!r.ok || !r.body || !r.body.getReader) return false;
      if ((r.headers.get('content-type') || '').indexOf('octet-stream') < 0) return false;   // JSONで返ってきた＝未設定など
      ttsReset();
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = new Uint8Array(0), text = '', audioAny = false, started = false, tIdx = -1;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          if (value && value.length) { const j = new Uint8Array(buf.length + value.length); j.set(buf, 0); j.set(value, buf.length); buf = j; }
          for (;;) {
            if (buf.length < 5) break;
            const type = buf[0], len = ((buf[1] << 24) | (buf[2] << 16) | (buf[3] << 8) | buf[4]) >>> 0;
            if (buf.length < 5 + len) break;
            const payload = buf.slice(5, 5 + len); buf = buf.slice(5 + len);
            if (type === 2) {
              if (ttsPush(payload) > 0 && !started) { started = audioAny = true; S.av.state = 'speaking'; RP._avShowTalking(true); RP._avStatus(); }
              else if (started) audioAny = true;
            } else if (type === 1) {
              let o = null; try { o = JSON.parse(dec.decode(payload)); } catch (e) {}
              const s = (o && o.sentence) || '';
              if (s) {
                text += s;
                if (tIdx < 0) { S.av.turns.push({ role: 'customer', text: s }); tIdx = S.av.turns.length - 1; }
                else S.av.turns[tIdx].text = text;
                RP._avRenderLog();
              }
            }
          }
        }
      } catch (e) {}
      text = text.trim();
      if (!text) { ttsReset(); if (tIdx >= 0) S.av.turns.splice(tIdx, 1); return false; }
      RP._avHint(text);
      if (!audioAny) {   // 文字は出たが声が作れなかった。会話を止めずブラウザ読み上げでつなぐ。
        S.av.state = 'speaking'; RP._avShowTalking(true); RP._avStatus();
        speak(text, { gender: p.gender, onend: () => { RP._avShowTalking(false); if (S.av.state === 'speaking') { S.av.state = 'listening'; RP._avStatus(); } } });
        return true;
      }
      // 鳴り終わる時刻はスケジュール済みなので、そこに合わせて聞き取りへ戻す。
      const wait = Math.max(0, (ttsCursor - avCtx.currentTime) * 1000) + 140;
      if (ttsEndTimer) clearTimeout(ttsEndTimer);
      ttsEndTimer = setTimeout(() => { RP._avShowTalking(false); if (S.av.state === 'speaking') { S.av.state = 'listening'; RP._avStatus(); } }, wait);
      return true;
    },
    avTalkText() {
      const el = document.getElementById('av_type'); const t = el && el.value.trim();
      if (!t || S.av.state === 'processing' || S.av.state === 'speaking') return; if (el) el.value = '';
      RP._avReply(t);
    },
    _avShowTalking(on) {
      const t = document.getElementById('av_talk'); if (!t) return;
      t.style.opacity = on ? '1' : '0';
      // 両動画は最初から再生しっぱなし（隠れている間もmutedループ）。表示時に頭出しだけする。
      if (on) { try { t.currentTime = 0; const pr = t.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {} }
    },
    _avStatus() {
      const el = document.getElementById('av_status');
      const m = { idle: '準備中…', listening: 'どうぞ話しかけてください（聞いています）', recording: '聞き取り中…（話し終わったら少し待つ）', processing: '…考え中', speaking: 'お客様が話しています' };
      if (el) el.textContent = m[S.av.state] || '';
      const btn = document.getElementById('av_talkbtn');
      if (btn) {
        const rec = S.av.state === 'recording', busy = S.av.state === 'processing' || S.av.state === 'speaking';
        btn.textContent = rec ? '■ 話し終わったらタップ' : '話す（押して録音）';
        btn.className = 'px-6 py-3 rounded-xl ' + (rec ? 'bg-rose-600' : 'bg-emerald-600') + ' text-white font-bold text-sm' + (busy ? ' opacity-60' : '');
        btn.disabled = busy;
      }
    },
    _avNote(msg) { S.av.note = msg || ''; const el = document.getElementById('av_note'); if (el) el.textContent = S.av.note; },
    // 客の返事が「断り」なら、その型と切り返しの一言をその場で出す（判定は決定論の辞書＝待ち時間ゼロ）。
    _avHint(text) {
      const el = document.getElementById('av_hint'); if (!el) return;
      if (!S.av.hint) { el.innerHTML = ''; return; }
      const o = detectOut(text); if (!o) { el.innerHTML = ''; return; }
      const w = WORTH[o.worth] || WORTH.press;
      const esc = x => String(x).replace(/</g, '&lt;');
      el.innerHTML = `<div class="rounded-xl border ${w.cls} px-3 py-2 text-left">
        <div class="text-[12px] font-semibold mb-0.5">アウト：${esc(o.label)}<span class="ml-1.5 font-bold">［${esc(w.label)}］</span></div>
        <div class="text-[11.5px] mb-1" style="opacity:.85">${esc(o.why)}</div>
        <div class="text-[12.5px]"><b>${o.worth === 'stop' ? 'ここは' : '切り返し'}：</b>${esc(o.rail)}</div>
      </div>`;
    },
    _avClearHint() { const el = document.getElementById('av_hint'); if (el) el.innerHTML = ''; },
    clearDrill() { S.av.drill = null; render(); window.scrollTo(0, 0); },
    avToggleHint() {
      S.av.hint = !S.av.hint;
      try { localStorage.setItem(HINT_KEY, S.av.hint ? 'on' : 'off'); } catch (e) {}
      const b = document.getElementById('av_hintbtn');
      if (b) b.textContent = S.av.hint ? '切り返しヒント：ON' : '切り返しヒント：OFF';
      if (!S.av.hint) RP._avClearHint();
      else { const last = [...S.av.turns].reverse().find(t => t.role === 'customer'); if (last) RP._avHint(last.text); }
    },
    _avRenderLog() {
      const el = document.getElementById('av_log'); if (!el) return;
      el.innerHTML = S.av.turns.length ? S.av.turns.map(t => bubble(t.role, t.text)).join('')
        : '<div class="text-neutral-400 text-[13px] text-center py-4">玄関先の第一声からどうぞ。名乗り3点（社名・目的・商材）を忘れずに。</div>';
      el.scrollTop = el.scrollHeight;
    },
    _avTeardown() {
      avLoopOn = false; avManual = false; try { clearTimeout(avRaf); } catch (e) {}
      RP._dgTeardown();
      ttsReset(); ttsChainIn = null;
      try { if (avSrcNode) avSrcNode.stop(); } catch (e) {} avSrcNode = null;
      try { const a = document.getElementById('av_audio'); if (a) { a.pause(); a.removeAttribute('src'); a.load(); } } catch (e) {}
      try { if (avRec && avRec.state !== 'inactive') avRec.stop(); } catch (e) {}
      try { if (avStream) avStream.getTracks().forEach(t => t.stop()); } catch (e) {} avStream = null;
      try { if (avCtx) avCtx.close(); } catch (e) {} avCtx = null;
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    },
    avBack() { RP._avTeardown(); S.step = 'setup'; render(); window.scrollTo(0, 0); },
    endAvatar() {
      RP._avTeardown();
      const t = S.av.turns.map(x => (x.role === 'sales' ? '営業: ' : '客: ') + x.text).join('\n');
      S.transcript = t || SAMPLE; S.result = score(S.transcript); S.step = 'result'; render(); window.scrollTo(0, 0);
      RP._loadFeedback();
    },

    // ---- AIお客様とのロープレ ----
    async startAi() {
      S.ai = { turns: [], recording: false, busy: false, note: '' };
      S.step = 'ai'; render(); window.scrollTo(0, 0);
      try { if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) aiStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (e) { aiStream = null; S.ai.note = 'マイクが使えないため、下の入力欄から打ち込みで進めてください。'; render(); }
    },
    talk() {
      if (S.ai.busy) return;
      if (!aiStream) { S.ai.note = 'マイクが使えません。下の入力欄から打ち込んでください。'; render(); return; }
      if (!S.ai.recording) {
        try {
          { const m = pickRecMime(); aiRec = m ? new MediaRecorder(aiStream, { mimeType: m }) : new MediaRecorder(aiStream); } aiChunks = [];
          aiRec.ondataavailable = e => { if (e.data && e.data.size) aiChunks.push(e.data); };
          aiRec.onstop = () => { RP._sttThenReply(); };
          aiRec.start(); S.ai.recording = true; S.ai.note = ''; render();
        } catch (e) { S.ai.note = '録音を開始できませんでした。打ち込みで進めてください。'; render(); }
      } else {
        S.ai.recording = false; S.ai.busy = true; render();   // onstop → _sttThenReply
        try { aiRec.stop(); } catch (e) { S.ai.busy = false; render(); }
      }
    },
    async _sttThenReply() {
      try {
        const mt = (aiRec && aiRec.mimeType) || 'audio/webm';
        const blob = new Blob(aiChunks, { type: mt });
        const b64 = await blobB64(blob);
        const r = await fetch('/api/roleplay/stt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio: b64, ext: extForMime(mt) }) });
        const j = await r.json();
        const text = ((j && j.ok && j.text) || '').trim();
        if (!text) { S.ai.busy = false; S.ai.note = '聞き取れませんでした。もう一度話すか、打ち込んでください。'; render(); return; }
        await RP._advance(text);
      } catch (e) { S.ai.busy = false; S.ai.note = '通信に失敗しました。'; render(); }
    },
    talkText() {
      const el = document.getElementById('rp_aitype'); const t = el && el.value.trim();
      if (!t || S.ai.busy) return; if (el) el.value = '';
      RP._advance(t);
    },
    async _advance(salesLine) {
      S.ai.turns.push({ role: 'sales', text: salesLine }); S.ai.busy = true; S.ai.note = ''; render(); scrollLog();
      try {
        const history = S.ai.turns.slice(0, -1).map(t => ({ role: t.role, text: t.text }));
        const r = await fetch('/api/roleplay/reply', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ctype: S.ctype, history, salesText: salesLine }) });
        const j = await r.json();
        const reply = ((j && j.ok && j.reply) || '').trim();
        if (reply) { S.ai.turns.push({ role: 'customer', text: reply }); speak(reply); }
        else S.ai.note = 'お客様の返答を作れませんでした（AIお客様が未設定かもしれません）。';
      } catch (e) { S.ai.note = '通信に失敗しました。'; }
      S.ai.busy = false; render(); scrollLog();
    },
    endAi() {
      try { if (aiStream) aiStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      aiStream = null;
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
      const t = S.ai.turns.map(x => (x.role === 'sales' ? '営業: ' : '客: ') + x.text).join('\n');
      S.transcript = t || SAMPLE; S.result = score(S.transcript); S.step = 'result'; render(); window.scrollTo(0, 0);
    },

    // 録音の文字起こしから講評（できていない点/練習/ヒアリング力）を取得して結果画面に出す。参考値。
    async _loadFeedback() {
      const el = document.getElementById('rp_fb'); if (!el) return;
      if (!S.transcript || S.transcript === SAMPLE) { el.innerHTML = '<span class="text-neutral-400">サンプルのため講評は省略します。実際の会話で出ます。</span>'; return; }
      let d;
      try { d = await (await fetch('/api/roleplay/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript: S.transcript }) })).json(); }
      catch (e) { el.innerHTML = '<span class="text-neutral-400">講評を取得できませんでした。</span>'; return; }
      if (!d || !d.ok) { el.innerHTML = '<span class="text-neutral-400">' + ((d && d.error) || '講評を生成できませんでした。') + '</span>'; return; }
      const list = (title, arr, cls) => (arr && arr.length) ? `<div class="mb-2.5"><div class="text-[12.5px] font-semibold ${cls} mb-1">${title}</div><ul class="list-disc pl-5 text-[13px] text-neutral-700 space-y-0.5">${arr.map(x => `<li>${String(x).replace(/</g, '&lt;')}</li>`).join('')}</ul></div>` : '';
      // アウト（断り）の扱い：型／切り返したか／粘る価値。効率に直結するのでヒアリングの前に出す。
      const esc = x => String(x).replace(/</g, '&lt;');
      const vcls = { '粘る余地あり': 'bg-emerald-50 text-emerald-700 border-emerald-200', '1回だけ粘る': 'bg-amber-50 text-amber-700 border-amber-200', '引くべき': 'bg-rose-50 text-rose-700 border-rose-200' };
      const outsHtml = (d.outs && d.outs.length)
        ? `<div class="mb-3"><div class="text-[12.5px] font-semibold text-neutral-700 mb-1.5">アウト（断り）の扱い</div>
            ${d.outs.map(o => `<div class="rounded-xl border ${vcls[o.verdict] || vcls['粘る余地あり']} px-3 py-2 mb-1.5">
              <div class="text-[12px] font-semibold mb-0.5">${esc(o.type)}<span class="ml-1.5 font-bold">［${esc(o.verdict)}］</span>${o.handled ? '' : `<span class="ml-1.5 text-[11px]">${o.verdict === '引くべき' ? '引けていない' : '切り返せていない'}</span>`}</div>
              <div class="text-[11.5px] mb-1" style="opacity:.85">客：「${esc(o.quote)}」</div>
              <div class="text-[12.5px]"><b>${o.verdict === '引くべき' ? 'ここは' : '言うべきだった'}：</b>${esc(o.better)}</div>
            </div>`).join('')}
            ${d.outAdvice ? `<div class="text-[12.5px] text-neutral-700 mt-1">${esc(d.outAdvice)}</div>` : ''}
          </div>`
        : '';
      el.innerHTML =
        (d.summary ? `<div class="text-[13.5px] text-neutral-800 mb-3">${String(d.summary).replace(/</g, '&lt;')}</div>` : '')
        + outsHtml
        + list('ヒアリング力で伸ばす', d.hearing, 'text-emerald-700')
        + list('できていない・弱い点', d.notDone, 'text-rose-600')
        + list('次に練習すること', d.practice, 'text-amber-700')
        + list('できていた点', d.good, 'text-neutral-500')
        + '<div class="text-[10.5px] text-neutral-400 mt-1">※ AIによる参考講評。合否の確定は上のチェックが正本です。</div>';
    },

    _score: score, // テスト用
  };
})();
