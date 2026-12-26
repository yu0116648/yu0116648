#include "dailyexporter.h"

#include <QCoreApplication>
#include <QDate>
#include <QDir>
#include <QFile>
#include <QSet>
#include <QStringConverter>
#include <QTextStream>
#include <utility>

namespace {

QString oneLine(QString text)
{
    text.replace(QStringLiteral("\r\n"), QStringLiteral(" "));
    text.replace('\n', ' ');
    text.replace('\r', ' ');
    return text.trimmed();
}

QString oneLineSummary(QString text, int maxChars = 100)
{
    text = oneLine(std::move(text));
    if (text.size() > maxChars)
        return text.left(maxChars).trimmed() + QStringLiteral("…");
    return text;
}

QString escapeMarkdownText(QString text)
{
    text.replace('\\', QStringLiteral("\\\\"));
    text.replace('[', QStringLiteral("\\["));
    text.replace(']', QStringLiteral("\\]"));
    return text;
}

} // namespace

QString DailyExporter::defaultOutputDir()
{
    return QDir(QCoreApplication::applicationDirPath()).filePath(QStringLiteral("output"));
}

bool DailyExporter::exportMarkdown(const ArticleList &articles, const QString &outputDir,
                                   QString *outFilePath, QString *errorString)
{
    QDir dir(outputDir);
    if (!dir.exists() && !dir.mkpath(QStringLiteral("."))) {
        if (errorString)
            *errorString = QStringLiteral("无法创建输出目录：%1").arg(dir.absolutePath());
        return false;
    }

    const QString dateStr = QDate::currentDate().toString(QStringLiteral("yyyy-MM-dd"));
    const QString path = dir.filePath(dateStr + QStringLiteral(".md"));
    QFile file(path);
    if (!file.open(QIODevice::WriteOnly | QIODevice::Text | QIODevice::Truncate)) {
        if (errorString)
            *errorString = QStringLiteral("无法写入文件 %1：%2").arg(path, file.errorString());
        return false;
    }

    QTextStream out(&file);
    out.setEncoding(QStringConverter::Utf8);

    QStringList sources;
    QSet<QString> seenSources;
    for (const Article &article : articles) {
        if (!seenSources.contains(article.source)) {
            seenSources.insert(article.source);
            sources << article.source;
        }
    }

    out << QStringLiteral("# AI 资讯日报 — %1\n\n").arg(dateStr);
    out << QStringLiteral("> 生成时间：%1 ｜ 范围：最近 24 小时\n")
               .arg(QDateTime::currentDateTime().toString(QStringLiteral("yyyy-MM-dd HH:mm:ss")));
    out << QStringLiteral("> 共收录 %1 篇，来自 %2 个源\n")
               .arg(QString::number(articles.size()), QString::number(sources.size()));
    out << QStringLiteral("> 来源：%1\n\n").arg(sources.join(QStringLiteral("、")));

    if (articles.isEmpty()) {
        out << QStringLiteral("最近 24 小时暂无文章。\n");
    }

    for (int i = 0; i < articles.size(); ++i) {
        const Article &article = articles.at(i);
        out << QStringLiteral("## %1. %2\n\n")
                   .arg(QString::number(i + 1), escapeMarkdownText(oneLine(article.title)));
        out << QStringLiteral("- 来源：%1\n").arg(escapeMarkdownText(oneLine(article.source)));
        out << QStringLiteral("- 发布时间：%1\n")
                   .arg(article.published.toLocalTime().toString(QStringLiteral("yyyy-MM-dd HH:mm")));
        if (!article.summary.isEmpty())
            out << QStringLiteral("- 一句话摘要：%1\n")
                       .arg(escapeMarkdownText(oneLineSummary(article.summary, 100)));
        if (!article.link.isEmpty())
            out << QStringLiteral("- 原文：<%1>\n").arg(article.link);
        out << '\n';
    }
    out.flush();

    if (out.status() != QTextStream::Ok || file.error() != QFileDevice::NoError) {
        if (errorString)
            *errorString = QStringLiteral("写入文件失败：%1").arg(file.errorString());
        return false;
    }

    if (outFilePath)
        *outFilePath = path;
    return true;
}
