#include "core.h"

#include <QApplication>
#include <QLabel>
#include <QLibraryInfo>
#include <QPushButton>
#include <QTextStream>
#include <QTimer>
#include <QVBoxLayout>
#include <QWidget>

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    const QStringList args = app.arguments();

    if (args.contains(QStringLiteral("--self-check"))) {
        QTextStream out(stdout);
        out << "qt-version=" << QLibraryInfo::version().toString() << Qt::endl;
        out << "platform=" << QGuiApplication::platformName() << Qt::endl;
        out << "plugin-paths=" << QCoreApplication::libraryPaths().join(';') << Qt::endl;
        out << "word-count=" << TextTools::wordCount(QStringLiteral("hello Qt")) << Qt::endl;
        return 0;
    }

    QWidget window;
    window.setWindowTitle(QStringLiteral("Qt Test & Deploy Check"));
    auto *layout = new QVBoxLayout(&window);
    auto *label = new QLabel(QStringLiteral("Qt %1 | words: %2")
                                 .arg(QLibraryInfo::version().toString(),
                                      QString::number(TextTools::wordCount(QStringLiteral("hello Qt")))),
                             &window);
    auto *button = new QPushButton(QStringLiteral("Quit"), &window);
    layout->addWidget(label);
    layout->addWidget(button);
    QObject::connect(button, &QPushButton::clicked, &app, &QApplication::quit);

    if (args.contains(QStringLiteral("--smoke-exit")))
        QTimer::singleShot(1200, &app, &QApplication::quit);

    window.resize(320, 120);
    window.show();
    return app.exec();
}
