# -*- coding: utf-8 -*-
"""给《时间日志复刻 · 分析与设计文档》追加「实现与平板自测」章节，并修正壳层接口描述。
用法：python docs/tools/append-impl-section.py
"""
import pathlib
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "时间日志复刻-分析与设计文档.docx"
SHOTS = pathlib.Path(
    r"C:\Users\lenovo\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace"
    r"\.sessions\38458398839516674\agents\m_0cwGHsE2tMx\shots"
)
APP = pathlib.Path(r"D:\Code\Project\vibe\plan\mobile\test\out")

doc = Document(str(OUT))

CN = "宋体"
CN_BOLD = "黑体"
EN = "Times New Roman"
MONO = "Consolas"


def _font(run, cn=CN, en=EN, size=12, bold=False):
    run.font.name = en
    run.font.size = Pt(size)
    run.bold = bold


def h1(t):
    doc.add_heading(t, level=1)


def h2(t):
    doc.add_heading(t, level=2)


def body(t):
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(24)
    r = p.add_run(t)
    _font(r)
    return p


def bullets(items):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.first_line_indent = Pt(0)
        p.add_run(it)


def table(headers, rows):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    for i, h in enumerate(headers):
        cell = t.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(h)
        _font(run, CN_BOLD, EN, 10.5, True)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            run = cells[i].paragraphs[0].add_run(str(v))
            _font(run, CN, EN, 10.5)
    doc.add_paragraph()


def picture(path, caption, width_cm=12.0):
    p = pathlib.Path(path)
    if not p.exists():
        return
    doc.add_picture(str(p), width=Cm(width_cm))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    c = doc.add_paragraph()
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    c.paragraph_format.first_line_indent = Pt(0)
    r = c.add_run(caption)
    _font(r, CN, EN, 9)
    r.font.color.rgb = None


# ── 修正第一章里的壳层接口描述 ──
for para in doc.paragraphs:
    if "新增四个接口" in para.text:
        for r in para.runs:
            r.text = ""
        para.runs[0].text = (
            "为实现数据管理页的备份文件列表，壳层在 Bridge 中新增五个接口（archDirPath 取归档目录绝对路径，"
            "archWrite / archList / archRead / archDelete 读写删列表），文件位于应用私有目录 files/archive 下，"
            "卸载会丢失，与目标应用「本地（内部）」语义一致。"
        )

doc.add_page_break()

h1("十一、实现落地与平板自测（v2.0.3）")

h2("11.1 落地结果总览")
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
)
body(
    "五个页签的行为与目标应用一一对应：时间线提供轴/块/日/日程/周五种视图与更多菜单；待办提供列表/看板/四象限三视图、"
    "分组与批量操作；计时为全屏表盘页并支持预估时间；统计分日常/分析/标签三页签；我的下挂分类、标签、数据、总结、"
    "个性化、计划、行为链与关于帮助等子页。"
)

h2("11.2 与设计稿的差异（有意为之）")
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
)

h2("11.3 本轮定位并修复的缺陷")
body("以下问题都是在无头浏览器冒烟与平板真机自测中暴露出来的，不是预设清单：")
table(
    ["缺陷", "表现", "修复"],
    [
        ["模型 UMD 未传入 root", "浏览器与 node 下调用即报 root is not defined，整站白屏", "工厂函数改为 factory(root) 并接收参数"],
        ["时间滚轮缺 data-value", "滚轮永远定位到第 0 项，编辑事件会把时间改成 00:00", "补 data-value，按真实值滚动"],
        ["起止时间相同按跨零点处理", "一次点击变成 24 小时事件", "仅 e < s 视为跨零点；e = s 记为未开始"],
        ["首次启动默认分类未落盘", "重启后分类列表为空，事件面板只剩“管理”按钮", "normalize 后立即 commit 一次，并加冒烟断言"],
        ["事件面板底部按钮被顶出屏幕", "添加/继续添加按钮被裁掉，无法保存", "按钮区改为 sticky 吸底"],
        ["开始计时对已有分类事件重复弹分类选择", "时间线上点“开始”先弹分类面板，多一步", "仅当事件无分类时才弹"],
        ["计时页提示文案重复", "空态同时显示提示语与输入框占位", "空态只保留输入框，提示位仅在计时中显示"],
        ["底栏角标口径错误", "角标数字与今日未开始数不符", "改为全部未开始事件数"],
        ["FAB 动作固定为添加事件", "待办页点 + 仍打开事件面板", "按视图切换 fabAct"],
    ],
)

