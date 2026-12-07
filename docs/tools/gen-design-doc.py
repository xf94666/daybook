# -*- coding: utf-8 -*-
"""生成《时间日志复刻 · 分析与设计文档》Word。
用法：python docs/tools/gen-design-doc.py
"""
import pathlib
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = pathlib.Path(
    r"C:\Users\lenovo\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace"
    r"\.sessions\38458398839516674\agents\m_0cwGHsE2tMx\shots"
)
OUT = ROOT / "docs" / "时间日志复刻-分析与设计文档.docx"

CN = "宋体"
CN_BOLD = "黑体"
CN_SUB = "楷体"
EN = "Times New Roman"
MONO = "Consolas"

doc = Document()

# ── 页面：A4 + 2.5cm ──
sec = doc.sections[0]
sec.page_width = Cm(21.0)
sec.page_height = Cm(29.7)
sec.top_margin = Cm(2.5)
sec.bottom_margin = Cm(2.5)
sec.left_margin = Cm(2.5)
sec.right_margin = Cm(2.5)


def set_run_font(run, cn=CN, en=EN, size=12, bold=False, color=None):
    run.font.name = en
    run.font.size = Pt(size)
    run.bold = bold
    if color:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), en)
    rfonts.set(qn("w:hAnsi"), en)
    rfonts.set(qn("w:eastAsia"), cn)


# ── 样式 ──
st = doc.styles["Normal"]
st.font.name = EN
st.font.size = Pt(12)
st.element.rPr.rFonts.set(qn("w:eastAsia"), CN)
st.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
st.paragraph_format.space_before = Pt(0)
st.paragraph_format.space_after = Pt(0)
st.paragraph_format.first_line_indent = Pt(24)
st.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

for name, cn, size, before, after in (
    ("Heading 1", CN_BOLD, 16, 14, 6),
    ("Heading 2", CN_BOLD, 14, 11, 5),
    ("Heading 3", CN_BOLD, 12, 9, 4),
):
    s = doc.styles[name]
    s.font.name = EN
    s.font.size = Pt(size)
    s.font.bold = True
    s.font.color.rgb = RGBColor(0, 0, 0)
    s.element.rPr.rFonts.set(qn("w:eastAsia"), cn)
    s.paragraph_format.space_before = Pt(before)
    s.paragraph_format.space_after = Pt(after)
    s.paragraph_format.first_line_indent = Pt(0)
    s.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    s.paragraph_format.keep_with_next = True


def para(text="", style=None, indent=True, align=None, size=12, cn=CN, bold=False):
    p = doc.add_paragraph(style=style)
    if not indent:
        p.paragraph_format.first_line_indent = Pt(0)
    if align is not None:
        p.alignment = align
    if text:
        r = p.add_run(text)
        set_run_font(r, cn=cn, size=size, bold=bold)
    return p


def h1(t):
    doc.add_heading(t, level=1)


def h2(t):
    doc.add_heading(t, level=2)


def h3(t):
    doc.add_heading(t, level=3)


def body(t):
    para(t)


def bullets(items):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        pf = p.paragraph_format
        pf.first_line_indent = Pt(-18)
        pf.left_indent = Pt(18)
        pf.space_before = Pt(2)
        pf.space_after = Pt(2)
        pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
        r = p.add_run(it)
        set_run_font(r, size=12)


def numbered(items):
    for it in items:
        p = doc.add_paragraph(style="List Number")
        pf = p.paragraph_format
        pf.first_line_indent = Pt(-18)
        pf.left_indent = Pt(18)
        pf.space_before = Pt(2)
        pf.space_after = Pt(2)
        pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
        r = p.add_run(it)
        set_run_font(r, size=12)


def shade(el, hexcolor):
    sh = OxmlElement("w:shd")
    sh.set(qn("w:val"), "clear")
    sh.set(qn("w:color"), "auto")
    sh.set(qn("w:fill"), hexcolor)
    el.append(sh)


def code(lines, caption=None):
    """代码块：等宽字体 + 浅灰底，段前段后各 4pt。"""
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = tbl.cell(0, 0)
    cell.width = Cm(16)
    shade(cell._tc.get_or_add_tcPr(), "F4F5F7")
    first = True
    for ln in lines:
        p = cell.paragraphs[0] if first else cell.add_paragraph()
        first = False
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(ln)
        set_run_font(r, cn=CN, en=MONO, size=9.5)
    if caption:
        cap(caption)
    else:
        para("", indent=False)


def cap(text):
    p = para(text, indent=False, align=WD_ALIGN_PARAGRAPH.CENTER, size=10.5)
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE


def _auto_widths(headers, rows, total_cm=16.0):
    """按内容长度估算列宽，保证总宽等于版心宽度。"""
    def vis(s):
        s = str(s)
        return sum(1.0 if ord(c) > 127 else 0.55 for c in s)

    n = len(headers)
    need = []
    for i in range(n):
        col = [vis(headers[i])] + [vis(r[i]) for r in rows if i < len(r)]
        col.sort()
        typical = col[int(len(col) * 0.8)] if col else 4
        need.append(max(3.0, min(typical, 26.0)))
    s = sum(need)
    widths = [max(2.6, total_cm * x / s) for x in need]
    diff = total_cm - sum(widths)
    widths[int(max(range(n), key=lambda i: widths[i]))] += diff
    return [round(w, 2) for w in widths]


def table(headers, rows, caption=None, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    if widths is None:
        widths = _auto_widths(headers, rows)
    hdr = t.rows[0]
    for i, htxt in enumerate(headers):
        c = hdr.cells[i]
        c.text = ""
        p = c.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        r = p.add_run(htxt)
        set_run_font(r, size=10.5, bold=True)
        shade(c._tc.get_or_add_tcPr(), "F2F4F7")
        c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    trpr = hdr._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    trpr.append(el)
    for row in rows:
        cells = t.add_row().cells
        for i, val in enumerate(row):
            c = cells[i]
            c.text = ""
            p = c.paragraphs[0]
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(2)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if len(str(val)) <= 8 else WD_ALIGN_PARAGRAPH.LEFT
            r = p.add_run(str(val))
            set_run_font(r, size=10.5)
            c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    for r_ in t.rows:
        trpr = r_._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        trpr.append(cs)
        for i, w in enumerate(widths):
            if i < len(r_.cells):
                r_.cells[i].width = Cm(w)
    for i, w in enumerate(widths):
        if i < len(t.columns):
            t.columns[i].width = Cm(w)
    if caption:
        cap(caption)
    else:
        para("", indent=False)
    return t


def picture(name, caption, width_cm=None, max_h_cm=15.0):
    """图片统一：宽不超过 15cm、高不超过 max_h_cm，水平居中，图注在下。"""
    p = SHOTS / name
    if not p.exists():
        return
    from PIL import Image
    with Image.open(str(p)) as im:
        ratio = im.width / im.height
    w = 15.0 if width_cm is None else min(width_cm, 15.0)
    if w / ratio > max_h_cm:
        w = max_h_cm * ratio
    para("", indent=False)
    doc.add_picture(str(p), width=Cm(w))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.paragraphs[-1].paragraph_format.first_line_indent = Pt(0)
    doc.paragraphs[-1].paragraph_format.space_before = Pt(8)
    doc.paragraphs[-1].paragraph_format.space_after = Pt(2)
    doc.paragraphs[-1].paragraph_format.keep_with_next = True
    cap(caption)


def picture_abs(path, caption, width_cm=None, max_h_cm=15.0):
    """按绝对路径插图。"""
    p = pathlib.Path(path)
    if not p.exists():
        return
    from PIL import Image
    with Image.open(str(p)) as im:
        ratio = im.width / im.height
    w = 15.0 if width_cm is None else min(width_cm, 15.0)
    if w / ratio > max_h_cm:
        w = max_h_cm * ratio
    para("", indent=False)
    doc.add_picture(str(p), width=Cm(w))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.paragraphs[-1].paragraph_format.first_line_indent = Pt(0)
    doc.paragraphs[-1].paragraph_format.space_before = Pt(8)
    doc.paragraphs[-1].paragraph_format.space_after = Pt(2)
    doc.paragraphs[-1].paragraph_format.keep_with_next = True
    cap(caption)


def toc():
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), r'TOC \o "1-2" \h \z \u')
    r = OxmlElement("w:r")
    t = OxmlElement("w:t")
    t.text = "（在 Word 中选中目录后按 F9 更新）"
    r.append(t)
    fld.append(r)
    p._p.append(fld)
    # 打开文档时自动刷新目录域
    settings = doc.settings.element
    upd = OxmlElement("w:updateFields")
    upd.set(qn("w:val"), "true")
    settings.append(upd)


def footer_page_number():
    ftr = doc.sections[0].footer
    p = ftr.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Pt(0)
    r = p.add_run()
    set_run_font(r, size=10.5)
    fld = OxmlElement("w:fldChar")
    fld.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = "PAGE"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    r._r.append(fld)
    r._r.append(instr)
    r._r.append(end)


# ════════════════════════════════════════════════════════════════
# 封面
# ════════════════════════════════════════════════════════════════
for _ in range(4):
    para("", indent=False)
p = para("时间日志复刻 · 分析与设计文档", indent=False, align=WD_ALIGN_PARAGRAPH.CENTER,
         size=18, cn=CN_BOLD, bold=True)
p.paragraph_format.space_after = Pt(18)
p = para("把平板上的「时间日志」全部功能复刻到 Daybook（com.planbook.local）",
         indent=False, align=WD_ALIGN_PARAGRAPH.CENTER, size=12, cn=CN_SUB)
