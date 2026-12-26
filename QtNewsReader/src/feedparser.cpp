#include "feedparser.h"

#include <QDateTime>
#include <QHash>
#include <QRegularExpression>
#include <QTextDocument>
#include <QXmlStreamReader>

namespace {

QString textContent(QXmlStreamReader &xml)
{
    return xml.readElementText(QXmlStreamReader::IncludeChildElements).trimmed();
}

QString htmlContent(QXmlStreamReader &xml)
{
    return FeedParser::htmlToPlainText(
        xml.readElementText(QXmlStreamReader::IncludeChildElements));
}

} // namespace

QString FeedParser::htmlToPlainText(const QString &html)
{
    const QString trimmed = html.trimmed();
    if (trimmed.isEmpty())
        return {};
    if (!trimmed.contains('<') && !trimmed.contains('&'))
        return trimmed;
    QTextDocument doc;
    doc.setHtml(trimmed);
    return doc.toPlainText().trimmed();
}

QDateTime FeedParser::parseDate(const QString &text)
{
    const QString s = text.trimmed();
    if (s.isEmpty())
        return {};

    QDateTime dt = QDateTime::fromString(s, Qt::ISODate);
    if (!dt.isValid())
        dt = QDateTime::fromString(s, Qt::RFC2822Date);

    if (!dt.isValid()) {
        static const QHash<QString, QString> zoneOffsets{
            {QStringLiteral("UT"), QStringLiteral("+0000")},
            {QStringLiteral("UTC"), QStringLiteral("+0000")},
            {QStringLiteral("GMT"), QStringLiteral("+0000")},
            {QStringLiteral("EST"), QStringLiteral("-0500")},
            {QStringLiteral("EDT"), QStringLiteral("-0400")},
            {QStringLiteral("CST"), QStringLiteral("-0600")},
            {QStringLiteral("CDT"), QStringLiteral("-0500")},
            {QStringLiteral("MST"), QStringLiteral("-0700")},
            {QStringLiteral("MDT"), QStringLiteral("-0600")},
            {QStringLiteral("PST"), QStringLiteral("-0800")},
            {QStringLiteral("PDT"), QStringLiteral("-0700")},
        };
        QString cleaned = s;
        cleaned.remove(QRegularExpression(QStringLiteral("^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),\\s*")));
        for (auto it = zoneOffsets.cbegin(); it != zoneOffsets.cend(); ++it) {
            cleaned.replace(QRegularExpression(QStringLiteral("\\b%1\\b").arg(it.key())),
                            it.value());
        }
        dt = QDateTime::fromString(cleaned, Qt::RFC2822Date);
    }

    return dt.isValid() ? dt.toUTC() : QDateTime();
}

Article FeedParser::parseRssItem(QXmlStreamReader &xml, const QString &sourceName)
{
    Article article;
    article.source = sourceName;
    QString encodedContent;

    while (xml.readNextStartElement()) {
        const QString qname = xml.qualifiedName().toString();
        if (qname == QLatin1String("title")) {
            article.title = htmlContent(xml);
        } else if (qname == QLatin1String("link")) {
            const QString link = textContent(xml);
            if (article.link.isEmpty() && !link.isEmpty())
                article.link = link;
        } else if (qname == QLatin1String("pubDate")) {
            article.published = parseDate(textContent(xml));
        } else if (qname == QLatin1String("description")) {
            if (article.summary.isEmpty())
                article.summary = htmlContent(xml);
        } else if (qname == QLatin1String("content:encoded")) {
            encodedContent = htmlContent(xml);
        } else {
            xml.skipCurrentElement();
        }
    }

    if (article.summary.isEmpty())
        article.summary = encodedContent;
    return article;
}

Article FeedParser::parseAtomEntry(QXmlStreamReader &xml, const QString &sourceName)
{
    Article article;
    article.source = sourceName;
    QDateTime publishedDate;
    QDateTime updatedDate;
    QString contentSummary;

    while (xml.readNextStartElement()) {
        const QString qname = xml.qualifiedName().toString();
        if (qname == QLatin1String("title")) {
            article.title = htmlContent(xml);
        } else if (qname == QLatin1String("link")) {
            const QXmlStreamAttributes attrs = xml.attributes();
            const QString rel = attrs.value(QLatin1String("rel")).toString();
            const QString type = attrs.value(QLatin1String("type")).toString();
            const QString href = attrs.value(QLatin1String("href")).toString();
            const bool isAlternate = rel.isEmpty() || rel == QLatin1String("alternate");
            const bool isHtml = type.isEmpty() || type == QLatin1String("text/html");
            if (article.link.isEmpty() && isAlternate && isHtml && !href.isEmpty())
                article.link = href;
            xml.skipCurrentElement();
        } else if (qname == QLatin1String("published")) {
            publishedDate = parseDate(textContent(xml));
        } else if (qname == QLatin1String("updated")) {
            updatedDate = parseDate(textContent(xml));
        } else if (qname == QLatin1String("summary")) {
            if (article.summary.isEmpty())
                article.summary = htmlContent(xml);
        } else if (qname == QLatin1String("content")) {
            contentSummary = htmlContent(xml);
        } else {
            xml.skipCurrentElement();
        }
    }

    article.published = publishedDate.isValid() ? publishedDate : updatedDate;
    if (article.summary.isEmpty())
        article.summary = contentSummary;
    return article;
}

ArticleList FeedParser::parse(const QByteArray &data, const QString &sourceName,
                              const QDateTime &cutoffUtc, QString *error)
{
    ArticleList result;
    QXmlStreamReader xml(data);
    bool recognized = false;

    while (!xml.atEnd() && !xml.hasError()) {
        if (!xml.readNextStartElement())
            continue;

        const QString root = xml.name().toString();
        if (root == QLatin1String("rss")) {
            recognized = true;
            while (xml.readNextStartElement()) {
                if (xml.name() != QLatin1String("channel")) {
                    xml.skipCurrentElement();
                    continue;
                }
                while (xml.readNextStartElement()) {
                    if (xml.name() == QLatin1String("item")) {
                        Article article = parseRssItem(xml, sourceName);
                        if (article.published.isValid() && article.published >= cutoffUtc)
                            result.push_back(std::move(article));
                    } else {
                        xml.skipCurrentElement();
                    }
                }
            }
            break;
        }
        if (root == QLatin1String("feed")) {
            recognized = true;
            while (xml.readNextStartElement()) {
                if (xml.name() == QLatin1String("entry")) {
                    Article article = parseAtomEntry(xml, sourceName);
                    if (article.published.isValid() && article.published >= cutoffUtc)
                        result.push_back(std::move(article));
                } else {
                    xml.skipCurrentElement();
                }
            }
            break;
        }
        xml.skipCurrentElement();
    }

    if (xml.hasError()) {
        if (error)
            *error = xml.errorString();
        return {};
    }
    if (!recognized && error)
        *error = QStringLiteral("无法识别的 feed 格式（既非 RSS 2.0 也非 Atom）");
    return result;
}

ArticleList FeedParser::filterAndSort(const ArticleList &input, const QDateTime &cutoffUtc)
{
    ArticleList result;
    QHash<QString, bool> seenLinks;
    for (const Article &article : input) {
        if (!article.published.isValid() || article.published < cutoffUtc)
            continue;
        if (!article.link.isEmpty() && seenLinks.value(article.link, false))
            continue;
        if (!article.link.isEmpty())
            seenLinks.insert(article.link, true);
        result.push_back(article);
    }
    std::stable_sort(result.begin(), result.end(), [](const Article &a, const Article &b) {
        return a.published > b.published;
    });
    return result;
}
