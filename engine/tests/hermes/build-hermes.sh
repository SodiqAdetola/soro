#!/usr/bin/env bash
# Builds the Hermes CLI (`hermes`) from source at the exact tag that the pinned React Native
# version ships (via its `hermes-compiler` dependency), so the R-04 harness tests the same engine
# that runs in the app. Output: $HERMES_CACHE/<tag>/build/bin/hermes
#
# Needs: git, cmake, ninja, a C++ toolchain (Xcode Command Line Tools on macOS).
# Usage: engine/tests/hermes/build-hermes.sh [tag]
set -euo pipefail

# React Native 0.88.1 (Expo SDK 58) depends on hermes-compiler 260318099.0.5.
TAG="${1:-hermes-v260318099.0.5}"
CACHE="${HERMES_CACHE:-$HOME/.cache/soro/hermes}"
SRC="$CACHE/$TAG/src"
BUILD="$CACHE/$TAG/build"

if [[ -x "$BUILD/bin/hermes" ]]; then
  echo "$BUILD/bin/hermes"
  exit 0
fi

mkdir -p "$CACHE/$TAG"
if [[ ! -d "$SRC/.git" ]]; then
  git clone --depth 1 --branch "$TAG" https://github.com/facebook/hermes.git "$SRC" >&2
fi

EXTRA=()
if [[ "$(uname)" == "Darwin" ]]; then
  # CMake 4 no longer selects the macOS SDK automatically; without it <atomic> is not found.
  SDK="$(xcrun --show-sdk-path)"
  EXTRA+=("-DCMAKE_OSX_SYSROOT=$SDK")
  # Some Command Line Tools installs leave a stale usr/include/c++/v1 (without the real libc++
  # headers) that shadows the SDK's headers. Point clang at the SDK's headers in that case.
  CLT_CXX="$(dirname "$(xcrun --find clang++)")/../include/c++/v1"
  if [[ -d "$CLT_CXX" && ! -e "$CLT_CXX/atomic" ]]; then
    EXTRA+=("-DCMAKE_CXX_FLAGS=-nostdinc++ -isystem $SDK/usr/include/c++/v1")
  fi
fi

cmake -S "$SRC" -B "$BUILD" -G Ninja -DCMAKE_BUILD_TYPE=Release "${EXTRA[@]}" >&2
cmake --build "$BUILD" --target hermes >&2
echo "$BUILD/bin/hermes"
