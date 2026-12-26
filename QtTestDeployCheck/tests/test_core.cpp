#include <QtTest>
#include "core.h"

class TestCore : public QObject {
    Q_OBJECT

private slots:
    void wordCount_data();
    void wordCount();
    void normalizeLines();
    void splitCsv();
};

void TestCore::wordCount_data()
{
    QTest::addColumn<QString>("input");
    QTest::addColumn<int>("expected");

    QTest::newRow("empty") << QString() << 0;
    QTest::newRow("whitespace") << QStringLiteral("  \t\n ") << 0;
    QTest::newRow("simple") << QStringLiteral("hello Qt") << 2;
    QTest::newRow("mixed-whitespace") << QStringLiteral("a\t b\n  c") << 3;
}

void TestCore::wordCount()
{
    QFETCH(QString, input);
    QFETCH(int, expected);
    QCOMPARE(TextTools::wordCount(input), expected);
}

void TestCore::normalizeLines()
{
    QCOMPARE(TextTools::normalizeLines(QStringLiteral("\r\n  alpha  \n\n beta \r gamma ")),
             QStringLiteral("alpha\nbeta\ngamma"));
    QCOMPARE(TextTools::normalizeLines(QStringLiteral("   \n  ")), QString());
}

void TestCore::splitCsv()
{
    QCOMPARE(TextTools::splitCsv(QStringLiteral("a, bb ,c")),
             QStringList({QStringLiteral("a"), QStringLiteral("bb"), QStringLiteral("c")}));
    QCOMPARE(TextTools::splitCsv(QString()), QStringList({QString()}));
}

QTEST_APPLESS_MAIN(TestCore)
#include "test_core.moc"
