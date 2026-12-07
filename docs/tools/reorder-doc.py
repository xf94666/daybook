# -*- coding: utf-8 -*-
"""把追加的实现章节移动到附录之前，并把编号统一为 13 / 13.x。"""
from docx import Document

P = r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx'
d = Document(P)
body = d.element.body
kids = list(body.iterchildren())

def text_of(el):
    return ''.join(t.text or '' for t in el.iter() if t.tag.endswith('}t'))

idx_new = None
idx_app = None
for i, el in enumerate(kids):
    t = text_of(el)
    if t.strip().startswith('13 实现落地与平板自测'):
        idx_new = i
    if t.strip().startswith('附录A'):
        idx_app = i
print('new at', idx_new, 'appendix at', idx_app)
if idx_new is None or idx_app is None or idx_new < idx_app:
    print('no move needed')
else:
    # 连同前面的分页符一起搬
    start = idx_new
    if start - 1 >= 0 and 'w:br' in kids[start - 1].xml and len(text_of(kids[start - 1]).strip()) == 0:
        start -= 1
    block = kids[start:]
    for el in block:
        body.remove(el)
    anchor = kids[idx_app]
    for el in block:
        anchor.addprevious(el)
    d.save(P)
    print('moved', len(block), 'elements')

# 统一编号
d = Document(P)
ren = {
    '十一、实现落地与平板自测（v2.0.3）': '13 实现落地与平板自测（v2.0.3）',
    '11.1 ': '13.1 ', '11.2 ': '13.2 ', '11.3 ': '13.3 ',
    '11.4 ': '13.4 ', '11.5 ': '13.5 ', '11.6 ': '13.6 ',
}
n = 0
for p in d.paragraphs:
    if p.style.name.startswith('Heading'):
        t = p.text.strip()
        for k, v in ren.items():
            if t.startswith(k):
                newt = v + t[len(k):]
                for r in p.runs:
                    r.text = ''
                p.runs[0].text = newt
                n += 1
                break
d.save(P)
print('renamed', n)

d = Document(P)
heads = [(p.style.name, p.text.strip()) for p in d.paragraphs if p.style.name.startswith('Heading 1')]
for s, h in heads:
    print(' ', h)
