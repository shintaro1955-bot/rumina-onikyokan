/* ============================================================
   ロープレ講評（録音の文字起こしから、伸ばすポイントを抜粋）
   ・できていない点／次に練習すべき点／ヒアリング力で伸ばす点を抽出。
   ・ヒアリング力を最重視（質問で引き出せているか・傾聴・一方通行でないか）。
   ・正直表示の一線：これは**参考**。合否の確定判定は決定論(roleplay.js)が正本。
   ============================================================ */
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
// 速さ優先（結果画面で待たせない）。深く見たいときは env で sonnet に。
const MODEL = process.env.RP_FEEDBACK_MODEL || 'claude-haiku-4-5-20251001';
const URL = 'https://api.anthropic.com/v1/messages';

export const ready = () => !!API_KEY;

const SYSTEM = [
  'あなたは訪問販売のトップ営業を育てる「鬼教官」。玄関先ロープレの文字起こしを見て、営業マン（「営業:」の発話）だけを評価します。',
  '評価の物差しは「八賀式トークロジック（基本トークフロー）」の6局面：',
  '①冒頭フック（開口10秒で電気代/無料診断/明細を刺して質問し、相手に喋らせる）',
  '②問題提起（値上げ・時間帯単価・燃料費調整などの不利益を"相手の口から"言わせて危機感を共有）',
  '③明細ドライブ（"売る"でなく"見る"。明細を30秒見せてもらう合意を取り警戒を下げる）',
  '④価値提示（補助金の"今だけ"・創蓄で前傾させる）',
  '⑤切り返し（断られても最低1回「電気代だけ確認しても？」で粘る）',
  '⑥2択クロージング（A/Bの二択で日程を置く）',
  '基本思想：売り込まない。気づきを渡して相手の口から課題を言わせる。断りは入口。最後は二択で日程を置く。',
  '最重視は「ヒアリング力」＝②問題提起と③明細ドライブ（相手に喋らせ、明細を見せてもらう所）。質問で引き出せているか／相手の返答を受けてつないでいるか／一方的に説明していないか。',
  '',
  '【アウト（断り）の見方】断りは入口だが、"粘ってよい断り"と"引くべき断り"がある。取り違えが一番の時間のロス。',
  '・粘る余地あり＝「間に合ってます」等の反射の断り／「忙しい」／「もう付いている・他社と契約済み」／「高い・お金がない」。用件がまだ伝わっていないか、明細に戻せば続く。ここで引くのが最ももったいない。',
  '・1回だけ粘る＝「訪問販売はお断り」／「興味がない」。名乗り直しか気づきを1つ渡して反応を見て、変わらなければ引く。',
  '・引くべき＝①「帰ってください」「お断りします」「二度と来ないで」など契約しない意思がはっきり示された場合 ②賃貸・持ち家でないなど設置条件を満たさない場合。①は特定商取引法で再勧誘が禁止されており、粘ること自体が誤り（効率ではなく法令の線）。②は粘っても数字にならないので時間を次の家に使う。',
  '引くべき断りに営業が粘っていたら、それは明確に指摘する。逆に粘る余地のある断りで即引いていたら、そこが一番の損失として指摘する。',
  '人格否定はしない。抽象論（「もっと頑張る」等）は禁止。どの局面ができていて どこが抜けているかを、実際のセリフに即して、次にすぐやれる具体で書く。各項目は短い1文。',
].join('\n');

const SCHEMA = {
  type: 'object',
  properties: {
    notDone: { type: 'array', items: { type: 'string' }, description: '録音の中でできていない・弱かった点（具体・2〜4個）' },
    practice: { type: 'array', items: { type: 'string' }, description: '次に練習すべき具体アクション（2〜4個）' },
    hearing: { type: 'array', items: { type: 'string' }, description: 'ヒアリング力で伸ばす点（具体・2〜3個）' },
    good: { type: 'array', items: { type: 'string' }, description: 'できていた点（あれば1〜2個・無ければ空配列）' },
    outs: {
      type: 'array',
      description: '客が断った場面ごとの分析（最大4件・断りが無ければ空配列）',
      items: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: '客の断りのセリフ（短く引用）' },
          type: { type: 'string', description: '断りの型（反射の断り／時間がない／決裁者が不在／訪問販売お断り／もう付いている／賃貸・持ち家でない／お金がない／興味がない／明確な拒絶）' },
          handled: { type: 'boolean', description: 'この断りに適切に対応できたか。粘るべき断りで粘れたら true、引くべき断りで引けたら true。粘るべき所で即引いた／引くべき所で粘り続けた場合は false' },
          better: { type: 'string', description: 'その場で言うべきだった最短の一言（実際に口に出せるセリフ）。引くべき断りなら引き方を書く' },
          verdict: { type: 'string', enum: ['粘る余地あり', '1回だけ粘る', '引くべき'], description: '粘る価値の判定' },
        },
        required: ['quote', 'type', 'handled', 'better', 'verdict'],
        additionalProperties: false,
      },
    },
    outAdvice: { type: 'string', description: '時間効率の総括。どこで粘りどこで切って次の家へ行くべきだったか（1〜2文）。断りが無ければ空文字' },
    summary: { type: 'string', description: '鬼教官の一言総括（1〜2文）' },
  },
  required: ['notDone', 'practice', 'hearing', 'good', 'outs', 'outAdvice', 'summary'],
  additionalProperties: false,
};

