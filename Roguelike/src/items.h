#pragma once

#include <QString>

enum class ItemKind : unsigned char { Potion, Weapon, Armor, Scroll, Relic };

struct Affixes {
    int crit = 0;      // 暴击率 %
    int lifesteal = 0; // 吸血 %
    int splash = 0;    // 溅射伤害
    int slow = 0;      // 减速回合
    int pierce = 0;    // 无视防御
    int maxHp = 0;
    int maxAp = 0;
};

struct Item {
    QString name;
    ItemKind kind = ItemKind::Potion;
    int atk = 0;
    int def = 0;
    int heal = 0;
    Affixes affixes;

    QString describe() const;
};

quint32 nextRandom(quint32 &state);

class ItemFactory {
public:
    static Item generate(int floor, quint32 &state);
    static Item upgradeChoice(int index, int floor);
};
