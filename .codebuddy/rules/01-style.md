---
description: C++ 与协作提交风格规范
globs: ["*.cpp", "*.h", "*.cmake", "CMakeLists.txt"]
---

# 代码与提交风格

1. 格式化以根目录 `.clang-format` 为准（LLVM 基础、4 空格缩进、100 列）；不要混用制表符。
2. 类/结构体用 PascalCase，函数与变量用 camelCase，常量用 `k` 前缀；文件名与主要类型一致。
3. 优先使用 Qt 6 新式信号槽（函数指针或 lambda），不使用旧 `SIGNAL()/SLOT()` 宏。
4. 字符串字面量统一用 `QStringLiteral`；Qt 6 文本编码用 `QStringConverter::Utf8`，不用已废弃的 `QTextCodec`。
5. 提交信息格式：`type(scope): 简述`（如 `feat(exporter): 增加 100 字摘要`）；一个 PR 只做一件事并附测试结果。
