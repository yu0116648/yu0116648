# 规格说明（Agent 实现依据）

本文件按模块分节，各模块契约独立、互不覆盖：
- 模块 1：`QtNewsReader/`（Qt Widgets 资讯聚合阅读器）
- 模块 2：`Roguelike/`（地图生成与策略玩法）
- 模块 3：`SurvivorDemo/`（浏览器端轻量 Demo）

# 模块 1：QtNewsReader（Qt Widgets 资讯聚合阅读器）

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

# 模块 2：Roguelike（地图生成与策略玩法）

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

# 模块 3：SurvivorDemo（浏览器端轻量 Demo）

`SurvivorDemo/` 为独立的无局外成长类幸存者 Roguelike 轻量 Demo，全部代码、数值、Canvas 图形与 WebAudio 合成音效均由 AI 生成，详见 `SurvivorDemo/README.md`。不接入根 CMake 工程，不修改既有 Qt 模块的契约。

## 当前 Demo 契约（二次元卡通风格）：player 移动 + 默认自动攻击周围怪物，怪物始终朝向玩家追击且总血量/移速/伤害随时间与关卡难度增长（每分钟 +12% 血量、+4.5% 移速，移速倍率上限 1.8、伤害倍率上限 2.2）；11 项属性（8 项基础属性：基础伤害 100、技能伤害 50，常规伤害 = (技能伤害×0.75 + 基础伤害×50%)×0.35，暴击默认 ×1.5，初始攻击范围 150px；外加吸血、回血、磁铁、减少攻击间隔；原「冷却缩减」已改为减少攻击间隔，按增幅 50% 降低攻击间隔系数、下限 35%）；默认无磁铁，经验球默认经验球在 85px 小范围内温和牵引吸收（近身 40px 直接拾取、超出 85px 不吸附），磁铁属性卡激活 15 秒经验球吸附（吸附半径 460×(1+卡面增幅)，累计上限 60 秒，蓝色光环与倒计时）；支持远程法术与近战武器切换，近战模式提供自动攻击开关（`Tab` 或 HUD 按钮），关闭后按住鼠标左键朝鼠标方向释放扇形定向攻击；闪避冷却 4 秒（无敌帧 / 闪避期可穿怪不穿墙，仍与墙壁和岩石碰撞）；远程怪（弓手）移速 64 低于近战怪，刷怪距玩家 ≥420px、同屏上限 140；吸血属性比例上限 20%、单次回血 ≤5% 最大生命、累计回血额度 ≤20% 最大生命，回血至多 75% 最大生命，最大生命每级 +6% 基础最大生命；升级抽取 10%~50% 增幅卡，按白/蓝/紫/红划为普通/精英/史诗/传说，幸运提高高品质概率，攻击范围卡出现概率下调 72%；角色专属流派卡：未选定流派时升级必带 1 张当前角色的特色卡（雷金纳德星群增殖/星陨爆裂、路德维希双剑旋风/震地重斩、太阳法师日冕灼场/耀斑连爆、月亮法师双月回旋/月蚀领域），选定其一后另一分支当局不再刷新；星体法师的星体法球不再发射弹幕，改为从敌人头顶召唤星体砸落并按落点范围爆炸，其余角色专属流派对应连斩/震波、灼烧地面/二次引爆、月刃增殖/减速腐蚀；升级、任务与里程碑不强制弹窗，右上角悬浮窗累积待选，点击或按 E 进入选择页；经验曲线 `70 + 32*(l-1) + 7*(l-1)^2`；元素仅在 3/10 级选择共两次，**每次仅刷 3 张且已选元素不再出现**，6/12 级元素融合最多两次，单法术升至 20 级解锁「单法术契约」；随机事件改为任务（完成给额外抽卡），金色任务法阵标记任务房并作为火盆/光球任务交互中心（本身不造成伤害、不产掉落），含遗物、卷轴与推光球/点亮火盆小游戏，宝箱拾取后立即消失并冷却 32 秒刷新；菜单可选 5 张特点与难度递增的地图（晴空石厅 ×1.00、月影回廊 ×1.20、熔岩熔炉 ×1.45、霜晶庭园 ×1.70、星陨圣殿 ×2.00）；三关三首领流程：按**用户非首领战游戏时间** 3 分钟（180s）、8 分钟（480s）、14 分钟（840s）各触发 1 个首领，首领出现到被击杀的战斗时长单独计时且**不计入下一个首领出现时间**（`stageClock` 在首领战暂停）；持续波次不变，每关依次提供任务/精英/纯战斗房；击败每个首领后弹出「结束并结算 / 进入下一关」，进入下一关保留角色全部属性（等级、卡牌、元素、融合、遗物、属性数值）及怪物随时间成长，并提升关卡难度倍率（×1.00 / ×1.35 / ×1.80）；击败第 3 个首领后弹出「结束并结算 / 进入无尽模式」（无尽每 8 分钟非首领战时间再刷首领）；内部设 **10 个首领池**与 **8 种攻击方式**（环形弹幕、螺旋弹幕、追踪弹、蓄力冲撞、召唤援军、扩散震波、扫射射线、护盾加固），每首领随机施展其中 4 种且避免连续重复，**同一局已登场首领不重复**；HUD 显示关卡/地图/难度、持续波次、下一首领倒计时或首领战计时、血条、经验条、Boss 血条（含数值与场景头顶常驻血条）/护盾/阶段/狂暴倒计时（首领战 99 秒后狂暴，攻速 ×1.35）/当前招式与角色基础属性面板；Boss 领域内角色持续承伤（3 点/秒，按 Boss 伤害系数缩放，每 1 秒结算并受无敌帧约束，离开即停，画面显示灼烧警示）；键盘采用 `event.code` 物理键位映射并支持 `Esc`/`P` 暂停、`H` 快捷键一览、`M` 静音、`F` 攻型切换、`Tab` 近战自动攻击开关、`C` 属性面板、`E` 领取待选、`1`~`4` 选择、`R` 刷新/重开、`Enter` 确认推进、`WASD`/方向键移动、`Space`/`Shift` 闪避，暂停与失焦清空按键状态；Canvas 按 DPR 高清渲染、模型采用粗深色描边与赛璐璐阴影的贴纸风；普通/精英怪物使用用户贴纸原图裁切去白底生成的 5 张透明 PNG 模型（史莱姆/小史莱姆→果冻史莱姆、弓手→蜂蜜小蜂、冲锋兽→雷云、精英史莱姆→紫水母、精英弓手/冲锋→提灯幽灵，按相对玩家方向翻转与轻微俯仰，保留精英王冠/护盾/受击闪白/冲锋预警线，未加载时回退矢量绘制），10 首领仍为差异化矢量造型与自绘元素徽记；矩形扩大石厅 2400×1600 + 按地图模板生成的中央石阵与外围散布多岩石（每房 ≥10 块），首领战镜头兼顾 Boss 与玩家位置；五套主题环境漂浮粒子与四角法阵纹样、旋转渐变经验球与敌方弹道拖尾，Boss 二阶段/狂暴光环与护盾光罩、玩家无敌护环、单行紧凑 Boss HUD；WebAudio 按菜单/战斗/首领/结算四种场景自动切换 8 分音符前瞻调度 BGM（92/112/132/84 BPM，小节头切换、用户手势后创建 AudioContext），分层音效覆盖命中/暴击/受击/拾取/回血/磁铁/星体/选卡/升级/闪避/反应/传送/首领登场/破盾/死亡/胜利，`M` 静音；精英词缀迅捷（移速 ×1.4）/硬壳（35% 最大生命护盾）/分裂（死亡分裂 2 只小史莱姆）/光环（180px 内其他怪物移速 +20% 与淡金色脉冲轮廓）全部生效；元素、融合与元素系流派图标统一为自绘 SVG 矢量小图标（粗深色描边 + 彩色圆盘 + 白色符号）。

