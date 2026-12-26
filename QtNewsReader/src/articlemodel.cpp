#include "articlemodel.h"

ArticleModel::ArticleModel(QObject *parent)
    : QAbstractTableModel(parent)
{
}

int ArticleModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_articles.size();
}

int ArticleModel::columnCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : ColumnCount;
}

QVariant ArticleModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_articles.size())
        return {};

    const Article &article = m_articles.at(index.row());
    switch (role) {
    case Qt::DisplayRole:
    case Qt::ToolTipRole:
        switch (index.column()) {
        case TitleColumn:
            return article.title;
        case SourceColumn:
            return article.source;
        case PublishedColumn:
            return article.published.toLocalTime().toString(QStringLiteral("yyyy-MM-dd HH:mm"));
        case LinkColumn:
            return article.link;
        default:
            return {};
        }
    case SummaryRole:
        return article.summary;
    case LinkRole:
        return article.link;
    case PublishedRole:
        return article.published;
    default:
        return {};
    }
}

QVariant ArticleModel::headerData(int section, Qt::Orientation orientation, int role) const
{
    if (orientation != Qt::Horizontal || role != Qt::DisplayRole)
        return {};
    switch (section) {
    case TitleColumn:
        return QStringLiteral("标题");
    case SourceColumn:
        return QStringLiteral("来源");
    case PublishedColumn:
        return QStringLiteral("发布时间");
    case LinkColumn:
        return QStringLiteral("链接");
    default:
        return {};
    }
}

Qt::ItemFlags ArticleModel::flags(const QModelIndex &index) const
{
    if (!index.isValid())
        return Qt::NoItemFlags;
    return Qt::ItemIsEnabled | Qt::ItemIsSelectable;
}

void ArticleModel::setArticles(const ArticleList &articles)
{
    beginResetModel();
    m_articles = articles;
    endResetModel();
}

Article ArticleModel::articleAt(const QModelIndex &index) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_articles.size())
        return {};
    return m_articles.at(index.row());
}
