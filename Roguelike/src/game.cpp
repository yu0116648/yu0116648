#include "game.h"

#include "pathfinding.h"

#include <QJsonArray>
#include <QJsonObject>
#include <QJsonDocument>

#include <algorithm>
#include <climits>
#include <cmath>

namespace {

const int kDx[4] = {1, -1, 0, 0};
const int kDy[4] = {0, 0, 1, -1};

int dist2D(QPoint a, QPoint b)
{
    return std::abs(a.x() - b.x()) + std::abs(a.y() - b.y());
}

int rollInt(quint32 &state, int maxExclusive)
{
    return maxExclusive <= 0 ? 0 : static_cast<int>(nextRandom(state) % static_cast<quint32>(maxExclusive));
}

} // namespace

Affixes Player::totalAffixes() const
{
    Affixes total;
    auto add = [&](const Affixes &a) {
        total.crit += a.crit;
        total.lifesteal += a.lifesteal;
        total.splash += a.splash;
        total.slow += a.slow;
        total.pierce += a.pierce;
        total.maxHp += a.maxHp;
        total.maxAp += a.maxAp;
    };
    add(weapon.affixes);
    add(armor.affixes);
    for (const Item &relic : relics)
        add(relic.affixes);
    return total;
}

int Player::attackPower() const
{
    return atk + weapon.atk;
}

int Player::defensePower() const
{
    return def + armor.def;
}

namespace EnemyAI {

int evaluate(const State &state)
{
    int score = state.player.hp * 3;
    for (const Unit &enemy : state.enemies) {
        if (enemy.hp <= 0)
            continue;
        score -= enemy.hp * 4;
        const int d = dist2D(state.player.pos, enemy.pos);
        score += std::min(d, 12); // 玩家与敌人保持距离更有利
        if (enemy.role == EnemyRole::Ranged && d <= 3)
            score -= 8;
    }
    return score;
}

static QVector<State> nextStates(const DungeonMap &map, const State &state, bool maximizing)
{
    QVector<State> result;
    if (maximizing) {
        // 玩家候选动作：攻击相邻敌人，或向远离/靠近最近敌人的方向移动
        int nearest = -1;
        int bestDist = INT_MAX;
        for (int i = 0; i < state.enemies.size(); ++i) {
            if (state.enemies[i].hp <= 0)
                continue;
            const int d = dist2D(state.player.pos, state.enemies[i].pos);
            if (d < bestDist) {
                bestDist = d;
                nearest = i;
            }
        }
        if (nearest >= 0 && bestDist == 1) {
            State s = state;
            s.enemies[nearest].hp -= s.player.atk;
            result.append(s);
        }
        for (int i = 0; i < 4; ++i) {
            const QPoint p(state.player.pos.x() + kDx[i], state.player.pos.y() + kDy[i]);
            if (!map.isWalkable(p))
                continue;
            State s = state;
            s.player.pos = p;
            result.append(s);
            if (result.size() >= 4)
                break;
        }
    } else {
        for (int i = 0; i < state.enemies.size() && i < 4; ++i) {
            const Unit &enemy = state.enemies[i];
            if (enemy.hp <= 0)
                continue;
            if (dist2D(enemy.pos, state.player.pos) == 1) {
                State s = state;
                s.player.hp -= enemy.atk;
                result.append(s);
                continue;
            }
            const QVector<QPoint> path = Pathfinding::findPath(map, enemy.pos, state.player.pos);
            if (!path.isEmpty()) {
                State s = state;
                s.enemies[i].pos = path.first();
                result.append(s);
            }
        }
    }
    return result;
}

int minimax(const DungeonMap &map, const State &state, int depth, int alpha, int beta,
            bool maximizing)
{
    if (depth <= 0 || state.player.hp <= 0)
        return evaluate(state);
    const QVector<State> children = nextStates(map, state, maximizing);
    if (children.isEmpty())
        return evaluate(state);

    int best = maximizing ? INT_MIN : INT_MAX;
    for (const State &child : children) {
        const int score = minimax(map, child, depth - 1, alpha, beta, !maximizing);
        if (maximizing) {
            best = std::max(best, score);
            alpha = std::max(alpha, best);
        } else {
            best = std::min(best, score);
            beta = std::min(beta, best);
        }
        if (beta <= alpha)
            break;
    }
    return best;
}

} // namespace EnemyAI

Game::Game(quint32 seed)
{
    newGame(seed);
    m_phase = GamePhase::Title;
}

void Game::newGame(quint32 seed)
{
    m_seed = seed;
    m_rngState = seed ^ 0x9e3779b9u;
    m_floor = 1;
    m_turn = 0;
    m_kills = 0;
    m_nextEnemyId = 1;
    m_meta.runs += 1;
    m_meta.recentSeeds.prepend(seed);
    if (m_meta.recentSeeds.size() > 8)
        m_meta.recentSeeds.resize(8);

    m_player = Player();
    m_log.clear();
    m_particles.clear();
    m_floatingTexts.clear();
    addLog(QStringLiteral("新的一局开始（种子 %1）").arg(seed));
    enterFloor(1);
    m_phase = GamePhase::Exploring;
}

QString Game::phaseName() const
{
    switch (m_phase) {
    case GamePhase::Title:
        return QStringLiteral("标题");
    case GamePhase::Exploring:
        return QStringLiteral("探索中");
    case GamePhase::EnemyTurn:
        return QStringLiteral("敌方回合");
    case GamePhase::UpgradeChoice:
        return QStringLiteral("选择强化");
    case GamePhase::GameOver:
        return QStringLiteral("已阵亡");
    case GamePhase::Victory:
        return QStringLiteral("通关");
    }
    return {};
}

QString Game::objectiveText() const
{
    switch (m_objective) {
    case FloorObjective::Descend:
        return QStringLiteral("抵达出口并进入下一层");
    case FloorObjective::KillAll:
        return QStringLiteral("清空本层敌人后进入出口");
    case FloorObjective::FindKey:
        return m_hasKey ? QStringLiteral("已取得钥匙，前往出口")
                        : QStringLiteral("找到钥匙后前往出口");
    case FloorObjective::TimedEscape:
        return QStringLiteral("在 %1 回合内抵达出口").arg(m_turnsLeft);
    }
    return {};
}

