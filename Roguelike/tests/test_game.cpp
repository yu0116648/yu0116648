#include <QtTest>

#include "game.h"
#include "items.h"
#include "objectpool.h"
#include "pathfinding.h"

#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>

#include <climits>

namespace {

struct ScenarioEnemy {
    EnemyRole role = EnemyRole::Melee;
    QPoint pos;
    int hp = 20;
    int atk = 1;
    int def = 0;
};

struct Scenario {
    int width = 12;
    int height = 12;
    QPoint player{4, 4};
    QPoint exit{10, 10};
    FloorObjective objective = FloorObjective::Descend;
    int turnsLeft = 0;
    QVector<ScenarioEnemy> enemies;
};

QByteArray scenarioJson(const Scenario &s, quint32 seed = 7)
{
    Game g(seed);
    QJsonObject root = QJsonDocument::fromJson(g.toJson()).object();
    root[QStringLiteral("floor")] = 1;
    root[QStringLiteral("turn")] = 1;
    root[QStringLiteral("phase")] = static_cast<int>(GamePhase::Exploring);
    root[QStringLiteral("objective")] = static_cast<int>(s.objective);
    root[QStringLiteral("turnsLeft")] = s.turnsLeft;
    root[QStringLiteral("hasKey")] = false;
    root[QStringLiteral("upgradeChoices")] = QJsonArray();

    QJsonObject mapObj = root[QStringLiteral("map")].toObject();
    mapObj[QStringLiteral("width")] = s.width;
    mapObj[QStringLiteral("height")] = s.height;
    mapObj[QStringLiteral("spawnX")] = s.player.x();
    mapObj[QStringLiteral("spawnY")] = s.player.y();
    mapObj[QStringLiteral("exitX")] = s.exit.x();
    mapObj[QStringLiteral("exitY")] = s.exit.y();
    mapObj[QStringLiteral("keyX")] = -1;
    mapObj[QStringLiteral("keyY")] = -1;
    mapObj[QStringLiteral("hasKey")] = false;
    QJsonArray terrain;
    for (int y = 0; y < s.height; ++y) {
        for (int x = 0; x < s.width; ++x) {
            const bool interior = x > 0 && x < s.width - 1 && y > 0 && y < s.height - 1;
            terrain.append(static_cast<int>(interior ? Terrain::Floor : Terrain::Wall));
        }
    }
    mapObj[QStringLiteral("terrain")] = terrain;
    root[QStringLiteral("map")] = mapObj;

    QJsonObject p = root[QStringLiteral("player")].toObject();
    p[QStringLiteral("x")] = s.player.x();
    p[QStringLiteral("y")] = s.player.y();
    p[QStringLiteral("hp")] = 60;
    p[QStringLiteral("maxHp")] = 60;
    p[QStringLiteral("ap")] = 3;
    p[QStringLiteral("maxAp")] = 3;
    p[QStringLiteral("inventory")] = QJsonArray();
    p[QStringLiteral("weapon")] = QJsonArray();
    p[QStringLiteral("armor")] = QJsonArray();
    p[QStringLiteral("relics")] = QJsonArray();
    QJsonArray cd;
    for (int i = 0; i < 4; ++i)
        cd.append(0);
    p[QStringLiteral("cooldown")] = cd;
    root[QStringLiteral("player")] = p;

    QJsonArray enemies;
    int id = 1;
    for (const ScenarioEnemy &e : s.enemies) {
        QJsonObject o;
        o[QStringLiteral("id")] = id++;
        o[QStringLiteral("name")] = QStringLiteral("测试敌");
        o[QStringLiteral("role")] = static_cast<int>(e.role);
        o[QStringLiteral("x")] = e.pos.x();
        o[QStringLiteral("y")] = e.pos.y();
        o[QStringLiteral("hp")] = e.hp;
        o[QStringLiteral("maxHp")] = e.hp;
        o[QStringLiteral("atk")] = e.atk;
        o[QStringLiteral("def")] = e.def;
        o[QStringLiteral("slow")] = 0;
        enemies.append(o);
    }
    root[QStringLiteral("enemies")] = enemies;
    root[QStringLiteral("groundItems")] = QJsonArray();
    root[QStringLiteral("explored")] = QJsonArray();
    root[QStringLiteral("log")] = QJsonArray();
    return QJsonDocument(root).toJson(QJsonDocument::Compact);
}

DungeonMap customMap(int width, int height, const QVector<QPoint> &traps = {})
{
    DungeonMap map;
    map.width = width;
    map.height = height;
    map.terrain.fill(Terrain::Floor, width * height);
    for (int x = 0; x < width; ++x) {
        map.set(QPoint(x, 0), Terrain::Wall);
        map.set(QPoint(x, height - 1), Terrain::Wall);
    }
    for (int y = 0; y < height; ++y) {
        map.set(QPoint(0, y), Terrain::Wall);
        map.set(QPoint(width - 1, y), Terrain::Wall);
    }
    for (const QPoint &p : traps)
        map.set(p, Terrain::Trap);
    return map;
}

} // namespace

