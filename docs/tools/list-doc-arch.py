# -*- coding: utf-8 -*-
"""列出设计文档中包含 arch 的段落文本，便于核对接口名。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx'
d = Document(P)
hits = []
for para in d.paragraphs:
    if 'arch' in para.text:
        hits.append(para.text.strip())
for t in d.tables:
    for row in t.rows:
        for cell in row.cells:
            if 'arch' in cell.text:
                hits.append('[cell] ' + cell.text.strip().replace('\n', ' | '))
for h in hits[:40]:
    print(h[:200])
print('total', len(hits))