void Game::enterFloor(int floor)
{
    m_floor = floor;
    m_meta.deepestFloor = std::max(m_meta.deepestFloor, floor);
    switch (floor % 4) {
    case 1:
        m_objective = FloorObjective::Descend;
        break;
    case 2:
        m_objective = FloorObjective::KillAll;
        break;
    case 3:
        m_objective = FloorObjective::FindKey;
        break;
    default:
        m_objective = FloorObjective::TimedEscape;
        break;
    }
    m_turnsLeft = m_objective == FloorObjective::TimedEscape ? 45 : 0;
    m_hasKey = false;
    m_enemies.clear();
    m_groundItems.clear();

    MapGenerator::Options options;
    options.seed = m_seed + static_cast<quint32>(floor) * 7919u;
    options.hybridLayout = true;
    options.enemyCount = 5 + floor * 2;
    options.itemCount = 5 + floor;
    options.placeKey = m_objective == FloorObjective::FindKey;
    QString error;
    m_map = MapGenerator::generate(options, &error);
    if (!error.isEmpty()) {
        options.seed += 1;
        m_map = MapGenerator::generate(options);
    }
    m_player.pos = m_map.spawn;
    m_player.guard = 0;

    for (const QPoint &p : m_map.enemies)
        spawnEnemy(p, m_nextEnemyId++);
    for (const QPoint &p : m_map.items)
        spawnItem(p);

    m_visible.clear();
    m_explored.clear();
    recomputeVisibility();
    addLog(QStringLiteral("进入地牢第 %1 层：%2").arg(floor).arg(objectiveText()));
    beginPlayerTurn();
}

void Game::spawnEnemy(const QPoint &p, int id)
{
    Enemy enemy;
    enemy.id = id;
    enemy.pos = p;
    const int roleRoll = rollInt(m_rngState, 100);
    if (roleRoll < 45) {
        enemy.role = EnemyRole::Melee;
        enemy.name = QStringLiteral("哥布林");
        enemy.hp = enemy.maxHp = 12 + m_floor * 3;
        enemy.atk = 4 + m_floor;
    } else if (roleRoll < 70) {
        enemy.role = EnemyRole::Ranged;
        enemy.name = QStringLiteral("掷矛手");
        enemy.hp = enemy.maxHp = 9 + m_floor * 2;
        enemy.atk = 3 + m_floor;
        enemy.def = 1;
    } else if (roleRoll < 90) {
        enemy.role = EnemyRole::Charger;
        enemy.name = QStringLiteral("狂暴狼");
        enemy.hp = enemy.maxHp = 10 + m_floor * 2;
        enemy.atk = 5 + m_floor;
    } else {
        enemy.role = EnemyRole::Support;
        enemy.name = QStringLiteral("巫医");
        enemy.hp = enemy.maxHp = 11 + m_floor * 2;
        enemy.atk = 2 + m_floor;
        enemy.def = 1;
    }
    m_enemies.append(enemy);
}

void Game::spawnItem(const QPoint &p)
{
    m_groundItems.append({p, ItemFactory::generate(m_floor, m_rngState)});
}

bool Game::hasLineOfSight(QPoint from, QPoint to) const
{
    const int dx = std::abs(to.x() - from.x());
    const int dy = std::abs(to.y() - from.y());
    const int sx = from.x() < to.x() ? 1 : -1;
    const int sy = from.y() < to.y() ? 1 : -1;
    int err = dx - dy;
    QPoint p = from;
    while (p != to) {
        const int e2 = 2 * err;
        if (e2 > -dy) {
            err -= dy;
            p.rx() += sx;
        }
        if (e2 < dx) {
            err += dx;
            p.ry() += sy;
        }
        if (p == to)
            return true;
        if (m_map.isOpaque(p))
            return false;
    }
    return true;
}

void Game::recomputeVisibility()
{
    m_visible.clear();
    const int radius = 6;
    for (int y = std::max(1, m_player.pos.y() - radius);
         y <= std::min(m_map.height - 2, m_player.pos.y() + radius); ++y) {
        for (int x = std::max(1, m_player.pos.x() - radius);
             x <= std::min(m_map.width - 2, m_player.pos.x() + radius); ++x) {
            const QPoint p(x, y);
            if (dist2D(m_player.pos, p) > radius)
                continue;
            if (hasLineOfSight(m_player.pos, p)) {
                m_visible.insert(p);
                m_explored.insert(p);
            }
        }
    }
}

EnemyAI::State Game::tacticalState() const
{
    EnemyAI::State state;
    state.player = {m_player.pos, m_player.hp, m_player.attackPower(), EnemyRole::Melee};
    for (const Enemy &e : m_enemies) {
        if (e.hp <= 0)
            continue;
        state.enemies.append({e.pos, e.hp, e.atk, e.role});
    }
    return state;
}

QVector<QPoint> Game::candidateEnemyMoves(const Enemy &enemy) const
{
    QVector<QPoint> moves;
    QSet<QPoint> blocked;
    for (const Enemy &other : m_enemies) {
        if (other.id != enemy.id && other.hp > 0)
            blocked.insert(other.pos);
    }
    if (dist2D(enemy.pos, m_player.pos) == 1) {
        moves.append(m_player.pos);
        return moves;
    }
    if (enemy.role == EnemyRole::Ranged && dist2D(enemy.pos, m_player.pos) <= 3 &&
        hasLineOfSight(enemy.pos, m_player.pos)) {
        moves.append(m_player.pos); // 远程攻击
        return moves;
    }
    const QVector<QPoint> path = Pathfinding::findPath(m_map, enemy.pos, m_player.pos, blocked);
    if (path.isEmpty())
        return moves;
    const int steps = enemy.role == EnemyRole::Charger ? 2 : 1;
    for (int i = 0; i < std::min(static_cast<qsizetype>(steps), path.size()); ++i) {
        const QPoint p = path.at(i);
        if (p != m_player.pos && !blocked.contains(p))
            moves.append(p);
    }
    return moves;
}

