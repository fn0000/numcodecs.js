# Why this fork exists

Fork of [manzt/numcodecs.js](https://github.com/manzt/numcodecs.js) that
rebuilds the WASM codecs so they work under a Content-Security-Policy without
`'unsafe-eval'`.

Branch: `csp-safe-no-dynamic-execution`

## The problem

`blosc`, `zstd` and `lz4` are Emscripten modules bound with **embind**. Built
with the default `DYNAMIC_EXECUTION=1`, embind's `craftInvokerFunction`
constructs binding functions by compiling strings:

```js
new Function(argName0, argName1, …, body)
```

Any page with a strict CSP refuses that:

```
EvalError: Evaluating a string as JavaScript violates the following Content
Security Policy directive because 'unsafe-eval' is not an allowed source of
script: script-src 'self' 'wasm-unsafe-eval'
```

`'wasm-unsafe-eval'` does **not** help — it permits WebAssembly compilation
only, not string-to-JS evaluation. The WASM loads; the bindings to it cannot be
built. Every decode then fails.

This blocks the codecs for MV3 browser extensions (where eval is forbidden
outright) and for any site running a strict CSP.

## The change

Two flags in each of `codecs/{blosc,zstd,lz4}/build.sh`:

```diff
-    --closure 1 \
+    --closure 0 \
+    -s DYNAMIC_EXECUTION=0 \
```

`DYNAMIC_EXECUTION=0` makes embind build invokers as closures instead of
compiled strings, and swaps `createNamedFunction` for a plain
`Object.defineProperty(body, 'name', …)`.

`--closure 0` is required, not incidental: embind combined with
`DYNAMIC_EXECUTION=0` is not written closure-safe upstream — see
[emscripten-core/emscripten#15734](https://github.com/emscripten-core/emscripten/issues/15734).

## Rebuilding

```bash
cd codecs/<codec> && npm run build     # docker + emscripten/emsdk:3.1.51
```

Observed results:

* `blosc.wasm` and `lz4.wasm` are **byte-identical** to the upstream build —
  only the JS glue changes.
* `zstd.wasm` shrinks by 2695 bytes. It is the only codec using
  `-fwasm-exceptions`, so the linker drops helpers that become unreachable
  once the eval path is gone.
* Glue grows roughly 15 KB → 33 KB per codec (that is `--closure 0`). A
  downstream minifier recovers nearly all of it.

## Verifying

```bash
npm install && npm test          # 163/163 — codec correctness
python3 -m http.server 8899      # open /csp-test.html
```

`csp-test.html` round-trips all three codecs under a `<meta>` CSP with
`script-src 'self' 'wasm-unsafe-eval'` and no `'unsafe-eval'`.

**Run the control.** Copy a stock npm `numcodecs/dist` to `dist-upstream/` and
open `/csp-test.html?dist=dist-upstream` — it must FAIL with `EvalError`. A
test that passes both before and after the fix proves nothing.

`csp-test-glue.html` is a narrower variant that loads
`codecs/blosc/blosc_codec.js` directly, useful for checking a rebuild without
running the packaging step.

Both harnesses load their script from a separate `.js` file on purpose: the
policy under test also blocks inline scripts, so an inline test would silently
do nothing and read as a pass.

## Consuming it

```json
"numcodecs": "github:fn0000/numcodecs.js#csp-safe-no-dynamic-execution"
```

npm runs the package's `prepare` script on git installs, so `dist/` is built
automatically. The package name stays `numcodecs`, so bare and subpath imports
(including `zarrita`'s `numcodecs/blosc`) resolve unchanged.

Note that a consumer with nested copies of `numcodecs` may still resolve the
registry version for some import paths — bundler-level pinning may be needed.
See `find-nuclei-webapp/design/001-csp-wasm-codecs.md`.
