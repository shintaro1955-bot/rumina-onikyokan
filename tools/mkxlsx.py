# -*- coding: utf-8 -*-
"""研修問題の確認チェックリスト（xlsx）を作る。

   405問→415問のように設問が増えるたびに作り直すので、スクリプトを残しておく。
   verified_by が空の設問だけを、人が読む順に並べて書き出す。

   使い方（プロジェクトの直下で）:
     python3 tools/mkxlsx.py seed/training-seed.json 研修問題の確認チェックリスト.xlsx seed/lessons.json

   openpyxl が要る。python3 -I では読み込めないことがあるので、-I は付けずに実行する。
"""
import io, json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation

src = sys.argv[1]; out = sys.argv[2]
qs = json.load(io.open(src, encoding='utf-8'))

# どの章の確認問題かを引けるようにする。章を開いて読みながら確かめられる。
lessons_path = sys.argv[3] if len(sys.argv) > 3 else None
CH = {}
if lessons_path:
    for l in json.load(io.open(lessons_path, encoding='utf-8')):
        for c in (l.get('quiz') or []):
            CH[c] = '%s %s' % (l.get('code', ''), l.get('title', ''))

def band(q):
    tt = q.get('test_type') or ''
    if tt == 'law':    return (0, '1 法令30問')
    if tt == 'must30': return (1, '2 必修30問')
    if 'safety_law' in (q.get('tags') or []): return (2, '3 法令タグつき')
    return (3, '4 そのほか')

rows = sorted((q for q in qs if not q.get('verified_by')),
              key=lambda q: (band(q)[0], q.get('category') or '', q.get('code') or ''))

NAVY = '1F3864'; BLUE = 'DDEBF7'; GREY = 'F2F2F2'
thin = Side(style='thin', color='BFBFBF')
bd = Border(left=thin, right=thin, top=thin, bottom=thin)

wb = Workbook(); ws = wb.active; ws.title = '未確認の問題'
head = ['優先', 'コード', '種別', '分野', '章', '設問', '正解', '解説の出どころ',
        '確認結果', '確認者（名前）', '直すところ・気づいたこと']
ws.append(head)
for c in ws[1]:
    c.font = Font(bold=True, color='FFFFFF', size=11)
    c.fill = PatternFill('solid', fgColor=NAVY)
    c.alignment = Alignment(vertical='center', horizontal='center', wrap_text=True)
    c.border = bd
ws.freeze_panes = 'A2'
ws.row_dimensions[1].height = 30

for q in rows:
    ch = q.get('choices') or []
    ai = q.get('answer_index')
    ans = ch[ai] if isinstance(ai, int) and 0 <= ai < len(ch) else ''
    ws.append([band(q)[1], q.get('code', ''), q.get('test_type', ''), q.get('category', ''),
               CH.get(q.get('code', ''), ''),
               q.get('question', ''), ans, q.get('source_note', ''), '', '', ''])

for r in range(2, ws.max_row + 1):
    for c in range(1, len(head) + 1):
        cell = ws.cell(r, c)
        cell.border = bd
        cell.alignment = Alignment(vertical='top', wrap_text=(c in (5, 6, 7, 8, 11)))
    if ws.cell(r, 1).value.startswith(('1', '2')):
        for c in range(1, len(head) + 1):
            ws.cell(r, c).fill = PatternFill('solid', fgColor=BLUE)

dv = DataValidation(type='list', formula1='"このままでよい,直す,判断がつかない"', allow_blank=True)
ws.add_data_validation(dv); dv.add(f'I2:I{ws.max_row}')

for col, w in zip('ABCDEFGHIJK', [13, 11, 10, 14, 30, 58, 34, 40, 14, 16, 34]):
    ws.column_dimensions[col].width = w
ws.auto_filter.ref = f'A1:K{ws.max_row}'

ws2 = wb.create_sheet('この表の使い方')
how = [
  ['何の表か', '鬼教官の研修問題のうち、まだ人が中身を読んでいないものの一覧です。'],
  ['', 'アプリは「誰が中身を読んだか」を記録として持ちますが、全%d問すべてが空のままです。' % len(qs)],
  ['', 'Claudeは代わりに押しません。中身を読んだ事実がないのに記録だけ残ると、記録の意味が無くなるためです。'],
  ['', ''],
  ['どこから見るか', '上から順です。1と2（青い行）が先です。'],
  ['', '1 法令30問 … 特商法そのもの。間違っていると行政処分の入口になります。'],
  ['', '2 必修30問 … 現場に出る前に全員が通る問題。'],
  ['', '3 法令タグつき … 本試験の中で法令に触れるもの。'],
  ['', '4 そのほか … 商品知識など。'],
  ['', ''],
  ['どう書くか', 'I列「確認結果」を選び、J列に自分の名前を書きます。直すところはK列へ。'],
  ['', '設問・正解・解説の出どころ（F〜H列）を読んで、事実として正しいかを見てください。'],
  ['', 'E列の「章」は、その問題が出てくる章です。アプリで章を開きながら確かめられます。'],
  ['', ''],
  ['書いたあと', 'この表をClaudeに渡せば、「直す」の分を直し、確認者をアプリに入れます。'],
  ['', 'アプリの画面からも1問ずつ押せます（研修管理 → 問題 → 確認）。'],
  ['', 'まとめて押す機能（verifyAll）もありますが、中身を読まずに押すと本確認と見分けがつかなくなります。'],
  ['', '動かして見るだけなら「仮確認」を使ってください。あとで1回で取り消せます。'],
]
ws2.append(['項目', '内容'])
for c in ws2[1]:
    c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor=NAVY)
    c.border = bd
for a, b in how:
    ws2.append([a, b])
for r in range(2, ws2.max_row + 1):
    ws2.cell(r, 1).font = Font(bold=True)
    for c in (1, 2):
        ws2.cell(r, c).alignment = Alignment(vertical='top', wrap_text=True)
        ws2.cell(r, c).border = bd
ws2.column_dimensions['A'].width = 16
ws2.column_dimensions['B'].width = 96

wb.save(out)
from collections import Counter
cc = Counter(band(q)[1] for q in rows)
print('書き出し:', out)
for k in sorted(cc): print(' ', k, cc[k], '問')
print('合計', len(rows), '問')
