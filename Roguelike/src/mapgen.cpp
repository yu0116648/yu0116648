#include "mapgen.h"

#include <QQueue>

#include <algorithm>
#include <cmath>
#include <random>

namespace {

const int kDx[4] = {1, -1, 0, 0};
const int kDy[4] = {0, 0, 1, -1};

int wallNeighbors(const QVector<Terrain> &grid, int width, int height, int x, int y)
{
    int count = 0;
    for (int dy = -1; dy <= 1; ++dy) {
        for (int dx = -1; dx <= 1; ++dx) {
            if (dx == 0 && dy == 0)
                continue;
            const int nx = x + dx;
            const int ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height ||
                grid[ny * width + nx] == Terrain::Wall) {
                ++count;
            }
        }
    }
    return count;
}

QVector<int> bfsDistances(const QVector<Terrain> &grid, int width, int height, QPoint start)
{
    QVector<int> dist(width * height, -1);
    if (start.x() < 0 || start.x() >= width || start.y() < 0 || start.y() >= height ||
        grid[start.y() * width + start.x()] == Terrain::Wall) {
        return dist;
    }
    QQueue<QPoint> queue;
    dist[start.y() * width + start.x()] = 0;
    queue.enqueue(start);
    while (!queue.isEmpty()) {
        const QPoint current = queue.dequeue();
        const int d = dist[current.y() * width + current.x()];
        for (int i = 0; i < 4; ++i) {
            const QPoint next(current.x() + kDx[i], current.y() + kDy[i]);
            if (next.x() < 0 || next.x() >= width || next.y() < 0 || next.y() >= height)
                continue;
            const int idx = next.y() * width + next.x();
            if (grid[idx] == Terrain::Wall || dist[idx] != -1)
                continue;
            dist[idx] = d + 1;
            queue.enqueue(next);
        }
    }
    return dist;
}

QVector<QPoint> largestRegion(const QVector<Terrain> &grid, int width, int height)
{
    QVector<bool> visited(width * height, false);
    QVector<QPoint> best;
    for (int y = 1; y < height - 1; ++y) {
        for (int x = 1; x < width - 1; ++x) {
            const int startIdx = y * width + x;
            if (visited[startIdx] || grid[startIdx] == Terrain::Wall)
                continue;
            QVector<QPoint> region;
            QQueue<QPoint> queue;
            const QPoint start(x, y);
            visited[startIdx] = true;
            queue.enqueue(start);
            while (!queue.isEmpty()) {
                const QPoint current = queue.dequeue();
                region.append(current);
                for (int i = 0; i < 4; ++i) {
                    const QPoint next(current.x() + kDx[i], current.y() + kDy[i]);
                    if (next.x() < 0 || next.x() >= width || next.y() < 0 || next.y() >= height)
                        continue;
                    const int idx = next.y() * width + next.x();
                    if (visited[idx] || grid[idx] == Terrain::Wall)
                        continue;
                    visited[idx] = true;
                    queue.enqueue(next);
                }
            }
            if (region.size() > best.size())
                best = region;
        }
    }
    return best;
}

int manhattan(QPoint a, QPoint b)
{
    return std::abs(a.x() - b.x()) + std::abs(a.y() - b.y());
}

void deterministicShuffle(QVector<QPoint> &items, std::mt19937 &rng)
{
    for (int i = items.size() - 1; i > 0; --i) {
        std::uniform_int_distribution<size_t> dist(0, static_cast<size_t>(i));
        const size_t j = dist(rng);
        std::swap(items[static_cast<size_t>(i)], items[j]);
    }
}

} // namespace

QVector<Terrain> MapGenerator::automataStep(const QVector<Terrain> &grid, int width, int height)
{
    QVector<Terrain> next = grid;
    for (int y = 1; y < height - 1; ++y) {
        for (int x = 1; x < width - 1; ++x) {
            const int walls = wallNeighbors(grid, width, height, x, y);
            const int idx = y * width + x;
            next[idx] = (grid[idx] == Terrain::Wall)
                            ? (walls <= 3 ? Terrain::Floor : Terrain::Wall)
                            : (walls >= 5 ? Terrain::Wall : Terrain::Floor);
        }
    }
    return next;
}

