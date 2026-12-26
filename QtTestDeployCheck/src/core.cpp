#include "core.h"

#include <QRegularExpression>

int TextTools::wordCount(const QString &text)
{
    const QString trimmed = text.trimmed();
    if (trimmed.isEmpty())
        return 0;
    return trimmed.split(QRegularExpression(QStringLiteral("\\s+"))).size();
}

QString TextTools::normalizeLines(const QString &text)
{
    QStringList lines;
    for (const QString &raw : text.split(QRegularExpression(QStringLiteral("\\r\\n|\\n|\\r")))) {
        const QString trimmed = raw.trimmed();
        if (!trimmed.isEmpty())
            lines << trimmed;
    }
    return lines.join('\n');
}

QStringList TextTools::splitCsv(const QString &line)
{
    QStringList result;
    for (const QString &field : line.split(','))
        result << field.trimmed();
    return result;
}