p.paragraph_format.space_after = Pt(12)
para("版本 v1.4 · 2026-12-07", indent=False, align=WD_ALIGN_PARAGRAPH.CENTER, size=12, cn=CN_SUB)
para("项目目录：D:\\Code\\Project\\vibe\\plan", indent=False,
     align=WD_ALIGN_PARAGRAPH.CENTER, size=12, cn=CN_SUB)
doc.add_page_break()

# ════════════════════════════════════════════════════════════════
# 目录
# ════════════════════════════════════════════════════════════════
h1("目录")
toc()
doc.add_page_break()

# ════════════════════════════════════════════════════════════════
h1("1 文档概述")

h2("1.1 背景")
body("用户的平板上装有一款时间记录应用「时间日志」（包名 me.liujia95.solitude，Flutter 实现，"
     "版本 1.8.3）。用户希望把这款应用已经实现的全部功能，复刻到自己维护的项目 Daybook"
     "（包名 com.planbook.local，前端为 WebView 网页，Android 壳为自研极简壳）上，"
     "要求功能尽量完整、信息存储在本地、前端页面尽量一致。")
body("在本次任务之前，Daybook 已经完成过一轮界面改版讨论并交付过预览页，但代码尚未按预览落地；"
     "用户随后明确要求以「时间日志」为准进行整体复刻，并要求在设计过程中产出一份 Word 设计文档，"
     "记录分析与设计过程，包含具体的功能代码设计。")

h2("1.2 目标")
bullets([
    "功能目标：时间线（含五种视图）、事件记录与计时、分类与标签、晨间日志与夜晚总结、"
    "待办项（含三种视图）、全屏计时页、统计（日常／分析／标签）、我的页与七个子页、搜索、"
    "数据管理与备份，全部在本地实现。",
    "数据目标：所有数据存放在本机，不依赖任何服务器；提供内部归档备份、外部导出与恢复能力。",
    "界面目标：页面结构、交互路径、视觉风格与「时间日志」尽量一致。",
    "工程目标：保留现有 Android 壳与构建脚本，前端以零依赖的原生网页实现，可直接打包安装。",
])

h2("1.3 范围")
table(
    ["范围", "内容"],
    [
        ["纳入", "上述全部业务功能、界面与本地存储；壳层新增内部归档（archive）接口；构建脚本适配新文件清单"],
        ["不纳入", "会员与云端同步、桌面小部件、悬浮窗、通知栏计时、NFC、URL Scheme、"
                   "系统目录选择器（SAF）、语音播报（保留开关与降级提示）"],
        ["保留", "现有壳层的更新、局域网同步、日志、相机等能力不删除，仅在界面上不主动暴露"],
    ],
    caption="表1 本次复刻的范围划分",
)

h2("1.4 术语")
table(
    ["术语", "含义"],
    [
        ["事件", "一条时间记录，含起止时间、分类、标签、备注与状态"],
        ["未开始", "事件已创建但尚未计时；轴视图中显示绿色「未开始」标签与绿色「开始」按钮"],
        ["进行中", "正在计时的事件，主文字显示已用时长，按钮变为红色「完成」"],
        ["已完成", "计时结束、结束时间已写入的事件"],
        ["未记录", "两个事件之间没有被任何事件覆盖的时间段"],
        ["上尾", "添加事件面板中「上一条事件的结束时间」，用于连续记录"],
        ["无间隙计时", "完成一次计时后立即开始下一次计时，避免产生几秒的未记录"],
        ["分类", "两级层级结构，父分类下可挂子分类；事件挂在叶子或父分类上"],
        ["标签", "跨分类的维度标记，例如「高效」「低效」"],
        ["归档", "把分类、标签或待办移出主列表但保留数据"],
    ],
    caption="表2 术语表",
)

# ════════════════════════════════════════════════════════════════
h1("2 目标应用分析")

h2("2.1 识别与版本")
body("目标应用通过逐个读取平板上已安装 APK 的 application-label 确认：me.liujia95.solitude "
     "对应「时间日志」，versionName 1.8.3、versionCode 183、minSdk 21、targetSdk 35，"
     "为 Flutter 应用。其余候选应用（Moodiary、自由笔记、Moonlight 等）均非目标。")
body("分析手段：以 adb 截图配合坐标点击逐页遍历，共取得 47 张有效截图，覆盖全部主页面与主要子页面。"
     "该应用为 Flutter 渲染，uiautomator 无法取得控件树，因此交互细节以截图与实测点击为准。")

h2("2.2 信息架构")
table(
    ["层级", "页面", "要点"],
    [
        ["底栏", "时间线", "周条、晨间日志、事件轴、夜晚总结、FAB；五种视图可切换"],
        ["底栏", "待办项", "分组卡片、三种视图、排序与显示开关"],
        ["底栏", "计时", "全屏表盘、开始／预估时间"],
        ["底栏", "统计", "日常／分析／标签三个页签"],
        ["底栏", "我的", "数据卡、七宫格、快捷计时、其他"],
        ["子页", "添加／编辑事件面板", "时间滚轮、分类网格、标签、备注、历史备注"],
        ["子页", "分类选择器", "网格／列表切换、搜索、层级列表"],
        ["子页", "时长选择器", "快捷增减、滑块、固定起始／固定结束"],
        ["子页", "搜索", "关键字、分类筛选、结果汇总、按日期分组"],
        ["子页", "晨间日志／夜晚总结编辑", "日期卡、可选标题、正文"],
        ["子页", "分类管理", "两级层级、折叠全部、排序、批量、归档"],
        ["子页", "标签管理", "空态说明、添加、批量、归档"],
        ["子页", "数据管理", "本地内部、备份文件、本地外部、云端"],
        ["子页", "总结管理", "搜索、统计、汇总展示"],
        ["子页", "个性化", "夜间模式、底栏、语音、时长格式、字体色、计时相关开关"],
        ["子页", "计划", "空态、添加计划（标题／类型／颜色）"],
        ["子页", "行为链", "空态、添加行为链、帮助"],
    ],
    caption="表3 目标应用的信息架构",
)

h2("2.3 逐页功能拆解")

h3("2.3.1 时间线页")
body("首屏自上而下依次为：顶栏（日期「12月07日 ›」，日期不是今天时右侧出现「今」按钮；"
     "右侧三个图标依次为视图／排序、搜索、更多）、周条（周一至周日，今天以蓝色圆角块显示「今」"
     "并带事件数角标，选中日高亮）、晨间日志卡片、事件轴、夜晚总结卡片、空状态插画、"
     "右下角 FAB、底部五项导航（时间线带红色角标）。")
body("事件轴条目结构：左侧为开始时间与下方小字时间，中部紫色圆点，主文字为时间段或时长，"
     "其下为绿色「未开始」状态标签，右侧为橙色分类标签；未开始的事件右侧有绿色「开始」按钮，"
     "计时中变为红色「完成」按钮，主文字改为已用时长。")
picture("tj-02-timeline.png", "图1 时间线首屏（周条、晨间日志、事件轴、夜晚总结、底栏）")
picture("tj-03-more.png", "图2 更多菜单：视图行与十余项开关")

h3("2.3.2 五种视图")
table(
    ["视图", "结构", "用途"],
    [
        ["轴", "时间轴卡片流", "默认视图，按时间顺序记录与计时"],
        ["块", "24 行 × 12 列（5 分钟一格）网格 + 右侧分类图例", "一眼看整天时间构成，可折叠、锁定"],
        ["日", "0–23 点小时刻度 + 半小时虚线 + 横向事件条 + 蓝色「现在」线", "单日精确排布"],
        ["日程", "周网格（0–23 行 × 7 列）+「添加时间段日程」", "用于安排未来日程"],
        ["周", "7 列 × 24 行网格 + 现在线", "整周实际记录"],
    ],
    caption="表4 时间线的五种视图",
)
body("切换方式有两处：点顶栏视图按钮弹出的视图栏会临时替换周条，选中后自动收起；"
     "底栏「时间线」单击可在已勾选的视图间循环切换，长按回到弹框，弹框内可勾选要显示的视图，"
     "并带有「单击底栏切换／长按回到弹框」开关。")
picture("tj-50-block.png", "图3 块视图：5 分钟网格与分类图例")
picture("tj-51-day.png", "图4 日视图：小时刻度、事件条与「现在」线")
picture("tj-53-week.png", "图5 周视图：7 列 × 24 行网格")

h3("2.3.3 添加／编辑事件面板")
body("面板顶部右侧为分类选择器（默认「无分类 ›」）与时长选择器（默认「0秒 ›」），"
     "左上角浮动「全选」图标与关闭按钮。主体为两列时间滚轮：添加态左列标签为「上尾」"
     "（上一条结束时间）、右列为「当前」；编辑态无标签，中间浮出「未开始」等状态字。"
     "其下为分类芯片网格（含「管理」入口）、标签入口、备注输入（0/5000）与「历史备注」按钮，"
     "底部为「继续添加／添加」，编辑态为「开始计时／修改」。")
picture("tj-33-addevent.png", "图6 添加事件面板")
picture("tj-34-catpick.png", "图7 分类选择器：网格／列表切换、搜索、层级列表")
picture("tj-35-durpick.png", "图8 时长选择器：快捷增减、滑块、固定起始／固定结束")

h3("2.3.4 计时与状态流转")
body("实测行为：未开始事件点「开始」后进入计时态，条目主文字显示已用时长（如「3秒」），"
     "按钮变为红色「完成」；计时起点为点击「开始」的时刻，而不是事件创建时刻。"
     "点「完成」后事件写入结束时间并变为已完成，同时在当前时间自动新建一条「未开始」事件，"
     "以便继续记录。更多菜单中的「无间隙计时」打开时，完成后直接开始下一次计时，"
     "不产生几秒的未记录。")
