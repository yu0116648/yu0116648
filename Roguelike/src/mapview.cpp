#include "mapview.h"

#include <QColor>
#include <QFont>
#include <QMouseEvent>
#include <QPainter>

#include <algorithm>

namespace {
const QColor kBackground(16, 20, 28);
const QColor kWallColor(43, 50, 64);
const QColor kFloorColor(216, 222, 233);
const QColor kSpawnColor(76, 175, 80);
const QColor kExitColor(255, 179, 0);
const QColor kDoorColor(168, 120, 72);
const QColor kTrapColor(206, 96, 58);
const QColor kBreakableColor(126, 98, 78);
const QColor kKeyColor(255, 213, 79);
const QColor kPlayerColor(58, 178, 214);
const QColor kItemColor(45, 125, 220);
const QColor kPathColor(86, 214, 214);
const QColor kDangerColor(220, 62, 68, 95);

QColor roleColor(EnemyRole role)
{
    switch (role) {
    case EnemyRole::Melee:
        return QColor(220, 62, 68);
    case EnemyRole::Ranged:
        return QColor(244, 143, 50);
    case EnemyRole::Charger:
        return QColor(171, 71, 188);
    case EnemyRole::Support:
        return QColor(67, 160, 132);
    }
    return QColor(220, 62, 68);
}

QColor dimmed(const QColor &color)
{
    return QColor(color.red() * 45 / 100 + kBackground.red() * 55 / 100,
                  color.green() * 45 / 100 + kBackground.green() * 55 / 100,
                  color.blue() * 45 / 100 + kBackground.blue() * 55 / 100);
}
} // namespace

MapView::MapView(QWidget *parent)
    : QWidget(parent)
{
    setAutoFillBackground(true);
    setMouseTracking(true);
    setFocusPolicy(Qt::StrongFocus);
}

void MapView::setMap(const DungeonMap &map)
{
    m_map = map;
    m_game = nullptr;
    m_previewPath.clear();
    updateGeometry();
    update();
}

void MapView::setGame(const Game *game)
{
    m_game = game;
    m_map = game ? game->map() : DungeonMap();
    m_previewPath.clear();
    updateGeometry();
    update();
}

void MapView::setPreviewPath(const QVector<QPoint> &path)
{
    m_previewPath = path;
    update();
}

QSize MapView::sizeHint() const
{
    return QSize(m_map.width * m_cellSize + 2, m_map.height * m_cellSize + 2);
}

QPoint MapView::tileAt(const QPoint &widgetPos) const
{
    const QPoint p(widgetPos.x() / m_cellSize, widgetPos.y() / m_cellSize);
    return m_map.inBounds(p) ? p : QPoint(-1, -1);
}

void MapView::mousePressEvent(QMouseEvent *event)
{
    const QPoint tile = tileAt(event->position().toPoint());
    if (tile.x() >= 0)
        emit tileClicked(tile, event->button());
    QWidget::mousePressEvent(event);
}

void MapView::mouseMoveEvent(QMouseEvent *event)
{
    const QPoint tile = tileAt(event->position().toPoint());
    if (tile != m_hover) {
        m_hover = tile;
        emit tileHovered(tile);
        update();
    }
    QWidget::mouseMoveEvent(event);
}

void MapView::leaveEvent(QEvent *event)
{
    m_hover = QPoint(-1, -1);
    m_previewPath.clear();
    emit tileHovered(m_hover);
    update();
    QWidget::leaveEvent(event);
}

