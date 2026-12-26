#pragma once

#include <QString>
#include <QStringList>

class TextTools {
public:
    static int wordCount(const QString &text);
    static QString normalizeLines(const QString &text);
    static QStringList splitCsv(const QString &line);
};