picture("tj-44-running.png", "图9 计时运行态：主文字显示已用时长，按钮变红")

h3("2.3.5 待办项页")
body("顶栏四个图标依次为全选、归档、新建、更多。主体为分组卡片（未分组／已完成／已放弃，"
     "各带数量、更多按钮与折叠箭头）。更多菜单包含三种视图（列表／看板／四象限）、排序，"
     "以及「显示已完成」「显示已放弃」两个开关。新建面板含标题「准备做什么?」、"
     "描述「添加描述」，底部图标依次为日期、优先级、分组、全屏展开、发送。")
picture("tj-10-tasks.png", "图10 待办项页：分组卡片与顶栏图标")
picture("tj-62-todo-menu.png", "图11 待办项更多菜单：三种视图、排序与显示开关")
picture("tj-60-todo-add.png", "图12 待办新建面板")

h3("2.3.6 计时页")
body("全屏页面：左上关闭、顶部居中大号数字、右上设置与灯泡；中部为带 12／3／6／9 刻度的大表盘与指针，"
     "中心显示事件名与当前时间，下方提示「请输入你将要做的事情」，底部为「开始」与「预估时间」按钮。"
     "点「预估时间」弹出时／分／秒滚轮，带「编辑」「+」与「取消／确认」。")
picture("tj-11b-timerclosed.png", "图13 计时页：表盘、事件名、开始与预估时间")

h3("2.3.7 统计页")
body("顶部三个页签为日常／分析／标签。日常页含范围切换（日／周／月／年／自）与日期步进、"
     "「时钟图」卡片（上午／下午切换、可折叠、12 小时钟面扇区）、"
     "「总时长汇总」环形图（中心为总时长，分段显示未记录与剩余时间），"
     "其下为明细行（图标、名称、次数、百分比、进度条、时长、进入下一级），"
     "未记录行带「0%」与「昨日同期」徽标。")
body("分析页为按分类单独分析的模块：可创建分析，绑定分类并设置「一天起始时间」"
     "（例如把一天起点设为昨天中午 12:00，避免跨天把一段完整睡眠拆成两段），"
     "卡片展示日均、周总与一周柱状图或月度网格。标签页按范围汇总各标签的时长。")
picture("tj-12-stats.png", "图14 统计页日常页签：时钟图与汇总")
picture("tj-12b-stats-scroll.png", "图15 统计页滚动：环形图与明细行")
picture("tj-64-analysis.png", "图16 统计页分析页签：功能说明与示例卡片")

h3("2.3.8 我的页与子页")
body("我的页右上为设置与通知铃（带红点），其下为头像、昵称「未命名」、邮箱与「开通会员」，"
     "数据卡显示事件个数与使用天数，七宫格为分类管理、标签管理、数据管理、总结管理、"
     "个性化、计划、行为链；再往下是「快捷计时」组（小部件、悬浮窗、通知栏、NFC、URL Scheme）"
     "与「其他」组（意见反馈、帮助手册、关于）。")
picture("tj-13-profile.png", "图17 我的页：数据卡与七宫格")
picture("tj-22-data.png", "图18 数据管理：本地内部、备份文件、本地外部、云端")
picture("tj-24-personal.png", "图19 个性化：夜间模式、底栏、语音、时长格式、字体色等")
picture("tj-67-settings2.png", "图20 个性化（续）：计时完成后弹窗、开始计时时弹窗、事件过滤等")

h2("2.4 状态机与关键规则")
table(
    ["规则", "内容"],
    [
        ["事件状态", "未开始 → 进行中 → 已完成；未开始事件点「开始」时把开始时间重置为当前时刻"],
        ["完成后行为", "默认在当前时间自动新建一条未开始事件；打开「无间隙计时」时直接开始下一次计时"],
        ["事件过滤", "完成时不保存时长小于等于设定值（默认 0 秒）的事件"],
        ["开始计时时弹窗", "默认开启，开始计时时先弹出分类选择"],
        ["计时完成后弹窗", "默认关闭，开启后每次计时完成弹出上一个计时的编辑面板"],
        ["跨天处理", "分析模块通过「一天起始时间」自定义一天的起点，解决跨天拆分问题"],
        ["未记录", "更多菜单可开关是否显示未记录的时间段"],
        ["倒序", "轴视图可倒序显示"],
        ["简略视图", "条目以更紧凑的形式展示"],
        ["每日总结", "控制是否显示晨间日志与夜晚总结卡片"],
    ],
    caption="表5 目标应用的关键规则",
)

h2("2.5 数据与备份线索")
bullets([
    "数据管理页提示「建议开启存储权限，防止数据丢失」。",
    "本地（内部）显示数据项数量并标注「卸载会丢失」，备份文件形如「设备名(自动备份).bak」，"
    "带大小与时间。",
    "本地（外部）标注「卸载不丢失」，未设置时显示「未设置备份目录」与「选择目录」按钮。",
    "云端标注「多端共享」，入口为「开通会员」，属付费能力。",
    "首次启动弹出「指定时间日志备份目录」对话框，说明 Android 11 起改为指定目录读写，"
    "建议选择 Documents 目录，可「暂不设置」。",
])

h2("2.6 未能验证的部分")
table(
    ["未验证项", "原因", "处置"],
    [
        ["更多菜单下半部分", "菜单较长，未滚动到底", "按同类应用的常见项补齐为「语音播报／复制全天／粘贴覆盖／导出剪贴板」，并在文档标注"],
        ["行为链的具体语义", "帮助按钮尝试打开外部浏览器，被系统确认框拦截", "按「把一组固定动作按顺序连续计时」实现，并内置帮助说明"],
        ["日期选择器", "点击坐标未命中", "自行实现日历选择面板"],
        ["标签选择器内容", "标签为空时点击无反应", "自行实现多选标签面板"],
        ["底栏角标含义", "无法从界面反推", "定义为「今日未开始事件数」"],
        ["计划「类型」可选项", "未展开", "实现为次数目标与时长目标两类"],
    ],
    caption="表6 未验证项与处置",
)

# ════════════════════════════════════════════════════════════════
h1("3 现有项目现状与差距")

h2("3.1 现状")
table(
    ["部分", "现状"],
    [
        ["前端", "mobile/ 目录，纯静态网页：index.html、style.css、skin-card.css、model.js、store.js、platform.js、app.js"],
        ["存储", "store.js 以 localStorage 分片全量读写，300ms 合并写入"],
        ["平台桥", "platform.js 统一封装壳层的 @JavascriptInterface，含复制、导出备份、更新、局域网同步等"],
        ["壳层", "android/src 下 MainActivity 等 Java 源码，通过 https://app.local 虚拟域名加载 assets，保证 localStorage 有稳定 origin"],
        ["构建", "android/build.ps1 用 aapt2 + javac + d8 + zipalign + apksigner 产出 APK，文件清单写死"],
        ["测试", "mobile/test 下有模型单元测试与基于无头 Edge（CDP）的交互冒烟脚本"],
    ],
    caption="表7 Daybook 现状",
)

h2("3.2 差距与处置")
table(
    ["目标功能", "现状", "处置"],
    [
        ["时间线五视图", "无（原有今天／任务／季度／统计四页）", "重写前端，以时间线为主页并实现五种视图"],
        ["事件计时状态机", "无", "在模型层实现状态机与计时逻辑"],
        ["分类／标签", "有简单分类", "改为两级分类树与独立标签体系"],
        ["晨间日志／夜晚总结", "无", "新增日志实体与编辑页"],
        ["待办项三视图", "有简单待办", "重写为分组列表／看板／四象限"],
        ["全屏计时页", "无", "新增表盘计时页与预估时间"],
        ["统计三页签", "有统计但口径不同", "按日常／分析／标签重写"],
        ["我的页与七子页", "部分", "补齐分类管理、标签管理、数据管理、总结管理、个性化、计划、行为链"],
        ["内部归档备份", "仅有导出到下载目录", "壳层新增 archive 读写删接口，前端实现备份文件列表与自动备份"],
    ],
    caption="表8 差距对照与处置",
)

h2("3.3 复刻策略")
bullets([
    "先备份：建立 git 快照分支与压缩包，确保任何时刻可回滚。",
    "保留壳层与构建链路，只扩展归档接口与文件清单。",
    "前端整体重写，但沿用「模型层 + 存储层 + 平台桥 + 界面层」的分层，避免把业务逻辑写进界面。",
    "界面以「时间日志」截图为准，配色、圆角、字号、间距尽量对齐。",
    "对无法复刻的系统级能力，保留入口并给出明确说明，不做假实现。",
])

# ════════════════════════════════════════════════════════════════
h1("4 总体设计")

h2("4.1 分层架构")
table(
    ["层", "文件", "职责"],
    [
        ["存储层", "store.js", "localStorage 分片读写、合并写、导入导出、占用统计"],
        ["模型层", "model.js", "实体结构、默认值、领域规则、统计计算、格式化；不触碰 DOM"],
        ["平台桥", "platform.js", "壳层能力封装；无壳时降级为浏览器实现"],
        ["界面层", "app.js 及各视图文件", "路由、渲染、事件委托、弹层与提示"],
        ["壳层", "android/src", "WebView 容器、归档接口、更新与同步等系统能力"],
    ],
    caption="表9 分层与文件职责",
)

h2("4.2 路由与导航")
body("采用单页应用：全局状态 state 记录当前底栏页签、子页栈、选中日期、当前视图等；"
     "渲染函数根据状态重建对应容器内容。子页以「全屏页」形式压入栈，返回时出栈，"
     "系统返回键通过壳层回调交给界面层处理（先关弹层、再退子页、最后才退出应用）。")
