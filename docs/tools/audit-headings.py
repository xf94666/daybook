# -*- coding: utf-8 -*-
"""把标题与列表段落的样式/缩进写到 UTF-8 文件，避免控制台编码问题。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\_build\norm.docx'
OUT = r'D:\Code\Project\vibe\plan\docs\_build\headings.txt'
d = Document(P)


def num(v):
    return '-' if v is None else round(v.pt, 1)


lines = ['== 标题 ==']
for p in d.paragraphs:
    if p.style.name.startswith('Heading'):
        pf = p.paragraph_format
        lines.append('%-10s | %-44s | left=%s first=%s' % (
            p.style.name, p.text.strip()[:44], num(pf.left_indent), num(pf.first_line_indent)))

lines.append('')
lines.append('== 列表 ==')
n = 0
for p in d.paragraphs:
    if p.style.name in ('List Bullet', 'List Number', 'List Paragraph'):
        n += 1
        if n <= 10:
            pf = p.paragraph_format
            lines.append('%-14s | %-34s | left=%s first=%s' % (
                p.style.name, p.text.strip()[:34], num(pf.left_indent), num(pf.first_line_indent)))
lines.append('列表段落总数: %d' % n)
open(OUT, 'w', encoding='utf-8').write('\n'.join(lines))
print('written', OUT, 'lines', len(lines))
