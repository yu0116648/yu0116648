#pragma once

#include "items.h"
#include "mapgen.h"
#include "objectpool.h"
#include "tiles.h"

#include <QColor>
#include <QPointF>
#include <QSet>
#include <QString>
#include <QStringList>
#include <QVector>

enum class GamePhase : unsigned char { Title, Exploring, EnemyTurn, UpgradeChoice, GameOver, Victory };
enum class SkillId : unsigned char { Push, Blast, Dash, Heal };

struct Particle {
    QPointF pos;
    double vx = 0;
    double vy = 0;
    int life = 0;
    QColor color;

    void reset(QPointF p, double dx, double dy, int l, QColor c)
    {
        pos = p;
        vx = dx;
        vy = dy;
        life = l;
        color = c;
    }
    void step()
    {
        pos += QPointF(vx, vy);
        --life;
    }
};

struct FloatingText {
    QPointF pos;
    QString text;
    QColor color;
    int life = 0;

    void reset(QPointF p, const QString &t, QColor c, int l)
    {
        pos = p;
        text = t;
        color = c;
        life = l;
    }
    void step()
    {
        pos.ry() -= 0.3;
        --life;
    }
};

struct Player {
    QPoint pos;
    int hp = 60;
    int maxHp = 60;
    int atk = 8;
    int def = 2;
    int ap = 3;
    int maxAp = 3;
    int guard = 0;
    int cooldown[4] = {0, 0, 0, 0};
    QVector<Item> inventory;
    Item weapon;
    Item armor;
    QVector<Item> relics;

    Affixes totalAffixes() const;
    int attackPower() const;
    int defensePower() const;
};

struct Enemy {
    int id = 0;
    QString name;
    EnemyRole role = EnemyRole::Melee;
    QPoint pos;
    int hp = 10;
    int maxHp = 10;
    int atk = 4;
    int def = 0;
    int slow = 0;
    Intent intent = Intent::None;
    QPoint intentTarget;
    int intentValue = 0;
};

struct GroundItem {
    QPoint pos;
    Item item;
};

struct MetaStats {
    int runs = 0;
    int wins = 0;
    int deepestFloor = 0;
    int totalKills = 0;
    int bestTurns = 0;
    QVector<quint32> recentSeeds;
};

namespace EnemyAI {
struct Unit {
    QPoint pos;
    int hp = 0;
    int atk = 0;
    EnemyRole role = EnemyRole::Melee;
};
struct State {
    Unit player;
    QVector<Unit> enemies;
};
int evaluate(const State &state);
int minimax(const DungeonMap &map, const State &state, int depth, int alpha, int beta,
            bool maximizing);
} // namespace EnemyAI

class Game {
public:
    static constexpr int kMaxFloor = 5;

    explicit Game(quint32 seed = 1);
    void newGame(quint32 seed);

    GamePhase phase() const { return m_phase; }
    QString phaseName() const;
    const DungeonMap &map() const { return m_map; }
    const Player &player() const { return m_player; }
    const QVector<Enemy> &enemies() const { return m_enemies; }
    const QVector<GroundItem> &groundItems() const { return m_groundItems; }
    const QVector<Item> &upgradeChoices() const { return m_upgradeChoices; }
    const QSet<QPoint> &visible() const { return m_visible; }
    const QSet<QPoint> &explored() const { return m_explored; }
    const MetaStats &meta() const { return m_meta; }
    const QStringList &log() const { return m_log; }
    int floor() const { return m_floor; }
    int turn() const { return m_turn; }
    int kills() const { return m_kills; }
    FloorObjective objective() const { return m_objective; }
    QString objectiveText() const;
    bool hasKey() const { return m_hasKey; }
    int turnsLeft() const { return m_turnsLeft; }
    ObjectPool<Particle> &particles() { return m_particles; }
    ObjectPool<FloatingText> &floatingTexts() { return m_floatingTexts; }
    const ObjectPool<Particle> &particles() const { return m_particles; }
    const ObjectPool<FloatingText> &floatingTexts() const { return m_floatingTexts; }

    void updateEffects();
    QVector<QPoint> previewPath(QPoint goal) const;
    int previewDamage(QPoint enemyPos) const;
    QSet<QPoint> dangerTiles() const;
    int enemyAt(QPoint p) const;
    const Enemy *enemyPtr(QPoint p) const;
    const GroundItem *groundItemAt(QPoint p) const;

    bool moveTo(QPoint goal);
    bool attack(QPoint target);
    bool defend();
    bool waitTurn();
    bool useSkill(SkillId skill, QPoint target);
    bool useItem(int index);
    bool pickup();
    bool breakWall(QPoint target);
    bool descend();
    bool chooseUpgrade(int index);

    QByteArray toJson() const;
    QString fromJson(const QByteArray &data);
    void loadMeta(const QByteArray &data);
    QByteArray metaToJson() const;

private:
    void enterFloor(int floor);
    void recomputeVisibility();
    void beginPlayerTurn();
    void enemyTurn();
    void endPlayerTurn();
    void checkFloorClear();
    void finishGame(bool won);
    void spawnEnemy(const QPoint &p, int id);
    void spawnItem(const QPoint &p);
    void damageEnemy(Enemy &enemy, int amount, const QString &source);
    void damagePlayer(int amount, const QString &source);
    void spawnHitEffects(QPoint pos, const QString &text, const QColor &color);
    void addLog(const QString &message);
    void stepPlayerTo(QPoint next);
    bool hasLineOfSight(QPoint from, QPoint to) const;
    EnemyAI::State tacticalState() const;
    QVector<QPoint> candidateEnemyMoves(const Enemy &enemy) const;
    int scoreEnemyMove(const Enemy &enemy, const QPoint &dest) const;

    GamePhase m_phase = GamePhase::Title;
    quint32 m_seed = 1;
    quint32 m_rngState = 1;
    int m_floor = 1;
    int m_turn = 0;
    int m_kills = 0;
    int m_nextEnemyId = 1;
    FloorObjective m_objective = FloorObjective::Descend;
    int m_turnsLeft = 0;
    bool m_hasKey = false;
    DungeonMap m_map;
    Player m_player;
    QVector<Enemy> m_enemies;
    QVector<GroundItem> m_groundItems;
    QVector<Item> m_upgradeChoices;
    QSet<QPoint> m_visible;
    QSet<QPoint> m_explored;
    QStringList m_log;
    MetaStats m_meta;
    ObjectPool<Particle> m_particles{128};
    ObjectPool<FloatingText> m_floatingTexts{32};
};
