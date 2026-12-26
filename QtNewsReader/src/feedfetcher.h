#pragma once

#include "article.h"

#include <QNetworkAccessManager>
#include <QObject>
#include <QPointer>
#include <QStringList>
#include <QVector>

class QNetworkReply;

class FeedFetcher : public QObject {
    Q_OBJECT

public:
    explicit FeedFetcher(QObject *parent = nullptr);
    ~FeedFetcher() override;

    void fetchAll();
    void cancel();
    bool isRunning() const { return m_running; }

signals:
    void started();
    void feedFinished(const QString &source, int articleCount, const QString &error);
    void finished(const ArticleList &articles, const QStringList &errors);

private:
    void handleReply(const QPointer<QNetworkReply> &reply, const FeedSource &source);

    QNetworkAccessManager m_manager;
    QVector<QPointer<QNetworkReply>> m_replies;
    ArticleList m_collected;
    QStringList m_errors;
    QDateTime m_cutoffUtc;
    int m_pending = 0;
    bool m_running = false;
};
