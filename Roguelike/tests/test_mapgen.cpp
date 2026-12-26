#include <QtTest>

#include "mapgen.h"

#include <QQueue>
#include <QSet>

namespace {

int reachableCount(const DungeonMap &map)
{
    QVector<bool> visited(map.width * map.height, false);
    QQueue<QPoint> queue;
    visited[map.spawn.y() * map.width + map.spawn.x()] = true;
    queue.enqueue(map.spawn);
    static const int dx[4] = {1, -1, 0, 0};
    static const int dy[4] = {0, 0, 1, -1};
    int count = 0;
    while (!queue.isEmpty()) {
        const QPoint current = queue.dequeue();
        ++count;
        for (int i = 0; i < 4; ++i) {
            const QPoint next(current.x() + dx[i], current.y() + dy[i]);
            if (!map.inBounds(next) || !map.isWalkable(next))
                continue;
            const int idx = next.y() * map.width + next.x();
            if (visited[idx])
                continue;
            visited[idx] = true;
            queue.enqueue(next);
        }
    }
    return count;
}

QVector<int> bfsDistances(const DungeonMap &map)
{
    QVector<int> dist(map.width * map.height, -1);
    QQueue<QPoint> queue;
    dist[map.spawn.y() * map.width + map.spawn.x()] = 0;
    queue.enqueue(map.spawn);
    static const int dx[4] = {1, -1, 0, 0};
    static const int dy[4] = {0, 0, 1, -1};
    while (!queue.isEmpty()) {
        const QPoint current = queue.dequeue();
        const int d = dist[current.y() * map.width + current.x()];
        for (int i = 0; i < 4; ++i) {
            const QPoint next(current.x() + dx[i], current.y() + dy[i]);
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

} // namespace

class TestMapGen : public QObject {
    Q_OBJECT

private slots:
    void deterministicWithSameSeed();
    void differentSeedsProduceDifferentMaps();
    void bordersAreWalls();
    void singleConnectedWalkableRegion();
    void exitIsFarthestAndReachable();
    void enemyAndItemPlacementValid();
    void invalidOptionsReturnError();
};

void TestMapGen::deterministicWithSameSeed()
{
    MapGenerator::Options options;
    options.seed = 42;
    QString error1;
    QString error2;
    const DungeonMap a = MapGenerator::generate(options, &error1);
    const DungeonMap b = MapGenerator::generate(options, &error2);
    QVERIFY2(error1.isEmpty(), qPrintable(error1));
    QVERIFY2(error2.isEmpty(), qPrintable(error2));
    QCOMPARE(a.terrain, b.terrain);
    QCOMPARE(a.spawn, b.spawn);
    QCOMPARE(a.exit, b.exit);
    QCOMPARE(a.enemies, b.enemies);
    QCOMPARE(a.items, b.items);
    QCOMPARE(a.seed, b.seed);
}

void TestMapGen::differentSeedsProduceDifferentMaps()
{
    MapGenerator::Options options;
    options.seed = 1;
    const DungeonMap a = MapGenerator::generate(options);
    options.seed = 2;
    const DungeonMap b = MapGenerator::generate(options);
    QVERIFY(!a.terrain.isEmpty());
    QVERIFY(!b.terrain.isEmpty());
    QVERIFY(a.terrain != b.terrain);
}

void TestMapGen::bordersAreWalls()
{
    for (quint32 seed = 1; seed <= 20; ++seed) {
        MapGenerator::Options options;
        options.seed = seed;
        const DungeonMap map = MapGenerator::generate(options);
        QVERIFY(!map.terrain.isEmpty());
        for (int x = 0; x < map.width; ++x) {
            QCOMPARE(map.at(QPoint(x, 0)), Terrain::Wall);
            QCOMPARE(map.at(QPoint(x, map.height - 1)), Terrain::Wall);
        }
        for (int y = 0; y < map.height; ++y) {
            QCOMPARE(map.at(QPoint(0, y)), Terrain::Wall);
            QCOMPARE(map.at(QPoint(map.width - 1, y)), Terrain::Wall);
        }
    }
}

void TestMapGen::singleConnectedWalkableRegion()
{
    for (quint32 seed = 1; seed <= 20; ++seed) {
        MapGenerator::Options options;
        options.seed = seed;
        const DungeonMap map = MapGenerator::generate(options);
        int walkable = 0;
        for (int y = 0; y < map.height; ++y) {
            for (int x = 0; x < map.width; ++x) {
                if (map.isWalkable(QPoint(x, y)))
                    ++walkable;
            }
        }
        QVERIFY(walkable > 50);
        QCOMPARE(reachableCount(map), walkable);
    }
}

void TestMapGen::exitIsFarthestAndReachable()
{
    for (quint32 seed = 1; seed <= 10; ++seed) {
        MapGenerator::Options options;
        options.seed = seed;
        const DungeonMap map = MapGenerator::generate(options);
        const QVector<int> dist = bfsDistances(map);
        const int exitDist = dist[map.exit.y() * map.width + map.exit.x()];
        QVERIFY(exitDist >= 4);
        QCOMPARE(MapGenerator::shortestPathLength(map), exitDist);
        for (int d : dist) {
            if (d >= 0)
                QVERIFY(d <= exitDist);
        }
    }
}

void TestMapGen::enemyAndItemPlacementValid()
{
    MapGenerator::Options options;
    options.seed = 7;
    options.enemyCount = 8;
    options.itemCount = 5;
    const DungeonMap map = MapGenerator::generate(options);
    QCOMPARE(map.enemies.size(), options.enemyCount);
    QCOMPARE(map.items.size(), options.itemCount);

    QSet<QPoint> occupied;
    for (const QPoint &p : map.enemies) {
        QVERIFY(map.isWalkable(p));
        QVERIFY(p != map.spawn && p != map.exit);
        QVERIFY(!occupied.contains(p));
        occupied.insert(p);
        QVERIFY(std::abs(p.x() - map.spawn.x()) + std::abs(p.y() - map.spawn.y()) >= 4);
    }
    for (const QPoint &p : map.items) {
        QVERIFY(map.isWalkable(p));
        QVERIFY(p != map.spawn && p != map.exit);
        QVERIFY(!occupied.contains(p));
        occupied.insert(p);
    }
    for (int i = 0; i < map.enemies.size(); ++i) {
        for (int j = i + 1; j < map.enemies.size(); ++j) {
            const QPoint a = map.enemies.at(i);
            const QPoint b = map.enemies.at(j);
            QVERIFY(std::abs(a.x() - b.x()) + std::abs(a.y() - b.y()) >= 2);
        }
    }
}

void TestMapGen::invalidOptionsReturnError()
{
    MapGenerator::Options options;
    options.width = 5;
    QString error;
    const DungeonMap map = MapGenerator::generate(options, &error);
    QVERIFY(!error.isEmpty());
    QVERIFY(map.terrain.isEmpty());
}

QTEST_APPLESS_MAIN(TestMapGen)
#include "test_mapgen.moc"
