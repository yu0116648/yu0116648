#pragma once

#include "articlemodel.h"
#include "feedfetcher.h"

#include <QMainWindow>
#include <QModelIndex>

class QLabel;
class QPushButton;
class QTableView;
class QTextEdit;

class MainWindow : public QMainWindow {
    Q_OBJECT

public:
    explicit MainWindow(QWidget *parent = nullptr);

public slots:
    void startRefresh();
    void exportDaily();

private slots:
    void onFeedFinished(const QString &source, int articleCount, const QString &error);
    void onFetchFinished(const ArticleList &articles, const QStringList &errors);
    void onArticleClicked(const QModelIndex &index);

private:
    FeedFetcher m_fetcher;
    ArticleModel m_model;
    QPushButton *m_refreshButton = nullptr;
    QPushButton *m_exportButton = nullptr;
    QLabel *m_summaryLabel = nullptr;
    QTableView *m_tableView = nullptr;
    QTextEdit *m_detailEdit = nullptr;
};