int Game::scoreEnemyMove(const Enemy &enemy, const QPoint &dest) const
{
    EnemyAI::State state = tacticalState();
    int idx = -1;
    for (int i = 0; i < state.enemies.size(); ++i) {
        if (state.enemies[i].pos == enemy.pos) {
            idx = i;
            break;
        }
    }
    if (idx < 0)
        return INT_MAX;
    if (dest == m_player.pos) {
        state.player.hp -= state.enemies[idx].atk;
    } else {
        state.enemies[idx].pos = dest;
    }
    return EnemyAI::minimax(m_map, state, 2, INT_MIN, INT_MAX, false);
}

void Game::beginPlayerTurn()
{
    for (int &cd : m_player.cooldown) {
        if (cd > 0)
            --cd;
    }
    m_player.ap = m_player.maxAp;
    m_player.guard = 0;

    // 预告敌人下回合意图（与 enemyTurn 使用同一套决策）
    for (Enemy &enemy : m_enemies) {
        if (enemy.hp <= 0)
            continue;
        enemy.intent = Intent::None;
        enemy.intentValue = 0;
        if (enemy.slow > 0) {
            enemy.intent = Intent::None;
            continue;
        }
        const QVector<QPoint> moves = candidateEnemyMoves(enemy);
        if (moves.isEmpty())
            continue;
        QPoint best = moves.first();
        int bestScore = INT_MAX;
        for (const QPoint &candidate : moves) {
            const int score = scoreEnemyMove(enemy, candidate);
            if (score < bestScore) {
                bestScore = score;
                best = candidate;
            }
        }
        enemy.intentTarget = best;
        if (best == m_player.pos) {
            enemy.intent = enemy.role == EnemyRole::Ranged ? Intent::Skill : Intent::Attack;
            enemy.intentValue = enemy.atk;
        } else if (enemy.role == EnemyRole::Charger && dist2D(enemy.pos, best) > 1) {
            enemy.intent = Intent::Charge;
        } else {
            enemy.intent = Intent::Move;
        }
    }
}

void Game::endPlayerTurn()
{
    if (m_phase != GamePhase::Exploring)
        return;
    m_phase = GamePhase::EnemyTurn;
    enemyTurn();
    if (m_phase != GamePhase::EnemyTurn)
        return;
    ++m_turn;
    if (m_objective == FloorObjective::TimedEscape) {
        --m_turnsLeft;
        if (m_turnsLeft <= 0) {
            addLog(QStringLiteral("撤离时限已到，行动失败。"));
            finishGame(false);
            return;
        }
    }
    checkFloorClear();
    m_phase = GamePhase::Exploring;
    beginPlayerTurn();
}

void Game::enemyTurn()
{
    for (Enemy &enemy : m_enemies) {
        if (enemy.hp <= 0)
            continue;
        if (enemy.slow > 0) {
            --enemy.slow;
            continue;
        }
        const QVector<QPoint> moves = candidateEnemyMoves(enemy);
        if (moves.isEmpty())
            continue;
        QPoint best = moves.first();
        int bestScore = INT_MAX;
        for (const QPoint &candidate : moves) {
            const int score = scoreEnemyMove(enemy, candidate);
            if (score < bestScore) {
                bestScore = score;
                best = candidate;
            }
        }
        if (best == m_player.pos) {
            const QString verb = enemy.role == EnemyRole::Ranged ? QStringLiteral("远程攻击")
                                                                 : QStringLiteral("攻击");
            addLog(QStringLiteral("%1 %2你，造成 %3 点伤害").arg(enemy.name, verb).arg(enemy.atk));
            damagePlayer(enemy.atk, enemy.name);
            spawnHitEffects(m_player.pos, QString::number(-enemy.atk), QColor(220, 62, 68));
            if (m_phase == GamePhase::GameOver)
                return;
        } else {
            enemy.pos = best;
        }
        const Affixes aff = m_player.totalAffixes();
        if (aff.slow > 0 && dist2D(enemy.pos, m_player.pos) <= 2)
            enemy.slow = aff.slow;
    }
}

void Game::checkFloorClear()
{
    if (m_objective == FloorObjective::KillAll && m_enemies.isEmpty())
        addLog(QStringLiteral("本层敌人已全部清空，前往出口继续。"));
}

void Game::finishGame(bool won)
{
    m_phase = won ? GamePhase::Victory : GamePhase::GameOver;
    if (won) {
        ++m_meta.wins;
        m_meta.bestTurns = m_meta.bestTurns == 0 ? m_turn : std::min(m_meta.bestTurns, m_turn);
        addLog(QStringLiteral("你走出了地牢！共 %1 回合，击杀 %2 个敌人。").arg(m_turn).arg(m_kills));
    } else {
        addLog(QStringLiteral("你倒下了。止步第 %1 层，共 %2 回合。").arg(m_floor).arg(m_turn));
    }
    m_meta.totalKills += m_kills;
}

void Game::addLog(const QString &message)
{
    m_log.append(message);
    if (m_log.size() > 80)
        m_log.removeFirst();
}

void Game::spawnHitEffects(QPoint pos, const QString &text, const QColor &color)
{
    const QPointF center(pos.x() + 0.5, pos.y() + 0.5);
    for (int i = 0; i < 4; ++i) {
        const double angle = 0.8 * i + rollInt(m_rngState, 100) / 40.0;
        Particle *p = m_particles.acquire(center, std::cos(angle) * 0.08, std::sin(angle) * 0.08,
                                          12 + rollInt(m_rngState, 8), color);
        Q_UNUSED(p)
    }
    m_floatingTexts.acquire(center + QPointF(0, -0.2), text, color, 28);
}

