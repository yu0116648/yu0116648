#pragma once

#include "tiles.h"

#include <QPoint>
#include <QSet>
#include <QVector>

namespace Pathfinding {

// 返回从 start 之后一步到 goal 的路径（不含 start）；不可达返回空。
QVector<QPoint> findPath(const DungeonMap &map, QPoint start, QPoint goal,
                         const QSet<QPoint> &blocked = {});

// 从 start 出发的 BFS 距离图，-1 表示不可达。
QVector<int> distances(const DungeonMap &map, QPoint start);

} // namespace Pathfinding
