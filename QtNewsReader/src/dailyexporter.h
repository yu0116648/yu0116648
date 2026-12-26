#pragma once

#include "article.h"

#include <QString>

class DailyExporter {
public:
    static QString defaultOutputDir();
    static bool exportMarkdown(const ArticleList &articles, const QString &outputDir,
                               QString *outFilePath = nullptr,
                               QString *errorString = nullptr);
};