/* ============================================================
   AIなしの講評（決定論）

   AIが止まると講評が丸ごと出なくなり、ロープレが「録って終わり」になっていた。
   作文はできないが、辞書で確実に分かることは出せる。
     ・言ってはいけない言い回し（talkrisk）
     ・断りの型と、そこで粘ってよかったのか
     ・六局面のどこが抜けたか
   出せないもの（AIの仕事）は、出せないと書く。埋めない。
   ============================================================ */
import * as talkrisk from './talkrisk.mjs';

/* 断りの型。roleplay.js の OUTS と同じ基準に揃える（片方だけ直すと食い違う）。 */
const OUT_TYPES = [
  { type: '明確な拒絶', verdict: '引くべき',
    re: /(帰|かえ)って|二度と|来ないで|こないで|通報|警察|お断り|おことわり|結構です|けっこうです|いりません|要りません|必要ない|必要ありません|興味(が)?な|関心(が)?な|間に合って/,
    better: '「承知しました。突然失礼いたしました」で下がる。ここから先は、その場で続けることも、日を改めることも、担当を替えることも法律で禁止されている。' },
  { type: '持ち家でない', verdict: '引くべき', re: /賃貸|借り(てる|ている|てます)|社宅|大家/,
    better: '設置の条件を満たさない。「失礼しました」で切り上げて、時間を次の家に使う。' },
  { type: '訪問販売お断り', verdict: '1回だけ粘る', re: /訪問販売|飛び込み|セールス/,
    better: '「契約の話ではなくて、この地域の電気代の確認で回っています」を1回だけ。変わらなければ引く。' },
  { type: '決裁者が不在', verdict: '粘る余地あり', re: /(主人|旦那|夫|妻|家内|親)(に|が|は)|留守|いない|いません|相談して/,
    better: '「ご在宅の時に5分だけ。土日だと午前と午後、どちらがご都合いいですか」と2択で日程を置く。' },
  { type: 'もう付いている', verdict: '粘る余地あり', re: /(もう|既に|すでに)(付|つ|入|い)れ|付いてる|ついてる|契約(して|済)|他社/,
    better: '「それなら尚更です。効果が出ているか、明細で一緒に見ませんか」' },
  { type: '時間がない', verdict: '粘る余地あり', re: /忙し|いそが|今から|出かけ|手が離せ|時間(が)?な|また今度/,
    better: '「30秒だけです。検針票の数字を見るだけで終わります」と、短さを約束する。' },
  { type: 'お金がない・高い', verdict: '粘る余地あり', re: /お金(が)?な|余裕(が)?な|高い|高く|払えな|ローン/,
    better: '「費用の話の前に、今いくら払っているかだけ見せてください」と明細に戻す。' },
];
const PHASES = [
  { k: '冒頭フック', re: /(電気代|健康診断|無料診断|診断|明細)/, say: '開口10秒で「電気代・診断・明細」のどれかを刺して、質問で相手に喋らせる。' },
  { k: '問題提起', re: /(値上げ|上がって|単価|燃料費調整|時間帯|プラン|高く)/, say: '値上げや時間帯単価の不利益に触れて、相手の口から言わせる。' },
  { k: '明細ドライブ', re: /(明細|検針票|請求書)/, say: '「明細だけ30秒、見せていただけますか」で、売るのではなく見る合意を取る。' },
  { k: '価値提示', re: /(創って|創蓄|蓄電池|太陽光|エコキュート|補助金)/, say: '創って貯めて使う、で考え方ごと変える。補助金は制度名と年度を言えるときだけ。' },
  { k: '2択クロージング', re: /(どちら|どっち)/, say: '「行っていいですか」ではなく、A/Bの2択で日程を置く。' },
];