void Game::updateEffects()
{
    QVector<Particle *> deadParticles;
    m_particles.forEachActive([&](Particle &p) {
        p.step();
        if (p.life <= 0)
            deadParticles.append(&p);
    });
    for (Particle *p : deadParticles)
        m_particles.release(p);

    QVector<FloatingText *> deadTexts;
    m_floatingTexts.forEachActive([&](FloatingText &t) {
        t.step();
        if (t.life <= 0)
            deadTexts.append(&t);
    });
    for (FloatingText *t : deadTexts)
        m_floatingTexts.release(t);
}

int Game::enemyAt(QPoint p) const
{
    for (int i = 0; i < m_enemies.size(); ++i) {
        if (m_enemies.at(i).hp > 0 && m_enemies.at(i).pos == p)
            return i;
    }
    return -1;
}

const Enemy *Game::enemyPtr(QPoint p) const
{
    const int idx = enemyAt(p);
    return idx < 0 ? nullptr : &m_enemies.at(idx);
}

const GroundItem *Game::groundItemAt(QPoint p) const
{
    for (const GroundItem &g : m_groundItems) {
        if (g.pos == p)
            return &g;
    }
    return nullptr;
}

QVector<QPoint> Game::previewPath(QPoint goal) const
{
    if (m_phase != GamePhase::Exploring)
        return {};
    QSet<QPoint> blocked;
    for (const Enemy &e : m_enemies) {
        if (e.hp > 0)
            blocked.insert(e.pos);
    }
    return Pathfinding::findPath(m_map, m_player.pos, goal, blocked);
}

int Game::previewDamage(QPoint enemyPos) const
{
    const Enemy *enemy = enemyPtr(enemyPos);
    if (!enemy)
        return 0;
    const Affixes aff = m_player.totalAffixes();
    const int base = std::max(1, m_player.attackPower() - enemy->def - aff.pierce);
    return qRound(base * (1.0 + aff.crit / 100.0));
}

QSet<QPoint> Game::dangerTiles() const
{
    QSet<QPoint> result;
    for (const Enemy &enemy : m_enemies) {
        if (enemy.hp <= 0 || !m_visible.contains(enemy.pos))
            continue;
        if (enemy.intent == Intent::Attack || enemy.intent == Intent::Skill ||
            enemy.intent == Intent::Charge) {
            if (m_map.inBounds(enemy.intentTarget))
                result.insert(enemy.intentTarget);
        }
    }
    return result;
}

void Game::stepPlayerTo(QPoint next)
{
    m_player.pos = next;
    recomputeVisibility();
    const Terrain terrain = m_map.at(next);
    if (terrain == Terrain::Door) {
        m_map.set(next, Terrain::Floor);
        addLog(QStringLiteral("推开了门。"));
    } else if (terrain == Terrain::Trap) {
        m_map.set(next, Terrain::Floor);
        const int trapDamage = 4 + m_floor;
        addLog(QStringLiteral("踩中陷阱，受到 %1 点伤害！").arg(trapDamage));
        damagePlayer(trapDamage, QStringLiteral("陷阱"));
        spawnHitEffects(next, QString::number(-trapDamage), QColor(255, 152, 0));
    }
    if (m_map.hasKey && !m_hasKey && next == m_map.keyPos) {
        m_hasKey = true;
        addLog(QStringLiteral("取得楼层钥匙！"));
        spawnHitEffects(next, QStringLiteral("KEY"), QColor(255, 213, 79));
    }
    if (groundItemAt(next))
        pickup();
}

bool Game::moveTo(QPoint goal)
{
    if (m_phase != GamePhase::Exploring || m_player.ap <= 0 || goal == m_player.pos)
        return false;
    const QVector<QPoint> path = previewPath(goal);
    if (path.isEmpty())
        return false;
    stepPlayerTo(path.first());
    --m_player.ap;
    if (m_phase == GamePhase::GameOver)
        return true;
    checkFloorClear();
    if (m_player.ap <= 0)
        endPlayerTurn();
    return true;
}

void Game::damageEnemy(Enemy &enemy, int amount, const QString &source)
{
    enemy.hp -= amount;
    addLog(QStringLiteral("%1 对 %2 造成 %3 点伤害").arg(source, enemy.name).arg(amount));
    spawnHitEffects(enemy.pos, QString::number(-amount), QColor(255, 213, 79));
    if (enemy.hp <= 0) {
        addLog(QStringLiteral("你击败了 %1！").arg(enemy.name));
        ++m_kills;
        if (rollInt(m_rngState, 100) < 30 && !groundItemAt(enemy.pos))
            spawnItem(enemy.pos);
    }
}

void Game::damagePlayer(int amount, const QString &source)
{
    const int effective = std::max(1, amount - m_player.defensePower() - m_player.guard);
    m_player.hp -= effective;
    addLog(QStringLiteral("%1 命中你，损失 %2 点生命").arg(source).arg(effective));
    if (m_player.hp <= 0) {
        m_player.hp = 0;
        finishGame(false);
    }
}

bool Game::attack(QPoint target)
{
    if (m_phase != GamePhase::Exploring || m_player.ap <= 0)
        return false;
    const int idx = enemyAt(target);
    if (idx < 0 || dist2D(m_player.pos, target) != 1)
        return false;

    const Affixes aff = m_player.totalAffixes();
    Enemy &enemy = m_enemies[idx];
    int damage = std::max(1, m_player.attackPower() - enemy.def - aff.pierce);
    const bool crit = rollInt(m_rngState, 100) < aff.crit;
    if (crit)
        damage = qRound(damage * 1.5);
    damageEnemy(enemy, damage, crit ? QStringLiteral("暴击") : QStringLiteral("你"));

    const int healed = qRound(damage * aff.lifesteal / 100.0);
    if (healed > 0 && m_player.hp < m_player.maxHp) {
        m_player.hp = std::min(m_player.maxHp, m_player.hp + healed);
        addLog(QStringLiteral("吸血回复 %1 点生命").arg(healed));
    }
    if (aff.splash > 0) {
        for (Enemy &other : m_enemies) {
            if (other.hp > 0 && other.id != enemy.id && dist2D(other.pos, enemy.pos) == 1)
                damageEnemy(other, aff.splash, QStringLiteral("溅射"));
        }
    }
    if (aff.slow > 0 && enemy.hp > 0)
        enemy.slow = aff.slow;

    m_enemies.erase(std::remove_if(m_enemies.begin(), m_enemies.end(),
                                   [](const Enemy &e) { return e.hp <= 0; }),
                    m_enemies.end());
    --m_player.ap;
    checkFloorClear();
    if (m_player.ap <= 0)
        endPlayerTurn();
    return true;
}