code([
    "state = {",
    "  tab: 'timeline' | 'todo' | 'timer' | 'stats' | 'profile',",
    "  page: null | 'search' | 'journal' | 'catManage' | 'tagManage' | 'dataManage'",
    "        | 'summaryManage' | 'personal' | 'plan' | 'chain' | 'about' | 'help',",
    "  day: 'YYYY-MM-DD',          // 时间线选中日期",
    "  view: 'axis' | 'block' | 'day' | 'schedule' | 'week',",
    "  sheet: null | {...},        // 弹层（添加事件、分类选择、时长选择等）",
    "};",
], caption="代码1 全局状态结构")

h2("4.3 视觉规范")
table(
    ["项目", "取值"],
    [
        ["主色", "#2F7BF6（按钮、选中态、今天块、现在线）"],
        ["分类标签底色", "#F59A23（橙色胶囊，白字）"],
        ["状态标签", "未开始 #22C55E 绿；进行中按钮 #EF4444 红"],
        ["圆点", "#7C5CFC 紫"],
        ["背景", "页面 #F5F6F8；卡片 #FFFFFF；分隔线 #ECEEF1"],
        ["夜间模式", "页面 #121417；卡片 #1C1F24；文字 #E6E8EB"],
        ["字号", "标题 17px；正文 15px；次要 12px；时间轴时间 13px"],
        ["圆角", "卡片 14px；胶囊 999px；按钮 10px"],
        ["布局", "内容列最大宽度 540px 居中，宽屏两侧为浅色背景，与目标应用在平板上的观感一致"],
    ],
    caption="表10 视觉规范",
)

# ════════════════════════════════════════════════════════════════
h1("5 数据模型与本地存储设计")

h2("5.1 实体定义")
table(
    ["实体", "字段", "说明"],
    [
        ["事件 events", "id, start, end, catId, tagIds[], note, status, planned, createdAt, updatedAt",
         "start/end 为毫秒时间戳；end 为空表示未结束；status 取 todo/running/done；planned 标记日程类事件"],
        ["分类 categories", "id, name, color, parentId, ord, archived", "parentId 为空即父分类；两级层级"],
        ["标签 tags", "id, name, color, ord, archived", "扁平结构，供事件多选"],
        ["日志 journals", "day, kind(morning/night), title, body, updatedAt", "按天与类型唯一"],
        ["待办 todos", "id, title, desc, due, priority, groupId, status, createdAt, doneAt, ord, archived",
         "status 取 open/done/abandoned；priority 取 0–3"],
        ["待办分组 todoGroups", "id, name, ord, collapsed", "「未分组」「已完成」「已放弃」为内置分组"],
        ["计划 plans", "id, title, type(count/duration), target, color, catId, createdAt, records[]",
         "records 记录每次打卡的日期与数值"],
        ["行为链 chains", "id, name, steps[{catId, minutes, note}], ord", "按顺序连续计时的一组动作"],
        ["分析 analyses", "id, name, catId, dayStart, metric(duration/count), color", "统计-分析页的卡片定义"],
        ["设置 settings", "见 6.7 节", "全部开关与显示偏好"],
        ["元数据 meta", "v, createdAt, firstRunDone, installDay, lastBackupAt", "版本与首次运行标记"],
    ],
    caption="表11 实体与字段",
)

h2("5.2 存储分片")
body("所有数据写入 localStorage，键前缀为 tj.v1.。事件按本地月份分片（键 tj.v1.ev.YYYY-MM），"
     "避免单键过大导致写入变慢；其余实体各占一个键。写入采用 300ms 合并，"
     "退出或备份前强制落盘。")
code([
    "tj.v1.meta            // 元数据",
    "tj.v1.settings        // 设置",
    "tj.v1.categories      // 分类树",
    "tj.v1.tags            // 标签",
    "tj.v1.journals        // 晨间日志与夜晚总结",
    "tj.v1.todos           // 待办",
    "tj.v1.todoGroups      // 待办分组",
    "tj.v1.plans           // 计划",
    "tj.v1.chains          // 行为链",
    "tj.v1.analyses        // 分析卡片",
    "tj.v1.noteHistory     // 历史备注",
    "tj.v1.ev.2026-12      // 2026 年 12 月的事件",
], caption="代码2 存储键设计")

h2("5.3 读写流程")
code([
    "async function load() {            // 启动时读一次，组装成内存 db",
    "  const db = { meta, settings, categories, tags, journals, todos, todoGroups,",
    "                plans, chains, analyses, noteHistory, events: [] };",
    "  for (const key of monthKeys()) db.events.push(...readJSON(key, []));",
    "  return db;",
    "}",
    "function save(db, keys) {          // 排队写；keys 省略表示整库",
    "  queue = new Set([...queue, ...(keys || ALL)]);",
    "  clearTimeout(timer); timer = setTimeout(flush, 300);",
    "}",
    "function flush() {                 // 按片写回；事件片按 start 所属月份过滤",
    "  for (const k of queue) {",
    "    if (k.startsWith('ev.')) writeJSON(PREFIX + k, db.events.filter(r => monthOf(r.start) === k.slice(3)));",
    "    else writeJSON(PREFIX + k, db[k]);",
    "  }",
    "}",
], caption="代码3 存储层读写流程")

h2("5.4 派生计算")
table(
    ["派生量", "算法"],
    [
        ["某天事件", "筛选 start 落在当天 00:00–24:00 的事件，按 start 升序"],
        ["跨天裁剪", "视图渲染时把事件裁剪到所选区间：clipStart = max(start, 区间起)，clipEnd = min(end, 区间止)"],
        ["未记录", "按序扫描当天事件，把相邻事件之间的时间空隙记为未记录段；进行中的事件以当前时刻为结束"],
        ["分类时长", "按分类聚合裁剪后的时长；父分类的时长包含其子分类"],
        ["昨日同期", "取昨天同一时间区间（当前时刻之前）的未记录时长，用于未记录行的对比徽标"],
        ["一天起始时间", "分析卡片按 dayStart 把时间轴平移后再按天聚合，避免跨天拆分"],
    ],
    caption="表12 派生量与算法",
)

h2("5.5 备份与恢复")
table(
    ["能力", "实现"],
    [
        ["内部归档", "壳层新增 archWrite/archList/archRead/archDelete，文件位于应用私有目录 files/archive，"
                     "命名如 设备名(自动备份).bak；卸载会丢失"],
        ["自动备份", "启动时若距上次备份超过设定间隔，则写一份自动备份并保留最近若干份"],
        ["外部导出", "沿用 saveBackup 写入系统「下载」目录，卸载不丢失"],
        ["导入恢复", "选择 JSON 或 .bak 文件导入；导入为整体替换，先自动备份当前数据"],
        ["占用统计", "统计各键字符数换算为 KB，显示在数据管理页"],
    ],
    caption="表13 备份与恢复设计",
)

# ════════════════════════════════════════════════════════════════
h1("6 领域逻辑设计")

h2("6.1 时间与格式化")
code([
    "function dayKey(ms) { const d = new Date(ms); return y(d) + '-' + m(d) + '-' + dd(d); }",
    "function dayRange(day) { return [startOfDay(day), startOfDay(day) + 86400000]; }",
    "function fmtDuration(ms, fmt) {   // fmt: dhms | hms | ms",
    "  const s = Math.max(0, Math.round(ms / 1000));",
    "  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600),",
    "        mi = Math.floor(s % 3600 / 60), se = s % 60;",
    "  if (fmt === 'ms') return mi + '分' + se + '秒';",
    "  if (fmt === 'hms') return h + '时' + mi + '分' + se + '秒';",
    "  return (d ? d + '天' : '') + h + '时' + mi + '分' + se + '秒';",
    "}",
    "function fmtClock(ms) { return pad(new Date(ms).getHours()) + ':' + pad(new Date(ms).getMinutes()); }",
], caption="代码4 时间与时长格式化")

h2("6.2 事件生命周期")
code([
    "function addEvent(db, p) {        // p: {start, end, catId, tagIds, note, planned}",
    "  const ev = { id: uid(), start: p.start, end: p.end || null, catId: p.catId || null,",
    "               tagIds: p.tagIds || [], note: p.note || '', status: p.end ? 'done' : 'todo',",
    "               planned: !!p.planned, createdAt: Date.now(), updatedAt: Date.now() };",
    "  db.events.push(ev); touch(db, monthOf(ev.start)); return ev;",
    "}",
    "function startEvent(db, id) {     // 开始计时：起点重置为当前时刻",
    "  const ev = find(db, id); ev.start = Date.now(); ev.end = null;",
    "  ev.status = 'running'; ev.updatedAt = Date.now();",
    "}",
    "function finishEvent(db, id) {    // 完成计时",
    "  const ev = find(db, id); const now = Date.now();",
    "  if (now - ev.start <= settings.filterMinSeconds * 1000) { remove(db, id); return null; }",
    "  ev.end = now; ev.status = 'done'; ev.updatedAt = now;",
    "  const next = addEvent(db, { start: now, catId: ev.catId, tagIds: ev.tagIds });",
    "  if (settings.gapless) startEvent(db, next.id);   // 无间隙计时",
    "  return ev;",
    "}",
], caption="代码5 事件生命周期")

h2("6.3 分类树与标签")
bullets([
    "分类为两级：父分类（parentId 为空）与子分类。事件可挂在任意一级；统计时父分类时长包含子分类。",
    "「隐藏上级分类」开关：分类网格视图下不显示有子类的父分类，避免选择歧义。",
    "分类选择器支持网格与列表两种形态，列表形态带层级、折叠箭头与搜索框。",
    "删除分类时，若存在事件引用，则把事件的分类置空并在提示中说明，不静默删除事件。",
    "标签为扁平多选，统计-标签页按标签聚合时长与次数。",
])

