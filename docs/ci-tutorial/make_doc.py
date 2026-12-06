# -*- coding: utf-8 -*-
"""生成《GitHub 自动化流程实操记录》Word 文档。"""
from pathlib import Path
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

BASE = Path(__file__).resolve().parent
SHOTS = BASE
OUT = BASE.parent.parent / 'GitHub自动化流程实操记录.docx'


def set_run_font(run, cn='宋体', en='Times New Roman', size=12, bold=None, color=None):
    run.font.name = en
    run.font.size = Pt(size)
    if bold is not None:
        run.font.bold = bold
    if color is not None:
        run.font.color.rgb = RGBColor(*color)
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts')
        rpr.append(rfonts)
    rfonts.set(qn('w:ascii'), en)
    rfonts.set(qn('w:hAnsi'), en)
    rfonts.set(qn('w:eastAsia'), cn)


def style_setup(doc):
    normal = doc.styles['Normal']
    normal.font.name = 'Times New Roman'
    normal.font.size = Pt(12)
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts')
        rpr.append(rfonts)
    rfonts.set(qn('w:ascii'), 'Times New Roman')
    rfonts.set(qn('w:hAnsi'), 'Times New Roman')
    rfonts.set(qn('w:eastAsia'), '宋体')
    pf = normal.paragraph_format
    pf.line_spacing = 1.5
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.first_line_indent = Pt(24)
    pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    for name, size, before, after in [('Heading 1', 16, 14, 6), ('Heading 2', 14, 11, 5), ('Heading 3', 12, 9, 4)]:
        st = doc.styles[name]
        st.font.name = 'Times New Roman'
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = RGBColor(0, 0, 0)
        rpr = st.element.get_or_add_rPr()
        rfonts = rpr.find(qn('w:rFonts'))
        if rfonts is None:
            rfonts = OxmlElement('w:rFonts')
            rpr.append(rfonts)
        rfonts.set(qn('w:ascii'), 'Times New Roman')
        rfonts.set(qn('w:hAnsi'), 'Times New Roman')
        rfonts.set(qn('w:eastAsia'), '黑体')
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.line_spacing = 1.25
        st.paragraph_format.first_line_indent = Pt(0)
        st.paragraph_format.keep_with_next = True


def add_body(doc, text, indent=True, size=12, after=0, before=0):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    if indent:
        p.paragraph_format.first_line_indent = Pt(size * 2)
    run = p.add_run(text)
    set_run_font(run, '宋体', 'Times New Roman', size)
    return p


def add_h(doc, text, level=1):
    p = doc.add_heading(level=level)
    run = p.add_run(text)
    set_run_font(run, '黑体', 'Times New Roman', {1: 16, 2: 14, 3: 12}[level], True, (0, 0, 0))
    return p


def add_caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.keep_with_next = False
    run = p.add_run(text)
    set_run_font(run, '宋体', 'Times New Roman', 10.5)
    return p


def add_image(doc, filename, caption, width_cm=9.8):
    path = SHOTS / filename
    if not path.exists():
        raise FileNotFoundError(path)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    run.add_picture(str(path), width=Cm(width_cm))
    add_caption(doc, caption)


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), color)
    tcPr.append(shd)


def set_cell_margins(table, top=40, bottom=40, left=80, right=80):
    tblPr = table._tbl.tblPr
    mar = OxmlElement('w:tblCellMar')
    for key, val in [('top', top), ('left', left), ('bottom', bottom), ('right', right)]:
        el = OxmlElement('w:' + key)
        el.set(qn('w:w'), str(val))
        el.set(qn('w:type'), 'dxa')
        mar.append(el)
    tblPr.append(mar)


def add_table(doc, headers, rows, widths=None, caption=None):
    if caption:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.keep_with_next = True
        run = p.add_run(caption)
        set_run_font(run, '宋体', 'Times New Roman', 10.5)
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    set_cell_margins(table)
    hdr = table.rows[0]
    trPr = hdr._tr.get_or_add_trPr()
    tblHeader = OxmlElement('w:tblHeader')
    tblHeader.set(qn('w:val'), 'true')
    trPr.append(tblHeader)
    cantSplit = OxmlElement('w:cantSplit')
    trPr.append(cantSplit)
    for i, text in enumerate(headers):
        cell = hdr.cells[i]
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        shade(cell, 'D9D9D9')
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        run = p.add_run(text)
        set_run_font(run, '宋体', 'Times New Roman', 10.5, True)
    for row in rows:
        r = table.add_row()
        trPr = r._tr.get_or_add_trPr()
        trPr.append(OxmlElement('w:cantSplit'))
        for i, text in enumerate(row):
            cell = r.cells[i]
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.0
            if i == 0:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            else:
                p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            run = p.add_run(str(text))
            set_run_font(run, '宋体', 'Times New Roman', 10.5)
    if widths:
        for row in table.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Cm(w)
    return table


