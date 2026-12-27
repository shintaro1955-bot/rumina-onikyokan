/* UNIVA FIT 行動量チェックの判定と文面（cyzen-snapshot の7月データで確認） */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, format, standard } from '../lib/univafit.mjs';

const snap = JSON.parse(readFileSync(new URL('../cyzen-snapshot/snapshot.json', import.meta.url), 'utf8'));
const users = new Map(Object.entries(snap.users));
const records = snap.days;
// 停止中の人は同梱データに残していないので、架空の1名で確かめる
users.set('99-9999', { name: '架空停止', attr: 'アポインター/パートナー/株式会社UNIVA/FIT', group: '', suspended: true, lastUse: '2026-07-10' });
records.push({ ...records.find(r => r.date === '2026-07-10' && r.visitsSelf > 0), code: '99-9999' });

// 前月が無い7月は直近30日の上位20%で出す
const std = standard('2026-07-10', { records, users });
assert.ok(std.visits > 0 && std.apo >= 0, '基準が出る');
assert.match(std.source, /上位20%|既定値/);

const res = check('2026-07-10', { records, users });
const names = res.people.map(p => p.name);
assert.ok(names.includes('辻坂修太朗'), 'UNIVA FITの人が入る');
assert.ok(!names.includes('架空停止'), '停止中の人は入らない');
const tsuji = res.people.find(p => p.name === '辻坂修太朗');
assert.equal(tsuji.visits, 67, '訪問は自己申告と打刻の大きいほう');
const goto = res.people.find(p => p.name === '後藤晃祐');
assert.equal(goto.recorded, false, '出勤だけで訪問0は「記録なし」');

const t = format(res);
assert.match(t, /UNIVA FIT 今日の目標/);
assert.match(t, /@辻坂修太朗/);
assert.doesNotMatch(t, /<@U/, '試作ではメンションしない');
assert.match(format(res, { mention: true }), /<@U0BCC71CKPD>/, '本番は本物のメンション');
assert.match(t, /勤務終了報告を必ず入力/);
console.log(t);
console.log('univafit: ok');

// 基準に届かなかった人（記録なしも含む）
import { asksOf } from '../lib/univafit.mjs';
const asks = asksOf(res);
assert.ok(asks.some(a => a.name === '辻坂修太朗') && asks.some(a => a.name === '後藤晃祐'));

// 記録が無くても、Slackを登録したメンバーは必ず載る（Cyzen未入力を見落とさない）
{
  const yasu = [...users].find(([, u]) => u.name === '安冨龍治')?.[0];
  const recs2 = records.filter(r => r.code !== yasu);
  const r2 = check('2026-07-10', { records: recs2, users });
  const y = r2.people.find(p => p.name === '安冨龍治');
  assert.ok(y && !y.worked, '記録なしでも安冨さんが載る');
  // アポがあるのに訪問0なら Cyzen未入力
  const recs3 = records.map(r => (r.code === yasu && r.date === '2026-07-10') ? { ...r, visitsSelf: 0, visitStamp: 0, apo: 1 } : r);
  const t3 = format(check('2026-07-10', { records: recs3, users }));
  assert.match(t3, /@安冨龍治　🔴 Cyzen未入力：アポ1件/);
  console.log('univafit: always-list ok');
}