bool Game::defend()
{
    if (m_phase != GamePhase::Exploring)
        return false;
    m_player.guard = 4 + m_player.defensePower();
    addLog(QStringLiteral("摆出防御姿态，本回合减伤 %1 点。").arg(m_player.guard));
    endPlayerTurn();
    return true;
}

bool Game::waitTurn()
{
    if (m_phase != GamePhase::Exploring)
        return false;
    addLog(QStringLiteral("原地等待一回合。"));
    endPlayerTurn();
    return true;
}

bool Game::useSkill(SkillId skill, QPoint target)
{
    if (m_phase != GamePhase::Exploring)
        return false;
    const int idx = static_cast<int>(skill);
    if (idx < 0 || idx >= 4 || m_player.cooldown[idx] > 0)
        return false;
    const int cost = (skill == SkillId::Push) ? 1 : 2;
    if (m_player.ap < cost)
        return false;

    const Affixes aff = m_player.totalAffixes();
    switch (skill) {
    case SkillId::Push: {
        const int enemyIdx = enemyAt(target);
        if (enemyIdx < 0 || dist2D(m_player.pos, target) > 2)
            return false;
        Enemy &enemy = m_enemies[enemyIdx];
        const int damage = std::max(1, m_player.attackPower() - enemy.def - aff.pierce);
        damageEnemy(enemy, damage, QStringLiteral("冲击"));
        const QPoint pushed(target.x() + (target.x() - m_player.pos.x()),
                            target.y() + (target.y() - m_player.pos.y()));
        if (enemy.hp > 0 && m_map.isWalkable(pushed) && enemyAt(pushed) < 0 &&
            pushed != m_player.pos)
            enemy.pos = pushed;
        break;
    }
    case SkillId::Blast: {
        if (!m_map.inBounds(target) || dist2D(m_player.pos, target) > 3)
            return false;
        const int damage = std::max(2, m_player.attackPower() - aff.pierce + 2);
        addLog(QStringLiteral("释放范围震荡！"));
        for (Enemy &e : m_enemies) {
            if (e.hp > 0 && dist2D(e.pos, target) <= 1)
                damageEnemy(e, damage, QStringLiteral("震荡"));
        }
        spawnHitEffects(target, QStringLiteral("BOOM"), QColor(255, 112, 67));
        break;
    }
    case SkillId::Dash: {
        const QVector<QPoint> path = Pathfinding::findPath(m_map, m_player.pos, target);
        if (path.isEmpty() || path.size() > 4 || enemyAt(target) >= 0)
            return false;
        for (const QPoint &step : path) {
            if (enemyAt(step) >= 0)
                return false;
        }
        for (const QPoint &step : path)
            stepPlayerTo(step);
        m_player.guard += 2;
        addLog(QStringLiteral("疾风冲刺，获得 2 点护盾。"));
        break;
    }
    case SkillId::Heal: {
        const int heal = 18 + m_floor * 2;
        m_player.hp = std::min(m_player.maxHp, m_player.hp + heal);
        addLog(QStringLiteral("使用治疗术，回复 %1 点生命。").arg(heal));
        spawnHitEffects(m_player.pos, QStringLiteral("+%1").arg(heal), QColor(76, 175, 80));
        break;
    }
    }

    m_enemies.erase(std::remove_if(m_enemies.begin(), m_enemies.end(),
                                   [](const Enemy &e) { return e.hp <= 0; }),
                    m_enemies.end());
    m_player.cooldown[idx] = 2 + idx;
    m_player.ap -= cost;
    checkFloorClear();
    if (m_phase == GamePhase::Exploring && m_player.ap <= 0)
        endPlayerTurn();
    return true;
}

bool Game::pickup()
{
    for (int i = 0; i < m_groundItems.size(); ++i) {
        if (m_groundItems.at(i).pos != m_player.pos)
            continue;
        if (m_player.inventory.size() >= 8) {
            addLog(QStringLiteral("背包已满，捡不起来。"));
            return false;
        }
        const Item item = m_groundItems.at(i).item;
        m_player.inventory.append(item);
        m_groundItems.removeAt(i);
        addLog(QStringLiteral("捡到了 %1（%2）").arg(item.name, item.describe()));
        if (m_objective == FloorObjective::FindKey && m_map.at(m_player.pos) == Terrain::Floor &&
            m_map.keyPos == m_player.pos && !m_hasKey) {
            m_hasKey = true;
            addLog(QStringLiteral("取得楼层钥匙！"));
        }
        return true;
    }
    return false;
}

bool Game::breakWall(QPoint target)
{
    if (m_phase != GamePhase::Exploring || m_player.ap <= 0 ||
        dist2D(m_player.pos, target) != 1 || m_map.at(target) != Terrain::BreakableWall)
        return false;
    m_map.set(target, Terrain::Floor);
    recomputeVisibility();
    --m_player.ap;
    addLog(QStringLiteral("击碎了可破坏墙壁，开辟捷径。"));
    if (m_player.ap <= 0)
        endPlayerTurn();
    return true;
}

