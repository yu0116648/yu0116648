#pragma once

#include "tiles.h"

#include <QWidget>

class MapView : public QWidget {
    Q_OBJECT

public:
    explicit MapView(QWidget *parent = nullptr);
    void setMap(const DungeonMap &map);
    QSize sizeHint() const override;

protected:
    void paintEvent(QPaintEvent *event) override;

private:
    DungeonMap m_map;
    int m_cellSize = 16;
};
