cmake_minimum_required(VERSION 3.16)
project(Roguelike LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.10 REQUIRED COMPONENTS Widgets Test)

add_library(roguelike_mapgen STATIC
    src/tiles.h
    src/mapgen.h src/mapgen.cpp
)
target_include_directories(roguelike_mapgen PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)
target_link_libraries(roguelike_mapgen PUBLIC Qt6::Core)

add_executable(RoguelikeMapViewer
    src/main.cpp
    src/mapview.h src/mapview.cpp
)
target_link_libraries(RoguelikeMapViewer PRIVATE roguelike_mapgen Qt6::Widgets)

enable_testing()
add_executable(test_mapgen tests/test_mapgen.cpp)
target_link_libraries(test_mapgen PRIVATE roguelike_mapgen Qt6::Test)
add_test(NAME mapgen_tests COMMAND test_mapgen)
