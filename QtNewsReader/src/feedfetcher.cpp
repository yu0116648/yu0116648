#include "feedfetcher.h"

#include "feedparser.h"

#include <QNetworkReply>
#include <QNetworkRequest>
#include <QUrl>
#include <chrono>

FeedFetcher::FeedFetcher(QObject *parent)
    : QObject(parent)
{
    connect(&m_manager, &QNetworkAccessManager::sslErrors, this,
            [](QNetworkReply *reply, const QList<QSslError> &errors) {
                qWarning("SSL errors for %s: %s", qPrintable(reply->url().toString()),
                         qPrintable(errors.first().errorString()));
            });
}

FeedFetcher::~FeedFetcher()
{
    cancel();
}

void FeedFetcher::cancel()
{
    for (const QPointer<QNetworkReply> &reply : m_replies) {
        if (reply) {
            reply->abort();
            reply->deleteLater();
        }
    }
    m_replies.clear();
    m_pending = 0;
    m_running = false;
}

void FeedFetcher::fetchAll()
{
    cancel();
    m_collected.clear();
    m_errors.clear();
    m_cutoffUtc = QDateTime::currentDateTimeUtc().addDays(-1);
    m_running = true;
    emit started();

    const QVector<FeedSource> sources = Feeds::sources();
    m_pending = sources.size();

    for (const FeedSource &source : sources) {
        QNetworkRequest request(QUrl(source.url));
        request.setHeader(QNetworkRequest::UserAgentHeader, QStringLiteral("QtNewsReader/1.0"));
        request.setRawHeader("Accept", "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8");
        request.setTransferTimeout(std::chrono::milliseconds(15000));

        QNetworkReply *reply = m_manager.get(request);
        QPointer<QNetworkReply> tracked = reply;
        m_replies.push_back(tracked);
        connect(reply, &QNetworkReply::finished, this, [this, tracked, source]() {
            handleReply(tracked, source);
        });
    }
}

void FeedFetcher::handleReply(const QPointer<QNetworkReply> &reply, const FeedSource &source)
{
    if (!m_replies.contains(reply))
        return;
    m_replies.removeAll(reply);
    if (reply)
        reply->deleteLater();

    QString parseError;
    if (!reply || reply->error() != QNetworkReply::NoError) {
        const QString message = reply ? reply->errorString() : QStringLiteral("请求已取消");
        const QString err = QStringLiteral("%1: %2").arg(source.name, message);
        m_errors.push_back(err);
        emit feedFinished(source.name, 0, err);
    } else {
        const ArticleList articles = FeedParser::parse(reply->readAll(), source.name,
                                                       m_cutoffUtc, &parseError);
        m_collected += articles;
        emit feedFinished(source.name, articles.size(), parseError);
    }

    if (--m_pending <= 0) {
        m_running = false;
        m_replies.clear();
        const ArticleList sorted = FeedParser::filterAndSort(m_collected, m_cutoffUtc);
        emit finished(sorted, m_errors);
    }
}