h2("6.4 待办")
bullets([
    "三种视图：列表（按分组）、看板（按分组分列）、四象限（按重要与紧急划分）。",
    "四象限规则：优先级 ≥2 视为重要；有截止日期且在今天或之前视为紧急；其余归入第三、四象限。",
    "排序支持创建时间、截止日期、优先级三种。",
    "「显示已完成」「显示已放弃」控制是否展示已完成与已放弃分组。",
    "内置分组「未分组」「已完成」「已放弃」不可删除；用户可新增自定义分组。",
])

h2("6.5 统计计算")
table(
    ["页签", "计算内容"],
    [
        ["日常", "范围内各分类时长、次数、占比；未记录时长与占比；剩余时间（仅日范围）；"
                 "时钟图按小时聚合（上午 0–11、下午 12–23）；昨日同期未记录"],
        ["分析", "按卡片定义聚合：日均、周总（或月总）、一周柱状图或月度网格；支持一天起始时间"],
        ["标签", "范围内各标签的时长、次数与占比，按时长降序"],
    ],
    caption="表14 统计计算",
)

h2("6.6 计划与行为链")
bullets([
    "计划：标题、类型（次数目标／时长目标）、目标值、颜色、可选关联分类；"
    "在时间线轴视图提供打卡入口，打卡记录写入 records。",
    "行为链：一组按顺序排列的动作（分类 + 预计分钟 + 备注）；"
    "开始后依次创建事件并可自动进入下一次计时，用于固定流程（如起床后洗漱、早餐）。",
])

h2("6.7 设置项与默认值")
table(
    ["设置项", "默认值", "说明"],
    [
        ["theme", "light", "白天／夜间模式"],
        ["dateFormat", "md", "日期显示格式：12月07日／2026-12-07／周一 12月7日"],
        ["view", "axis", "时间线当前视图"],
        ["visibleViews", "五种全选", "底栏循环切换时参与的视图"],
        ["reverse", "false", "轴视图倒序"],
        ["showUnrecorded", "false", "显示未记录时间段"],
        ["compact", "false", "简略视图"],
        ["showDailySummary", "true", "显示晨间日志与夜晚总结卡片"],
        ["showSunIcon", "false", "日期旁显示太阳图标"],
        ["gapless", "false", "无间隙计时"],
        ["durationFormat", "dhms", "时长显示格式"],
        ["fontColor", "white", "分类与标签的字体色"],
        ["hideParentCategory", "false", "分类网格隐藏有子类的上级分类"],
        ["popupOnStart", "true", "开始计时时弹出分类选择"],
        ["popupAfterFinish", "false", "计时完成后弹出编辑面板"],
        ["filterMinSeconds", "0", "完成时不保存小于等于该值的事件"],
        ["quickRecord", "false", "启动后直接进入计时页"],
        ["estimateSound", "none", "预估时间提醒音效"],
        ["vibrate", "true", "震动反馈"],
        ["speech", "关闭", "语音播报开关与语速"],
        ["todoView", "list", "待办视图"],
        ["todoSort", "created", "待办排序"],
        ["showCompleted", "true", "显示已完成"],
        ["showAbandoned", "true", "显示已放弃"],
        ["autoBackup", "true", "自动备份开关"],
        ["tabbar", "五项默认", "自定义主页底栏"],
    ],
    caption="表15 设置项与默认值",
)

# ════════════════════════════════════════════════════════════════
h1("7 界面与交互设计")

h2("7.1 时间线页")
bullets([
    "顶栏：日期（点击弹出日历选择）、非今天时显示「今」按钮、右侧视图按钮、搜索、更多。",
    "周条：周一至周日，今天以蓝色圆角块显示「今」并带事件数角标；点击切换日期；支持左右切换周。",
    "视图栏：点视图按钮后临时替换周条，展示轴／块／日／日程／周，选中后自动收起。",
    "晨间日志卡片：显示当天晨间日志标题与正文摘要，点击进入编辑页。",
    "事件轴条目：时间列、圆点、主文字（时间段或已用时长）、状态标签、分类标签、开始／完成按钮。",
    "未记录段：打开「未记录」开关后，以浅灰条目显示空隙时长。",
    "夜晚总结卡片：与晨间日志同构。",
    "空状态：无事件时显示插画与提示文案。",
    "FAB：打开添加事件面板；底栏时间线单击循环切换视图、长按弹出视图勾选框。",
    "更多菜单：视图行、倒序、交互方式、未记录、简略视图、每日总结、太阳图标、无间隙计时、"
    "自定义日期显示、开始语音播报、复制全天事件、粘贴覆盖全天、导出全天到剪贴板。",
])

h2("7.2 添加／编辑事件面板")
bullets([
    "顶部：分类选择器、时长选择器、全选图标、关闭。",
    "时间滚轮：两列，添加态为「上尾」与「当前」，编辑态中间显示状态字。",
    "分类芯片网格：按分类树顺序排列，末位为「管理」入口。",
    "标签入口：打开多选标签面板。",
    "备注输入：上限 5000 字，实时显示字数；「历史备注」按钮可复用最近使用过的备注。",
    "底部按钮：添加态「继续添加／添加」，编辑态「开始计时／修改」，并提供删除。",
])

h2("7.3 选择器面板")
bullets([
    "分类选择器：顶部网格／列表切换与搜索框，下方为层级列表（父类带子类数量与折叠箭头）。",
    "时长选择器：当前时长胶囊、-10/-5/-1/+1/+5/+10 快捷按钮、滑块、固定起始／固定结束、起止时间显示。",
])

h2("7.4 搜索页")
bullets([
    "顶部关闭按钮、关键字输入（搜备注与标签）、搜索按钮。",
    "分类筛选芯片行，可多选。",
    "结果汇总：共搜索到（N）条结果，总时长 X。",
    "结果按日期分组，每行显示起止时间、圆点、时长与分类标签。",
])

h2("7.5 日志编辑页")
bullets([
    "顶栏：返回、标题、保存图标与勾选。",
    "日期卡：太阳图标 + 完整日期与星期 + 字数。",
    "标题输入（可选）与正文区，提示「可以记录：今日目标 / 重要事项 / 心情状态」。",
])

h2("7.6 待办项页")
bullets([
    "顶栏：全选、归档、新建、更多。",
    "分组卡片：名称、数量、更多按钮、折叠箭头。",
    "条目：勾选框、标题、描述、截止日期、优先级红旗。",
    "新建面板：标题、描述、日期、优先级、分组、全屏展开、发送。",
    "更多菜单：列表／看板／四象限、排序、显示已完成、显示已放弃。",
])

h2("7.7 计时页")
bullets([
    "全屏：左上关闭、顶部居中已用时长、右上设置与灯泡。",
    "表盘：12／3／6／9 刻度与指针，中心事件名与当前时间。",
    "输入提示「请输入你将要做的事情」，底部「开始」与「预估时间」。",
    "预估时间面板：时／分／秒滚轮、编辑与加号、取消与确认。",
    "计时中显示暂停、完成；到达预估时间时提醒（音效或震动）。",
])

h2("7.8 统计页")
bullets([
    "页签：日常／分析／标签；右上为筛选与显示设置。",
    "范围切换与日期步进。",
    "时钟图卡片：上午／下午切换、可折叠。",
    "总时长汇总环形图：中心总时长，分段显示未记录与剩余时间。",
    "明细行：图标、名称、次数、百分比、进度条、时长与进入下一级。",
    "分析卡片：日均、周总、一周柱状图或月度网格，带周步进。",
])

h2("7.9 我的页与子页")
bullets([
    "我的页：设置与通知、头像与昵称、数据卡、七宫格、快捷计时组、其他组。",
    "分类管理：返回、标题、折叠全部、排序、批量、归档、新增；两级层级与颜色圆点。",
    "标签管理：空态说明、添加标签、批量、归档。",
    "数据管理：权限提示横幅、本地内部与备份文件列表、本地外部导出、云端说明、导入恢复。",
    "总结管理：搜索、共有 N 条数据与总字数、汇总列表。",
    "个性化：按 6.7 节设置项分组展示。",
    "计划与行为链：空态文案、添加入口与帮助。",
])

h2("7.10 弹层与提示")
table(
    ["类型", "用途"],
    [
        ["底部面板（sheet）", "添加／编辑事件、分类选择、时长选择、标签选择、新建待办、视图勾选"],
        ["居中对话框（dialog）", "确认删除、导入确认、首次运行备份目录提示"],
        ["轻提示（toast）", "保存成功、复制成功、暂不支持的说明"],
        ["全屏页（page）", "搜索、日志编辑、各管理子页、计时页"],
    ],
    caption="表16 弹层类型",
)

# ════════════════════════════════════════════════════════════════
h1("8 代码结构与关键实现")

h2("8.1 文件划分")
table(
    ["文件", "内容"],
    [
        ["index.html", "骨架：内容容器、底栏、弹层、提示、全屏页容器"],
        ["style.css", "全部样式，含夜间主题与响应式内容列"],
        ["store.js", "存储层"],
        ["model.js", "模型层：实体、规则、统计、格式化"],
        ["platform.js", "平台桥（沿用）"],
        ["app.js", "界面核心：状态、路由、渲染调度、通用组件、事件委托"],
        ["app-timeline.js", "时间线五种视图与更多菜单"],
        ["app-panels.js", "添加／编辑事件、分类选择、时长选择、标签、日志编辑、搜索"],
        ["app-todo.js", "待办项三视图与新建面板"],
        ["app-timer.js", "全屏计时页与预估时间"],
        ["app-stats.js", "统计三页签与图表绘制"],
        ["app-profile.js", "我的页与七个子页"],
    ],
    caption="表17 前端文件划分",
)

