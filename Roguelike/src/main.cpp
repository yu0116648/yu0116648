#include "game.h"
#include "items.h"
#include "mapview.h"

#include <QApplication>
#include <QDir>
#include <QFont>
#include <QFrame>
#include <QGroupBox>
#include <QHBoxLayout>
#include <QLabel>
#include <QListWidget>
#include <QMessageBox>
#include <QPushButton>
#include <QRandomGenerator>
#include <QSaveFile>
#include <QScrollArea>
#include <QShortcut>
#include <QSpinBox>
#include <QStandardPaths>
#include <QTabWidget>
#include <QTextCursor>
#include <QTextEdit>
#include <QTimer>
#include <QVBoxLayout>

#include <algorithm>
#include <cmath>

namespace {

QString terrainName(Terrain t)
{
    switch (t) {
    case Terrain::Wall:
        return QStringLiteral("石墙");
    case Terrain::Floor:
        return QStringLiteral("地板");
    case Terrain::Spawn:
        return QStringLiteral("出生点");
    case Terrain::Exit:
        return QStringLiteral("出口");
    case Terrain::Door:
        return QStringLiteral("木门");
    case Terrain::Trap:
        return QStringLiteral("陷阱");
    case Terrain::BreakableWall:
        return QStringLiteral("可破坏墙");
    }
    return {};
}

QString roleName(EnemyRole role)
{
    switch (role) {
    case EnemyRole::Melee:
        return QStringLiteral("近战");
    case EnemyRole::Ranged:
        return QStringLiteral("远程");
    case EnemyRole::Charger:
        return QStringLiteral("冲锋");
    case EnemyRole::Support:
        return QStringLiteral("辅助");
    }
    return {};
}

QString intentName(const Enemy &e)
{
    switch (e.intent) {
    case Intent::Attack:
        return QStringLiteral("近战攻击 %1").arg(e.intentValue);
    case Intent::Skill:
        return QStringLiteral("远程打击 %1").arg(e.intentValue);
    case Intent::Charge:
        return QStringLiteral("冲锋逼近");
    case Intent::Move:
        return QStringLiteral("移动");
    case Intent::None:
        return QStringLiteral("被减速，无法行动");
    }
    return {};
}

QString dataPath(const QString &fileName)
{
    const QString dir =
        QStandardPaths::writableLocation(QStandardPaths::AppDataLocation) + QStringLiteral("/roguelike");
    QDir().mkpath(dir);
    return dir + QLatin1Char('/') + fileName;
}

} // namespace

