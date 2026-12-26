---
description: 项目级通用开发规范，所有 Agent 必须遵循
globs: ["**/*"]
---

# 项目规则

1. 以 `CODEBUDDY.md` 和 `docs/SPEC.md` 为唯一需求来源，不自行发明需求；需要变更接口或数据时先更新 `docs/SPEC.md`。
2. C++17 + Qt 6.10 及以上，使用 `find_package(Qt6 6.10 REQUIRED ...)`；禁止写死具体小版本。
3. 禁止在提交到 Git 的文件中写入本机绝对路径；机器差异只能通过未提交的 `CMakeUserPresets.json` 注入。
4. 只修改分配给自己的模块文件；公共文件（根 CMakeLists、presets、契约文档）需 PR 评审后合并。
5. 每个新增功能或 Bug 修复必须附 QTest 用例；提交前运行 `cmake --build --preset local && ctest --preset local` 或对应 CI preset。
6. 网络与 GUI 不在主线程阻塞；解析外部 RSS/Atom 内容时必须做 HTML 转义与日期合法性校验。
