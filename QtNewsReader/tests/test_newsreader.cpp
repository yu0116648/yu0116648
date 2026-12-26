#include <QtTest>

#include "articlemodel.h"
#include "dailyexporter.h"
#include "feedfetcher.h"
#include "feedparser.h"

#include <QDateTime>
#include <QDir>
#include <QEventLoop>
#include <QFile>
#include <QFileInfo>
#include <QSet>
#include <QStringConverter>
#include <QTemporaryDir>
#include <QTextStream>
#include <QTimeZone>
#include <QTimer>
#include <chrono>

class TestNewsReader : public QObject {
    Q_OBJECT

private slots:
    void parseTechCrunchRss();
    void parseVergeAtom();
    void parseHackerNewsRss();
    void parseDateWithNamedZone();
    void filterAndSortDescending();
    void exportMarkdown();
    void liveFetchSmoke();
};

namespace {
const QByteArray kTechCrunchSample = R"(<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>AI News | TechCrunch</title>
  <item>
    <title>In defense of OpenAI&#8217;s AI agents</title>
    <link>https://techcrunch.com/2026/12/25/agents/</link>
    <pubDate>Fri, 25 Dec 2026 23:25:29 +0000</pubDate>
    <description><![CDATA[These AI agents strayed far off task.]]></description>
  </item>
  <item>
    <title>Old story</title>
    <link>https://techcrunch.com/2026/12/01/old/</link>
    <pubDate>Tue, 01 Dec 2026 10:00:00 +0000</pubDate>
    <description>Old summary</description>
  </item>
</channel>
</rss>)";

const QByteArray kVergeSample = R"(<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>The Verge AI</title>
  <entry>
    <title type="html">New AI model &amp; policy</title>
    <link rel="alternate" type="text/html" href="https://www.theverge.com/2026/12/25/ai-model"/>
    <link rel="self" href="https://www.theverge.com/feed/self"/>
    <published>2026-12-25T07:00:00-05:00</published>
    <updated>2026-12-26T01:00:00+00:00</updated>
    <summary type="html"><![CDATA[<p>Details &amp; analysis</p>]]></summary>
  </entry>
</feed>)";

const QByteArray kHnSample = R"(<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Hacker News - Newest: "AI"</title>
  <item>
    <title><![CDATA[ Ask HN: AI tooling? ]]></title>
    <link>https://news.ycombinator.com/item?id=51057847</link>
    <pubDate>Sat, 26 Dec 2026 05:48:57 +0000</pubDate>
    <description><![CDATA[<p>Comments URL: <a href="https://news.ycombinator.com/item?id=51057847">link</a></p><p>Points: 1</p>]]></description>
  </item>
</channel>
</rss>)";

const QDateTime kCutoff(QDate(2026, 12, 25), QTime(0, 0), QTimeZone::UTC);
} // namespace

void TestNewsReader::parseTechCrunchRss()
{
    QString error;
    const ArticleList list = FeedParser::parse(kTechCrunchSample,
                                               QStringLiteral("TechCrunch AI"), kCutoff, &error);
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QCOMPARE(list.size(), 1);
    QCOMPARE(list.first().source, QStringLiteral("TechCrunch AI"));
    QCOMPARE(list.first().title, QStringLiteral("In defense of OpenAI\u2019s AI agents"));
    QCOMPARE(list.first().link, QStringLiteral("https://techcrunch.com/2026/12/25/agents/"));
    QCOMPARE(list.first().summary, QStringLiteral("These AI agents strayed far off task."));
    QCOMPARE(list.first().published,
             QDateTime(QDate(2026, 12, 25), QTime(23, 25, 29), QTimeZone::UTC));
}

void TestNewsReader::parseVergeAtom()
{
    QString error;
    const ArticleList list = FeedParser::parse(kVergeSample, QStringLiteral("The Verge AI"),
                                               kCutoff, &error);
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QCOMPARE(list.size(), 1);
    const Article &a = list.first();
    QCOMPARE(a.source, QStringLiteral("The Verge AI"));
    QCOMPARE(a.title, QStringLiteral("New AI model & policy"));
    QCOMPARE(a.link, QStringLiteral("https://www.theverge.com/2026/12/25/ai-model"));
    QCOMPARE(a.summary, QStringLiteral("Details & analysis"));
    QCOMPARE(a.published, QDateTime(QDate(2026, 12, 25), QTime(12, 0), QTimeZone::UTC));
}

void TestNewsReader::parseHackerNewsRss()
{
    QString error;
    const ArticleList list = FeedParser::parse(kHnSample, QStringLiteral("Hacker News"),
                                               kCutoff, &error);
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QCOMPARE(list.size(), 1);
    QCOMPARE(list.first().title, QStringLiteral("Ask HN: AI tooling?"));
    QCOMPARE(list.first().link, QStringLiteral("https://news.ycombinator.com/item?id=51057847"));
    QVERIFY(list.first().summary.contains(QStringLiteral("Points: 1")));
    QVERIFY(!list.first().summary.contains(QStringLiteral("<p>")));
}

void TestNewsReader::parseDateWithNamedZone()
{
    const QDateTime dt = FeedParser::parseDate(QStringLiteral("Fri, 25 Dec 2026 18:00:00 PST"));
    QVERIFY(dt.isValid());
    QCOMPARE(dt, QDateTime(QDate(2026, 12, 26), QTime(2, 0), QTimeZone::UTC));
}