def add_code(doc, lines):
    for line in lines:
        p = doc.add_paragraph()
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.left_indent = Cm(0.6)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.0
        pPr = p._p.get_or_add_pPr()
        shd = OxmlElement('w:shd')
        shd.set(qn('w:val'), 'clear')
        shd.set(qn('w:color'), 'auto')
        shd.set(qn('w:fill'), 'F2F2F2')
        pPr.append(shd)
        run = p.add_run(line if line else ' ')
        set_run_font(run, '宋体', 'Consolas', 9)
    p.paragraph_format.space_after = Pt(6)


def add_page_number_footer(section):
    section.footer.is_linked_to_previous = False
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run()
    fld1 = OxmlElement('w:fldChar')
    fld1.set(qn('w:fldCharType'), 'begin')
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = ' PAGE '
    fld2 = OxmlElement('w:fldChar')
    fld2.set(qn('w:fldCharType'), 'end')
    run._r.append(fld1)
    run._r.append(instr)
    run._r.append(fld2)
    set_run_font(run, '宋体', 'Times New Roman', 10.5)


def add_toc(doc):
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(6)
    run = p.add_run()
    fld1 = OxmlElement('w:fldChar')
    fld1.set(qn('w:fldCharType'), 'begin')
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = 'TOC \\o "1-2" \\h \\z \\u'
    fld2 = OxmlElement('w:fldChar')
    fld2.set(qn('w:fldCharType'), 'separate')
    t = OxmlElement('w:t')
    t.text = '目录将在打开文档时自动更新；如未更新，右键选择“更新域”。'
    fld3 = OxmlElement('w:fldChar')
    fld3.set(qn('w:fldCharType'), 'end')
    run._r.append(fld1)
    run._r.append(instr)
    run._r.append(fld2)
    run._r.append(t)
    run._r.append(fld3)
    set_run_font(run, '宋体', 'Times New Roman', 10.5, color=(0x59, 0x59, 0x59))


