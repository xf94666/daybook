# -*- coding: utf-8 -*-
"""把设计文档里的壳层接口名与实现对齐（archDir -> archDirPath）。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx'
d = Document(P)
n = 0


def fix(para):
    global n
    for r in para.runs:
        if 'archDir(' in r.text:
            r.text = r.text.replace('archDir(', 'archDirPath(')
            n += 1


for para in d.paragraphs:
    fix(para)
for t in d.tables:
    for row in t.rows:
        for cell in row.cells:
            for para in cell.paragraphs:
                fix(para)
d.save(P)
print('patched runs:', n)