h2("8.2 渲染与事件委托约定")
body("界面层不直接绑定大量监听器：所有可点击元素带 data-act 与 data-arg 属性，"
     "由根容器统一监听 click 与 input 事件，再分发到动作表。这样重绘整个容器后无需重新绑定，"
     "也避免内存泄漏。")
code([
    "const ACT = {",
    "  'tab:switch': (arg) => switchTab(arg),",
    "  'tl:view': (arg) => setView(arg),",
    "  'ev:start': (arg) => startEvent(arg),",
    "  'ev:finish': (arg) => finishEvent(arg),",
    "  'ev:edit': (arg) => openEventPanel(arg),",
    "  'sheet:close': () => closeSheet(),",
    "};",
    "root.addEventListener('click', (e) => {",
    "  const el = e.target.closest('[data-act]'); if (!el) return;",
    "  const fn = ACT[el.dataset.act]; if (fn) { e.preventDefault(); fn(el.dataset.arg, el); }",
    "});",
], caption="代码6 事件委托与动作表")

h2("8.3 渲染调度")
code([
    "function render() {",
    "  renderTabbar();",
    "  if (state.page) { renderPage(); return; }      // 全屏子页优先",
    "  const view = VIEWS[state.tab];",
    "  main.innerHTML = view.render();               // 重建当前页内容",
    "  view.after && view.after();                   // 滚动定位、绘制图表等后处理",
    "}",
], caption="代码7 渲染调度")

h2("8.4 图表绘制")
body("统计页的时钟图、环形图与柱状图全部用 SVG 手工生成，不引入第三方图表库，"
     "以保持零依赖与包体体积。绘制函数接收聚合结果，返回 SVG 字符串。")
code([
    "function donut(segments, total) {   // segments: [{name, value, color}]",
    "  let acc = 0; const r = 60, c = 2 * Math.PI * r; let out = '';",
    "  segments.forEach((s) => {",
    "    const len = total ? s.value / total * c : 0;",
    "    out += `<circle r=\"${r}\" cx=\"80\" cy=\"80\" fill=\"none\" stroke=\"${s.color}\"",
    "         + ` stroke-width=\"18\" stroke-dasharray=\"${len} ${c - len}\"",
    "         + ` transform=\"rotate(${-90 + acc / c * 360} 80 80)\"/>`;",
    "    acc += len;",
    "  });",
    "  return `<svg viewBox=\"0 0 160 160\">${out}</svg>`;",
    "}",
], caption="代码8 环形图绘制")

h2("8.5 壳层扩展")
body("为实现数据管理页的备份文件列表，壳层在 Bridge 中新增四个接口，"
     "文件位于应用私有目录 files/archive 下，卸载会丢失，与目标应用「本地（内部）」语义一致。")
code([
    "@JavascriptInterface public String archWrite(String name, String content)  // 写入并返回路径",
    "@JavascriptInterface public String archList()                              // JSON: [{name,size,mtime}]",
    "@JavascriptInterface public String archRead(String name)                   // 读取内容",
    "@JavascriptInterface public String archDelete(String name)                 // 删除",
], caption="代码9 壳层归档接口")

h2("8.6 构建与安装")
bullets([
    "构建脚本改为复制 mobile/ 下全部 html、css、js、webmanifest 与图标文件，避免新增文件漏打包。",
    "构建命令：android/build.ps1；安装：adb install -r android/dist/daily-plan.apk。",
    "版本号仍由 android/version.txt 控制，本次不发布版本，只在平板上安装验证。",
])

# ════════════════════════════════════════════════════════════════
h1("9 测试与验收")

h2("9.1 单元测试")
bullets([
    "模型层测试：时间与时长格式化、按天筛选、跨天裁剪、未记录计算、事件状态机、"
    "分类聚合、待办四象限规则、统计口径。",
    "测试以 node 直接加载 model.js 与 store.js，使用内存版 localStorage 替身。",
])

h2("9.2 无头浏览器冒烟")
body("沿用现有做法：以无头 Edge 加 CDP 驱动页面，按真实点击路径走一遍主要流程，"
     "同时收集页面脚本错误与关键文本断言，并在关键节点截图留证。")

h2("9.3 真机自测清单")
table(
    ["场景", "检查点"],
    [
        ["首次启动", "弹出备份目录提示，可跳过；主界面正常渲染"],
        ["时间线", "周条、今天块与角标、晨间日志、事件条目、底栏"],
        ["添加事件", "上尾与当前滚轮、分类网格、备注、继续添加与添加"],
        ["计时", "开始后显示已用时长，完成后自动生成未开始事件"],
        ["五视图", "轴／块／日／日程／周均可切换与渲染"],
        ["待办", "列表／看板／四象限切换，新建与勾选"],
        ["统计", "日常／分析／标签三页签与范围切换"],
        ["我的", "七宫格各子页可进入并可返回"],
        ["数据", "自动备份生成、备份列表、导出与恢复"],
        ["重启", "数据在重启后仍然存在"],
    ],
    caption="表18 真机自测清单",
)

h2("9.4 验收标准")
bullets([
    "上述自测清单全部通过，页面无脚本错误。",
    "核心流程（添加事件、计时、完成、查看统计、备份恢复）在平板上实测可用。",
    "重启应用后数据不丢失。",
    "未实现项在界面与文档中均有明确说明，不出现假功能。",
])

# ════════════════════════════════════════════════════════════════
h1("10 不实现与简化项")

table(
    ["功能", "处理", "理由"],
    [
        ["会员与云端同步", "保留入口并说明未开通", "付费能力，且用户要求信息存储本地"],
        ["桌面小部件、NFC", "不做，入口已删除", "需要 AppWidgetProvider 与硬件支持，v2.1.0 起不再占位"],
        ["悬浮窗、通知栏计时、URL Scheme", "已实现（v2.1.0，见 13.7）", "原生前台服务、悬浮窗与 intent-filter 路由"],
        ["系统目录选择器（SAF）", "改为内部归档 + 导出到下载目录", "WebView 壳内实现 SAF 成本高"],
        ["语音播报", "保留开关，浏览器不支持时提示", "WebView 环境不保证可用"],
        ["首次启动备份目录弹窗", "改为首次运行提示一次，可不再提示", "避免每次启动打扰"],
        ["行为链帮助", "内置说明文案", "原应用帮助为外部网页，未能读取"],
    ],
    caption="表19 不实现与简化项",
)

# ════════════════════════════════════════════════════════════════
h1("11 风险与回滚")

table(
    ["风险", "影响", "应对"],
    [
        ["前端整体重写引入缺陷", "应用不可用", "先备份；分模块实现并逐步自测；保留旧版文件于备份分支"],
        ["localStorage 容量限制", "事件过多时写入失败", "按月分片；数据管理页显示占用并提示导出"],
        ["WebView 兼容性", "个别 API 不可用", "对语音、震动等能力做存在性判断并降级提示"],
        ["平板与手机布局差异", "界面错位", "内容列最大宽度居中，窄屏自适应"],
    ],
    caption="表20 风险与应对",
)
body("回滚方式：git 分支 backup/pre-timejournal-2026-12-07 保存了复刻前的完整快照；"
     "压缩包 backups/plan-backup-20261207-013207.zip 保存了同一时刻的工作区副本。")

# ════════════════════════════════════════════════════════════════
h1("12 实施计划")

table(
    ["阶段", "内容", "产出"],
    [
        ["1 备份", "git 快照分支 + 压缩包", "可回滚的基线"],
        ["2 摸底", "逐页截图与点击实测", "47 张截图与功能清单"],
        ["3 设计", "本文档", "分析与设计文档"],
        ["4 模型与存储", "store.js、model.js 与单元测试", "可独立测试的领域层"],
        ["5 界面", "时间线、面板、待办、计时、统计、我的", "完整前端"],
        ["6 壳层", "归档接口、构建脚本文件清单", "可打包的壳"],
        ["7 自测", "无头冒烟 + 平板实测与修复", "可用的 APK"],
        ["8 交付", "交付说明与未实现项清单", "最终成果"],
    ],
    caption="表21 实施计划",
)

# ════════════════════════════════════════════════════════════════
h1("13 实现落地与平板自测（v2.0.4 → v2.1.1）")

h2("13.1 落地结果总览")
body(
    "本方案已按「存储层—模型层—平台桥—界面核心—分视图」五层全部落地，代码位于 mobile 目录，"
    "壳层沿用既有 Android WebView 容器。前端不依赖任何第三方库，图表（时钟图、环形图、柱状图、月网格）均为手写 SVG，"
    "因此离线可用、体积小（APK 约 190 KB）。"
)
table(
    ["层次", "文件", "职责", "状态"],
    [
        ["存储", "mobile/store.js", "localStorage 分片读写：事件按月分片，其余实体各一键，300ms 合并写入", "已完成"],
        ["模型", "mobile/model.js", "实体、状态机、统计、待办四象限、计划/行为链/分析、导入导出", "已完成"],
        ["平台桥", "mobile/platform.js", "归档、下载、震动、语音、返回键；浏览器下自动降级", "已完成"],
        ["界面核心", "mobile/core.js", "路由、渲染、弹层、滚轮、事件委托、底栏、图标、启动", "已完成"],
        ["视图", "app-timeline / app-panels / app-todo / app-timer / app-stats / app-profile", "五个页签与全部子页", "已完成"],
        ["壳层", "android/.../MainActivity.java", "WebView 容器 + 五个归档接口", "已完成"],
        ["构建", "android/build.ps1", "按扩展名整目录打包前端资源，输出 daily-plan.apk", "已完成"],
    ],
    caption="表22 分层落地情况",
)
body(
    "五个页签的行为与目标应用一一对应：时间线提供轴/块/日/日程/周五种视图与更多菜单；待办提供列表/看板/四象限三视图、"
    "分组与批量操作；计时为全屏表盘页并支持预估时间；统计分日常/分析/标签三页签；我的下挂分类、标签、数据、总结、"
    "个性化、计划、行为链与关于帮助等子页。"
)