class TestGame : public QObject {
    Q_OBJECT

private slots:
    void objectPoolReuse();
    void pathfindingAvoidsTraps();
    void pathfindingRespectsBlocked();
    void itemFactoryDeterministic();
    void deterministicSeed();
    void visibilityFogOfWar();
    void defendAndWaitConsumeTurn();
    void attackAndIntentPreview();
    void skillsPushBlastDashHeal();
    void saveLoadRoundTrip();
    void upgradeFlowAndMetaJson();
    void findKeyObjective();
    void timedEscapeFailure();
    void minimaxEvaluatesTactics();
};

void TestGame::objectPoolReuse()
{
    ObjectPool<Particle> pool(4);
    for (int i = 0; i < 4; ++i)
        QVERIFY(pool.acquire(QPointF(i, 0), 0.1, 0.0, 10, Qt::red) != nullptr);
    QVERIFY(pool.acquire(QPointF(9, 9), 0, 0, 10, Qt::red) == nullptr);
    QCOMPARE(pool.activeCount(), 4);
    QCOMPARE(pool.capacity(), 4);

    int visited = 0;
    pool.forEachActive([&](Particle &p) {
        p.step();
        ++visited;
    });
    QCOMPARE(visited, 4);

    pool.clear();
    QCOMPARE(pool.activeCount(), 0);
    QCOMPARE(pool.reuseCount(), 4);
    Particle *p = pool.acquire(QPointF(1, 2), 0.2, 0.3, 7, Qt::blue);
    QVERIFY(p != nullptr);
    QCOMPARE(p->life, 7);
    QCOMPARE(p->pos, QPointF(1, 2));
}

void TestGame::pathfindingAvoidsTraps()
{
    DungeonMap map = customMap(7, 5, {QPoint(3, 2)});
    const QVector<QPoint> path = Pathfinding::findPath(map, QPoint(1, 2), QPoint(5, 2));
    QVERIFY(!path.isEmpty());
    QVERIFY(!path.contains(QPoint(3, 2)));
    QCOMPARE(path.last(), QPoint(5, 2));
}

void TestGame::pathfindingRespectsBlocked()
{
    DungeonMap map = customMap(5, 5);
    const QVector<QPoint> path =
        Pathfinding::findPath(map, QPoint(1, 2), QPoint(3, 2), {QPoint(2, 2)});
    QVERIFY(!path.isEmpty());
    QVERIFY(!path.contains(QPoint(2, 2)));
    QCOMPARE(path.last(), QPoint(3, 2));
}

void TestGame::itemFactoryDeterministic()
{
    quint32 a = 12345;
    quint32 b = 12345;
    for (int floor = 1; floor <= 4; ++floor) {
        const Item ia = ItemFactory::generate(floor, a);
        const Item ib = ItemFactory::generate(floor, b);
        QCOMPARE(ia.name, ib.name);
        QCOMPARE(ia.kind, ib.kind);
        QCOMPARE(ia.atk, ib.atk);
        QCOMPARE(ia.def, ib.def);
        QCOMPARE(ia.heal, ib.heal);
        QCOMPARE(ia.describe(), ib.describe());
    }
    const Item u1 = ItemFactory::upgradeChoice(0, 2);
    const Item u2 = ItemFactory::upgradeChoice(0, 2);
    QCOMPARE(u1.kind, ItemKind::Relic);
    QCOMPARE(u1.name, u2.name);
    QVERIFY(!u1.describe().isEmpty());
}

void TestGame::deterministicSeed()
{
    Game a(2026);
    Game b(2026);
    QCOMPARE(a.map().terrain, b.map().terrain);
    QCOMPARE(a.map().enemies, b.map().enemies);
    QCOMPARE(a.map().items, b.map().items);
    QCOMPARE(a.enemies().size(), b.enemies().size());
    for (int i = 0; i < a.enemies().size(); ++i) {
        QCOMPARE(a.enemies().at(i).pos, b.enemies().at(i).pos);
        QCOMPARE(a.enemies().at(i).role, b.enemies().at(i).role);
    }

    Game c(2027);
    QVERIFY(a.map().terrain != c.map().terrain || a.map().enemies != c.map().enemies);
}

void TestGame::visibilityFogOfWar()
{
    Game game(99);
    QVERIFY(game.visible().contains(game.player().pos));
    QVERIFY(game.explored().contains(game.player().pos));
    QVERIFY(game.visible().size() >= game.explored().size());
    for (const QPoint &p : game.visible())
        QVERIFY(game.explored().contains(p));
    QVERIFY(!game.visible().contains(game.map().exit));
}

