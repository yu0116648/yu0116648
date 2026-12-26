#include "mainwindow.h"

#include <QApplication>
#include <QTimer>

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("QtNewsReader"));
    QApplication::setOrganizationName(QStringLiteral("QtNewsReader"));

    MainWindow window;
    window.show();
    QTimer::singleShot(0, &window, &MainWindow::startRefresh);
    return app.exec();
}