bool Game::useItem(int index)
{
    if (m_phase != GamePhase::Exploring || index < 0 || index >= m_player.inventory.size())
        return false;
    const Item item = m_player.inventory.at(index);
    switch (item.kind) {
    case ItemKind::Potion: {
        if (m_player.hp >= m_player.maxHp) {
            addLog(QStringLiteral("生命值已满，先不喝。"));
            return false;
        }
        m_player.hp = std::min(m_player.maxHp, m_player.hp + item.heal);
        addLog(QStringLiteral("喝下 %1，回复 %2 点生命。").arg(item.name).arg(item.heal));
        break;
    }
    case ItemKind::Weapon: {
        if (item.atk <= m_player.weapon.atk) {
            addLog(QStringLiteral("不如手上的武器，没有换。"));
            return false;
        }
        if (m_player.weapon.atk > 0)
            m_player.inventory.append(m_player.weapon);
        m_player.weapon = item;
        addLog(QStringLiteral("换上了 %1（%2）").arg(item.name, item.describe()));
        break;
    }
    case ItemKind::Armor: {
        if (item.def <= m_player.armor.def) {
            addLog(QStringLiteral("不如身上的护甲，没有换。"));
            return false;
        }
        if (m_player.armor.def > 0)
            m_player.inventory.append(m_player.armor);
        m_player.armor = item;
        addLog(QStringLiteral("装备了 %1（%2）").arg(item.name, item.describe()));
        break;
    }
    case ItemKind::Scroll: {
        m_player.maxAp += item.affixes.maxAp;
        m_player.ap += item.affixes.maxAp;
        addLog(QStringLiteral("使用强化卷轴，行动点上限 +%1。").arg(item.affixes.maxAp));
        break;
    }
    case ItemKind::Relic:
        m_player.relics.append(item);
        addLog(QStringLiteral("激活遗物 %1（%2）").arg(item.name, item.describe()));
        break;
    }
    m_player.inventory.removeAt(index);
    return true;
}

bool Game::descend()
{
    if (m_phase != GamePhase::Exploring || m_player.pos != m_map.exit)
        return false;
    if (m_objective == FloorObjective::KillAll && !m_enemies.isEmpty()) {
        addLog(QStringLiteral("还有敌人未清空，无法进入下一层。"));
        return false;
    }
    if (m_objective == FloorObjective::FindKey && !m_hasKey) {
        addLog(QStringLiteral("需要先找到钥匙。"));
        return false;
    }
    if (m_floor >= kMaxFloor) {
        finishGame(true);
        return true;
    }
    m_upgradeChoices.clear();
    for (int i = 0; i < 3; ++i)
        m_upgradeChoices.append(ItemFactory::upgradeChoice(i + rollInt(m_rngState, 6), m_floor));
    m_phase = GamePhase::UpgradeChoice;
    addLog(QStringLiteral("选择一项强化后进入下一层。"));
    return true;
}

bool Game::chooseUpgrade(int index)
{
    if (m_phase != GamePhase::UpgradeChoice || index < 0 || index >= m_upgradeChoices.size())
        return false;
    const Item relic = m_upgradeChoices.at(index);
    m_player.relics.append(relic);
    const Affixes aff = relic.affixes;
    m_player.maxHp += aff.maxHp;
    m_player.hp = std::min(m_player.maxHp, m_player.hp + std::max(0, aff.maxHp));
    m_player.maxAp += aff.maxAp;
    addLog(QStringLiteral("获得强化：%1（%2）").arg(relic.name, relic.describe()));
    enterFloor(m_floor + 1);
    m_phase = GamePhase::Exploring;
    return true;
}

void Game::loadMeta(const QByteArray &data)
{
    QJsonParseError err;
    const QJsonDocument doc = QJsonDocument::fromJson(data, &err);
    if (err.error != QJsonParseError::NoError || !doc.isObject())
        return;
    const QJsonObject obj = doc.object();
    m_meta.runs = obj.value(QStringLiteral("runs")).toInt();
    m_meta.wins = obj.value(QStringLiteral("wins")).toInt();
    m_meta.deepestFloor = obj.value(QStringLiteral("deepestFloor")).toInt();
    m_meta.totalKills = obj.value(QStringLiteral("totalKills")).toInt();
    m_meta.bestTurns = obj.value(QStringLiteral("bestTurns")).toInt();
    m_meta.recentSeeds.clear();
    const QJsonArray seeds = obj.value(QStringLiteral("recentSeeds")).toArray();
    for (const QJsonValue &v : seeds)
        m_meta.recentSeeds.append(static_cast<quint32>(v.toInt()));
}

QByteArray Game::metaToJson() const
{
    QJsonObject obj;
    obj[QStringLiteral("runs")] = m_meta.runs;
    obj[QStringLiteral("wins")] = m_meta.wins;
    obj[QStringLiteral("deepestFloor")] = m_meta.deepestFloor;
    obj[QStringLiteral("totalKills")] = m_meta.totalKills;
    obj[QStringLiteral("bestTurns")] = m_meta.bestTurns;
    QJsonArray seeds;
    for (quint32 s : m_meta.recentSeeds)
        seeds.append(static_cast<int>(s));
    obj[QStringLiteral("recentSeeds")] = seeds;
    return QJsonDocument(obj).toJson(QJsonDocument::Compact);
}