class GameWindow : public QWidget {
public:
    explicit GameWindow(QWidget *parent = nullptr)
        : QWidget(parent)
        , m_game(1)
    {
        setWindowTitle(QStringLiteral("Roguelike 地牢策略 · 意图／构筑／迷雾"));
        resize(1280, 800);

        loadMeta();
        m_game.loadMeta(m_metaBytes);

        m_seedSpin = new QSpinBox(this);
        m_seedSpin->setRange(0, 999999999);
        m_seedSpin->setValue(static_cast<int>(m_game.meta().recentSeeds.isEmpty()
                                                  ? 2026u
                                                  : m_game.meta().recentSeeds.first()));
        auto *newGameButton = new QPushButton(QStringLiteral("新游戏"), this);
        auto *randomSeedButton = new QPushButton(QStringLiteral("随机种子"), this);
        auto *saveButton = new QPushButton(QStringLiteral("存档"), this);
        auto *loadButton = new QPushButton(QStringLiteral("读档"), this);
        m_metaLabel = new QLabel(this);

        auto *top = new QHBoxLayout;
        top->addWidget(new QLabel(QStringLiteral("种子："), this));
        top->addWidget(m_seedSpin);
        top->addWidget(newGameButton);
        top->addWidget(randomSeedButton);
        top->addStretch(1);
        top->addWidget(m_metaLabel);
        top->addWidget(saveButton);
        top->addWidget(loadButton);

        m_hudLabel = new QLabel(this);
        m_hudLabel->setWordWrap(true);
        m_hudLabel->setStyleSheet(QStringLiteral(
            "QLabel { background:#20293a; color:#e6edf7; padding:8px; border-radius:4px; }"));

        auto *skillLayout = new QHBoxLayout;
        const QStringList skillNames = {QStringLiteral("1 冲击"), QStringLiteral("2 震荡"),
                                        QStringLiteral("3 疾冲"), QStringLiteral("4 治疗")};
        for (int i = 0; i < 4; ++i) {
            auto *button = new QPushButton(skillNames.at(i), this);
            m_skillButtons.append(button);
            skillLayout->addWidget(button);
            connect(button, &QPushButton::clicked, this, [this, i]() { toggleSkill(i); });
        }
        auto *defendButton = new QPushButton(QStringLiteral("防御 (D)"), this);
        auto *waitButton = new QPushButton(QStringLiteral("等待 (空格)"), this);
        auto *pickupButton = new QPushButton(QStringLiteral("拾取 (G)"), this);
        auto *descendButton = new QPushButton(QStringLiteral("下一层 (Enter)"), this);
        skillLayout->addStretch(1);
        skillLayout->addWidget(defendButton);
        skillLayout->addWidget(waitButton);
        skillLayout->addWidget(pickupButton);
        skillLayout->addWidget(descendButton);

        m_mapView = new MapView(this);
        auto *scroll = new QScrollArea(this);
        scroll->setWidgetResizable(true);
        scroll->setWidget(m_mapView);
        scroll->setAlignment(Qt::AlignCenter);

        m_inventoryList = new QListWidget(this);
        m_inventoryList->setToolTip(QStringLiteral("双击道具使用或装备"));
        m_logView = new QTextEdit(this);
        m_logView->setReadOnly(true);

        m_upgradeBox = new QGroupBox(QStringLiteral("楼层强化 · 三选一"), this);
        m_upgradeLayout = new QVBoxLayout(m_upgradeBox);

        m_sideTabs = new QTabWidget(this);
        auto *sideTabs = m_sideTabs;
        sideTabs->addTab(m_inventoryList, QStringLiteral("背包 / 装备"));
        sideTabs->addTab(m_logView, QStringLiteral("战斗日志"));
        sideTabs->addTab(m_upgradeBox, QStringLiteral("强化选择"));
        sideTabs->setFixedWidth(320);

        auto *center = new QHBoxLayout;
        center->addWidget(scroll, 1);
        center->addWidget(sideTabs);

        m_hoverLabel = new QLabel(this);
        m_hoverLabel->setWordWrap(true);
        auto *legend = new QLabel(
            QStringLiteral("<span style='color:#3ab2d6'>●</span> 玩家 &nbsp; "
                           "<span style='color:#dc3e44'>●</span> 近战 &nbsp; "
                           "<span style='color:#f48f32'>●</span> 远程 &nbsp; "
                           "<span style='color:#ab47bc'>●</span> 冲锋 &nbsp; "
                           "<span style='color:#43a084'>●</span> 辅助 &nbsp; "
                           "<span style='color:#ffb300'>■</span> 出口 &nbsp; "
                           "<span style='color:#ce603a'>■</span> 陷阱 &nbsp; "
                           "<span style='color:#ffd54f'>●</span> 钥匙 &nbsp; "
                           "<span style='color:#56d6d6'>●</span> 路径预览 &nbsp; "
                           "<span style='color:#dc3e44'>■</span> 危险格"),
            this);

        auto *root = new QVBoxLayout(this);
        root->addLayout(top);
        root->addWidget(m_hudLabel);
        root->addLayout(skillLayout);
        root->addLayout(center, 1);
        root->addWidget(m_hoverLabel);
        root->addWidget(legend);

        connect(newGameButton, &QPushButton::clicked, this, &GameWindow::startNewGame);
        connect(randomSeedButton, &QPushButton::clicked, this, [this]() {
            m_seedSpin->setValue(QRandomGenerator::global()->bounded(1000000));
            startNewGame();
        });
        connect(saveButton, &QPushButton::clicked, this, &GameWindow::saveGame);
        connect(loadButton, &QPushButton::clicked, this, &GameWindow::loadGame);
        connect(defendButton, &QPushButton::clicked, this, [this]() {
            m_activeSkill = -1;
            m_game.defend();
            refresh();
        });
        connect(waitButton, &QPushButton::clicked, this, [this]() {
            m_activeSkill = -1;
            m_game.waitTurn();
            refresh();
        });
        connect(pickupButton, &QPushButton::clicked, this, [this]() {
            m_game.pickup();
            refresh();
        });
        connect(descendButton, &QPushButton::clicked, this, [this]() {
            m_game.descend();
            refresh();
        });
        connect(m_inventoryList, &QListWidget::itemDoubleClicked, this, [this](QListWidgetItem *) {
            m_game.useItem(m_inventoryList->currentRow());
            refresh();
        });
        connect(m_mapView, &MapView::tileClicked, this, &GameWindow::onTileClicked);
        connect(m_mapView, &MapView::tileHovered, this, &GameWindow::onTileHovered);

        auto bindShortcut = [this](const QKeySequence &seq, auto fn) {
            auto *shortcut = new QShortcut(seq, this);
            connect(shortcut, &QShortcut::activated, this, fn);
        };
        bindShortcut(QKeySequence(QStringLiteral("1")), [this]() { toggleSkill(0); });
        bindShortcut(QKeySequence(QStringLiteral("2")), [this]() { toggleSkill(1); });
        bindShortcut(QKeySequence(QStringLiteral("3")), [this]() { toggleSkill(2); });
        bindShortcut(QKeySequence(QStringLiteral("4")), [this]() { toggleSkill(3); });
        bindShortcut(QKeySequence(QStringLiteral("D")), [this]() {
            m_activeSkill = -1;
            m_game.defend();
            refresh();
        });
        bindShortcut(QKeySequence(Qt::Key_Space), [this]() {
            m_activeSkill = -1;
            m_game.waitTurn();
            refresh();
        });
        bindShortcut(QKeySequence(QStringLiteral("G")), [this]() {
            m_game.pickup();
            refresh();
        });
        bindShortcut(QKeySequence(Qt::Key_Return), [this]() {
            m_game.descend();
            refresh();
        });
        bindShortcut(QKeySequence(QStringLiteral("Ctrl+S")), [this]() { saveGame(); });
        bindShortcut(QKeySequence(QStringLiteral("Ctrl+O")), [this]() { loadGame(); });
        bindShortcut(QKeySequence(QStringLiteral("N")), [this]() { startNewGame(); });
        bindShortcut(QKeySequence(Qt::Key_Escape), [this]() {
            m_activeSkill = -1;
            refresh();
        });

        auto *timer = new QTimer(this);
        connect(timer, &QTimer::timeout, this, [this]() {
            m_game.updateEffects();
            m_mapView->update();
        });
        timer->start(50);

        startNewGame();
    }

private:
    void loadMeta()
    {
        QFile file(dataPath(QStringLiteral("meta.json")));
        if (file.open(QIODevice::ReadOnly))
            m_metaBytes = file.readAll();
    }

