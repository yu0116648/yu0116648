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
    };

    static DungeonMap generate(const Options &options, QString *error = nullptr);
    static int shortestPathLength(const DungeonMap &map);
    static QVector<Terrain> automataStep(const QVector<Terrain> &grid, int width, int height);
};
