#include "mapgen.h"
#include "mapview.h"

#include <QApplication>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QMessageBox>
#include <QPushButton>
#include <QRandomGenerator>
#include <QScrollArea>
#include <QSpinBox>
#include <QVBoxLayout>
#include <QWidget>

class MapWindow : public QWidget {
public:
    explicit MapWindow(QWidget *parent = nullptr)
        : QWidget(parent)
    {
        setWindowTitle(QStringLiteral("Roguelike 地牢地图生成"));
        resize(920, 680);

        m_seedSpin = new QSpinBox(this);
        m_seedSpin->setRange(0, 999999999);
        m_seedSpin->setValue(1);
        m_iterationsSpin = new QSpinBox(this);
        m_iterationsSpin->setRange(0, 10);
        m_iterationsSpin->setValue(5);

        auto *regenerateButton = new QPushButton(QStringLiteral("重新生成"), this);
        auto *randomSeedButton = new QPushButton(QStringLiteral("随机种子"), this);
        auto *form = new QFormLayout;
        form->addRow(QStringLiteral("随机种子："), m_seedSpin);
        form->addRow(QStringLiteral("自动机迭代："), m_iterationsSpin);

        auto *controls = new QHBoxLayout;
        controls->addLayout(form);
        controls->addStretch(1);
        controls->addWidget(regenerateButton);
        controls->addWidget(randomSeedButton);

        m_mapView = new MapView(this);
        auto *scroll = new QScrollArea(this);
        scroll->setWidgetResizable(true);
        scroll->setWidget(m_mapView);

        m_statusLabel = new QLabel(this);
        auto *legend = new QLabel(
            QStringLiteral("<span style='color:#2b3240'>■</span> 墙 &nbsp; "
                           "<span style='color:#d8dee9'>■</span> 地板 &nbsp; "
                           "<span style='color:#4caf50'>●</span> 出生点 &nbsp; "
                           "<span style='color:#ffb300'>●</span> 出口 &nbsp; "
                           "<span style='color:#dc3e44'>●</span> 敌人 &nbsp; "
                           "<span style='color:#2d7ddc'>●</span> 道具"),
            this);

        auto *root = new QVBoxLayout(this);
        root->addLayout(controls);
        root->addWidget(m_statusLabel);
        root->addWidget(scroll, 1);
        root->addWidget(legend);

        connect(regenerateButton, &QPushButton::clicked, this, &MapWindow::regenerate);
        connect(randomSeedButton, &QPushButton::clicked, this, [this]() {
            m_seedSpin->setValue(QRandomGenerator::global()->bounded(1000000));
            regenerate();
        });

        regenerate();
    }

private:
    void regenerate()
    {
        MapGenerator::Options options;
        options.seed = static_cast<quint32>(m_seedSpin->value());
        options.iterations = m_iterationsSpin->value();

        QString error;
        const DungeonMap map = MapGenerator::generate(options, &error);
        if (!error.isEmpty()) {
            QMessageBox::warning(this, QStringLiteral("生成失败"), error);
            return;
        }

        m_mapView->setMap(map);
        int walkable = 0;
        for (const Terrain t : map.terrain) {
            if (t != Terrain::Wall)
                ++walkable;
        }
        m_statusLabel->setText(QStringLiteral("种子 %1 ｜ 迭代 %2 次 ｜ 可通行 %3 格 ｜ 敌人 %4 ｜ 道具 %5 ｜ 出生点到出口 %6 步")
                                   .arg(map.seed)
                                   .arg(map.iterations)
                                   .arg(walkable)
                                   .arg(map.enemies.size())
                                   .arg(map.items.size())
                                   .arg(MapGenerator::shortestPathLength(map)));
    }

    QSpinBox *m_seedSpin = nullptr;
    QSpinBox *m_iterationsSpin = nullptr;
    MapView *m_mapView = nullptr;
    QLabel *m_statusLabel = nullptr;
};

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("RoguelikeMapViewer"));
    MapWindow window;
    window.show();
    return app.exec();
}
