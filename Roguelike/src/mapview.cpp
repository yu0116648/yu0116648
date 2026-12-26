#include "mapview.h"

#include <QPainter>

namespace {
const QColor kWallColor(43, 50, 64);
const QColor kFloorColor(216, 222, 233);
const QColor kSpawnColor(76, 175, 80);
const QColor kExitColor(255, 179, 0);
const QColor kEnemyColor(220, 62, 68);
const QColor kItemColor(45, 125, 220);
} // namespace

MapView::MapView(QWidget *parent)
    : QWidget(parent)
{
    setAutoFillBackground(true);
}

void MapView::setMap(const DungeonMap &map)
{
    m_map = map;
    updateGeometry();
    update();
}

QSize MapView::sizeHint() const
{
    return QSize(m_map.width * m_cellSize + 2, m_map.height * m_cellSize + 2);
}

void MapView::paintEvent(QPaintEvent *event)
{
    QWidget::paintEvent(event);
    QPainter painter(this);
    painter.setRenderHint(QPainter::Antialiasing, false);
    painter.fillRect(rect(), QColor(20, 24, 32));

    for (int y = 0; y < m_map.height; ++y) {
        for (int x = 0; x < m_map.width; ++x) {
            const Terrain t = m_map.at(QPoint(x, y));
            QColor color = kWallColor;
            switch (t) {
            case Terrain::Floor:
                color = kFloorColor;
                break;
            case Terrain::Spawn:
                color = kSpawnColor;
                break;
            case Terrain::Exit:
                color = kExitColor;
                break;
            case Terrain::Wall:
                break;
            }
            const QRect cell(x * m_cellSize, y * m_cellSize, m_cellSize, m_cellSize);
            painter.fillRect(cell, color);
            if (t != Terrain::Wall) {
                painter.setPen(QColor(0, 0, 0, 24));
                painter.drawRect(cell);
            }
        }
    }

    const int radius = m_cellSize / 3;
    painter.setPen(Qt::NoPen);
    painter.setBrush(kItemColor);
    for (const QPoint &p : m_map.items) {
        const QRect cell(p.x() * m_cellSize, p.y() * m_cellSize, m_cellSize, m_cellSize);
        painter.drawEllipse(cell.center(), radius, radius);
    }
    painter.setBrush(kEnemyColor);
    for (const QPoint &p : m_map.enemies) {
        const QRect cell(p.x() * m_cellSize, p.y() * m_cellSize, m_cellSize, m_cellSize);
        painter.drawEllipse(cell.center(), radius, radius);
    }
}
