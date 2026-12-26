#pragma once

#include <QPoint>
#include <QVector>

enum class Terrain : unsigned char {
    Wall = 0,
    Floor = 1,
    Spawn = 2,
    Exit = 3,
    Door = 4,
    Trap = 5,
    BreakableWall = 6,
};

enum class EnemyRole : unsigned char { Melee, Ranged, Charger, Support };
enum class Intent : unsigned char { None, Attack, Move, Skill, Charge };
enum class FloorObjective : unsigned char { Descend, KillAll, FindKey, TimedEscape };

struct DungeonMap {
    int width = 0;
    int height = 0;
    quint32 seed = 0;
    int iterations = 0;
    QVector<Terrain> terrain;
    QPoint spawn;
    QPoint exit;
    QVector<QPoint> enemies;
    QVector<QPoint> items;
    QPoint keyPos;
    bool hasKey = false;
    int trapDamage = 4;

    int index(QPoint p) const { return p.y() * width + p.x(); }

    bool inBounds(QPoint p) const
    {
        return p.x() >= 0 && p.x() < width && p.y() >= 0 && p.y() < height;
    }

    Terrain at(QPoint p) const
    {
        return inBounds(p) ? terrain.at(index(p)) : Terrain::Wall;
    }

    void set(QPoint p, Terrain t)
    {
        if (inBounds(p))
            terrain[index(p)] = t;
    }

    bool isWalkable(QPoint p) const
    {
        const Terrain t = at(p);
        return t != Terrain::Wall && t != Terrain::BreakableWall;
    }

    bool isOpaque(QPoint p) const
    {
        const Terrain t = at(p);
        return t == Terrain::Wall || t == Terrain::BreakableWall;
    }
};
