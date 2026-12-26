cmake_minimum_required(VERSION 3.16)
project(QtNewsReader VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.10 REQUIRED COMPONENTS Widgets Network Test)

add_library(qtnewsreader_core STATIC
    src/article.h
    src/feedparser.h src/feedparser.cpp
    src/feedfetcher.h src/feedfetcher.cpp
    src/articlemodel.h src/articlemodel.cpp
    src/dailyexporter.h src/dailyexporter.cpp
)
target_include_directories(qtnewsreader_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)
target_link_libraries(qtnewsreader_core PUBLIC Qt6::Gui Qt6::Network)

add_executable(QtNewsReader
    src/main.cpp
    src/mainwindow.h src/mainwindow.cpp
)
target_link_libraries(QtNewsReader PRIVATE qtnewsreader_core Qt6::Widgets)

enable_testing()
add_executable(test_newsreader tests/test_newsreader.cpp)
target_link_libraries(test_newsreader PRIVATE qtnewsreader_core Qt6::Test)
add_test(NAME newsreader_tests COMMAND test_newsreader)