## 手机端适配契约：仅当触屏主指针（`pointer: coarse`）、移动端 UA 或显式 `?mobile=1` 时为页面添加 `body.mobile-ui`，桌面端摇杆、全屏按钮与触控功能键一律 `display:none`；手机端左下虚拟摇杆拖动输出归一化方向向量 `input.stickX/Y`（松手归零，与键盘方向累加），右下提供「闪避 / 切换攻型 / 自动攻击（仅近战显示）/ 属性 / 暂停」按钮，属性面板改为右侧抽屉；画布采用动态视口 `SR.setViewport/SR.viewport`（按 `#arena-wrap` 实际尺寸并由 Renderer 按 DPR 重设 Canvas 分辨率，`cameraFor` 与 `canvasToWorld` 共用同一视口与镜头），铺满可用屏幕而非固定 1080×640 小窗口；「↻ 横屏」优先 `requestFullscreen` 并尝试 `screen.orientation.lock('landscape')`；**无论原生全屏是否成功，只要 360~500ms 后仍为竖屏（含安卓/微信全屏成功但锁方向失败、iOS Safari 无元素全屏、WebView 静默忽略全屏）都必须退化为软件横屏**（`landscape-mode`，画面整体顺时针旋转 90° 并以 `100dvh/100dvw` 动态视口铺满，旋转后 HUD 压缩单行防裁切，摇杆向量与 `canvasToWorld` 同步做逆旋转换算，保证推哪边角色往哪边走、点哪打哪）；物理屏幕角落常驻不随旋转的 `#landscapeExitBtn`「⤢ 退出横屏」保证任何机型可点；已处物理横屏时直接铺满（`pseudo-fullscreen`），设备物理旋转到横屏（`orientationchange` 延迟读尺寸）或再次点击退出按钮自动恢复；`index.html` 配 `viewport-fit=cover`、禁缩放与国内浏览器横屏/全屏 meta 提示；**横屏 HUD 收放**：`body.hud-collapsed` 让 `.hud-top` 沿横屏「上方」滑出 108%（`opacity:0; pointer-events:none`），贴边常驻 `#hudHandle` 点击开关（展开态「⌃ 隐藏面板」、收起态「⌄ 展开面板」，主交互为点击）；另兼容 HUD 或距边 110px 内的上滑隐藏 / 下滑展开手势（`touch-action:none` + `overscroll-behavior:none` + `pointer + touch` 双通道实时阈值，软件横屏按 90° 换算物理方向，避开摇杆与触控键）；常驻 `#landscapeExitBtn`「⤢ 退出横屏」固定在物理右上角（下移避开微信顶栏、避开左上摇杆与左下功能键），进入 / 退出横屏自动恢复 HUD 展开；近战手动攻击模式下在画布点按/拖动即可朝触摸点定向攻击。

