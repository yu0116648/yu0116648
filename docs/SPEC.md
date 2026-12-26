# 规格说明（Agent 实现依据）

## 目标

Qt Widgets 资讯聚合阅读器：抓取三个 AI 资讯源最近 24 小时文章，按时间倒序浏览、点击查看摘要，并导出 Markdown 日报。

## 数据源与解析

| 源 | URL | 格式 |
| --- | --- | --- |
| TechCrunch AI | `https://techcrunch.com/category/artificial-intelligence/feed/` | RSS 2.0 |
| The Verge AI | `https://www.theverge.com/rss/ai-artificial-intelligence/index.xml` | Atom |
| Hacker News | `https://hnrss.org/newest?q=AI&count=30` | RSS 2.0 |

- 使用 `QNetworkAccessManager` 并发请求，15 秒超时，刷新时取消未完成请求；单源失败不影响其余源。
- `QXmlStreamReader` 统一解析 RSS 2.0（`<item>/<pubDate>/<description>`）与 Atom（`<entry>/rel=alternate 的 <link href>/<published>/<summary>`）。
- 日期支持 RFC 2822（含命名时区）与 ISO 8601，统一转为 UTC；HTML 摘要转纯文本。

## 数据结构

`Article { QString title; QString link; QDateTime published /*UTC*/; QString source; QString summary; }`

- `published` 早于「当前 UTC - 24 小时」的条目丢弃。
- 按 `link` 去重，按 `published` 降序排列。

## 界面

- `QTableView` + `QAbstractTableModel`：列为标题、来源、发布时间（本地时间）、链接；整行选择、不可编辑、时间倒序。
- 点击行在只读 `QTextEdit` 显示标题、来源、发布时间、摘要（纯文本转义后）和原文链接。
- 「刷新」触发抓取；「导出日报」写 Markdown 并在状态栏反馈路径或错误。

## 日报格式

路径：可执行文件同目录 `output/yyyy-MM-dd.md`，UTF-8。

- 开头统计：`共收录 X 篇，来自 Y 个源`（Y 为去重来源数），并列出来源名称。
- 每篇：序号标题、来源、发布时间、`一句话摘要`（取 description 纯文本前 100 字，超出补 `…`）、原文链接。

## 验收标准

- `cmake --preset ci && cmake --build --preset ci && ctest --preset ci` 全绿。
- 单元测试覆盖三源格式解析、24 小时边界、倒序去重、日报统计与 100 字截断。
- `windeployqt6` 部署后在剥离 Qt/MinGW 的 PATH 下可启动。