QByteArray Game::toJson() const
{
    QJsonObject root;
    root[QStringLiteral("version")] = 2;
    root[QStringLiteral("seed")] = static_cast<int>(m_seed);
    root[QStringLiteral("rngState")] = static_cast<int>(m_rngState);
    root[QStringLiteral("floor")] = m_floor;
    root[QStringLiteral("turn")] = m_turn;
    root[QStringLiteral("kills")] = m_kills;
    root[QStringLiteral("nextEnemyId")] = m_nextEnemyId;
    root[QStringLiteral("phase")] = static_cast<int>(m_phase);
    root[QStringLiteral("objective")] = static_cast<int>(m_objective);
    root[QStringLiteral("turnsLeft")] = m_turnsLeft;
    root[QStringLiteral("hasKey")] = m_hasKey;

    QJsonObject p;
    p[QStringLiteral("x")] = m_player.pos.x();
    p[QStringLiteral("y")] = m_player.pos.y();
    p[QStringLiteral("hp")] = m_player.hp;
    p[QStringLiteral("maxHp")] = m_player.maxHp;
    p[QStringLiteral("atk")] = m_player.atk;
    p[QStringLiteral("def")] = m_player.def;
    p[QStringLiteral("ap")] = m_player.ap;
    p[QStringLiteral("maxAp")] = m_player.maxAp;
    QJsonArray cd;
    for (int c : m_player.cooldown)
        cd.append(c);
    p[QStringLiteral("cooldown")] = cd;
    auto itemArray = [](const QVector<Item> &list) {
        QJsonArray arr;
        for (const Item &item : list) {
            QJsonObject o;
            o[QStringLiteral("name")] = item.name;
            o[QStringLiteral("kind")] = static_cast<int>(item.kind);
            o[QStringLiteral("atk")] = item.atk;
            o[QStringLiteral("def")] = item.def;
            o[QStringLiteral("heal")] = item.heal;
            o[QStringLiteral("crit")] = item.affixes.crit;
            o[QStringLiteral("lifesteal")] = item.affixes.lifesteal;
            o[QStringLiteral("splash")] = item.affixes.splash;
            o[QStringLiteral("slow")] = item.affixes.slow;
            o[QStringLiteral("pierce")] = item.affixes.pierce;
            o[QStringLiteral("maxHp")] = item.affixes.maxHp;
            o[QStringLiteral("maxAp")] = item.affixes.maxAp;
            arr.append(o);
        }
        return arr;
    };
    p[QStringLiteral("inventory")] = itemArray(m_player.inventory);
    p[QStringLiteral("weapon")] = itemArray({m_player.weapon});
    p[QStringLiteral("armor")] = itemArray({m_player.armor});
    p[QStringLiteral("relics")] = itemArray(m_player.relics);
    root[QStringLiteral("player")] = p;

    QJsonObject mapObj;
    mapObj[QStringLiteral("width")] = m_map.width;
    mapObj[QStringLiteral("height")] = m_map.height;
    mapObj[QStringLiteral("seed")] = static_cast<int>(m_map.seed);
    mapObj[QStringLiteral("iterations")] = m_map.iterations;
    mapObj[QStringLiteral("spawnX")] = m_map.spawn.x();
    mapObj[QStringLiteral("spawnY")] = m_map.spawn.y();
    mapObj[QStringLiteral("exitX")] = m_map.exit.x();
    mapObj[QStringLiteral("exitY")] = m_map.exit.y();
    mapObj[QStringLiteral("keyX")] = m_map.keyPos.x();
    mapObj[QStringLiteral("keyY")] = m_map.keyPos.y();
    mapObj[QStringLiteral("hasKey")] = m_map.hasKey;
    mapObj[QStringLiteral("trapDamage")] = m_map.trapDamage;
    QJsonArray terrain;
    for (Terrain t : m_map.terrain)
        terrain.append(static_cast<int>(t));
    mapObj[QStringLiteral("terrain")] = terrain;
    root[QStringLiteral("map")] = mapObj;

    QJsonArray enemies;
    for (const Enemy &e : m_enemies) {
        QJsonObject o;
        o[QStringLiteral("id")] = e.id;
        o[QStringLiteral("name")] = e.name;
        o[QStringLiteral("role")] = static_cast<int>(e.role);
        o[QStringLiteral("x")] = e.pos.x();
        o[QStringLiteral("y")] = e.pos.y();
        o[QStringLiteral("hp")] = e.hp;
        o[QStringLiteral("maxHp")] = e.maxHp;
        o[QStringLiteral("atk")] = e.atk;
        o[QStringLiteral("def")] = e.def;
        o[QStringLiteral("slow")] = e.slow;
        enemies.append(o);
    }
    root[QStringLiteral("enemies")] = enemies;

    QJsonArray ground;
    for (const GroundItem &g : m_groundItems) {
        QJsonObject o;
        o[QStringLiteral("x")] = g.pos.x();
        o[QStringLiteral("y")] = g.pos.y();
        o[QStringLiteral("item")] = itemArray({g.item}).at(0);
        ground.append(o);
    }
    root[QStringLiteral("groundItems")] = ground;

    QJsonArray explored;
    for (const QPoint &pt : m_explored)
        explored.append(pt.y() * m_map.width + pt.x());
    root[QStringLiteral("explored")] = explored;

    root[QStringLiteral("upgradeChoices")] = itemArray(m_upgradeChoices);

    QJsonArray log;
    for (const QString &line : m_log)
        log.append(line);
    root[QStringLiteral("log")] = log;
    return QJsonDocument(root).toJson(QJsonDocument::Compact);
}