h2("11.4 测试与验收")
body(
    "分两层自动化：模型层 30 项断言覆盖事件生命周期、四象限排序、时钟桶、计划/行为链/分析卡片、导出粘贴、"
    "分片存储与导入导出；界面层用无头 Edge + CDP 驱动真实点击，覆盖五个页签、全部弹层与子页、返回键、"
    "持久化重载与平板横屏布局，共 108 项断言，现全部通过。"
)
table(
    ["测试", "命令", "结果"],
    [
        ["模型层", "node mobile/test/model.test.js", "30 项通过 / 0 失败"],
        ["界面冒烟", "node mobile/test/smoke.js", "108 项通过 / 0 失败"],
        ["平板真机", "android/build.ps1 -Install -Serial 6b12428", "安装成功，逐页截图目检通过"],
    ],
)
picture(APP / "11-stats-daily.png", "图 11-1  统计页：表盘式时钟图（实心圆盘 + 外圈数字 + 分类扇形）", 9.5)
picture(APP / "02-view-block.png", "图 11-2  块视图：24×12 网格 + 右侧工具与分类图例", 9.5)

h2("11.5 平板真机自测记录")
body(
    "在 2880×1800 的横屏平板上逐页点击验证，重点看三件事：内容列是否居中不拉伸、弹层是否完整可操作、"
    "数据是否真的落到本地。下列截图取自真机（非模拟）。"
)
picture(SHOTS / "app-03-timeline.png", "图 11-3  时间线：周条 + 晨间日志 + 事件卡 + 夜晚总结", 12.0)
picture(SHOTS / "app-06-addpanel.png", "图 11-4  添加事件面板：双时间滚轮 + 分类芯片 + 标签备注", 12.0)
picture(SHOTS / "app-15-timer.png", "图 11-5  计时页：四段弧 + 刻度环 + 指针 + 完成/预估时间", 12.0)
picture(SHOTS / "app-12-stats.png", "图 11-6  统计页真机：时钟图与总时长汇总", 12.0)
picture(SHOTS / "app-18-profile.png", "图 11-7  我的页：头像、事件个数/使用天数、七宫格、快捷计时", 12.0)
picture(SHOTS / "app-20-cat.png", "图 11-8  分类管理：两级分类、颜色点、折叠与排序", 12.0)

body("真机自测中发现并当场修掉的问题：")
bullets(
    [
        "首次启动后重启，分类列表为空——原因是默认分类只在内存里生成、没有触发一次落盘。",
        "添加事件面板在平板上高度不够，底部“添加/继续添加”被裁掉——改为吸底工具栏。",
        "时间线点“开始”会先弹出分类选择，而该事件本来就有分类——改为仅有空分类时才询问。",
        "计时页空态同时出现“请输入你将要做的事情”和输入框占位，重复——空态只保留输入框。",
        "周条今日格出现双层描边（选中态阴影叠加），与目标应用不符——去掉选中阴影，改为左上“今”+右下角标。",
    ]
)

h2("11.6 未实现与后续")
body(
    "以下能力与目标应用的系统级集成有关，WebView 容器内无法等价实现，已在“我的 → 快捷计时”中保留入口并给出说明："
    "桌面小部件、悬浮窗、通知栏计时、NFC 触发、URL Scheme 唤起；会员与云端同步同样未实现。"
)
body(
    "后续可继续打磨的点：统计页“分析”卡片的示例数据仍是占位；块视图的分类图例顺序按默认分类排序，"
    "尚未支持拖拽调整；行为链目前只支持“完成事件后触发下一条事件”这一种动作组合。"
)

doc.save(str(OUT))
print("appended ->", OUT)
