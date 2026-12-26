# 项目记忆（所有 Agent 必读）

## 项目概况

- 本仓库是三人协作开发的唯一代码载体。模块：`QtNewsReader/`（Qt Widgets AI 资讯聚合阅读器）、`QtTestDeployCheck/`（QTest + windeployqt 部署验证样例）、`Roguelike/`（程序化生成 Roguelike 策略游戏）。技术栈：C++17 / Qt 6 / CMake + Ninja。
- 工作方式：每人独立 clone，在自己的分支上让 Agent 开发，提交后以 PR 合并；禁止三人共用一个工作目录同时跑 Agent。
- 唯一事实来源：`CODEBUDDY.md` + `.codebuddy/rules/` + `docs/SPEC.md`。Agent 开始任务前必须先读这三处；需求与代码冲突时以 `docs/SPEC.md` 为准，变更契约须先改文档再改代码。

## 已确认决策

- Qt 版本：最低 `6.10`，统一使用 `find_package(Qt6 6.10 REQUIRED ...)` 向下兼容；不得写死具体小版本。
- 构建：CMake >= 3.16 + Ninja + C++17；根 `CMakeLists.txt` 为唯一工程根，新模块用 `add_subdirectory()` 加入。
- 机器差异（Qt / 编译器路径）只写在本地 `CMakeUserPresets.json`（已 gitignore），通过 `CMAKE_PREFIX_PATH` 注入。
- 资讯源：TechCrunch AI、The Verge AI、Hacker News（hnrss，保留其原始 `<link>`）；抓取最近 24 小时并按发布时间倒序、按链接去重。
- 日报：输出到可执行文件同目录 `output/yyyy-MM-dd.md`；开头含「共收录 X 篇，来自 Y 个源」；每篇含标题、来源、发布时间、原文链接和取 description 前 100 字的一句话摘要。

## 模块所有权（并行改码边界）

| 范围 | 说明 |
| --- | --- |
| `QtNewsReader/src/feedparser.*`、`feedfetcher.*` | 抓取与解析 |
| `QtNewsReader/src/articlemodel.*`、`mainwindow.*` | 界面与数据展示 |
| `QtNewsReader/src/dailyexporter.*` | 日报导出 |
| `QtNewsReader/tests/` | 测试与样本 |
| `Roguelike/src/tiles.*`、`mapgen.*`、`mapview.*`、`main.cpp`、`Roguelike/tests/` | 地图生成与图形展示（成员 A） |
| `Roguelike/src/` 其余战斗/AI/道具/存档/状态机模块 | 待分配（成员 B、C） |
| 根 `CMakeLists.txt`、`CMakePresets.json`、`CODEBUDDY.md`、`.codebuddy/` | 公共契约，指定一人修改并经 PR 评审 |

## 统一构建与验证命令

```bash
cmake --preset local        # 首次配置（需先在 CMakeUserPresets.json 填本机 Qt 前缀）
cmake --build --preset local
ctest --preset local --output-on-failure
```

发布前：`windeployqt6 --release <QtNewsReader.exe>`，并在剥离 Qt/MinGW 的 PATH 下验证可启动。

## 可移植性红线

- 受版本控制的文件中禁止出现任何本机绝对路径（Qt 安装目录、编译器目录、用户目录等）。
- 禁止提交 `build/`、`build-ci/`、`output/`、编译产物与 `CMakeUserPresets.json`。
- 新增功能或修复必须同步补 QTest 用例，CI 全绿才可合并。