void MapView::paintEvent(QPaintEvent *event)
{
    QWidget::paintEvent(event);
    QPainter painter(this);
    painter.setRenderHint(QPainter::Antialiasing, false);
    painter.fillRect(rect(), kBackground);

    const bool fog = m_game != nullptr;
    const QSet<QPoint> *visible = fog ? &m_game->visible() : nullptr;
    const QSet<QPoint> *explored = fog ? &m_game->explored() : nullptr;
    const QSet<QPoint> danger = fog ? m_game->dangerTiles() : QSet<QPoint>();

    for (int y = 0; y < m_map.height; ++y) {
        for (int x = 0; x < m_map.width; ++x) {
            const QPoint p(x, y);
            const bool isVisible = !fog || visible->contains(p);
            if (fog && !isVisible && !explored->contains(p))
                continue;

            const Terrain t = m_map.at(p);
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
            case Terrain::Door:
                color = kDoorColor;
                break;
            case Terrain::Trap:
                color = kTrapColor;
                break;
            case Terrain::BreakableWall:
                color = kBreakableColor;
                break;
            case Terrain::Wall:
                break;
            }
            if (!isVisible)
                color = dimmed(color);

            const QRect cell(x * m_cellSize, y * m_cellSize, m_cellSize, m_cellSize);
            painter.fillRect(cell, color);
            if (t != Terrain::Wall) {
                painter.setPen(QColor(0, 0, 0, 28));
                painter.drawRect(cell);
            }
            if (isVisible && t == Terrain::Trap) {
                painter.setPen(QColor(80, 20, 10));
                painter.drawLine(cell.center() - QPoint(3, 3), cell.center() + QPoint(3, 3));
                painter.drawLine(cell.center() - QPoint(3, -3), cell.center() + QPoint(3, -3));
            } else if (t == Terrain::BreakableWall) {
                painter.setPen(QColor(40, 30, 24));
                painter.drawLine(cell.topLeft() + QPoint(2, 2), cell.center());
                painter.drawLine(cell.center(), cell.bottomRight() - QPoint(2, 2));
            }
            if (isVisible && danger.contains(p))
                painter.fillRect(cell, kDangerColor);
        }
    }

    // 鼠标悬停路径预览
    painter.setPen(Qt::NoPen);
    painter.setBrush(kPathColor);
    for (const QPoint &p : m_previewPath) {
        if (fog && !visible->contains(p))
            continue;
        const QRect cell(p.x() * m_cellSize, p.y() * m_cellSize, m_cellSize, m_cellSize);
        painter.drawEllipse(cell.center(), 2, 2);
    }

    if (m_game) {
        const int radius = m_cellSize / 3;

        // 地面道具与钥匙
        painter.setBrush(kItemColor);
        for (const GroundItem &g : m_game->groundItems()) {
            if (!visible->contains(g.pos))
                continue;
            const QRect cell(g.pos.x() * m_cellSize, g.pos.y() * m_cellSize, m_cellSize,
                             m_cellSize);
            painter.drawEllipse(cell.center(), radius, radius);
        }
        if (m_map.hasKey && !m_game->hasKey() && visible->contains(m_map.keyPos)) {
            const QRect cell(m_map.keyPos.x() * m_cellSize, m_map.keyPos.y() * m_cellSize,
                             m_cellSize, m_cellSize);
            painter.setBrush(kKeyColor);
            painter.drawEllipse(cell.center(), radius, radius);
        }

        // 敌人 + 意图标记 + 血条
        QFont tinyFont = painter.font();
        tinyFont.setPointSize(6);
        painter.setFont(tinyFont);
        for (const Enemy &e : m_game->enemies()) {
            if (e.hp <= 0 || !visible->contains(e.pos))
                continue;
            const QRect cell(e.pos.x() * m_cellSize, e.pos.y() * m_cellSize, m_cellSize,
                             m_cellSize);
            painter.setPen(Qt::NoPen);
            painter.setBrush(roleColor(e.role));
            painter.drawEllipse(cell.center(), radius, radius);
            const int hpWidth = m_cellSize - 2;
            const int hpFill = hpWidth * std::max(0, e.hp) / std::max(1, e.maxHp);
            painter.fillRect(cell.left() + 1, cell.top() + 1, hpWidth, 2, QColor(30, 30, 30));
            painter.fillRect(cell.left() + 1, cell.top() + 1, hpFill, 2, QColor(120, 230, 120));
            if (e.intent == Intent::Attack || e.intent == Intent::Skill ||
                e.intent == Intent::Charge) {
                painter.setPen(QColor(255, 230, 120));
                painter.drawText(cell.adjusted(0, 0, 0, -2), Qt::AlignCenter,
                                 QString::number(e.intentValue));
            } else if (e.intent == Intent::Move) {
                painter.setPen(QColor(190, 200, 220));
                painter.drawText(cell.adjusted(0, 0, 0, -2), Qt::AlignCenter, QStringLiteral("›"));
            }
        }

        // 玩家
        const QRect playerCell(m_game->player().pos.x() * m_cellSize,
                               m_game->player().pos.y() * m_cellSize, m_cellSize, m_cellSize);
        painter.setPen(QPen(Qt::white, 1));
        painter.setBrush(kPlayerColor);
        painter.drawEllipse(playerCell.center(), radius, radius);

        // 粒子与浮字
        painter.setPen(Qt::NoPen);
        m_game->particles().forEachActive([&](const Particle &p) {
            painter.setBrush(p.color);
            painter.drawEllipse(QPointF(p.pos.x() * m_cellSize, p.pos.y() * m_cellSize), 1.5, 1.5);
        });
        QFont fxFont = painter.font();
        fxFont.setPointSize(8);
        fxFont.setBold(true);
        painter.setFont(fxFont);
        m_game->floatingTexts().forEachActive([&](const FloatingText &t) {
            painter.setPen(t.color);
            painter.drawText(QPointF(t.pos.x() * m_cellSize, t.pos.y() * m_cellSize), t.text);
        });
    } else {
        const int radius = m_cellSize / 3;
        painter.setPen(Qt::NoPen);
        painter.setBrush(kItemColor);
        for (const QPoint &p : m_map.items) {
            const QRect cell(p.x() * m_cellSize, p.y() * m_cellSize, m_cellSize, m_cellSize);
            painter.drawEllipse(cell.center(), radius, radius);
        }
        painter.setBrush(QColor(220, 62, 68));
        for (const QPoint &p : m_map.enemies) {
            const QRect cell(p.x() * m_cellSize, p.y() * m_cellSize, m_cellSize, m_cellSize);
            painter.drawEllipse(cell.center(), radius, radius);
        }
    }

    if (m_hover.x() >= 0) {
        painter.setPen(QPen(QColor(255, 255, 255, 180), 1));
        painter.setBrush(Qt::NoBrush);
        painter.drawRect(m_hover.x() * m_cellSize, m_hover.y() * m_cellSize, m_cellSize,
                         m_cellSize);
    }
}
