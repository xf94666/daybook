# -*- coding: utf-8 -*-
"""用 Word 打开 docx → 更新域 → 导出 PDF → 逐页转 PNG，便于目检版式。
用法：python docs/tools/render-doc.py <docx> <输出目录> [起始页码] [结束页码]
"""
import sys
import pathlib
import win32com.client as win32

src = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(sys.argv[2]).resolve()
out.mkdir(parents=True, exist_ok=True)
pdf = out / (src.stem + '.pdf')

word = win32.DispatchEx('Word.Application')
word.Visible = False
word.DisplayAlerts = 0
doc = word.Documents.Open(str(src), ReadOnly=True, AddToRecentFiles=False)
try:
    doc.Fields.Update()
    for toc in doc.TablesOfContents:
        toc.Update()
    doc.Repaginate()
    doc.SaveAs(str(pdf), FileFormat=17)
    pages = doc.ComputeStatistics(2)  # wdStatisticPages
finally:
    doc.Close(False)
    word.Quit()

print('pdf:', pdf, 'pages:', pages)

import pymupdf

d = pymupdf.open(str(pdf))
lo = int(sys.argv[3]) if len(sys.argv) > 3 else 1
hi = int(sys.argv[4]) if len(sys.argv) > 4 else min(len(d), 8)
for i in range(lo - 1, min(hi, len(d))):
    pix = d[i].get_pixmap(dpi=110)
    p = out / ('p%02d.png' % (i + 1))
    pix.save(str(p))
    print('page', i + 1, '->', p.name, pix.width, 'x', pix.height)
