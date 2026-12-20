/* ============================================================
   要点が言えているかを、辞書だけで判定する（AIを使わない）

   なぜ要るか
     口頭試問・理解チェック・ロープレの採点をAIに預けていたため、
     AIが止まると研修が最後まで通らなくなっていた。入口で
     「分からないときはAIに聞けます」と約束しておきながら、
     3週間使えないまま、という状態が続いた。

   設計の線（ここは動かさない）
     ・**機械は人を落とさない。** 要点が拾えなかったときに不合格にはしない。
       言い方の違いで拾えないことがあるので、そのときは面談に回す。
     ・**落とすのは辞書で確実に分かるものだけ。** 言ってはいけない言い回し
       （talkrisk）に当たったときは、その場で不合格。ここは今までどおり。
     ・言い方の幅は辞書側で吸収する。同じ意味なら、どの言い方でも拾う。
   ============================================================ */

/** 表記ゆれを均す。全角半角・空白・句読点・記号の違いで落とさないため。 */
export function norm(s) {
  return String(s == null ? '' : s)
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[、。，．,.!！?？「」『』（）()〈〉《》【】・:：;；\-ー―‐]/g, '')
    .toLowerCase();
}

/** 1つの要点が言えているか。cue のどれか1つでも当たればOK。 */
export function hit(text, cue) {
  const t = norm(text);
  if (!t) return false;
  const list = Array.isArray(cue) ? cue : [cue];
  for (const c of list) {
    if (!c) continue;
    try { if (new RegExp(c).test(t)) return true; }
    catch (e) { if (t.includes(norm(c))) return true; }   // 正規表現でなければ素の文字列として見る
  }
  return false;
}

/** 要点ごとの当たり外れと、100点満点の点を返す。
    points: [{ label, cue }]  … label は画面に出す日本語、cue は拾うための言い方の集まり */
export function grade(text, points = []) {
  const items = points.map(p => ({ label: p.label, ok: hit(text, p.cue) }));
  const hits = items.filter(i => i.ok).length;
  const total = items.length || 1;
  // 端数は最後の項目に寄せて、合計をぴったり100にする
  const each = Math.floor(100 / total);
  const score = hits === total ? 100 : each * hits;
  return { items, hits, total, score, allCovered: hits === total };
}

/** 短すぎる答えは、言えたことにしない（「はい」「分かりました」で通さない）。 */
export function tooShort(text, minChars = 20) {
  return norm(text).length < Math.max(1, minChars);
}
