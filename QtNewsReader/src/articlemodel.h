#pragma once

#include "article.h"

#include <QAbstractTableModel>

class ArticleModel : public QAbstractTableModel {
    Q_OBJECT

public:
    enum Column { TitleColumn = 0, SourceColumn, PublishedColumn, LinkColumn, ColumnCount };
    enum Role {
        SummaryRole = Qt::UserRole + 1,
        LinkRole,
        PublishedRole
    };

    explicit ArticleModel(QObject *parent = nullptr);

    int rowCount(const QModelIndex &parent = {}) const override;
    int columnCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role = Qt::DisplayRole) const override;
    QVariant headerData(int section, Qt::Orientation orientation,
                        int role = Qt::DisplayRole) const override;
    Qt::ItemFlags flags(const QModelIndex &index) const override;

    void setArticles(const ArticleList &articles);
    Article articleAt(const QModelIndex &index) const;
    const ArticleList &articles() const { return m_articles; }

private:
    ArticleList m_articles;
};