    void persistMeta()
    {
        const QByteArray bytes = m_game.metaToJson();
        if (bytes == m_metaBytes)
            return;
        m_metaBytes = bytes;
        QSaveFile file(dataPath(QStringLiteral("meta.json")));
        if (file.open(QIODevice::WriteOnly))
            file.write(m_metaBytes);
        file.commit();
    }

    void startNewGame()
    {
        m_activeSkill = -1;
        m_game.newGame(static_cast<quint32>(m_seedSpin->value()));
        persistMeta();
        refresh();
    }

    void saveGame()
    {
        QSaveFile file(dataPath(QStringLiteral("save.json")));
        if (!file.open(QIODevice::WriteOnly)) {
            QMessageBox::warning(this, QStringLiteral("存档失败"), file.errorString());
            return;
        }
        file.write(m_game.toJson());
        if (!file.commit()) {
            QMessageBox::warning(this, QStringLiteral("存档失败"), file.errorString());
            return;
        }
        m_hoverLabel->setText(QStringLiteral("已保存当前进度。"));
    }

    void loadGame()
    {
        QFile file(dataPath(QStringLiteral("save.json")));
        if (!file.open(QIODevice::ReadOnly)) {
            QMessageBox::information(this, QStringLiteral("读档"), QStringLiteral("还没有存档。"));
            return;
        }
        const QString error = m_game.fromJson(file.readAll());
        if (!error.isEmpty()) {
            QMessageBox::warning(this, QStringLiteral("读档失败"), error);
            return;
        }
        m_seedSpin->setValue(static_cast<int>(m_game.meta().recentSeeds.isEmpty()
                                                  ? m_game.map().seed
                                                  : m_game.meta().recentSeeds.first()));
        m_activeSkill = -1;
        m_hoverLabel->setText(QStringLiteral("已读取存档。"));
        refresh();
    }