h2("13.2 与设计稿的差异（有意为之）")
table(
    ["设计稿写法", "最终实现", "原因"],
    [
        ["桥接方法名 archDir()", "archDirPath()", "避免与前端同名方法混淆，且明确返回绝对路径"],
        ["浏览器端无归档能力", "降级为 tj.arch.* 前缀的 localStorage 记录", "保证无头冒烟测试与桌面浏览器预览可用"],
        ["默认计时壁纸浅色", "默认 dusk（深蓝渐变）", "与目标应用计时页观感一致"],
        ["底栏角标为当日未开始数", "全部未开始事件数", "与目标应用周条/底栏的实际显示口径一致"],
        ["归档写入用户指定目录（SAF）", "应用内部归档 + 导出到下载目录", "不申请存储权限，卸载前可导出，语义等价"],
        ["语音播报调用系统 TTS", "降级为提示气泡", "WebView 无稳定 TTS 通道，避免崩溃"],
    ],
    caption="表23 设计与实现的差异",
)

h2("13.3 本轮定位并修复的缺陷")
body("以下问题都是在无头浏览器冒烟与平板真机自测中暴露出来的，不是预设清单：")
table(
    ["缺陷", "表现", "修复"],
    [
        ["模型 UMD 未传入 root", "浏览器与 node 下调用即报 root is not defined，整站白屏", "工厂函数改为 factory(root) 并接收参数"],
        ["时间滚轮缺 data-value", "滚轮永远定位到第 0 项，编辑事件会把时间改成 00:00", "补 data-value，按真实值滚动"],
        ["起止时间相同按跨零点处理", "一次点击变成 24 小时事件", "仅 e 小于 s 视为跨零点；e 等于 s 记为未开始"],
        ["首次启动默认分类未落盘", "重启后分类列表为空，事件面板只剩「管理」按钮", "normalize 后立即 commit 一次，并加冒烟断言"],
        ["事件面板底部按钮被顶出屏幕", "添加／继续添加按钮被裁掉，无法保存", "按钮区改为吸底工具栏"],
        ["开始计时对已有分类事件重复弹分类选择", "时间线上点「开始」先弹分类面板，多一步", "仅当事件无分类时才弹"],
        ["计时页提示文案重复", "空态同时显示提示语与输入框占位", "空态只保留输入框，提示位仅在计时中显示"],
        ["底栏角标口径错误", "角标数字与今日未开始数不符", "改为全部未开始事件数"],
        ["FAB 动作固定为添加事件", "待办页点加号仍打开事件面板", "按视图切换 fabAct"],
    ],
    caption="表24 自测暴露并修复的缺陷",
)

h2("13.4 测试与验收")
body(
    "分两层自动化：模型层 30 项断言覆盖事件生命周期、四象限排序、时钟桶、计划/行为链/分析卡片、导出粘贴、"
    "分片存储与导入导出；界面层用无头 Edge 加 CDP 驱动真实点击，覆盖五个页签、全部弹层与子页、返回键、"
    "持久化重载与平板横屏布局，共 108 项断言，现全部通过。"
)
table(
    ["测试", "命令", "结果"],
    [
        ["模型层", "node mobile/test/model.test.js", "30 项通过 / 0 失败"],
        ["界面冒烟", "node mobile/test/smoke.js", "108 项通过 / 0 失败"],
        ["平板真机", "android/build.ps1 -Install -Serial 6b12428", "安装成功，逐页截图目检通过"],
    ],
    caption="表25 测试与验收结果",
)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui5\02-stats.png",
            "图 21  统计页：表盘式时钟图（实心圆盘 + 外圈数字 + 分类扇形）", max_h_cm=12)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui6\03-cat.png",
            "图 22  分类管理：父分类只保留一个折叠箭头，计数在箭头左侧", max_h_cm=12)

h2("13.5 平板真机自测记录")
body(
    "在 2880×1800 的横屏平板上逐页点击验证，重点看三件事：内容列是否居中不拉伸、弹层是否完整可操作、"
    "数据是否真的落到本地。下列截图均取自真机（v2.0.4）。"
)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui6\01-timeline.png", "图 23  时间线：周条 + 晨间日志 + 事件卡 + 夜晚总结", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui6\02-add.png", "图 24  添加事件面板：双时间滚轮 + 分类芯片 + 标签备注", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui6\06-timer.png", "图 25  计时页：四段弧 + 刻度环 + 指针 + 完成／预估时间", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui5\03-profile.png", "图 26  我的页：头像、事件个数／使用天数、七宫格、快捷计时", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui6\07-data.png", "图 27  数据管理：本地内部／本地外部／云端三段与等宽按钮", max_h_cm=11)

body("真机自测中发现并当场修掉的问题：")
bullets(
    [
        "首次启动后重启，分类列表为空——原因是默认分类只在内存里生成、没有触发一次落盘。",
        "添加事件面板在平板上高度不够，底部「添加／继续添加」被裁掉——改为吸底工具栏。",
        "时间线点「开始」会先弹出分类选择，而该事件本来就有分类——改为仅有空分类时才询问。",
        "计时页空态同时出现「请输入你将要做的事情」和输入框占位，重复——空态只保留输入框。",
        "周条今日格出现双层描边（选中态阴影叠加），与目标应用不符——去掉选中阴影，改为「今」加角标。",
    ]
)

h3("13.5.1 样式统一（v2.0.4）")
body(
    "装到平板后逐页目检，发现的问题大多不是功能缺陷，而是同一类元素在不同页面长得不一样："
    "图标同一层级出现 22、24、20、18 四种尺寸；分类芯片一处是饱和实色、一处是浅色；"
    "事件行的时间文字被圆点压住；周条今日格的「今」与角标竖排堆叠；待办分组里空组仍显示「暂无内容」，"
    "卡片高度与有内容的组不一致；计时页表盘数字上下不对称，指针尾线穿过时间文字。"
)
table(
    ["问题", "原因", "处理"],
    [
        ["时间文字与圆点重叠", "时间列 54px、右内边距 14px，22px 圆点紧贴文字", "列宽 62px、内边距 15px，圆点缩到 14px 并对齐首行中线，两者留 7px 间隙"],
        ["周条今日格「今」与数字竖排", "今日格用 flex 纵向两端对齐", "「今」居中，数字改为右下角白色胶囊角标"],
        ["分类芯片颜色过重且不统一", "事件面板用饱和底色 + 白字，块视图图例另一套", "统一为 TJ.catStyle：同色系 15% 浅底 + 加深同色文字"],
        ["待办空组仍显示「暂无内容」", "空态占位始终渲染", "空组只保留一行表头，卡片高度与参考一致，并加左侧色条"],
        ["分组计数紧贴名称", "计数没有推到右侧", "计数 margin-left:auto，位于「…」与折叠箭头之前"],
        ["计时表盘数字上下不对称", "SVG text 依赖 dominant-baseline，WebView 未按预期渲染", "改用 dy=.35em；指针改为从轴心起画，不再穿过时间文字"],
        ["分类管理每行两个箭头", "排序箭头常驻", "仅排序模式显示上下移，普通状态父分类只留一个折叠箭头"],
        ["数据页按钮一实一虚、宽度不等", "一个用 .btn、一个用 .btn.ghost 无边框", "统一 40px 高、等宽；ghost 改为描边样式"],
        ["备份提示是红色警告", "沿用了旧的存储权限提示", "改为蓝色信息条「数据只保存在本机，建议定期导出备份」"],
        ["添加面板滚轮无选中反馈", "滚轮只做 scroll-snap，没有中心高亮", "滚轮中部加白色高亮带，居中项加粗并跟随滚动更新"],
    ],
    caption="表26 样式统一清单（v2.0.4）",
)
body(
    "以上改动只涉及样式与渲染，不改变数据结构与交互路径；改完重跑模型层 30 项与界面冒烟 108 项，全部通过，"
    "再以 2.0.4（versionCode 20004）覆盖安装到平板复检。"
)

h2("13.6 未实现与后续")
body(
    "v2.1.0 起，「我的 → 快捷计时」只保留三项真实能力：悬浮窗、通知栏计时、URL Scheme，均已实现（见 13.7）。"
    "桌面小部件与 NFC 的入口已删除：小部件需要单独的 AppWidgetProvider 与 RemoteViews 布局，NFC 在这台平板上没有硬件；"
    "会员与云端同步同样未实现，云端入口只做说明。"
)
body(
    "后续可继续打磨的点：统计页「分析」卡片的示例数据仍是占位；块视图的分类图例顺序按默认分类排序，"
    "尚未支持拖拽调整；行为链目前只支持「完成事件后触发下一条事件」这一种动作组合。"
)