## 可玩性改进契约（2026-12-26）

1. **元素反应连击**：`Game.reactionCombo / reactionComboTimer / statsRuntime.maxReactionCombo / reactionFlash`，配置 `elements.comboWindow=3.5`、`elements.comboFlash=0.25`；非冲突反应 +1 并飘「反应 ×N · <反应名>」、画布边缘 0.25 秒衰减金色高光、`SR.SFX.reaction(pitch)` 升调（上限 1.5）；HUD 连击数与倒计时条，结算页「最高反应连击」；火 + 冰冲突不计入连击。
2. **Boss 招式地面预警**：`boss.telegraphTime=0.65`，`bossAttack` 先写 `boss.telegraph={pattern,timer,max,angle}`，`updateBoss` 倒计时结束再执行 `bossAttackPattern`；`renderer.drawBossTelegraph` 按 ring / spiral / beam / shockwave / charge 绘制红色半透明虚线轮廓与渐强内圈，HUD 提前显示招式名与读条；预警期不释放招式伤害。
3. **贴脸容错**：`player.dashCooldown=4.0`；`updateEnemies` 在 `p.invuln>0 || p.dashTimer>0` 时跳过接触推挤与接触伤害，`updatePlayer` 始终保留 `collideObstacles + clampToRoom`。
4. **诅咒宝箱**：`bonuses.cursedChestChance=0.25`、同一 rng 流（保存并回退 rng 状态，保证同种子既有抽取不变），紫红描边 + 紫雾脉冲外观与专属标签；开启立即给 1 件 `cursedRelicPool` 遗物，随后 `curseWaveCount=2` 波 `startWave` 目标 ×`curseWaveMult=1.3`，HUD 显示剩余诅咒波数；普通宝箱与 32 秒刷新规则不变。
5. **中断可恢复快照**：`rng.getState()/setState(s)`，`Game.snapshot()/restore(data)` 与 `Game.saveSnapshot/loadSnapshot/clearSnapshot` 单槽版本化 localStorage；暂停面板「保存并退出」、菜单「继续上次进度 / 开始新游戏」；恢复后 HUD、Boss 倒计时、宝箱刷新计时、元素反应冷却与随机序列一致；死亡或通关立即清除快照，不提供读档复活或跨局继承。