DungeonMap MapGenerator::generate(const Options &options, QString *error)
{
    if (options.width < 10 || options.width > 200 || options.height < 10 || options.height > 200 ||
        options.initialWallRatio < 0.2 || options.initialWallRatio > 0.7 ||
        options.iterations < 0 || options.iterations > 10 ||
        options.enemyCount < 0 || options.enemyCount > 100 ||
        options.itemCount < 0 || options.itemCount > 100) {
        if (error)
            *error = QStringLiteral("地图参数超出允许范围");
        return {};
    }

    const int width = options.width;
    const int height = options.height;
    const int interior = (width - 2) * (height - 2);
    const int threshold = static_cast<int>(options.initialWallRatio * 10000);

    for (quint32 attempt = 0; attempt < 8; ++attempt) {
        const quint32 seed = options.seed + attempt;
        std::mt19937 rng(seed);
        std::uniform_int_distribution<int> chance(0, 9999);

        QVector<Terrain> grid(width * height, Terrain::Wall);
        for (int y = 1; y < height - 1; ++y) {
            for (int x = 1; x < width - 1; ++x) {
                grid[y * width + x] = (chance(rng) < threshold) ? Terrain::Wall : Terrain::Floor;
            }
        }
        for (int i = 0; i < options.iterations; ++i)
            grid = automataStep(grid, width, height);

        const QVector<QPoint> region = largestRegion(grid, width, height);
        if (region.size() < interior * 0.12)
            continue;

        DungeonMap map;
        map.width = width;
        map.height = height;
        map.seed = seed;
        map.iterations = options.iterations;
        map.terrain = QVector<Terrain>(width * height, Terrain::Wall);
        for (const QPoint &p : region)
            map.set(p, Terrain::Floor);

        std::uniform_int_distribution<size_t> pick(0, static_cast<size_t>(region.size() - 1));
        map.spawn = region[static_cast<qsizetype>(pick(rng))];

        const QVector<int> dist = bfsDistances(map.terrain, width, height, map.spawn);
        int maxDist = -1;
        for (const QPoint &p : region) {
            const int d = dist[p.y() * width + p.x()];
            if (d > maxDist) {
                maxDist = d;
                map.exit = p;
            }
        }
        if (maxDist < 4)
            continue;

        map.set(map.spawn, Terrain::Spawn);
        map.set(map.exit, Terrain::Exit);

        QVector<QPoint> candidates;
        for (const QPoint &p : region) {
            const int d = dist[p.y() * width + p.x()];
            if (d >= 4 && p != map.spawn && p != map.exit)
                candidates.append(p);
        }
        deterministicShuffle(candidates, rng);

        QVector<QPoint> occupied;
        for (const QPoint &p : candidates) {
            if (map.enemies.size() >= options.enemyCount)
                break;
            bool tooClose = false;
            for (const QPoint &e : map.enemies) {
                if (manhattan(p, e) < 2) {
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) {
                map.enemies.append(p);
                occupied.append(p);
            }
        }
        for (const QPoint &p : candidates) {
            if (map.items.size() >= options.itemCount)
                break;
            if (occupied.contains(p))
                continue;
            map.items.append(p);
            occupied.append(p);
        }
        return map;
    }

    if (error)
        *error = QStringLiteral("无法生成满足连通性要求的地图，请更换种子或调整参数");
    return {};
}

int MapGenerator::shortestPathLength(const DungeonMap &map)
{
    if (map.terrain.size() != map.width * map.height || !map.inBounds(map.spawn) ||
        !map.inBounds(map.exit))
        return -1;
    const QVector<int> dist = bfsDistances(map.terrain, map.width, map.height, map.spawn);
    return dist[map.exit.y() * map.width + map.exit.x()];
}
