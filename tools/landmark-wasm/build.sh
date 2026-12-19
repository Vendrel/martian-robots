#!/usr/bin/env bash
# Research build: needs the pinned SDK, CMake and Ninja installed separately.
# Usage: build.sh <opencv-4.10.0.tar.gz> <emsdk-root> <empty-build-directory>
set -euo pipefail
[[ $# == 3 ]] || { echo "usage: $0 opencv-tarball emsdk-root build-dir" >&2; exit 2; }
tarball="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
emsdk="$(cd "$2" && pwd)"
mkdir -p "$3"
build="$(cd "$3" && pwd)"
root="$(cd "$(dirname "$0")/../.." && pwd)"
expected=b2171af5be6b26f7a06b1229948bbb2bdaa74fcf5cd097e0af6378fce50a6eb9
actual=$(shasum -a 256 "$tarball" | cut -d ' ' -f 1)
[[ "$actual" == "$expected" ]] || { echo 'unexpected OpenCV source hash' >&2; exit 1; }
[[ ! -e "$build/src/CMakeLists.txt" ]] || { echo 'build directory must be empty' >&2; exit 1; }
mkdir -p "$build/src"
tar -xzf "$tarball" -C "$build/src" --strip-components=1
# shellcheck disable=SC1091
source "$emsdk/emsdk_env.sh" >/dev/null
[[ $(emcc --version | head -n 1) == *3.1.74* ]] || { echo 'expected Emscripten 3.1.74' >&2; exit 1; }
emcmake cmake -S "$build/src" -B "$build/obj" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_LIST=core,imgproc,features2d,flann -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTS=OFF \
  -DBUILD_PERF_TESTS=OFF -DBUILD_EXAMPLES=OFF -DBUILD_opencv_apps=OFF -DBUILD_JAVA=OFF \
  -DBUILD_opencv_python3=OFF -DWITH_IPP=OFF -DWITH_OPENCL=OFF -DWITH_ITT=OFF \
  -DWITH_PTHREADS_PF=OFF -DWITH_JPEG=OFF -DWITH_PNG=OFF -DWITH_TIFF=OFF -DWITH_WEBP=OFF \
  -DWITH_OPENEXR=OFF -DWITH_PROTOBUF=OFF -DCV_DISABLE_OPTIMIZATION=OFF
# OpenCV 4.10's cross-compilation probes can mistake WASM SIMD intrinsics for
# host SSE when these flags are present during the first configure.
emcmake cmake -S "$build/src" -B "$build/obj" \
  -DCMAKE_CXX_FLAGS="-msimd128 -Wno-#pragma-messages -ffile-prefix-map=$build/src=/opencv -ffile-prefix-map=$build/obj=/opencv-build" \
  -DCMAKE_C_FLAGS="-msimd128 -Wno-#pragma-messages -ffile-prefix-map=$build/src=/opencv -ffile-prefix-map=$build/obj=/opencv-build"
# OpenCV embeds its CMake report in core, including a timestamp and the build
# path. Normalize both copies after configure, before compiling core.
python3 - "$build" <<'PY'
import pathlib, re, sys
base = pathlib.Path(sys.argv[1])
for path in (base/'obj/version_string.tmp', base/'obj/modules/core/version_string.inc'):
    text = path.read_text().replace(str(base), '/opencv-build-root')
    text = re.sub(r'(Timestamp:\s*)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', r'\g<1>1970-01-01T00:00:00Z', text)
    path.write_text(text)
PY
cmake --build "$build/obj" --parallel 4 --target opencv_features2d
em++ "$root/tools/landmark-wasm/sift.cpp" -std=c++17 -O3 -msimd128 -ffile-prefix-map="$root"=/project \
  -I"$build/obj" -I"$build/src/modules/core/include" -I"$build/src/modules/features2d/include" \
  -I"$build/src/modules/imgproc/include" -I"$build/src/modules/flann/include" \
  -Wl,--start-group "$build/obj/lib/libopencv_features2d.a" "$build/obj/lib/libopencv_flann.a" \
  "$build/obj/lib/libopencv_imgproc.a" "$build/obj/lib/libopencv_core.a" "$build/obj/3rdparty/lib/libzlib.a" -Wl,--end-group \
  -s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web,worker,node -s DYNAMIC_EXECUTION=0 \
  -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=33554432 -s MAXIMUM_MEMORY=268435456 \
  -s EXPORTED_FUNCTIONS='["_malloc","_free","_landmark_sift","_landmark_positions","_landmark_descriptors","_landmark_clear"]' \
  -o "$build/landmark-sift.mjs"
shasum -a 256 "$build/landmark-sift.mjs" "$build/landmark-sift.wasm"