h2("13.7 快捷能力（v2.1.0）")
body(
    "这一版把「计时中」的状态从页面里搬到了系统层：通知栏有一条带秒表的前台通知，桌面有一个可拖动的悬浮胶囊，"
    "外部还能用 planbook:// 直接把应用唤起并开始计时。三者共用同一份计时状态，开始、完成、删除事件时同步刷新。"
)
table(
    ["能力", "原生组件", "行为与边界"],
    [
        ["通知栏计时", "TimerNotice.java（前台 Service + timer.live 通道）",
         "系统秒表样式显示已计时时长；点按带 planbook://timer 回到计时页；完成或删除事件即撤销"],
        ["计时悬浮窗", "FloatTimer.java（TYPE_APPLICATION_OVERLAY）",
         "显示分类与已计时，可拖动、点按回应用、× 关闭；需要 SYSTEM_ALERT_WINDOW 授权"],
        ["URL Scheme", "清单 VIEW intent-filter + MainActivity 路由队列",
         "planbook://timer、/timer/start?cat=&note=、/page/todo、/event/new；冷启动与热启动都生效"],
    ],
    widths=[3.0, 6.2, 6.8],
    caption="表27 快捷能力的组件与边界（v2.1.0）",
)
body(
    "两个权限坑：Android 13 起通知要单独授权，首次打开「通知栏计时」会弹系统授权；"
    "MIUI/HyperOS 的「显示在其他应用上层」按安装实例记录，覆盖安装后需要重新授权一次，应用内会引导到系统页面。"
    "权限被拒时功能只降级，不影响计时与记录本身。"
)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui7-notify-on.png", "图 28  我的页：快捷计时只剩悬浮窗、通知栏计时、URL Scheme 三项", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui7-shade.png", "图 29  通知栏：正在计时 · 点按回到应用，右侧为系统秒表", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\ui7-float2.png", "图 30  悬浮窗：左上角胶囊显示分类与已计时，可拖动或用 × 关闭", max_h_cm=11)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\v211-url.png", "图 31  URL Scheme 说明：四条示例地址，点一行复制", max_h_cm=11)
body(
    "真机验证：URL 冷启动直接落到待办页；planbook://timer/start?cat=学习 会新建并开始一条「学习」计时；"
    "通知栏与悬浮窗在计时中同步走秒，完成后同时消失。模型层 30 项、界面冒烟 109 项全部通过，"
    "以 2.1.0（versionCode 20100）覆盖安装到平板。"
)

h2("13.8 移除计时页（v2.1.1）")
body(
    "v2.1.1 按使用反馈删除了整块全屏计时页，底栏从五项减为四项：时间线、待办项、统计、我的。"
    "判断依据是这一页承担的事情在时间线里已经完整：未开始的事件点「开始」即进入计时，条目主文字实时走秒，"
    "按钮变成「完成」，完成时照常写入结束时间、触发无间隙计时与完成后弹窗。"
)
table(
    ["改动", "处理"],
    [
        ["底栏", "移除「计时」页签；自定义底栏只保留四项，历史五项配置会自动过滤"],
        ["页面脚本", "删除 app-timer.js（表盘、预估时间、计时页说明）"],
        ["计时入口", "时间线条目的「开始／完成」；URL 的 /timer/start 仍可直接开始一条计时"],
        ["旧 URL", "planbook://timer 不再打开独立页，统一回落到时间线"],
        ["通知与悬浮窗", "保留；点通知或胶囊回到时间线，计时中仍显示秒表"],
        ["个性化", "移除计时页壁纸、快速记录、预估时间音效三个页内设置"],
    ],
    widths=[4.0, 12.0],
    caption="表28 移除计时页的改动清单（v2.1.1）",
)
picture_abs(r"D:\Code\Project\vibe\plan\docs\_build\v211-running3.png", "图 32  四项底栏与时间线计时：开始后条目直接走秒，点「完成」结束", max_h_cm=11)
body(
    "计时状态机没有改动，事件、统计与通知读取的仍是同一份 running 事件；冒烟测试同步改为 108 项，"
    "新增「计时页签落到时间线」「底栏只剩四项」「时间线可直接开始与完成」三条断言。"
)

# ════════════════════════════════════════════════════════════════
h1("附录A 功能对照总表")

table(
    ["目标应用功能", "复刻状态", "说明"],
    [
        ["时间线轴视图", "实现", "含周条、晨间日志、夜晚总结、事件条目"],
        ["块视图", "实现", "5 分钟网格与分类图例"],
        ["日视图", "实现", "小时刻度、事件条、现在线"],
        ["日程视图", "实现", "周网格与添加时间段日程"],
        ["周视图", "实现", "7 列 × 24 行与现在线"],
        ["底栏视图循环与弹框", "实现", "单击循环、长按弹框、勾选视图"],
        ["更多菜单各项", "实现", "除语音播报为降级实现"],
        ["添加／编辑事件面板", "实现", "含上尾与当前、分类网格、标签、备注、历史备注"],
        ["分类选择器", "实现", "网格与列表、搜索、层级"],
        ["时长选择器", "实现", "快捷增减、滑块、固定起止"],
        ["计时状态机", "实现", "开始、完成、自动新建、无间隙、过滤"],
        ["搜索页", "实现", "关键字、分类筛选、分组结果"],
        ["晨间日志与夜晚总结", "实现", "编辑页与卡片"],
        ["待办项三视图", "实现", "列表、看板、四象限"],
        ["待办新建面板", "实现", "日期、优先级、分组"],
        ["全屏计时页", "实现", "表盘、预估时间、提醒"],
        ["统计日常页签", "实现", "时钟图、环形图、明细行"],
        ["统计分析页签", "实现", "卡片定义、一天起始时间、柱状图与月度网格"],
        ["统计标签页签", "实现", "按标签聚合"],
        ["我的页", "实现", "数据卡、七宫格、快捷计时与其他"],
        ["分类管理", "实现", "层级、折叠、排序、批量、归档"],
        ["标签管理", "实现", "新增、批量、归档"],
        ["数据管理", "实现", "内部归档、备份列表、外部导出、导入恢复"],
        ["总结管理", "实现", "搜索、统计、列表"],
        ["个性化", "实现", "全部设置项"],
        ["计划", "实现", "定义与打卡"],
        ["行为链", "实现", "定义、顺序计时、内置帮助"],
        ["会员与云端", "不实现", "保留入口并说明"],
        ["悬浮窗 / 通知栏计时 / URL Scheme", "实现", "原生服务与路由，v2.1.0（13.7）"],
        ["桌面小部件、NFC", "不做", "入口已删除，不再占位"],
        ["SAF 指定备份目录", "简化", "改为内部归档与导出到下载目录"],
    ],
    caption="表22 功能对照总表",
)

h1("附录B 关键接口签名汇总")
code([
    "// store.js",
    "load(): Promise<db>            save(db, keys?): void          now(db): Promise<boolean>",
    "exportText(db): string         importText(text): db           usage(): number       clear(): void",
    "",
    "// model.js",
    "createDb(): db                 migrate(db): db",
    "dayKey(ms): string             dayRange(day): [number, number]",
    "fmtDuration(ms, fmt): string   fmtClock(ms): string",
    "eventsOfDay(db, day): Event[]  gapsOfDay(db, day): Gap[]",
    "addEvent(db, p): Event         startEvent(db, id): void       finishEvent(db, id): Event|null",
    "updateEvent(db, id, p): void   removeEvent(db, id): void",
    "catTree(db): Node[]            catChildren(db, id): Category[]",
    "statsRange(db, from, to): Stats   clockStats(db, from, to, half): HourBucket[]",
    "analysisSeries(db, card, week): Series",
    "todoQuadrant(todo): 1|2|3|4    sortTodos(list, by): Todo[]",
    "",
    "// platform.js（新增）",
    "archWrite(name, text): string  archList(): {name,size,mtime}[]",
    "archRead(name): string         archDelete(name): boolean",
], caption="代码10 关键接口签名")

def normalize_typography():
    """统一行距与网格，消除中文文档「上下行不对齐」的问题。

    做法：关闭文档网格与段落的「对齐到网格」，正文统一 1.5 倍行距、
    段前段后 0，标题按样式固定值，图注与表格用单倍行距。
    """
    sec = doc.sections[0]
    sectPr = sec._sectPr
    for old in sectPr.findall(qn("w:docGrid")):
        sectPr.remove(old)
    grid = OxmlElement("w:docGrid")
    grid.set(qn("w:type"), "none")
    grid.set(qn("w:linePitch"), "312")
    sectPr.append(grid)

    for p in doc.paragraphs:
        pPr = p._p.get_or_add_pPr()
        for old in pPr.findall(qn("w:snapToGrid")):
            pPr.remove(old)
        snap = OxmlElement("w:snapToGrid")
        snap.set(qn("w:val"), "0")
        pPr.append(snap)

        name = p.style.name
        pf = p.paragraph_format
        if name.startswith("Heading") or name == "Title":
            pf.line_spacing = 1.25
            continue
        if p._p.findall(".//" + qn("w:drawing")):
            pf.line_spacing = 1.0
            continue
        txt = p.text.strip()
        if txt.startswith("图 ") or txt.startswith("表 "):
            pf.line_spacing = 1.0
            pf.space_before = Pt(0 if txt.startswith("图 ") else 4)
            pf.space_after = Pt(10 if txt.startswith("图 ") else 6)
            continue
        pf.line_spacing = 1.5
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        # 中英混排若两端对齐，长英文词会把整行拉开，观感上是「字距忽大忽小」
        if p.alignment in (None, WD_ALIGN_PARAGRAPH.JUSTIFY):
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT

    # 表格内单倍行距、单元格段落不留缩进
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    p.paragraph_format.line_spacing = 1.15
                    p.paragraph_format.first_line_indent = Pt(0)


footer_page_number()
normalize_typography()
doc.save(str(OUT))
print("saved:", OUT)
