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

# Roguelike 地图生成与策略玩法（模块 2）

## 范围与边界

地图生成层提供确定性 `DungeonMap`（Cellular Automata / 房间走廊混合布局、连通性保证、BFS 出口、敌人/道具/钥匙分布）；在其之上由 `Game` 提供完整回合制策略玩法：AP 行动点、防御/等待、主动技能、敌人意图预告与角色差异化、minimax + alpha-beta、战争迷雾、词条与遗物三选一、楼层目标、粒子/浮字对象池、JSON 存档与局外统计。`RoguelikeMapViewer` 为 Qt Widgets + `QPainter` 图形界面。

## 数据结构

- `Terrain`：`Wall` / `Floor` / `Spawn` / `Exit` / `Door` / `Trap` / `BreakableWall`。
- `DungeonMap`：`width`、`height`、`seed`、`iterations`、`QVector<Terrain> terrain`、`QPoint spawn`、`QPoint exit`、`QVector<QPoint> enemies`、`QVector<QPoint> items`、`QPoint keyPos`、`bool hasKey`、`int trapDamage`。
- `isWalkable(p)`：`terrain[p]` 非 `Wall` 且非 `BreakableWall`；`isOpaque(p)` 用于视线遮挡。

## 生成算法

1. 参数：`width`、`height`、`initialWallRatio`(0.2~0.7)、`iterations`(0~10)、`enemyCount`、`itemCount`、`seed`；边界恒为墙。
2. Cellular Automata：内部按 `initialWallRatio` 随机置墙；每轮按八邻域平滑（墙邻居 ≤3 变地板，地板邻居 ≥5 变墙）。
3. 连通性保证：flood fill 取最大连通地板区域，其余地板填墙；若区域过小则以 `seed+attempt` 重试最多 8 次。
4. 出生点从连通区随机选取；出口取距出生点 BFS 距离最远的地板格（保证可达且有探索距离）。
5. 敌人与道具从距出生点 ≥4 格、非出口、且彼此间隔 ≥2 曼哈顿距离的地板格中按种子确定性放置。

## 可复现性

所有随机性来自 `std::mt19937(seed)`；相同 `Options` 必须生成完全一致的 `DungeonMap`（供存档按种子重建）。

## 图形界面

`RoguelikeMapViewer`：Qt Widgets + `QPainter` 网格绘制（含门/陷阱/可破坏墙/钥匙/迷雾/危险格/敌人意图/路径预览/粒子浮字），菜单提供种子输入、「新游戏」「随机种子」「存档」「读档」，支持左键移动/攻击/施法、右键破墙、技能快捷键 1-4、防御 D、等待空格、拾取 G、下一层 Enter、强化三选一与局外统计。不提供控制台交互。

## 测试要求

QTest 覆盖：同种子确定性、不同种子差异性、边界恒墙、单一连通区、出口可达且为最远点、敌人/道具分布合法、非法参数返回错误；策略层另需覆盖 A* 避陷阱、对象池复用、道具词条、主动技能、意图预告、楼层目标、三选一强化与存档 round-trip。

## 附：浏览器端轻量 Demo（SurvivorDemo/）

`SurvivorDemo/` 为独立的无局外成长类幸存者 Roguelike 轻量 Demo，全部代码、数值、Canvas 图形与 WebAudio 合成音效均由 AI 生成，详见 `SurvivorDemo/README.md`。不接入根 CMake 工程，不修改既有 Qt 模块的契约。

当前 Demo 契约（二次元卡通风格）：玩家控制移动、默认自动攻击周围怪物，怪物始终朝向玩家追击且总血量/移速/伤害随时间与地图难度增长（每分钟 +12% 血量、+4.5% 移速，移速倍率上限 1.8、伤害倍率上限 2.2）；12 项属性（8 项基础属性：基础伤害 100、技能伤害 50，常规伤害 = (技能伤害×0.75 + 基础伤害×50%)×0.35，暴击默认 ×1.5，初始攻击范围 150px；外加吸血、回血、攻击间隔、磁铁）；默认无磁铁，经验球仅靠近 40px 拾取，磁铁属性卡激活 15 秒经验球吸附（吸附半径 460×(1+卡面增幅)，连续选取累计上限 60 秒，角色显示蓝色光环与倒计时）；支持远程法术与近战武器切换，近战模式提供自动攻击开关（`Tab` 或 HUD 按钮），关闭后按住鼠标左键朝鼠标方向释放扇形定向攻击并显示方向线/扇形/准星；闪避冷却 6 秒；远程怪（弓手）移速 64 低于近战怪，刷怪距玩家 ≥420px、同屏上限 140；吸血单次回血 ≤5% 最大生命、全局累计 ≤20% 最大生命，回血持续回复至多 75% 最大生命，攻击间隔卡按增幅 50% 降低间隔系数（下限 35%），最大生命每级 +6% 基础最大生命；升级抽取 10%~50% 增幅卡，按白/蓝/紫/红划为普通/精英/史诗/传说，幸运提高高品质概率，攻击范围卡出现概率下调 72%；升级与任务奖励不强制弹窗打断战斗，改为右上角悬浮窗累积待选，点击或按 E 进入选择页，元素选择与融合同样走该队列；经验曲线 `70 + 32*(l-1) + 7*(l-1)^2`；元素仅在 5/15 级选择共两次，7/14 级元素融合最多两次，单法术升至 20 级解锁「单法术契约」；随机事件改为任务（完成给额外抽卡），金色任务法阵标记任务房并作为火盆/光球任务的交互中心（本身不造成伤害、不产掉落），含遗物、卷轴与推光球/点亮火盆小游戏，宝箱拾取后立即消失并冷却 32 秒刷新；菜单可选 5 张特点与难度递增的地图（晴空石厅 ×1.00、月影回廊 ×1.20、熔岩熔炉 ×1.45、霜晶庭园 ×1.70、星陨圣殿 ×2.00），每张地图 2 房，每房固定 5 波怪潮 → 小 Boss（橙色领域）→ 5 波怪潮 → 大 Boss（猩红结界，3 种模板且逐图增强）；大 Boss 击败后房间通关并回血 15% 进入下一房，一张图两房全通后刷新下一张地图（回血 25%、难度递增），第 5 张大 Boss 击败后游戏胜利（结算或无尽轮回）；HUD 显示地图/难度/房号/波段进度、血条、经验条、等级/升级所需经验、Boss 血条（含数值与场景头顶常驻血条）/护盾/阶段/狂暴倒计时，并提供角色基础属性面板；Boss 领域内角色持续承伤（小 Boss 2 点/秒、大 Boss 3 点/秒，按 Boss 伤害系数缩放，每 1 秒结算并受无敌帧约束，离开即停，画面显示灼烧警示）；键盘采用 `event.code` 物理键位映射并支持 `Esc`/`P` 暂停与继续、`H` 快捷键一览、`M` 静音、`F` 攻型切换、`Tab` 近战自动攻击开关、`C` 属性面板、`E` 领取待选、`1`~`4` 选择、`R` 刷新/重开、`Enter` 确认推进、`WASD`/方向键移动、`Space`/`Shift` 闪避，暂停与失焦清空按键状态；Canvas 按 DPR 高清渲染、模型采用粗深色描边与赛璐璐阴影的贴纸风（独眼小恶魔/弯角/獠牙/尾巴/骷髅尖刺法杖，Boss 按模板差异化造型）与自绘元素徽记；矩形扩大石厅 2400×1600 + 按地图模板生成的中央石阵与外围散布多岩石（每房 ≥10 块）。

