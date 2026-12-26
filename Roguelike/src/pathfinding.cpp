#include "pathfinding.h"

#include <QQueue>

#include <algorithm>
#include <climits>
#include <queue>

namespace {

const int kDx[4] = {1, -1, 0, 0};
const int kDy[4] = {0, 0, 1, -1};

int heuristic(QPoint a, QPoint b)
{
    return std::abs(a.x() - b.x()) + std::abs(a.y() - b.y());
}

struct Node {
    QPoint pos;
    int g = 0;
    int f = 0;
    bool operator>(const Node &other) const { return f > other.f; }
};

} // namespace

namespace Pathfinding {

QVector<int> distances(const DungeonMap &map, QPoint start)
{
    QVector<int> dist(map.width * map.height, -1);
    if (!map.inBounds(start) || !map.isWalkable(start))
        return dist;
    QQueue<QPoint> queue;
    dist[start.y() * map.width + start.x()] = 0;
    queue.enqueue(start);
    while (!queue.isEmpty()) {
        const QPoint current = queue.dequeue();
        const int d = dist[current.y() * map.width + current.x()];
        for (int i = 0; i < 4; ++i) {
            const QPoint next(current.x() + kDx[i], current.y() + kDy[i]);
            if (!map.inBounds(next) || !map.isWalkable(next))
                continue;
            const int idx = next.y() * map.width + next.x();
            if (dist[idx] != -1)
                continue;
            dist[idx] = d + 1;
            queue.enqueue(next);
        }
    }
    return dist;
}

QVector<QPoint> findPath(const DungeonMap &map, QPoint start, QPoint goal,
                         const QSet<QPoint> &blocked)
{
    if (!map.inBounds(start) || !map.inBounds(goal) || !map.isWalkable(start) ||
        !map.isWalkable(goal) || blocked.contains(goal) || start == goal)
        return {};

    const int size = map.width * map.height;
    QVector<int> gScore(size, INT_MAX);
    QVector<int> cameFrom(size, -1);
    QVector<bool> closed(size, false);
    std::priority_queue<Node, std::vector<Node>, std::greater<Node>> open;

    const int startIdx = start.y() * map.width + start.x();
    gScore[startIdx] = 0;
    open.push({start, 0, heuristic(start, goal)});

    while (!open.empty()) {
        const Node current = open.top();
        open.pop();
        const int currentIdx = current.pos.y() * map.width + current.pos.x();
        if (closed[currentIdx])
            continue;
        closed[currentIdx] = true;
        if (current.pos == goal) {
            QVector<QPoint> path;
            QPoint p = goal;
            while (p != start) {
                path.prepend(p);
                const int idx = p.y() * map.width + p.x();
                const int prev = cameFrom[idx];
                if (prev < 0)
                    return {};
                p = QPoint(prev % map.width, prev / map.width);
            }
            return path;
        }
        for (int i = 0; i < 4; ++i) {
            const QPoint next(current.pos.x() + kDx[i], current.pos.y() + kDy[i]);
            if (!map.inBounds(next) || !map.isWalkable(next) || blocked.contains(next))
                continue;
            const int idx = next.y() * map.width + next.x();
            if (closed[idx])
                continue;
            int stepCost = 1;
            if (map.at(next) == Terrain::Trap)
                stepCost = 5; // 陷阱代价显著更高，A* 会主动绕开
            const int tentativeG = gScore[currentIdx] + stepCost;
            if (tentativeG < gScore[idx]) {
                gScore[idx] = tentativeG;
                cameFrom[idx] = currentIdx;
                open.push({next, tentativeG, tentativeG + heuristic(next, goal)});
            }
        }
    }
    return {};
}

} // namespace Pathfinding