## 用户粘性契约（零局外数值影响）

1. **局外记录层 `src/meta.js`（`SR.Meta`）**：独立 key `sr_starlight_corridor_meta`（与 `sr_starlight_corridor_snapshot` 分离），`version=1`、try/catch 容错、损坏自动重置；`codex` 7 类去重（ID 取 `boss.roster / bonuses.relics / elements.descriptions / fusion.options / enemies / ROOM_TYPES / affixes`）、17 个零数值成就、角色×地图 `best` 与 `globalBest`、`stats`（预留 Steam）、`daily`；成就达成复用 `#eventToast`，结算页列「本局新解锁成就」；菜单「图鉴 / 成就 / 记录」分类标签与 `???` 防剧透，清空需二次确认，手机端可滚动。
2. **每日种子与分享卡片**：`dailyKey(date)` 按本地日期产出 `D-YYYYMMDD`，`daily[dateKey]` 同日取最好、跨日隔离，结算页显示「今日最佳」；复制战绩纯文本优先 `navigator.clipboard.writeText`、降级隐藏 textarea + `execCommand('copy')`；分享图由离屏 Canvas 自绘 900×1200 竖版（粗深色描边 + 赛璐璐色块 + 星轨纹样 + 角色立绘，无外部字体/图片），弹窗预览、下载 PNG、`ClipboardItem` 可用时才显示复制图片。
3. **Steam 平台适配层 `src/platform.js`（`SR.Platform`）**：统一 `init / unlockAchievement / setStat / saveSnapshot / loadSnapshot / clearSnapshot`，web adapter 转发 `SR.Meta` 与 `SR.Game`；预留 `window.Steamworks = { available: true, adapter }` 接入点，只替换 adapter 不改 engine/ui；engine/ui 的成就解锁、统计累加与快照调用统一走 `SR.Platform`，图鉴直连 `SR.Meta.recordCodex`。

## 精细化性能优化与反馈节流契约（第四批）

1. **敌人分离空间哈希**：`engine.js updateEnemies` 每帧以 80px 格宽（`Game.SEPARATION_CELL`）构建 `Map<cellKey, enemies[]>`，仅遍历自身及周围 3×3 格；分离力度 45、`minD=(e.radius+o.radius)*0.75` 与跳过条件不变；不消耗 rng，同种子首领抽取、任务、卡牌、地图结果与快照随机序列不变。
2. **渲染视口剔除与环境粒子去阴影**：`renderer.inView(x,y,r,pad)` 以 `camX/camY/viewW/viewH` 加 60px 边距剔除屏幕外敌人（光环精英按光环半径判定）、弹幕、经验球与飘字，Boss 与玩家始终绘制；`drawAmbient` 保留 80 个粒子的数量 / 颜色 / 上升飘落方向，去掉逐粒阴影模糊改半透明外圈双层圆，frost 冰晶不再逐粒 `save/translate/rotate/restore`。
3. **静态房间缓存**：`drawRoom` 按 `theme.id` 把渐变 + 320 石斑 + 砖线缓存到离屏 Canvas，换主题或换房才重建；四角法阵呼吸仍每帧绘制。
4. **战斗反馈节流**：`sfxReactionCd=0.08` 秒在 `updateEffects` 递减，范围连锁反应只播一次 `SR.SFX.reaction(pitch)`；`reactionComboCd=0.18` 秒（`Game.REACTION_COMBO_CD`）全局限制连击计数，防一次群体过载同帧灌水，反应伤害、连击窗口与每次飘字不变。
5. **切后台自动暂停**：`ui.js` 监听 `document.visibilitychange`，`document.hidden` 且 `game.phase==='playing'` 且未暂停时复用现有 `paused` 与 `syncPanels()` 暂停，并调用 `clearInput()`；回到页面需玩家手动继续，不新增暂停状态。
6. **轻量顺手项**：`forEachTarget(fn)` 替代 `allTargets()` 的 `concat` 分配并支持回调返回 `false` 提前退出；`syncHUD` 对 `hudBuildTags.innerHTML` 做字符串脏检查，`main.js` 保留 `hudAccumulator` 且暂停时跳过 HUD 刷新；`addFx()` 限制 `fx` 数组上限 180（超出移除最旧）；`updateProjectiles` 对飞出 2400×1600 房间边界的弹幕直接置 `life=0`（回旋镖返回玩家除外）。
7. **版本号**：`index.html` 全部静态资源统一 `?v=57`（含第五批规则型遗物 / 星轨赌约 / 开局变异、三项修复与三形态 / 地形扩展），`tools/smoke.js` 新增 9i（第五批）、9j / 9k（修复）、9l（三形态与地形）段断言；9h 段仍覆盖第四批性能优化与手机横屏 / HUD 收放。

