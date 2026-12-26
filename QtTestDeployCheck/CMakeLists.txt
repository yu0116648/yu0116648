cmake_minimum_required(VERSION 3.16)
project(QtTestDeployCheck VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 REQUIRED COMPONENTS Core Widgets Test)

add_library(qtcheck_core STATIC src/core.cpp src/core.h)
target_include_directories(qtcheck_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)
target_link_libraries(qtcheck_core PUBLIC Qt6::Core)

add_executable(qtcheck_app src/main.cpp)
target_link_libraries(qtcheck_app PRIVATE qtcheck_core Qt6::Widgets)

enable_testing()
add_executable(test_core tests/test_core.cpp)
target_link_libraries(test_core PRIVATE qtcheck_core Qt6::Test)
add_test(NAME core_tests COMMAND test_core)
