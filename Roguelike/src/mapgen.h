#pragma once

#include "tiles.h"

#include <QString>

class MapGenerator {
public:
    struct Options {
        int width = 48;
        int height = 32;
        double initialWallRatio = 0.45;
        int iterations = 5;
        int enemyCount = 8;
        int itemCount = 5;
        quint32 seed = 1;
        bool hybridLayout = false; // true: 房间+走廊混合布局，含门/陷阱/可破坏墙
        bool placeKey = false;     // FindKey 目标时放置钥匙
    };

    static DungeonMap generate(const Options &options, QString *error = nullptr);
    static int shortestPathLength(const DungeonMap &map);
    static QVector<Terrain> automataStep(const QVector<Terrain> &grid, int width, int height);
};