## 机制层构筑深度与复玩驱动契约（第五批，单局内生效）

1. **8 件规则型遗物**：`config.js bonuses.relics` 保留原 6 件纯数值遗物不动，追加 8 件带 `effect` 字段的规则型遗物（`prism_lens` 弹射棱镜、`ember_core` 余烬核心、`dash_echo` 闪避残影、`blood_pact` 血契、`combo_resonance` 连击共鸣、`curse_ward` 诅咒免疫、`xp_convert` 拾取转化、`low_hp_fury` 残血狂暴），均不放入 `cursedRelicPool`。`engine.js` 新增 `relicFlags`，`openRelic` 在 `hpAdd / stat` 分支后由 `grantRelic → applyRelicEffect` 分发初始化，不借用 `stat` 字段；效果分别挂载于现有弹幕命中、击杀、闪避、伤害、诅咒波次、经验拾取、攻击间隔与承伤计算点；所有计时器在 `updateEffects` / `updatePendingBlasts` / `updateHazards` 推进，不新增主循环、不改伤害公式与 11 项属性基础值；`blood_pact` 仍受 `lifestealCap=0.20` 与 `lifestealCardBudget=0.20` 双上限；`curse_ward` 把诅咒波次加成由 ×1.3 降为 ×1.1 并给 2 件遗物二选一（非打断式 `pendingChoices` 队列，保持 25% 诅咒概率与 2 波计数）。
2. **关间「星轨赌约」二选一**：`config.js stagePacts` 4 条（`greedy_orbit` 贪婪星轨、`fragile_ward` 脆弱之盾、`overload_element` 超载元素、`minimalism` 极简主义）；命名避让 `this.contract`（单法术契约），一律使用 `pact / stagePacts`。击败第 1、2 关首领（及无尽首领）后 `renderStageClearPanel` 调 `ensureStagePactChoices()` 按主 rng 从 4 条抽 2 条二选一，未选时 `stageNextBtn` 禁用，`stageNextBtn` 点击调 `chooseStagePact(id)` 后 `nextStage()`；第 3 关首领通关弹出胜利选择不弹赌约。极简主义通过 `types.js` 可选 `maxInc=0.29` 只出白 / 蓝卡且升级 4 张可选，不改变标准模式抽卡 rng 序列；结算页与分享卡片展示本局赌约名。
3. **开局全局变异规则**：`config.js mutations` 4 条（`flame_age` 烈焰时代、`swarm_surge` 怪潮涌动、`bullet_hell` 弹幕地狱、`element_boon` 元素丰饶）；菜单「05 开局变异规则」默认「标准（无变异）」，可选「随机变异」或指定某条；随机变异用独立派生 `SR.createRng(SR.hashSeed(seed + '|mutation'))`，严禁消耗 `this.rng`；每日种子强制标准模式；引擎存 `this.mutation`，变异灼烧在 `updateEffects` 每秒走既有 `applyDamageToPlayer` 路径且暂停不推进；结算页与分享卡片展示变异名。
4. **快照 v2 与零数值成就**：`SNAPSHOT_VERSION` 1→2，`snapshot()/restore()` 纳入 `relicFlags / stagePacts / stagePactChoices / pactSelected / pactStep / mutation` 等新字段，`isValidSnapshot` 接受 v1，`restore()` 对 v1 旧快照补齐默认值并升级版本，不判为损坏；`meta.js` 新增 2 个零数值成就「规则改写者」「星轨赌徒」（17 个总计）；死亡 / 通关清除局内快照与全部单局新内容，图鉴 / 成就 / 最佳仍保留。`index.html` 全部资源 `?v=57`；标准模式开局状态与主 rng 序列与改动前完全一致，同种子可复现，全部内容只在单局内生效、无局外数值成长。
5. **两项修复（v=55）**：① `types.js rollCardIncrease` 兼容 `maxInc === null`，`drawStatCards` 仅在 `opts` 为真时取 `maxInc`，`cardTierFor` 对低于最小增幅的值回退普通档，消除标准模式升级卡出现「传说 0% 增幅 / +0%」的回归；② 任务道具不再穿石：`setupQuest` 生成火盆 / 光球起点 / 目标圈时检测 `insideObstacle` 并保证光球起点到目标圈路径 `segmentClearOfObstacles` 无石，`updatePickups` 推动光球时改用 `collideObstacles` 并近石减速，不消耗 rng。
6. **近战自动索敌不再空挥（v=56）**：`engine.js` 新增 `weaponRadius(weaponId)` 统一计算 `arcane_greatsword` 与 `sun_pulse` 的实际命中半径，`fireWeapon` 与 `updateAutoAttack` 共用；自动索敌范围对这两种武器改为 `weaponRadius(weaponId) + 9`（最小怪半径），避免「大宝剑选了雷电后第一下空 A」（索敌范围大于实际挥砍半径导致挥空并进入攻击冷却）；元素附加、伤害公式、卡牌池、随机序列与吸血上限均不变；`tools/smoke.js` 新增 9k 段断言覆盖路德维希 / 太阳法师在 Lv.1/3/10 的首击命中带电与超距不空挥。

