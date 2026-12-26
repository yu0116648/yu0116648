cmake_minimum_required(VERSION 3.16)
project(Roguelike LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.10 REQUIRED COMPONENTS Widgets Test)

add_library(roguelike_core STATIC
    src/tiles.h
    src/objectpool.h
    src/mapgen.h src/mapgen.cpp
    src/pathfinding.h src/pathfinding.cpp
    src/items.h src/items.cpp
    src/game.h src/game.cpp
)
target_include_directories(roguelike_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)
target_link_libraries(roguelike_core PUBLIC Qt6::Core Qt6::Gui)

add_executable(RoguelikeMapViewer
    src/main.cpp
    src/mapview.h src/mapview.cpp
)
target_link_libraries(RoguelikeMapViewer PRIVATE roguelike_core Qt6::Widgets)

enable_testing()
add_executable(test_mapgen tests/test_mapgen.cpp)
target_link_libraries(test_mapgen PRIVATE roguelike_core Qt6::Test)
add_test(NAME mapgen_tests COMMAND test_mapgen)

add_executable(test_game tests/test_game.cpp)
target_link_libraries(test_game PRIVATE roguelike_core Qt6::Test)
add_test(NAME game_tests COMMAND test_game)
