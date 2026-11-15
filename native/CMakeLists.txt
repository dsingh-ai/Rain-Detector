cmake_minimum_required(VERSION 3.16)
project(raindetector_native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(rain_engine rain_engine.cpp)

find_package(Threads REQUIRED)
target_link_libraries(rain_engine PRIVATE Threads::Threads)
