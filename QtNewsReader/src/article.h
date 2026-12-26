#pragma once

#include <QDateTime>
#include <QString>
#include <QVector>

struct Article {
    QString title;
    QString link;
    QDateTime published; // UTC
    QString source;
    QString summary;     // plain text
};

using ArticleList = QVector<Article>;

struct FeedSource {
    QString name;
    QString url;
};

namespace Feeds {
inline const QVector<FeedSource> &sources()
{
    static const QVector<FeedSource> list{
        {QStringLiteral("TechCrunch AI"),
         QStringLiteral("https://techcrunch.com/category/artificial-intelligence/feed/")},
        {QStringLiteral("The Verge AI"),
         QStringLiteral("https://www.theverge.com/rss/ai-artificial-intelligence/index.xml")},
        {QStringLiteral("Hacker News"),
         QStringLiteral("https://hnrss.org/newest?q=AI&count=30")},
    };
    return list;
}
} // namespace Feeds
