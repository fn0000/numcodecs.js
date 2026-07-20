#!/usr/bin/env bash
set -e

ROOT_DIR="node_modules"
rm -rf $ROOT_DIR

CODEC_URL="https://github.com/lz4/lz4"
CODEC_VERSION="v1.9.2"

CODEC_DIR="$ROOT_DIR/lz4"

export OPTIMIZE="-Os -flto"
export LDFLAGS=$OPTIMIZE
export CFLAGS=$OPTIMIZE
export CPPFLAGS=$OPTIMIZE

echo "============================================="
echo "Downloading lz4"
echo "============================================="

mkdir -p $CODEC_DIR
curl -L "$CODEC_URL/archive/$CODEC_VERSION.tar.gz" | tar -xzf - --strip 1 -C $CODEC_DIR

echo "============================================="
echo "Compiling lz4"
echo "============================================="

cd $CODEC_DIR
emmake make

echo "============================================="
echo "Compiling wasm bindings"
echo "============================================="

cd ../../
# - DYNAMIC_EXECUTION=0 stops embind from crafting its invoker functions with
#   `new Function(argNames..., body)`. Without it the generated glue needs
#   `unsafe-eval` in the host page's Content-Security-Policy, which rules the
#   codec out for MV3 browser extensions and for any site running a strict
#   CSP. Note that `wasm-unsafe-eval` is NOT sufficient — that keyword only
#   permits WebAssembly compilation, not string-to-JS evaluation.
#
# - closure is disabled because embind combined with DYNAMIC_EXECUTION=0 is
#   not written closure-safe upstream: emscripten-core/emscripten#15734.
(
  emcc lz4_codec.cpp \
    ${OPTIMIZE} \
    -I "$CODEC_DIR/lib" \
    --closure 0 \
    -s DYNAMIC_EXECUTION=0 \
    --bind \
    -s ALLOW_MEMORY_GROWTH=1 \
    -s MODULARIZE=1 \
    -s EXPORT_ES6=1 \
    -s USE_ES6_IMPORT_META=0 \
    -s ENVIRONMENT="webview" \
    -s MALLOC=emmalloc \
    -s EXPORT_NAME="lz4_codec" \
    -x c++ \
    --std=c++17 \
    -llz4 \
    -L $CODEC_DIR/lib \
    -o "lz4_codec.js"
)

echo "============================================="
echo "Finished."
echo "============================================="
