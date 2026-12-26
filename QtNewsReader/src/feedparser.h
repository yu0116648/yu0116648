#pragma once

#include "article.h"

#include <QByteArray>
#include <QString>

class QXmlStreamReader;

class FeedParser {
public:
    static ArticleList parse(const QByteArray &data, const QString &sourceName,
                             const QDateTime &cutoffUtc, QString *error = nullptr);
    static ArticleList filterAndSort(const ArticleList &input, const QDateTime &cutoffUtc);
    static QString htmlToPlainText(const QString &html);
    static QDateTime parseDate(const QString &text);

private:
    static Article parseRssItem(QXmlStreamReader &xml, const QString &sourceName);
    static Article parseAtomEntry(QXmlStreamReader &xml, const QString &sourceName);
};