def main():
    doc = Document()
    style_setup(doc)
    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.5)
    sec.bottom_margin = Cm(2.5)
    sec.left_margin = Cm(2.5)
    sec.right_margin = Cm(2.5)

    # 封面
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(70)
    p.paragraph_format.space_after = Pt(10)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run('实操记录')
    set_run_font(run, '楷体', 'Times New Roman', 12, color=(0x59, 0x59, 0x59))

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(8)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run('GitHub 自动化流程实操记录')
    set_run_font(run, '黑体', 'Times New Roman', 24, True, (0, 0, 0))

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(30)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run('Daybook v2.0.1：从提交、PR、CI 到 Tag、Release 与自动合并')
    set_run_font(run, '楷体', 'Times New Roman', 13, color=(0x40, 0x40, 0x40))

    add_table(
        doc,
        ['项目', '内容'],
        [
            ['仓库', 'xf94666/daybook（Public）'],
            ['版本', 'v2.0.1'],
            ['演示分支', 'feat/v2.0.1；自动合并用 docs/auto-merge'],
            ['Pull Request', '#1（7 个提交，18 个文件）、#3（自动合并）'],
            ['合并提交', 'e895aa1；自动合并为 36aec25'],
            ['标签与发布', 'v2.0.1'],
            ['操作日期', '2026 年 12 月 6 日'],
        ],
        widths=[4.2, 10.8],
    )

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(26)
    p.paragraph_format.first_line_indent = Pt(0)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run('本文所有截图均来自本次真实操作，未使用演示账号或伪造页面。')
    set_run_font(run, '宋体', 'Times New Roman', 10.5, color=(0x59, 0x59, 0x59))

    # 目录
    doc.add_section(WD_SECTION.NEW_PAGE)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(18)
    run = p.add_run('目  录')
    set_run_font(run, '黑体', 'Times New Roman', 16, True, (0, 0, 0))
    add_toc(doc)

    # 正文
    sec3 = doc.add_section(WD_SECTION.NEW_PAGE)
    add_page_number_footer(sec3)
    pgNum = OxmlElement('w:pgNumType')
    pgNum.set(qn('w:start'), '1')
    sec3._sectPr.append(pgNum)

    add_h(doc, '一、本次操作的结果', 1)
    add_body(doc, '这次把本地已经完成的 v2.0.1 源码走完了一条完整的 GitHub 协作链路：先在功能分支提交并推送，再创建 Pull Request，由 GitHub Actions 自动执行领域层单测和界面冒烟，检查通过后合并到 main，创建 v2.0.1 标签并发布 Release。最后又用 PR #3 单独做了一次自动合并实验，确认两项必需检查通过后，GitHub 可以在不点合并按钮的情况下自行合并。')
    add_body(doc, '整个过程没有直接把代码推到 main。功能分支、PR、自动检查和合并构成了连续的关口。这样做的直接好处是：合并前能看到测试结果，合并后能沿着提交号追溯，发布时能给同一个提交打上固定标签。')

    add_table(
        doc,
        ['环节', '实际结果'],
        [
            ['分支', 'feat/v2.0.1，共 7 个提交'],
            ['Pull Request', '#1，18 个文件变更'],
            ['自动检查', '2 个 Job × push / pull_request，共 4 个检查'],
            ['首次结果', '领域层单测通过；界面冒烟 29 项通过、1 项失败'],
            ['修复提交', 'b0607f1，把冒烟等待从 300 ms 调整为 700 ms'],
            ['最终结果', '4 个检查全部通过，合并为 e895aa1'],
            ['自动合并', 'PR #3，开启后等待两项必需检查，合并为 36aec25'],
            ['发布', '标签 v2.0.1 指向 e895aa1，Release 已发布'],
            ['本地状态', 'main 已快进到 36aec25，v2.0.1 标签已拉取到本地'],
        ],
        widths=[4.2, 10.8],
        caption='表 1  本次操作的关键对象与结果',
    )

    add_h(doc, '二、先把四个概念分开', 1)
    add_body(doc, '提交、推送、PR 和发布经常被混在一起说，但它们解决的是不同问题。理解这四件事之后，界面上的按钮位置就会变得很自然。')

    add_h(doc, '2.1  提交与推送', 2)
    add_body(doc, '提交（commit）是在本地给当前改动拍一张快照，快照只存在于本机仓库；推送（push）是把本地提交上传到 GitHub 上的远程仓库。推送成功后，GitHub 上能看到这个分支，但 main 不会自动改变。')
    add_body(doc, '本次操作中，v2.0.1 的功能、测试和文档被拆成多个提交，最后一次推送把 feat/v2.0.1 分支整体上传到远程。')

    add_h(doc, '2.2  Pull Request', 2)
    add_body(doc, 'Pull Request（PR）不是 Git 的必选项，而是 GitHub 提供的协作层。它把“把 feat/v2.0.1 合进 main”这件事变成一个可讨论、可检查、可追溯的页面。即使只有一个人开发，PR 仍然有用，因为它把代码差异、提交记录和自动检查集中在一个地方。')

    add_h(doc, '2.3  CI 与 GitHub Actions', 2)
    add_body(doc, 'CI（持续集成）指每次代码变化后自动构建并运行测试。GitHub Actions 是 GitHub 自带的 CI 服务，它读取仓库里的 .github/workflows/*.yml 文件，按文件里的规则启动虚拟机、安装依赖、执行命令。')
    add_body(doc, '这次配置了两个 Job：领域层单测跑在 ubuntu-latest 上，界面冒烟跑在 windows-latest 上。后者需要 Windows，是因为冒烟脚本要调用本机安装的 Edge 浏览器。')

    add_h(doc, '2.4  Tag 与 Release', 2)
    add_body(doc, '标签（Tag）是给某个提交起的固定名字，例如 v2.0.1。它本身只是指向提交的一个引用，不会因为后续有新提交而移动。Release 则是 GitHub 在标签之上建立的发布页面，可以附发布说明和二进制文件。')
    add_body(doc, '在 GitHub 网页上创建 Release 时，可以同时新建标签；标签会在点击“Publish release”时真正创建，并指向当时选择的目标分支的最新提交。')

    add_h(doc, '三、工作流配置：让 GitHub 知道要跑什么', 1)
    add_body(doc, '仓库根目录下的 .github/workflows/test.yml 是整套自动化的入口。文件只有 63 行，结构分成三段：什么时候触发、用什么权限、跑哪些 Job。')
    add_image(doc, '09_workflow_yaml.png', '图 1  GitHub Actions 工作流文件（节选页面）', 9.8)
    add_body(doc, '触发段写了三种情况：推送到 main 或 feat/** 分支、创建或更新 Pull Request、以及在 Actions 页面手动触发。权限段只给了 contents: read，意思是工作流只能读仓库内容，不能改代码。并发段按工作流和分支分组，同一分支的新运行会取消旧运行，避免重复排队。')
    add_body(doc, 'unit 这个 Job 依次执行 actions/checkout、安装 Node 22、运行 model.test.js 和 rules.test.js。smoke 这个 Job 额外安装 Python 3.12，用 PowerShell 启动一个本地静态服务，再运行 smoke.js，最后把截图作为 artifact 上传。')
    add_body(doc, '这份文件提交到仓库后不需要在网页上再点“启用”。只要仓库的 Actions 功能处于开启状态，推送到匹配分支或打开 PR 就会自动触发。')

    add_h(doc, '四、第一步：提交并推送分支', 1)
    add_body(doc, '本地操作按功能拆分提交，提交信息使用“类型: 说明”的格式。实际用到的命令可以概括为下面四行。')
    add_code(doc, [
        'git switch -c feat/v2.0.1',
        'git add mobile android .github README.md',
        'git commit -m "feat: v2.0.1 五页界面与领域模型"',
        'git push -u origin feat/v2.0.1',
    ])
    add_body(doc, '这次并不是把所有改动塞进一个提交，而是按“存储层与平台层”“五页界面”“测试”“文档”“迁移修复”“规则用例与 Actions”“冒烟等待修复”拆成了 7 个提交。拆分的好处是 PR 页面能逐条看到改动意图，出问题时也容易定位到具体提交。')
    add_image(doc, '13_pr_commits.png', '图 2  Pull Request 中的 7 个提交', 9.8)
    add_body(doc, '推送完成后，GitHub 上出现 feat/v2.0.1 分支。此时 main 仍然停在原来的 bf5b8af，功能分支与 main 之间出现了一个可比较的差异。')

    add_h(doc, '五、第二步：创建 Pull Request', 1)
    add_body(doc, '在仓库页面进入 Pull requests，点击 New pull request，把 base 设为 main，compare 设为 feat/v2.0.1。GitHub 会自动列出两边差异和提交。标题写清楚这次变更的主题，说明里写三件事：做了什么、为什么做、本地验证结果。')
    add_body(doc, '本次 PR 的说明列出了五页界面、领域模型与迁移、规则用例与冒烟、GitHub Actions 配置，以及本地 model 32 项、rules 27 项、smoke 30 项通过的结果。说明不需要很长，但要让审查者不打开代码也能判断这次变更的范围。')
    add_body(doc, '点击 Create pull request 后，PR 进入打开状态。此时 GitHub 会按工作流里的 pull_request 触发器启动检查，检查结果直接显示在 PR 页面底部。')

    add_h(doc, '六、第三步：看 GitHub Actions 自动测试', 1)
    add_body(doc, 'PR 打开后，页面底部出现 4 个检查：领域层单测的 push 和 pull_request 各一次，界面冒烟的 push 和 pull_request 各一次。之所以有 4 个，是因为同一次提交既触发了分支推送，也触发了 PR 同步。')
    add_image(doc, '01_pr_checks_waiting.png', '图 3  PR 页面底部的检查状态', 9.8)
    add_body(doc, '第一次运行的结果并不全绿：领域层单测通过，界面冒烟在 push 这一侧失败，pull_request 这一侧还在运行。页面显示“1 failing, 1 in progress, 2 successful checks”。这说明自动检查确实在拦截问题，而不是走形式。')
    add_body(doc, '点进失败的“界面冒烟”，展开“起服务并跑冒烟”步骤，日志显示通过 29 项、失败 1 项。失败项是“完成状态与完成时间写入”。')
    add_image(doc, '02_smoke_failed_log.png', '图 4  冒烟失败日志：29 项通过、1 项失败', 9.8)
    add_body(doc, '从代码看，原因是测试脚本只等 300 毫秒就去读 localStorage，而本地存储的写队列同样延迟 300 毫秒。两者撞在同一时刻，本机运行较快时能读到，CI 机器较慢时断言先执行，于是失败。')
    add_body(doc, '修复方式不是改业务逻辑，而是让测试等过写队列：把勾选完成后的等待从 300 毫秒改成 700 毫秒，提交 b0607f1 并推送到同一个功能分支。推送后 GitHub Actions 自动重新运行，不需要在页面上手动点重跑。')
    add_image(doc, '03_checks_passed.png', '图 5  修复后 4 个检查全部通过', 9.8)
    add_body(doc, '四个检查全部变绿后，PR 页面显示“All checks have passed”。这时合并按钮才处于可合并状态。若仓库配置了分支保护规则，还可以把“检查通过”设为合并的前置条件，未通过时按钮会保持禁用。')
    add_body(doc, 'Actions 页面的运行列表保留了每次运行的结果、触发事件、分支和耗时。本次成功运行的耗时为 40 秒左右，失败的那次为 37 秒。')
    add_image(doc, '10_actions_runs.png', '图 6  Actions 运行记录（包含一次失败和后续成功）', 9.8)

    add_h(doc, '七、第四步：合并到 main', 1)
    add_body(doc, '检查通过后，在 PR 页面点击 Merge pull request，GitHub 弹出合并确认框。确认框里可以修改合并提交信息，默认是“Merge pull request #1 from xf94666/feat/v2.0.1”。本次保留默认信息，点击 Confirm merge。')
    add_body(doc, '合并完成后，PR 状态从 Open 变为 Merged，main 上多了一个合并提交 e895aa1。这个提交有两个父提交：一个是 main 原来的 bf5b8af，另一个是功能分支的 b0607f1。7 个功能提交的历史被完整保留，没有被压缩成一个。')
    add_image(doc, '05_pr_merged.png', '图 7  PR 合并完成', 9.8)
    add_body(doc, '本地 main 原本还停在 bf5b8af。合并后执行 git fetch --tags、git switch main、git branch --set-upstream-to=origin/main main、git pull --ff-only，把本地 main 快进到 e895aa1。--ff-only 的作用是只接受快进合并，避免在同步时意外产生新的合并提交。')

    add_h(doc, '八、第五步：创建 Tag 与 Release', 1)
    add_body(doc, '在仓库首页右侧进入 Releases，点击 Draft a new release。表单的第一项是“Choose a tag”。在输入框里输入 v2.0.1，GitHub 会提示“v2.0.1 will be created on publish”，表示这个标签会在发布时创建，而不是在输入时立刻创建。')
    add_body(doc, '目标分支保持 main，Release title 填 v2.0.1，说明写这次版本的三个重点：五页界面与双皮肤、领域模型与迁移、GitHub Actions 测试。确认“Latest”选中后，点击 Publish release。')
    add_image(doc, '07_release_ready.png', '图 8  Release 表单：标签将在发布时创建', 9.8)
    add_body(doc, '发布完成后，页面跳到 /releases/tag/v2.0.1。标签 v2.0.1 指向合并提交 e895aa1，Release 页面显示发布说明和两个源码压缩包。此时标签才真正出现在仓库的 Tags 列表里。')
    add_image(doc, '08_release_published.png', '图 9  v2.0.1 Release 发布结果', 9.8)
    add_body(doc, '这次 Release 只包含 GitHub 自动生成的 Source code (zip) 和 Source code (tar.gz)，没有上传 APK。如果要在手机上安装，仍需在本地运行 android/build.ps1 打出 APK，再回到这个 Release 页面点击“Attach binaries”上传。')
    add_image(doc, '11_tags.png', '图 10  标签列表中的 v2.0.1', 9.8)

    add_h(doc, '8.1  只创建标签、不建 Release 的做法', 2)
    add_body(doc, 'GitHub 网页的标签入口主要服务于 Release。如果只想给提交打一个标签，不建立发布页面，可以在本地执行下面的命令，再把标签推到远程。')
    add_code(doc, [
        'git tag -a v2.0.1 -m "v2.0.1"',
        'git push origin v2.0.1',
    ])
    add_body(doc, '这两种做法得到的标签都指向同一个提交，区别在于有没有 Release 页面、发布说明和附件。日常发版通常用 Release 表单，因为它把标签、说明和安装包放在同一个页面。')

    add_h(doc, '九、自动合并：从仓库设置到实际合并', 1)
    add_body(doc, '前面第七节的合并是人工点击完成的。为了验证“检查通过后自动合并”，本次又在同一个仓库做了一次独立实验：PR #3 只改 README，开启 auto-merge 后不点合并按钮，观察 GitHub 是否会在两项必需检查通过后自行合并。结果成功，合并提交为 36aec25。')
    add_body(doc, '先分清两个开关。仓库设置里的 Allow auto-merge 只是“允许使用这个功能”；真正对某个 PR 生效，还要在该 PR 上点 Enable auto-merge。两者都打开，GitHub 才会在条件满足时自动执行合并。')

    add_table(
        doc,
        ['设置项', '位置', '作用'],
        [
            ['Allow auto-merge', 'Settings → General → Pull Requests', '允许仓库中的 PR 使用自动合并'],
            ['必需状态检查', 'Settings → Branches → main 的规则', '规定哪些检查必须通过'],
            ['Enable auto-merge', 'PR 页面右侧', '对当前 PR 开启自动合并'],
            ['Confirm auto-merge', 'PR 合并确认框', '确认合并方式并生效'],
        ],
        widths=[3.8, 6.4, 4.8],
        caption='表 2  自动合并涉及的四个入口',
    )

    add_h(doc, '9.1  允许仓库使用 auto-merge', 2)
    add_body(doc, '进入 Settings → General，滚动到 Pull Requests 区域，勾选 Allow auto-merge。这个开关没有保存按钮，勾选后立即生效；页面出现勾选标记即表示成功。')
    add_image(doc, '14_auto_merge_setting.png', '图 11  仓库设置中勾选 Allow auto-merge', 9.8)
    add_body(doc, '只打开这个开关，PR 上会出现 Enable auto-merge 按钮，但仓库还没有规定“必须等哪些检查”。如果没有任何必需检查，开启自动合并可能在条件已满足时立刻合并，起不到等待测试的作用。')

    add_h(doc, '9.2  把两项 CI 设为必需检查', 2)
    add_body(doc, '进入 Settings → Branches → Add classic branch protection rule（也可以使用 Rulesets）。Branch name pattern 填 main；勾选 Require status checks to pass before merging；在检查列表中选择领域层单测和界面冒烟；再勾选 Require branches to be up to date before merging。保存后，main 的规则页会列出这两项。')
    add_image(doc, '15_required_checks.png', '图 12  main 的必需状态检查', 9.8)
    add_body(doc, '本次在网页上确认了字段，最终通过 GitHub REST API 写入同一条规则：PUT /repos/xf94666/daybook/branches/main/protection，required_status_checks.contexts 为领域层单测、界面冒烟，strict 为 true。这样网页和 API 看到的是同一条保护规则。')

    add_h(doc, '9.3  在 PR 上开启自动合并', 2)
    add_body(doc, '创建 PR #3 后，检查还在运行。PR 页面右侧出现 Enable auto-merge。点击后弹出确认框，显示当前 0 / 2 checks OK，按钮文字为 Confirm auto-merge。确认合并方式后点击确认。')
    add_image(doc, '16_auto_merge_confirm.png', '图 13  自动合并确认框：0 / 2 检查尚未完成', 9.8)
    add_body(doc, '确认后，PR 页面出现 xf94666 enabled auto-merge，并提示 Some checks haven\'t completed yet。此时没有合并，GitHub 在等两项必需检查。')
    add_image(doc, '17_auto_merge_waiting.png', '图 14  已开启自动合并，等待检查完成', 9.8)

    add_h(doc, '9.4  检查通过后自动合并', 2)
    add_body(doc, '约 40 秒后刷新页面，PR 状态变为 Merged，页面显示 xf94666 merged，没有再出现需要点击的合并按钮。合并提交为 36aec25。随后本地执行 git switch main、git pull --ff-only，快进到该提交；临时分支已删除。')
    add_image(doc, '18_auto_merge_merged.png', '图 15  自动合并完成', 9.8)

    add_h(doc, '9.5  它能保证什么，不能保证什么', 2)
    add_body(doc, '自动合并保证的是“条件满足才执行合并”，不保证代码正确。它不会写测试、不会 review、不会构建 APK，也不会部署。若分支保护要求人工 approve，auto-merge 会停在等待审批；若必需检查失败，PR 会保持打开；若两个 PR 各自通过但合起来冲突，仍可能出问题，这时需要 merge queue 或合并后重跑。')
    add_body(doc, '本次实验也说明：如果没有把检查设为必需，auto-merge 可能在没有等待测试的情况下就合并。因此正确顺序是先配置必需检查，再在 PR 上开启自动合并。')

    add_h(doc, '十、费用、权限与边界', 1)
    add_body(doc, '这个仓库是 Public，使用 GitHub 托管的 ubuntu-latest 和 windows-latest 运行器不产生 Actions 费用。私有仓库会消耗账户套餐内的每月分钟数，超出后按分钟计费；Windows 运行器通常比 Linux 消耗更快。若改用自建运行器，则费用由自建机器承担。')
    add_body(doc, '这套配置默认只做测试，不会自动部署。自动合并需要另外开启：本次已经在仓库设置里允许 auto-merge，并把领域层单测、界面冒烟设为 main 的必需检查，因此 PR #3 能在两项检查通过后自动合并。若没有配置必需检查，开启 auto-merge 可能在条件已满足时立即合并，起不到等待测试的作用。')
    add_body(doc, '公开仓库的 Actions 日志和截图对所有人可见。如果以后仓库转为私有，或工作流里加入部署密钥、签名证书，应使用 GitHub Secrets 保存敏感信息，不要把密钥写进 YAML 或前端代码。')

    add_h(doc, '十一、常见问题与命令清单', 1)
    add_h(doc, '11.1  推送后没有自动运行', 2)
    add_body(doc, '先看 Actions 页面是否显示工作流。若完全没有记录，检查文件是否在 .github/workflows/ 下、扩展名是否为 .yml 或 .yaml、分支是否匹配 on.push.branches。若文件存在但 YAML 解析失败，Actions 页面会给出红色错误，按提示修正缩进或表达式。')
    add_h(doc, '11.2  PR 显示检查失败，但本地能通过', 2)
    add_body(doc, '优先看失败日志的具体断言，而不是只看“失败”两个字。本次就是典型的时序差异：本地快、CI 慢，300 毫秒的等待在本地够用，在 CI 不够用。修复时应让测试等待明确的落盘信号，或把等待时间留出余量，而不是直接删掉断言。')
    add_h(doc, '11.3  Tag 和 Release 的区别', 2)
    add_body(doc, 'Tag 是一个指向提交的引用，Release 是建立在 Tag 上的发布页面。可以先有 Tag 再建 Release，也可以在 Release 表单里同时创建 Tag。删除 Release 不一定会删除 Tag，删除 Tag 则会让对应的 Release 失去依托。')
    add_h(doc, '11.4  自动合并为什么没有立刻合', 2)
    add_body(doc, '先看 PR 页面是否显示 Some checks haven\'t completed yet 或 Waiting for approval。自动合并要等所有必需检查和审批满足；若一直没有动静，检查仓库设置里 Allow auto-merge 是否开启、main 的必需检查是否包含当前 Job 名称、分支是否落后于 main。若没有任何必需检查，开启后可能会立即合并。')
    add_h(doc, '11.5  本次用到的命令', 2)
    add_code(doc, [
        '# 提交并推送功能分支',
        'git switch -c feat/v2.0.1',
        'git add mobile android .github README.md',
        'git commit -m "feat: v2.0.1 五页界面与领域模型"',
        'git push -u origin feat/v2.0.1',
        '',
        '# 合并后同步本地 main',
        'git fetch --tags',
        'git switch main',
        'git branch --set-upstream-to=origin/main main',
        'git pull --ff-only',
        '',
        '# 仅打标签（不走 Release 页面时）',
        'git tag -a v2.0.1 -m "v2.0.1"',
        'git push origin v2.0.1',
    ])

    add_body(doc, '这次流程的意义不在于记住了几个按钮，而在于建立了一条可重复的路径：功能分支承载改动，PR 承载审查与自动检查，main 只接受检查通过的合并，Tag 与 Release 把某一个确定的提交固定下来。配置好必需检查和 auto-merge 后，合并这一步也可以由 GitHub 自动完成；下次发版照这条路径走，结果就可以复现。', before=6)

    # 打开时更新域
    settings = doc.settings.element
    updateFields = OxmlElement('w:updateFields')
    updateFields.set(qn('w:val'), 'true')
    settings.append(updateFields)

    doc.save(str(OUT))
    print(OUT)


if __name__ == '__main__':
    main()