/** AIなしの講評。辞書で分かることだけを返す。 */
export function feedbackByDict(transcript) {
  const lines = String(transcript || '').split(/\n+/);
  const isSales = l => /^\s*(営業|営|S\d|SALES)/i.test(l);
  const isCust = l => /^\s*(客|お客|C\d|CUST)/i.test(l);
  const salesTxt = lines.filter(isSales).join('\n') || String(transcript || '');

  // 断りの型。客の発言ごとに、どの型か・そのあと営業が続けたかを見る。
  const outs = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isCust(lines[i])) continue;
    const q = lines[i].replace(/^\s*(客|お客|C\d|CUST)\s*[:：]?\s*/i, '').trim();
    const t = OUT_TYPES.find(o => o.re.test(q));
    if (!t) continue;
    const after = lines.slice(i + 1).filter(isSales);
    const wentOn = after.length > 0 && !/失礼|ありがとう|承知|すみません/.test(after[0] || '');
    outs.push({
      type: t.type, verdict: t.verdict, quote: q.slice(0, 60), better: t.better,
      // 引くべき断りは「引けたか」、粘れる断りは「切り返せたか」を見る
      handled: t.verdict === '引くべき' ? !wentOn : wentOn,
    });
  }
  const pressedAfterNo = outs.some(o => o.verdict === '引くべき' && !o.handled);

  // 六局面の抜け
  const missing = PHASES.filter(p => !p.re.test(salesTxt));
  // 言ってはいけない言い回し
  // scanText は当たったルールの配列を返す（level で分ける）
  const risk = talkrisk.scanText(salesTxt) || [];
  const high = risk.filter(r => r.level === 'high');
  const mid = risk.filter(r => r.level !== 'high');

  const notDone = [];
  if (pressedAfterNo) notDone.push('断られたあとも話を続けている。ここは粘るところではない。');
  for (const h of high) notDone.push(`言ってはいけない言い回しが出ている：${h.label}（${h.law}）`);
  // 中程度も本人に見せる。見せないと、同じ言い方を現場で繰り返す。
  for (const m of mid) notDone.push(`言い方が危うい：${m.label}（${m.law}）　${m.instead || ''}`.trim());
  for (const m of missing) notDone.push(`${m.k}が抜けている。`);

  return {
    byDict: true, advisory: true, model: null,
    notDone,
    practice: missing.map(m => `${m.k}：${m.say}`),
    hearing: [],
    good: PHASES.filter(p => p.re.test(salesTxt)).map(p => `${p.k}はできている。`),
    outs, 
    outAdvice: outs.length
      ? (pressedAfterNo
          ? '引くべき断りが出たあとも続けている。ここは時間の問題ではなく法令の問題。その場で終えて次の家へ。'
          : '断りの型は見えている。粘れる断りと引く断りの線は守れている。')
      : '',
    summary: high.length ? '言ってはいけない言い回しが出ている。ここは一度でも出たら通らない。'
      : pressedAfterNo ? '断られたあとに続けている。型より先に、ここを直すこと。'
      : mid.length ? `危うい言い方が出ている：${mid.map(m => m.label).join('・')}。事実でないなら言わないこと。`
      : missing.length ? `${missing.map(m => m.k).join('・')}が抜けている。` : '六局面は通っている。',
    note: 'いまAIが止まっているため、辞書で分かることだけを出しています。話し方の細かい講評とヒアリング力の評価は出せません。',
    mid: mid.map(m => ({ label: m.label, law: m.law })),
  };
}

/** 文字起こし（営業:/客: 形式）から講評を返す。取れなければ null。 */
export async function roleplayFeedback(transcript) {
  if (!API_KEY || !transcript) return null;
  const user = [
    '次のロープレを評価してください。',
    '【文字起こし（営業=営業マン／客=AIお客様）】',
    String(transcript).slice(0, 8000),
  ].join('\n');
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 900, system: SYSTEM, output_config: { format: { type: 'json_schema', schema: SCHEMA } }, messages: [{ role: 'user', content: user }] }),
    });
    const j = await res.json();
    if (j.error) { console.warn('[rpfeedback] Anthropic error:', j.error.message); return null; }
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (!text) return null;
    const parsed = JSON.parse(text);
    parsed.advisory = true;
    parsed.model = MODEL;
    return parsed;
  } catch (e) { console.warn('[rpfeedback] 例外:', e.message); return null; }
}
