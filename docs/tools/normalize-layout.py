# -*- coding: utf-8 -*-
"""统一设计文档版式：表格铺满版心并居中、图片统一限宽限高居中、图注统一、段落缩进与空行清理。
用法：python docs/tools/normalize-layout.py [输入docx] [输出docx]
"""
import sys
import pathlib
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(
    r'D:\Code\Project\vibe\plan\docs\时间日志复刻-分析与设计文档.docx')
DST = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else SRC

doc = Document(str(SRC))
sec = doc.sections[0]
TEXT_W = sec.page_width - sec.left_margin - sec.right_margin  # EMU
MAX_W = int(TEXT_W * 0.96)
MAX_H = Cm(15.2)

CN = "宋体"
EN = "Times New Roman"


def el(tag, **attrs):
    e = OxmlElement(tag)
    for k, v in attrs.items():
        e.set(qn(k), str(v))
    return e


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    for old in tcPr.findall(qn('w:shd')):
        tcPr.remove(old)
    tcPr.append(el('w:shd', **{'w:val': 'clear', 'w:color': 'auto', 'w:fill': hexcolor}))


def vcenter(cell):
    tcPr = cell._tc.get_or_add_tcPr()
    for old in tcPr.findall(qn('w:vAlign')):
        tcPr.remove(old)
    tcPr.append(el('w:vAlign', **{'w:val': 'center'}))


def fix_cell_para(p, size=10.5, bold=False, align=WD_ALIGN_PARAGRAPH.LEFT):
    pf = p.paragraph_format
    pf.first_line_indent = Pt(0)
    pf.left_indent = Pt(0)
    pf.right_indent = Pt(0)
    pf.space_before = Pt(2)
    pf.space_after = Pt(2)
    pf.line_spacing = 1.15
    p.alignment = align
    for r in p.runs:
        r.font.size = Pt(size)
        r.font.name = EN
        r.font.bold = bold
        rpr = r._element.get_or_add_rPr()
        rfonts = rpr.find(qn('w:rFonts'))
        if rfonts is None:
            rfonts = el('w:rFonts')
            rpr.append(rfonts)
        rfonts.set(qn('w:eastAsia'), CN)


# ── 表格 ──
for t in doc.tables:
    tbl = t._tbl
    tblPr = tbl.tblPr

    for tag in ('w:tblW', 'w:jc', 'w:tblInd', 'w:tblLayout'):
        for old in tblPr.findall(qn(tag)):
            tblPr.remove(old)
    tblPr.append(el('w:tblW', **{'w:w': '5000', 'w:type': 'pct'}))
    tblPr.append(el('w:jc', **{'w:val': 'center'}))
    tblPr.append(el('w:tblInd', **{'w:w': '0', 'w:type': 'dxa'}))
    tblPr.append(el('w:tblLayout', **{'w:type': 'fixed'}))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER

    # 列宽：按原比例缩放到版心
    grid = tbl.tblGrid
    cols = grid.findall(qn('w:gridCol'))
    if cols:
        raw = []
        for gc in cols:
            w = gc.get(qn('w:w'))
            raw.append(int(w) if w else 3000)
        total = sum(raw) or 1
        scaled = [max(1400, int(MAX_W / 635 * r / total)) for r in raw]  # 1pt=635EMU -> twips

        # 保证总和约等于版心
        tgt = int(MAX_W / 635)
        diff = tgt - sum(scaled)
        scaled[-1] += diff
        for gc, w in zip(cols, scaled):
            gc.set(qn('w:w'), str(w))
        for row in t.rows:
            for i, cell in enumerate(row.cells):
                if i < len(scaled):
                    cell.width = Pt(scaled[i] / 20.0)

    code_like = len(t.columns) == 1
    size = 9 if code_like else 10.5

    for ri, row in enumerate(t.rows):
        if ri == 0:
            trPr = row._tr.get_or_add_trPr()
            trPr.append(el('w:tblHeader', **{'w:val': 'true'}))
        for cell in row.cells:
            vcenter(cell)
            if ri == 0:
                shade(cell, 'F2F4F7')
            for p in cell.paragraphs:
                align = WD_ALIGN_PARAGRAPH.CENTER if (ri == 0 or code_like) else WD_ALIGN_PARAGRAPH.LEFT
                fix_cell_para(p, size=size, bold=(ri == 0), align=align)

# ── 图片与图注 ──
body = doc.element.body
paras = doc.paragraphs
pic_paras = []
for i, p in enumerate(paras):
    if p._p.findall('.//' + qn('w:drawing')):
        pic_paras.append(i)

for idx in pic_paras:
    p = paras[idx]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    for sh in p._p.findall('.//' + qn('wp:extent')):
        pass

for sh in doc.inline_shapes:
    ratio = sh.width / sh.height
    w = sh.width
    h = sh.height
    if w > MAX_W:
        w = MAX_W
        h = int(w / ratio)
    if h > MAX_H:
        h = MAX_H
        w = int(h * ratio)
    sh.width = w
    sh.height = h

# 图注：图片后的第一段
for idx in pic_paras:
    if idx + 1 < len(paras):
        cap = paras[idx + 1]
        txt = cap.text.strip()
        if txt.startswith('图 '):
            cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
            cap.paragraph_format.first_line_indent = Pt(0)
            cap.paragraph_format.space_before = Pt(0)
            cap.paragraph_format.space_after = Pt(12)
            cap.paragraph_format.line_spacing = 1.0
            for r in cap.runs:
                r.font.size = Pt(9)
                r.font.color.rgb = RGBColor(0x59, 0x59, 0x59)
                r.font.bold = False

# ── 正文段落与空行 ──
LIST_STYLES = ('List Bullet', 'List Number', 'List Paragraph')
prev_blank = False
for p in doc.paragraphs:
    style = p.style.name
    if style.startswith('Heading') or style == 'Caption':
        prev_blank = False
        continue
    if style in LIST_STYLES:
        pf = p.paragraph_format
        pf.first_line_indent = Pt(0)
        pf.left_indent = Pt(0)
        pf.space_before = Pt(2)
        pf.space_after = Pt(2)
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        prev_blank = False
        continue
    has_pic = bool(p._p.findall('.//' + qn('w:drawing')))
    if has_pic:
        prev_blank = False
        continue
    if not p.text.strip():
        if prev_blank:
            p._p.getparent().remove(p._p)
            continue
        prev_blank = True
        continue
    prev_blank = False

# ── 打开时自动更新域（目录页码） ──
settings = doc.settings.element
for old in settings.findall(qn('w:updateFields')):
    settings.remove(old)
settings.append(el('w:updateFields', **{'w:val': 'true'}))

doc.save(str(DST))
print('normalized ->', DST)
print('tables:', len(doc.tables), 'pictures:', len(doc.inline_shapes))