    void toggleSkill(int index)
    {
        if (m_game.phase() != GamePhase::Exploring)
            return;
        if (m_activeSkill == index) {
            m_activeSkill = -1;
        } else if (m_game.player().cooldown[index] == 0) {
            m_activeSkill = index;
            m_hoverLabel->setText(QStringLiteral("技能已就绪：点击地图上的目标格释放，Esc 取消。"));
        }
        refresh();
    }

    void onTileClicked(QPoint p, Qt::MouseButton button)
    {
        if (m_game.phase() != GamePhase::Exploring || p.x() < 0)
            return;
        const int activeSkill = m_activeSkill;
        m_activeSkill = -1;
        if (activeSkill >= 0) {
            m_game.useSkill(static_cast<SkillId>(activeSkill), p);
        } else if (button == Qt::RightButton) {
            m_game.breakWall(p);
        } else if (m_game.enemyAt(p) >= 0 &&
                   std::abs(p.x() - m_game.player().pos.x()) +
                           std::abs(p.y() - m_game.player().pos.y()) ==
                       1) {
            m_game.attack(p);
        } else if (p == m_game.player().pos) {
            if (!m_game.pickup())
                m_game.descend();
        } else {
            m_game.moveTo(p);
        }
        refresh();
    }

    void onTileHovered(QPoint p)
    {
        if (p.x() < 0 || !m_game.map().inBounds(p)) {
            m_hoverLabel->clear();
            m_mapView->setPreviewPath({});
            return;
        }
        QStringList info;
        info << QStringLiteral("(%1,%2) %3").arg(p.x()).arg(p.y()).arg(
            terrainName(m_game.map().at(p)));
        if (const Enemy *e = m_game.enemyPtr(p)) {
            info << QStringLiteral("%1[%2] 生命 %3/%4 攻击 %5 ｜ 下回合：%6")
                     .arg(e->name, roleName(e->role))
                     .arg(e->hp)
                     .arg(e->maxHp)
                     .arg(e->atk)
                     .arg(intentName(*e));
            if (m_game.visible().contains(p))
                info << QStringLiteral("预计造成 %1 点伤害").arg(m_game.previewDamage(p));
        }
        if (const GroundItem *g = m_game.groundItemAt(p))
            info << QStringLiteral("道具：%1（%2）").arg(g->item.name, g->item.describe());
        if (m_game.map().hasKey && !m_game.hasKey() && p == m_game.map().keyPos)
            info << QStringLiteral("楼层钥匙");

        if (m_activeSkill >= 0) {
            info << QStringLiteral("点击释放技能");
            m_mapView->setPreviewPath({});
        } else if (m_game.enemyAt(p) >= 0 &&
                   std::abs(p.x() - m_game.player().pos.x()) +
                           std::abs(p.y() - m_game.player().pos.y()) ==
                       1) {
            info << QStringLiteral("左键攻击");
            m_mapView->setPreviewPath({});
        } else {
            const QVector<QPoint> path = m_game.previewPath(p);
            m_mapView->setPreviewPath(path);
            if (!path.isEmpty())
                info << QStringLiteral("路径 %1 步（每步 1 AP）").arg(path.size());
        }
        m_hoverLabel->setText(info.join(QStringLiteral(" ｜ ")));
    }

    void refreshUpgradeChoices()
    {
        while (m_upgradeLayout->count() > 0) {
            QLayoutItem *item = m_upgradeLayout->takeAt(0);
            delete item->widget();
            delete item;
        }
        if (m_game.phase() != GamePhase::UpgradeChoice)
            return;
        m_sideTabs->setCurrentWidget(m_upgradeBox);
        for (int i = 0; i < m_game.upgradeChoices().size(); ++i) {
            const Item &relic = m_game.upgradeChoices().at(i);
            auto *button =
                new QPushButton(QStringLiteral("%1 · %2").arg(relic.name, relic.describe()),
                                m_upgradeBox);
            connect(button, &QPushButton::clicked, this, [this, i]() {
                m_game.chooseUpgrade(i);
                refresh();
            });
            m_upgradeLayout->addWidget(button);
        }
        m_upgradeLayout->addStretch(1);
    }

