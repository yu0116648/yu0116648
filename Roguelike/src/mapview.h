#pragma once

#include "game.h"

#include <QPoint>
#include <QVector>
#include <QWidget>

class QMouseEvent;

class MapView : public QWidget {
    Q_OBJECT

public:
    explicit MapView(QWidget *parent = nullptr);
    void setMap(const DungeonMap &map);
    void setGame(const Game *game);
    void setPreviewPath(const QVector<QPoint> &path);
    QSize sizeHint() const override;

signals:
    void tileClicked(QPoint pos, Qt::MouseButton button);
    void tileHovered(QPoint pos);

protected:
    void paintEvent(QPaintEvent *event) override;
    void mousePressEvent(QMouseEvent *event) override;
    void mouseMoveEvent(QMouseEvent *event) override;
    void leaveEvent(QEvent *event) override;

private:
    QPoint tileAt(const QPoint &widgetPos) const;

    DungeonMap m_map;
    const Game *m_game = nullptr;
    QVector<QPoint> m_previewPath;
    QPoint m_hover{-1, -1};
    int m_cellSize = 18;
};
