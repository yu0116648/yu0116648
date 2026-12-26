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

---

# Roguelike 地图生成（模块 2 · 进行中）

## 范围与边界

本模块只负责**程序化地牢地图生成与敌人/道具初始分布**，以及用于展示的 Qt Widgets 图形界面；回合制战斗、道具效果、极小极大 AI、对象池、状态机、存档由其他成员实现，本模块只通过 `DungeonMap` 数据结构提供输入。

## 数据结构

- `Terrain`：`Wall` / `Floor` / `Spawn` / `Exit`。
- `DungeonMap`：`width`、`height`、`seed`、`QVector<Terrain> terrain`、`QPoint spawn`、`QPoint exit`、`QVector<QPoint> enemies`、`QVector<QPoint> items`。
- `isWalkable(p)`：`terrain[p] != Wall`。

## 生成算法

1. 参数：`width`、`height`、`initialWallRatio`(0.2~0.7)、`iterations`(0~10)、`enemyCount`、`itemCount`、`seed`；边界恒为墙。
2. Cellular Automata：内部按 `initialWallRatio` 随机置墙；每轮按八邻域平滑（墙邻居 ≤3 变地板，地板邻居 ≥5 变墙）。
3. 连通性保证：flood fill 取最大连通地板区域，其余地板填墙；若区域过小则以 `seed+attempt` 重试最多 8 次。
4. 出生点从连通区随机选取；出口取距出生点 BFS 距离最远的地板格（保证可达且有探索距离）。
5. 敌人与道具从距出生点 ≥4 格、非出口、且彼此间隔 ≥2 曼哈顿距离的地板格中按种子确定性放置。

## 可复现性

所有随机性来自 `std::mt19937(seed)`；相同 `Options` 必须生成完全一致的 `DungeonMap`（供存档按种子重建）。

## 图形界面

`RoguelikeMapViewer`：Qt Widgets + `QPainter` 网格绘制（墙/地板/出生点/出口/敌人/道具），提供种子、迭代次数输入与「重新生成」「随机种子」按钮，状态栏显示可通行格数、敌人/道具数和出生点到出口最短路步数。不提供控制台交互。

## 测试要求

QTest 覆盖：同种子确定性、不同种子差异性、边界恒墙、单一连通区、出口可达且为最远点、敌人/道具分布合法、非法参数返回错误。

