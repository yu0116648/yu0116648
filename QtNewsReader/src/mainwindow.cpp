#include "mainwindow.h"

#include "dailyexporter.h"

#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QMessageBox>
#include <QPushButton>
#include <QSplitter>
#include <QStatusBar>
#include <QTableView>
#include <QTextEdit>
#include <QVBoxLayout>

MainWindow::MainWindow(QWidget *parent)
    : QMainWindow(parent)
{
    setWindowTitle(QStringLiteral("QtNewsReader — AI 资讯聚合阅读器"));
    resize(1100, 700);

    auto *central = new QWidget(this);
    auto *rootLayout = new QVBoxLayout(central);

    auto *barLayout = new QHBoxLayout;
    m_refreshButton = new QPushButton(QStringLiteral("刷新"), central);
    m_exportButton = new QPushButton(QStringLiteral("导出日报"), central);
    m_exportButton->setEnabled(false);
    m_summaryLabel = new QLabel(QStringLiteral("尚未加载"), central);
    barLayout->addWidget(m_refreshButton);
    barLayout->addWidget(m_exportButton);
    barLayout->addStretch(1);
    barLayout->addWidget(m_summaryLabel);
    rootLayout->addLayout(barLayout);

    auto *splitter = new QSplitter(Qt::Vertical, central);
    m_tableView = new QTableView(splitter);
    m_tableView->setModel(&m_model);
    m_tableView->setSelectionBehavior(QAbstractItemView::SelectRows);
    m_tableView->setSelectionMode(QAbstractItemView::SingleSelection);
    m_tableView->setEditTriggers(QAbstractItemView::NoEditTriggers);
    m_tableView->setAlternatingRowColors(true);
    m_tableView->setWordWrap(false);
    m_tableView->verticalHeader()->setVisible(false);
    m_tableView->setSortingEnabled(false); // 数据已按发布时间倒序

    QHeaderView *header = m_tableView->horizontalHeader();
    header->setSectionResizeMode(ArticleModel::TitleColumn, QHeaderView::Stretch);
    header->setSectionResizeMode(ArticleModel::SourceColumn, QHeaderView::ResizeToContents);
    header->setSectionResizeMode(ArticleModel::PublishedColumn, QHeaderView::ResizeToContents);
    header->setSectionResizeMode(ArticleModel::LinkColumn, QHeaderView::Interactive);
    header->setStretchLastSection(true);

    m_detailEdit = new QTextEdit(splitter);
    m_detailEdit->setReadOnly(true);
    m_detailEdit->setPlaceholderText(QStringLiteral("点击上方任意一行查看文章摘要"));

    splitter->addWidget(m_tableView);
    splitter->addWidget(m_detailEdit);
    splitter->setStretchFactor(0, 3);
    splitter->setStretchFactor(1, 2);
    rootLayout->addWidget(splitter, 1);
    setCentralWidget(central);
    statusBar()->showMessage(QStringLiteral("就绪"));

    connect(m_refreshButton, &QPushButton::clicked, this, &MainWindow::startRefresh);
    connect(m_exportButton, &QPushButton::clicked, this, &MainWindow::exportDaily);
    connect(&m_fetcher, &FeedFetcher::started, this, [this]() {
        m_refreshButton->setEnabled(false);
        m_summaryLabel->setText(QStringLiteral("正在抓取..."));
        statusBar()->showMessage(QStringLiteral("正在抓取最近 24 小时的 RSS 源..."));
    });
    connect(&m_fetcher, &FeedFetcher::feedFinished, this, &MainWindow::onFeedFinished);
    connect(&m_fetcher, &FeedFetcher::finished, this, &MainWindow::onFetchFinished);
    connect(m_tableView, &QTableView::clicked, this, &MainWindow::onArticleClicked);
}

void MainWindow::startRefresh()
{
    m_fetcher.fetchAll();
}

void MainWindow::onFeedFinished(const QString &source, int articleCount, const QString &error)
{
    if (error.isEmpty())
        statusBar()->showMessage(QStringLiteral("%1：24 小时内 %2 篇").arg(source, QString::number(articleCount)), 5000);
    else
        statusBar()->showMessage(QStringLiteral("%1 抓取失败：%2").arg(source, error), 8000);
}

void MainWindow::onFetchFinished(const ArticleList &articles, const QStringList &errors)
{
    m_model.setArticles(articles);
    m_refreshButton->setEnabled(true);
    m_exportButton->setEnabled(!articles.isEmpty());
    m_detailEdit->clear();
    m_summaryLabel->setText(QStringLiteral("最近 24 小时：%1 篇").arg(articles.size()));

    if (errors.isEmpty()) {
        statusBar()->showMessage(QStringLiteral("完成：共 %1 篇，按发布时间倒序").arg(articles.size()), 8000);
    } else {
        const QString msg = QStringLiteral("完成：%1 篇；%2 个源失败（%3）")
                                .arg(articles.size())
                                .arg(errors.size())
                                .arg(errors.join(QStringLiteral("；")));
        statusBar()->showMessage(msg, 15000);
        if (articles.isEmpty())
            QMessageBox::warning(this, QStringLiteral("抓取失败"), msg);
    }
}

void MainWindow::onArticleClicked(const QModelIndex &index)
{
    const Article article = m_model.articleAt(index);
    if (article.title.isEmpty())
        return;

    const QString timeStr = article.published.toLocalTime().toString(QStringLiteral("yyyy-MM-dd HH:mm"));
    QString html = QStringLiteral("<h3>%1</h3><p><b>来源：</b>%2 &nbsp;&nbsp; <b>发布时间：</b>%3</p>")
                       .arg(article.title.toHtmlEscaped(), article.source.toHtmlEscaped(),
                            timeStr.toHtmlEscaped());
    if (!article.summary.isEmpty())
        html += QStringLiteral("<p>%1</p>").arg(article.summary.toHtmlEscaped());
    if (!article.link.isEmpty())
        html += QStringLiteral("<p>原文：<a href=\"%1\">%1</a></p>").arg(article.link.toHtmlEscaped());

    m_detailEdit->setHtml(html);
}

void MainWindow::exportDaily()
{
    if (m_model.articles().isEmpty())
        return;

    QString path;
    QString error;
    if (DailyExporter::exportMarkdown(m_model.articles(), DailyExporter::defaultOutputDir(),
                                      &path, &error)) {
        statusBar()->showMessage(QStringLiteral("已导出日报：%1").arg(path), 10000);
    } else {
        QMessageBox::warning(this, QStringLiteral("导出失败"), error);
    }
}