## 角色三形态与地形机制契约（v=57）

1. **每角色三形态与 F 循环**：`config.js` 新增 `attackFormOrder = ['ranged','melee','spell']`、`attackForms` 与 `characterKits`（4 角色 × 3 形态共 12 种专属武器 / 法术），新增 8 件武器定义（`star_blade / star_nova / sword_wave / earth_shock / solar_saber / sun_flare / moon_sickle / lunar_tide`）。`engine.js` 新增 `attackForm`（菜单或 `setAttackForm` 写入，快照自动保存）、`cycleAttackMode()`（F 键 / HUD / 手机「切换」键循环三形态）与 `weaponRadius()` 扩展；`toggleAttackMode()` 保留旧版二态兼容接口，不破坏原有调用与断言。伤害公式、暴击、元素、流派卡与随机序列不变；法术范围形态在索敌范围内目标处展开法阵（支持延迟二段、扩散冲击波与范围减速），近战关闭自动攻击后仍按鼠标朝向定向挥砍。菜单三张形态卡显示对应角色专属武器名，HUD 显示当前形态与下一形态按钮。
2. **地形元素与机制**：`config.js terrain` 定义 8 类地形（清溪河道 `river`、熔岩河道 `lava_river`、冰河 `ice_river`、风道 `wind`、泥沼 `bog`、冰面 `ice`、星辉祭坛 `altar`、腐蚀毒沼 `toxic`）与 5 图差异化配置。每条地图生成一条正弦主河道（折线圆点序列）+ 2 类特色区域；`buildTerrain()` 使用独立派生 RNG `seed|terrain|theme|stageIndex|roomInFloor|roomType`，**严禁消耗主 rng**，`restore()` 按同等参数确定性重建。机制：河道 / 风道水流推力作用于玩家与怪物，清溪河道对雷电增伤 ×1.5 并向 110px 内敌人传导感电，熔岩 / 毒沼每 0.5 秒同时结算双方伤害，冰面 / 冰河保留滑行惯性，风道定向加速，祭坛内攻速乘 0.86（约 +16%）、承伤 -10%；地形伤害走既有 `applyDamageToPlayer` 减伤 / 无敌帧 / 死亡路径；`renderer.js drawTerrain()` 绘制水流波纹、流向箭头、风道与祭坛符文；HUD `#terrainHud` 显示脚下地形及机制，角色面板显示地图地形法则。
3. **验证与版本**：`index.html`、`tools/smoke.js` 全部资源版本升到 `?v=57`；`tools/smoke.js` 新增 9l 段断言覆盖 4 角色 × 3 形态配置与命中、F 三态循环、5 图主河道与祭坛确定性生成、水流推力、导电增伤、祭坛攻速、熔岩双伤、冰面滑行、快照地形恢复与 UI / 渲染接线；README 同步 6 条自测清单。

