# -*- coding: utf-8 -*-
"""检查设计文档结构：章节数、图片数、表格数。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx'
d = Document(P)
heads = [p.text.strip() for p in d.paragraphs if p.style.name.startswith('Heading 1')]
imgs = len(d.inline_shapes)
print('一级章节:', len(heads))
for h in heads:
    print('  -', h)
print('图片数:', imgs, '表格数:', len(d.tables), '段落数:', len(d.paragraphs))