void TestGame::defendAndWaitConsumeTurn()
{
    Scenario s;
    s.enemies.append({EnemyRole::Melee, QPoint(5, 4), 20, 6, 0});
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s)), QString());
    QCOMPARE(game.turn(), 1);
    QVERIFY(game.dangerTiles().contains(game.player().pos));

    const int hpBefore = game.player().hp;
    QVERIFY(game.defend());
    QCOMPARE(game.turn(), 2);
    QVERIFY(game.player().hp < hpBefore);
    const int defendLoss = hpBefore - game.player().hp;

    Game other;
    QCOMPARE(other.fromJson(scenarioJson(s)), QString());
    const int otherBefore = other.player().hp;
    QVERIFY(other.waitTurn());
    const int waitLoss = otherBefore - other.player().hp;
    QVERIFY(defendLoss < waitLoss);
}

void TestGame::attackAndIntentPreview()
{
    Scenario s;
    s.enemies.append({EnemyRole::Melee, QPoint(5, 4), 20, 1, 0});
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s)), QString());

    const Enemy *enemy = game.enemyPtr(QPoint(5, 4));
    QVERIFY(enemy != nullptr);
    QCOMPARE(enemy->intent, Intent::Attack);
    QCOMPARE(enemy->intentTarget, game.player().pos);
    QVERIFY(game.dangerTiles().contains(game.player().pos));

    const int preview = game.previewDamage(QPoint(5, 4));
    QVERIFY(preview >= game.player().attackPower());
    QVERIFY(game.attack(QPoint(5, 4)));
    QVERIFY(game.previewDamage(QPoint(5, 4)) == 0 || game.enemyAt(QPoint(5, 4)) >= 0);
    QCOMPARE(game.kills(), 0);
}

void TestGame::skillsPushBlastDashHeal()
{
    // Push：击退相邻敌人
    Scenario push;
    push.enemies.append({EnemyRole::Melee, QPoint(5, 4), 30, 1, 0});
    Game g;
    QCOMPARE(g.fromJson(scenarioJson(push)), QString());
    QVERIFY(g.useSkill(SkillId::Push, QPoint(5, 4)));
    QCOMPARE(g.enemyAt(QPoint(6, 4)) >= 0, true);
    QVERIFY(g.player().cooldown[static_cast<int>(SkillId::Push)] > 0);

    // Blast：范围伤害命中两敌
    Scenario blast;
    blast.enemies.append({EnemyRole::Melee, QPoint(6, 4), 30, 1, 0});
    blast.enemies.append({EnemyRole::Ranged, QPoint(6, 5), 30, 1, 0});
    Game g2;
    QCOMPARE(g2.fromJson(scenarioJson(blast)), QString());
    QVERIFY(g2.useSkill(SkillId::Blast, QPoint(6, 4)));
    QCOMPARE(g2.enemies().size(), 2);
    for (const Enemy &e : g2.enemies())
        QVERIFY(e.hp < 30);

    // Dash：向目标移动并获得护盾
    Scenario dash;
    Game g3;
    QCOMPARE(g3.fromJson(scenarioJson(dash)), QString());
    QVERIFY(g3.useSkill(SkillId::Dash, QPoint(7, 4)));
    QCOMPARE(g3.player().pos, QPoint(7, 4));
    QVERIFY(g3.player().guard >= 2);

    // Heal：受伤后回血
    Scenario heal;
    Game g4;
    QCOMPARE(g4.fromJson(scenarioJson(heal)), QString());
    QJsonObject root = QJsonDocument::fromJson(g4.toJson()).object();
    QJsonObject p = root[QStringLiteral("player")].toObject();
    p[QStringLiteral("hp")] = 10;
    root[QStringLiteral("player")] = p;
    QCOMPARE(g4.fromJson(QJsonDocument(root).toJson()), QString());
    QVERIFY(g4.useSkill(SkillId::Heal, QPoint(4, 4)));
    QVERIFY(g4.player().hp > 10);
}