QString Game::fromJson(const QByteArray &data)
{
    QJsonParseError err;
    const QJsonDocument doc = QJsonDocument::fromJson(data, &err);
    if (err.error != QJsonParseError::NoError || !doc.isObject())
        return QStringLiteral("存档文件损坏（JSON 解析失败）。");
    const QJsonObject root = doc.object();
    if (root.value(QStringLiteral("version")).toInt() != 2)
        return QStringLiteral("存档版本不兼容。");

    const QJsonObject mapObj = root.value(QStringLiteral("map")).toObject();
    const int w = mapObj.value(QStringLiteral("width")).toInt();
    const int h = mapObj.value(QStringLiteral("height")).toInt();
    const QJsonArray terrain = mapObj.value(QStringLiteral("terrain")).toArray();
    if (w < 10 || h < 10 || terrain.size() != w * h)
        return QStringLiteral("存档里的地图数据不完整。");

    m_seed = static_cast<quint32>(root.value(QStringLiteral("seed")).toInt());
    m_rngState = static_cast<quint32>(root.value(QStringLiteral("rngState")).toInt());
    m_floor = root.value(QStringLiteral("floor")).toInt();
    m_turn = root.value(QStringLiteral("turn")).toInt();
    m_kills = root.value(QStringLiteral("kills")).toInt();
    m_nextEnemyId = root.value(QStringLiteral("nextEnemyId")).toInt();
    m_phase = static_cast<GamePhase>(root.value(QStringLiteral("phase")).toInt());
    m_objective = static_cast<FloorObjective>(root.value(QStringLiteral("objective")).toInt());
    m_turnsLeft = root.value(QStringLiteral("turnsLeft")).toInt();
    m_hasKey = root.value(QStringLiteral("hasKey")).toBool();

    m_map = DungeonMap();
    m_map.width = w;
    m_map.height = h;
    m_map.seed = static_cast<quint32>(mapObj.value(QStringLiteral("seed")).toInt());
    m_map.iterations = mapObj.value(QStringLiteral("iterations")).toInt();
    m_map.spawn = QPoint(mapObj.value(QStringLiteral("spawnX")).toInt(),
                         mapObj.value(QStringLiteral("spawnY")).toInt());
    m_map.exit = QPoint(mapObj.value(QStringLiteral("exitX")).toInt(),
                        mapObj.value(QStringLiteral("exitY")).toInt());
    m_map.keyPos = QPoint(mapObj.value(QStringLiteral("keyX")).toInt(),
                          mapObj.value(QStringLiteral("keyY")).toInt());
    m_map.hasKey = mapObj.value(QStringLiteral("hasKey")).toBool();
    m_map.trapDamage = mapObj.value(QStringLiteral("trapDamage")).toInt(4);
    m_map.terrain.reserve(w * h);
    for (const QJsonValue &v : terrain)
        m_map.terrain.append(static_cast<Terrain>(v.toInt()));

    auto readItem = [](const QJsonObject &o) {
        Item item;
        item.name = o.value(QStringLiteral("name")).toString();
        item.kind = static_cast<ItemKind>(o.value(QStringLiteral("kind")).toInt());
        item.atk = o.value(QStringLiteral("atk")).toInt();
        item.def = o.value(QStringLiteral("def")).toInt();
        item.heal = o.value(QStringLiteral("heal")).toInt();
        item.affixes.crit = o.value(QStringLiteral("crit")).toInt();
        item.affixes.lifesteal = o.value(QStringLiteral("lifesteal")).toInt();
        item.affixes.splash = o.value(QStringLiteral("splash")).toInt();
        item.affixes.slow = o.value(QStringLiteral("slow")).toInt();
        item.affixes.pierce = o.value(QStringLiteral("pierce")).toInt();
        item.affixes.maxHp = o.value(QStringLiteral("maxHp")).toInt();
        item.affixes.maxAp = o.value(QStringLiteral("maxAp")).toInt();
        return item;
    };
    const QJsonObject p = root.value(QStringLiteral("player")).toObject();
    m_player = Player();
    m_player.pos = QPoint(p.value(QStringLiteral("x")).toInt(), p.value(QStringLiteral("y")).toInt());
    m_player.hp = p.value(QStringLiteral("hp")).toInt();
    m_player.maxHp = p.value(QStringLiteral("maxHp")).toInt();
    m_player.atk = p.value(QStringLiteral("atk")).toInt();
    m_player.def = p.value(QStringLiteral("def")).toInt();
    m_player.ap = p.value(QStringLiteral("ap")).toInt();
    m_player.maxAp = p.value(QStringLiteral("maxAp")).toInt();
    const QJsonArray cd = p.value(QStringLiteral("cooldown")).toArray();
    for (int i = 0; i < 4 && i < cd.size(); ++i)
        m_player.cooldown[i] = cd.at(i).toInt();
    m_player.inventory.clear();
    for (const QJsonValue &v : p.value(QStringLiteral("inventory")).toArray())
        m_player.inventory.append(readItem(v.toObject()));
    const QJsonArray weapon = p.value(QStringLiteral("weapon")).toArray();
    if (!weapon.isEmpty())
        m_player.weapon = readItem(weapon.at(0).toObject());
    const QJsonArray armor = p.value(QStringLiteral("armor")).toArray();
    if (!armor.isEmpty())
        m_player.armor = readItem(armor.at(0).toObject());
    m_player.relics.clear();
    for (const QJsonValue &v : p.value(QStringLiteral("relics")).toArray())
        m_player.relics.append(readItem(v.toObject()));
    m_upgradeChoices.clear();
    for (const QJsonValue &v : root.value(QStringLiteral("upgradeChoices")).toArray())
        m_upgradeChoices.append(readItem(v.toObject()));

    m_enemies.clear();
    for (const QJsonValue &v : root.value(QStringLiteral("enemies")).toArray()) {
        const QJsonObject o = v.toObject();
        Enemy e;
        e.id = o.value(QStringLiteral("id")).toInt();
        e.name = o.value(QStringLiteral("name")).toString();
        e.role = static_cast<EnemyRole>(o.value(QStringLiteral("role")).toInt());
        e.pos = QPoint(o.value(QStringLiteral("x")).toInt(), o.value(QStringLiteral("y")).toInt());
        e.hp = o.value(QStringLiteral("hp")).toInt();
        e.maxHp = o.value(QStringLiteral("maxHp")).toInt();
        e.atk = o.value(QStringLiteral("atk")).toInt();
        e.def = o.value(QStringLiteral("def")).toInt();
        e.slow = o.value(QStringLiteral("slow")).toInt();
        m_enemies.append(e);
    }
    m_groundItems.clear();
    for (const QJsonValue &v : root.value(QStringLiteral("groundItems")).toArray()) {
        const QJsonObject o = v.toObject();
        m_groundItems.append({QPoint(o.value(QStringLiteral("x")).toInt(),
                                     o.value(QStringLiteral("y")).toInt()),
                              readItem(o.value(QStringLiteral("item")).toObject())});
    }
    m_explored.clear();
    for (const QJsonValue &v : root.value(QStringLiteral("explored")).toArray()) {
        const int idx = v.toInt();
        m_explored.insert(QPoint(idx % w, idx / w));
    }
    m_log.clear();
    for (const QJsonValue &v : root.value(QStringLiteral("log")).toArray())
        m_log.append(v.toString());

    m_particles.clear();
    m_floatingTexts.clear();
    m_visible.clear();
    recomputeVisibility();
    if (m_phase == GamePhase::Exploring)
        beginPlayerTurn();
    return {};
}
