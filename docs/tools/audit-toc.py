# -*- coding: utf-8 -*-
"""检查目录域内各条目的样式，定位层级缩进不一致。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\_build\norm.docx'
d = Document(P)
lines = []
for p in d.paragraphs:
    st = p.style.name
    if st.startswith('TOC') or st.startswith('toc'):
        pf = p.paragraph_format
        lines.append('%s | left=%s | tab=%s | %s' % (
            st,
            '-' if pf.left_indent is None else round(pf.left_indent.pt, 1),
            [round(t.position.pt, 1) for t in pf.tab_stops],
            p.text.strip()[:46]))
open(r'D:\Code\Project\vibe\plan\docs\_build\toc.txt', 'w', encoding='utf-8').write('\n'.join(lines))
print('toc entries', len(lines))