    void refresh()
    {
        const Player &p = m_game.player();
        const Affixes aff = p.totalAffixes();
        m_mapView->setGame(&m_game);
        m_hudLabel->setText(
            QStringLiteral("第 %1/%2 层 ｜ 回合 %3 ｜ 阶段：%4 ｜ 目标：%5 ｜ 击杀 %6<br>"
                           "生命 %7/%8 ｜ 行动点 %9/%10 ｜ 攻击 %11 防御 %12 护盾 %13 ｜ "
                           "武器 %14 护甲 %15 遗物 %16 ｜ 暴击 %17% 吸血 %18% 溅射 %19")
                .arg(m_game.floor())
                .arg(Game::kMaxFloor)
                .arg(m_game.turn())
                .arg(m_game.phaseName(), m_game.objectiveText())
                .arg(m_game.kills())
                .arg(p.hp)
                .arg(p.maxHp)
                .arg(p.ap)
                .arg(p.maxAp)
                .arg(p.attackPower())
                .arg(p.defensePower())
                .arg(p.guard)
                .arg(p.weapon.name.isEmpty() ? QStringLiteral("无") : p.weapon.name,
                     p.armor.name.isEmpty() ? QStringLiteral("无") : p.armor.name)
                .arg(p.relics.size())
                .arg(aff.crit)
                .arg(aff.lifesteal)
                .arg(aff.splash));

        const MetaStats &meta = m_game.meta();
        m_metaLabel->setText(QStringLiteral("局外：%1 局 / %2 胜 / 最深 %3 层 / 最少 %4 回合")
                                 .arg(meta.runs)
                                 .arg(meta.wins)
                                 .arg(meta.deepestFloor)
                                 .arg(meta.bestTurns));
        persistMeta();

        const int costs[4] = {1, 2, 2, 2};
        for (int i = 0; i < 4; ++i) {
            QPushButton *button = m_skillButtons.at(i);
            const int cd = p.cooldown[i];
            button->setEnabled(m_game.phase() == GamePhase::Exploring && cd == 0 &&
                               p.ap >= costs[i]);
            button->setCheckable(true);
            button->setChecked(m_activeSkill == i);
            QString text = button->text();
            const int dash = text.indexOf(QStringLiteral(" |"));
            if (dash > 0)
                text = text.left(dash);
            if (cd > 0)
                text += QStringLiteral(" | 冷却 %1").arg(cd);
            button->setText(text);
        }

        m_inventoryList->clear();
        for (const Item &item : p.inventory)
            m_inventoryList->addItem(QStringLiteral("%1 · %2").arg(item.name, item.describe()));

        m_logView->setPlainText(m_game.log().join(QLatin1Char('\n')));
        m_logView->moveCursor(QTextCursor::End);
        refreshUpgradeChoices();

        if (m_game.phase() == GamePhase::GameOver || m_game.phase() == GamePhase::Victory)
            m_hoverLabel->setText(QStringLiteral("%1！%2 可开新一局或读档。")
                                      .arg(m_game.phaseName())
                                      .arg(m_game.log().last()));
    }

    Game m_game;
    QSpinBox *m_seedSpin = nullptr;
    QLabel *m_hudLabel = nullptr;
    QLabel *m_metaLabel = nullptr;
    QLabel *m_hoverLabel = nullptr;
    MapView *m_mapView = nullptr;
    QListWidget *m_inventoryList = nullptr;
    QTextEdit *m_logView = nullptr;
    QGroupBox *m_upgradeBox = nullptr;
    QVBoxLayout *m_upgradeLayout = nullptr;
    QTabWidget *m_sideTabs = nullptr;
    QVector<QPushButton *> m_skillButtons;
    QByteArray m_metaBytes;
    int m_activeSkill = -1;
};

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("RoguelikeStrategy"));
    QApplication::setOrganizationName(QStringLiteral("CodeBuddyTeamWorkspace"));
    GameWindow window;
    window.show();
    return app.exec();
}
