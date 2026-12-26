#include "items.h"

#include <QStringList>

quint32 nextRandom(quint32 &state)
{
    state = state * 1664525u + 1013904223u;
    return state;
}

QString Item::describe() const
{
    QStringList parts;
    switch (kind) {
    case ItemKind::Potion:
        parts << QStringLiteral("药水");
        break;
    case ItemKind::Weapon:
        parts << QStringLiteral("武器");
        break;
    case ItemKind::Armor:
        parts << QStringLiteral("护甲");
        break;
    case ItemKind::Scroll:
        parts << QStringLiteral("卷轴");
        break;
    case ItemKind::Relic:
        parts << QStringLiteral("遗物");
        break;
    }
    if (atk > 0)
        parts << QStringLiteral("攻+%1").arg(atk);
    if (def > 0)
        parts << QStringLiteral("防+%1").arg(def);
    if (heal > 0)
        parts << QStringLiteral("回复%1").arg(heal);
    const Affixes &a = affixes;
    if (a.crit > 0)
        parts << QStringLiteral("暴击%1%%").arg(a.crit);
    if (a.lifesteal > 0)
        parts << QStringLiteral("吸血%1%%").arg(a.lifesteal);
    if (a.splash > 0)
        parts << QStringLiteral("溅射%1").arg(a.splash);
    if (a.slow > 0)
        parts << QStringLiteral("减速%1回合").arg(a.slow);
    if (a.pierce > 0)
        parts << QStringLiteral("破防%1").arg(a.pierce);
    if (a.maxHp > 0)
        parts << QStringLiteral("生命上限+%1").arg(a.maxHp);
    if (a.maxAp > 0)
        parts << QStringLiteral("行动点+%1").arg(a.maxAp);
    return parts.join(QStringLiteral(" "));
}

Item ItemFactory::generate(int floor, quint32 &state)
{
    const int roll = static_cast<int>(nextRandom(state) % 100);
    Item item;
    if (roll < 30) {
        item.kind = ItemKind::Potion;
        item.name = QStringLiteral("治疗药水");
        item.heal = 12 + floor * 3;
    } else if (roll < 55) {
        item.kind = ItemKind::Weapon;
        item.name = QStringLiteral("武器");
        item.atk = 3 + floor + static_cast<int>(nextRandom(state) % 3);
        if (nextRandom(state) % 3 == 0)
            item.affixes.crit = 10 + static_cast<int>(nextRandom(state) % 16);
        if (nextRandom(state) % 4 == 0)
            item.affixes.lifesteal = 10 + static_cast<int>(nextRandom(state) % 11);
        if (nextRandom(state) % 4 == 0)
            item.affixes.splash = 2 + floor;
    } else if (roll < 80) {
        item.kind = ItemKind::Armor;
        item.name = QStringLiteral("护甲");
        item.def = 2 + floor / 2 + static_cast<int>(nextRandom(state) % 2);
        if (nextRandom(state) % 3 == 0)
            item.affixes.maxHp = 8 + floor * 2;
    } else {
        item.kind = ItemKind::Scroll;
        item.name = QStringLiteral("强化卷轴");
        item.affixes.maxAp = 1;
    }
    return item;
}

Item ItemFactory::upgradeChoice(int index, int floor)
{
    Item item;
    item.kind = ItemKind::Relic;
    switch (index % 6) {
    case 0:
        item.name = QStringLiteral("巨人之心");
        item.affixes.maxHp = 16 + floor * 2;
        break;
    case 1:
        item.name = QStringLiteral("猎手之眼");
        item.affixes.crit = 20;
        break;
    case 2:
        item.name = QStringLiteral("吸血獠牙");
        item.affixes.lifesteal = 25;
        break;
    case 3:
        item.name = QStringLiteral("疾风护符");
        item.affixes.maxAp = 1;
        break;
    case 4:
        item.name = QStringLiteral("震荡核心");
        item.affixes.splash = 4 + floor;
        break;
    case 5:
        item.name = QStringLiteral("寒霜印记");
        item.affixes.slow = 2;
        item.affixes.pierce = 2;
        break;
    }
    return item;
}