void TestNewsReader::filterAndSortDescending()
{
    Article older;
    older.title = QStringLiteral("older");
    older.link = QStringLiteral("https://example.com/1");
    older.published = QDateTime(QDate(2026, 12, 25), QTime(12, 0), QTimeZone::UTC);
    older.source = QStringLiteral("TechCrunch AI");

    Article tooOld = older;
    tooOld.title = QStringLiteral("too-old");
    tooOld.link = QStringLiteral("https://example.com/0");
    tooOld.published = QDateTime(QDate(2026, 12, 24), QTime(12, 0), QTimeZone::UTC);

    Article newer = older;
    newer.title = QStringLiteral("newer");
    newer.link = QStringLiteral("https://example.com/2");
    newer.published = QDateTime(QDate(2026, 12, 26), QTime(3, 0), QTimeZone::UTC);

    Article duplicate = newer;
    duplicate.source = QStringLiteral("Hacker News");

    const ArticleList result = FeedParser::filterAndSort({older, newer, duplicate, tooOld}, kCutoff);
    QCOMPARE(result.size(), 2);
    QCOMPARE(result.first().title, QStringLiteral("newer"));
    QCOMPARE(result.last().title, QStringLiteral("older"));

    ArticleModel model;
    model.setArticles(result);
    QCOMPARE(model.rowCount(), 2);
    QCOMPARE(model.columnCount(), 4);
    QCOMPARE(model.data(model.index(0, ArticleModel::TitleColumn)).toString(),
             QStringLiteral("newer"));
    QCOMPARE(model.data(model.index(0, 0), ArticleModel::LinkRole).toString(),
             QStringLiteral("https://example.com/2"));
}

void TestNewsReader::exportMarkdown()
{
    QTemporaryDir tempDir;
    QVERIFY(tempDir.isValid());

    Article a;
    a.title = QStringLiteral("AI [news] & more");
    a.link = QStringLiteral("https://example.com/article");
    a.published = QDateTime(QDate(2026, 12, 26), QTime(5, 0), QTimeZone::UTC);
    a.source = QStringLiteral("TechCrunch AI");
    a.summary = QString(120, QLatin1Char('x')) + QStringLiteral("\ntrailing");

    Article b;
    b.title = QStringLiteral("Second story");
    b.link = QStringLiteral("https://example.com/second");
    b.published = QDateTime(QDate(2026, 12, 26), QTime(4, 0), QTimeZone::UTC);
    b.source = QStringLiteral("The Verge AI");
    b.summary = QStringLiteral("Short summary\nwith newline");

    QString path;
    QString error;
    QVERIFY2(DailyExporter::exportMarkdown({a, b}, tempDir.path(), &path, &error), qPrintable(error));
    QVERIFY(path.endsWith(QStringLiteral(".md")));
    QVERIFY(QFile::exists(path));

    QFile file(path);
    QVERIFY(file.open(QIODevice::ReadOnly | QIODevice::Text));
    QTextStream in(&file);
    in.setEncoding(QStringConverter::Utf8);
    const QString content = in.readAll();
    QVERIFY(content.contains(QStringLiteral("# AI 资讯日报")));
    QVERIFY(content.contains(QStringLiteral("共收录 2 篇，来自 2 个源")));
    QVERIFY(content.contains(QStringLiteral("AI \\[news\\] & more")));
    QVERIFY(content.contains(QStringLiteral("- 来源：TechCrunch AI")));
    QVERIFY(content.contains(QStringLiteral("- 一句话摘要：") + QString(100, QLatin1Char('x')) + QStringLiteral("…")));
    QVERIFY(content.contains(QStringLiteral("- 一句话摘要：Short summary with newline")));
    QVERIFY(content.contains(QStringLiteral("<https://example.com/article>")));
}

void TestNewsReader::liveFetchSmoke()
{
    if (!qEnvironmentVariableIsSet("QTNEWSREADER_LIVE"))
        QSKIP("Set QTNEWSREADER_LIVE=1 to fetch real feeds");

    FeedFetcher fetcher;
    ArticleList articles;
    QStringList errors;
    QEventLoop loop;
    connect(&fetcher, &FeedFetcher::finished, this,
            [&](const ArticleList &result, const QStringList &feedErrors) {
                articles = result;
                errors = feedErrors;
                loop.quit();
            });
    QTimer::singleShot(std::chrono::seconds(45), &loop, &QEventLoop::quit);
    fetcher.fetchAll();
    loop.exec();

    QVERIFY2(fetcher.isRunning() == false, "Fetcher did not finish in time");
    QVERIFY2(errors.isEmpty(), qPrintable(errors.join(QStringLiteral("; "))));
    QVERIFY2(!articles.isEmpty(), "No articles in the last 24 hours");

    QSet<QString> sources;
    for (const Article &article : articles)
        sources.insert(article.source);
    QVERIFY2(sources.contains(QStringLiteral("TechCrunch AI")), "TechCrunch AI missing");
    QVERIFY2(sources.contains(QStringLiteral("The Verge AI")), "The Verge AI missing");
    QVERIFY2(sources.contains(QStringLiteral("Hacker News")), "Hacker News missing");

    const QDateTime cutoff = QDateTime::currentDateTimeUtc().addDays(-1);
    for (int i = 0; i < articles.size(); ++i) {
        QVERIFY(articles.at(i).published >= cutoff);
        QVERIFY(!articles.at(i).title.isEmpty());
        QVERIFY(!articles.at(i).link.isEmpty());
        if (i > 0)
            QVERIFY(articles.at(i - 1).published >= articles.at(i).published);
    }

    QTemporaryDir tempDir;
    QVERIFY(tempDir.isValid());
    QString path;
    QString error;
    QVERIFY2(DailyExporter::exportMarkdown(articles, tempDir.path(), &path, &error),
             qPrintable(error));
    QVERIFY(QFileInfo(path).size() > 0);
}

QTEST_MAIN(TestNewsReader)
#include "test_newsreader.moc"