void TestGame::saveLoadRoundTrip()
{
    Scenario s;
    s.enemies.append({EnemyRole::Melee, QPoint(10, 1), 20, 2, 0});
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s, 4242)), QString());
    for (int i = 0; i < 3; ++i)
        QVERIFY(game.waitTurn());
    QVERIFY(game.moveTo(QPoint(5, 4)));
    const QByteArray saved = game.toJson();

    Game loaded;
    QCOMPARE(loaded.fromJson(saved), QString());
    QCOMPARE(loaded.map().terrain, game.map().terrain);
    QCOMPARE(loaded.map().spawn, game.map().spawn);
    QCOMPARE(loaded.map().exit, game.map().exit);
    QCOMPARE(loaded.player().pos, game.player().pos);
    QCOMPARE(loaded.player().hp, game.player().hp);
    QCOMPARE(loaded.floor(), game.floor());
    QCOMPARE(loaded.turn(), game.turn());
    QCOMPARE(loaded.kills(), game.kills());
    QCOMPARE(loaded.objective(), game.objective());
    QCOMPARE(loaded.explored(), game.explored());
    QCOMPARE(loaded.log(), game.log());
    QCOMPARE(loaded.enemies().size(), game.enemies().size());
    for (int i = 0; i < game.enemies().size(); ++i) {
        QCOMPARE(loaded.enemies().at(i).pos, game.enemies().at(i).pos);
        QCOMPARE(loaded.enemies().at(i).hp, game.enemies().at(i).hp);
    }
    QCOMPARE(loaded.map().hasKey, game.map().hasKey);
    QCOMPARE(loaded.upgradeChoices().size(), game.upgradeChoices().size());

    QVERIFY(!loaded.fromJson(QByteArrayLiteral("{bad json")).isEmpty());
    QVERIFY(!loaded.fromJson(QByteArrayLiteral("{\"version\":1}")).isEmpty());
}

void TestGame::upgradeFlowAndMetaJson()
{
    Scenario s;
    s.player = QPoint(9, 10);
    s.exit = QPoint(10, 10);
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s)), QString());
    QVERIFY(game.moveTo(QPoint(10, 10)));
    QVERIFY(game.descend());
    QCOMPARE(game.phase(), GamePhase::UpgradeChoice);
    QCOMPARE(game.upgradeChoices().size(), 3);

    const QByteArray upgradeSave = game.toJson();
    Game resumed;
    QCOMPARE(resumed.fromJson(upgradeSave), QString());
    QCOMPARE(resumed.upgradeChoices().size(), 3);
    QCOMPARE(resumed.phase(), GamePhase::UpgradeChoice);

    const int hpBefore = resumed.player().maxHp;
    QVERIFY(resumed.chooseUpgrade(0));
    QCOMPARE(resumed.floor(), 2);
    QCOMPARE(resumed.phase(), GamePhase::Exploring);
    QCOMPARE(resumed.player().relics.size(), 1);
    QVERIFY(resumed.player().maxHp >= hpBefore);
    QVERIFY(resumed.objectiveText().contains(QStringLiteral("敌人")));

    Game meta;
    meta.loadMeta(game.metaToJson());
    QCOMPARE(meta.meta().runs, game.meta().runs);
    QCOMPARE(meta.meta().deepestFloor, game.meta().deepestFloor);
    QCOMPARE(meta.meta().recentSeeds, game.meta().recentSeeds);
}

void TestGame::findKeyObjective()
{
    Scenario s;
    s.objective = FloorObjective::FindKey;
    s.player = QPoint(4, 4);
    s.exit = QPoint(6, 4);
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s)), QString());
    QVERIFY(game.objectiveText().contains(QStringLiteral("钥匙")));
    QVERIFY(!game.descend());

    QJsonObject root = QJsonDocument::fromJson(game.toJson()).object();
    QJsonObject mapObj = root[QStringLiteral("map")].toObject();
    mapObj[QStringLiteral("keyX")] = 5;
    mapObj[QStringLiteral("keyY")] = 4;
    mapObj[QStringLiteral("hasKey")] = true;
    root[QStringLiteral("map")] = mapObj;
    QCOMPARE(game.fromJson(QJsonDocument(root).toJson()), QString());

    QVERIFY(game.moveTo(QPoint(5, 4)));
    QVERIFY(game.hasKey());
    QVERIFY(game.objectiveText().contains(QStringLiteral("前往出口")));
    QVERIFY(game.moveTo(QPoint(6, 4)));
    QVERIFY(game.descend());
    QCOMPARE(game.phase(), GamePhase::UpgradeChoice);
}

void TestGame::timedEscapeFailure()
{
    Scenario s;
    s.objective = FloorObjective::TimedEscape;
    s.turnsLeft = 1;
    Game game;
    QCOMPARE(game.fromJson(scenarioJson(s)), QString());
    QVERIFY(game.objectiveText().contains(QStringLiteral("1 回合")));
    QVERIFY(game.waitTurn());
    QCOMPARE(game.phase(), GamePhase::GameOver);
}

void TestGame::minimaxEvaluatesTactics()
{
    DungeonMap map = customMap(9, 9);
    EnemyAI::State state;
    state.player = {QPoint(4, 4), 30, 8, EnemyRole::Melee};
    state.enemies.append({QPoint(5, 4), 15, 25, EnemyRole::Melee});
    const int score = EnemyAI::minimax(map, state, 2, INT_MIN, INT_MAX, false);
    QVERIFY(score < EnemyAI::evaluate(state));
}

QTEST_APPLESS_MAIN(TestGame)
#include "test_game.moc"
