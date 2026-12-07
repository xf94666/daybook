# -*- coding: utf-8 -*-
"""体检设计文档的版式：表格宽度、图片宽度、段落对齐与缩进、空段落。"""
import pathlib
from docx import Document
from docx.shared import Cm

P = r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx'
d = Document(P)
sec = d.sections[0]
text_w = (sec.page_width - sec.left_margin - sec.right_margin)
print('版心宽度 cm = %.2f' % (text_w / 360000))

print('\n== 表格 ==')
for i, t in enumerate(d.tables):
    grid = t._tbl.tblGrid
    cols = grid.findall('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}gridCol')
    widths = []
    for gc in cols:
        w = gc.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}w')
        widths.append(int(w) if w else None)
    total = sum(w for w in widths if w)
    align = t.alignment
    print('T%02d cols=%d widths=%s total=%.1fcm align=%s' % (
        i, len(widths), widths, total / 360000, align))

print('\n== 图片 ==')
for i, sh in enumerate(d.inline_shapes):
    print('P%02d  width=%.1fcm height=%.1fcm' % (i, sh.width / 360000, sh.height / 360000))

print('\n== 空段落 / 对齐异常的正文 ==')
empties = 0
for p in d.paragraphs:
    if not p.text.strip():
        empties += 1
print('空段落数:', empties, '总段落:', len(d.paragraphs))

print('\n== 标题层级 ==')
for p in d.paragraphs:
    if p.style.name.startswith('Heading'):
        print('%-10s %s' % (p.style.name, p.text.strip()[:60]))
