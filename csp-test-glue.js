/**
 * csp-test-glue — verifies the emcc glue registers embind bindings without eval.
 *
 * Reason: lives in its own file rather than inline in the HTML because the
 * policy under test (`script-src 'self'`, no 'unsafe-inline') blocks inline
 * scripts outright. That is faithful to production — the Vite build emits only
 * external module scripts — but it does mean an inline test would silently do
 * nothing and look like a pass-through.
 */

const out = document.getElementById('out');
const esc = (s) => String(s).replace(/[<&]/g, (c) => ({ '<': '&lt;', '&': '&amp;' }[c]));
const log = (h) => out.insertAdjacentHTML('beforeend', h);
const verdict = (h) => { document.getElementById('verdict').innerHTML = h; };

try {
  const { default: init } = await import('./codecs/blosc/blosc_codec.js');
  log('<div class="ok">✓ glue module imported</div>');

  // Reason: embind runs its binding registration inside init(). Under the old
  // DYNAMIC_EXECUTION=1 build this is exactly where `new Function(...)` fired
  // and CSP killed it with EvalError on the deployed platform.
  //
  // locateFile is needed because the glue is built with USE_ES6_IMPORT_META=0,
  // so it cannot resolve its own .wasm relative to the module URL — numcodecs'
  // packaging step normally sidesteps this by inlining the wasm as base64 into
  // dist/. Testing the raw glue means supplying the path ourselves.
  const mod = await init({ locateFile: (p) => `./codecs/blosc/${p}` });
  log('<div class="ok">✓ WASM instantiated + embind bindings registered</div>');

  const exported = ['compress', 'decompress', 'free_result']
    .filter((n) => typeof mod[n] === 'function');
  log(`<div class="ok">✓ embind exports live: ${exported.join(', ') || '(none)'}</div>`);
  if (exported.length !== 3) throw new Error(`expected 3 embind exports, got ${exported.length}`);

  // Reason: round-trip real bytes — proves the invokers, now built as
  // closures, still marshal arguments correctly. Merely existing is not
  // enough; a broken binding could exist and return garbage.
  const SIZE = 32 * 1024;
  const src = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) src[i] = (i * 7 + (i >> 8) * 31) & 0xff;

  // Signature (blosc_codec.cpp): compress(buffer, cname, clevel, shuffle, blocksize)
  const compressed = mod.compress(src, 'lz4', 5, 1, 0);
  log(`<div class="ok">✓ compressed ${SIZE} → ${compressed.length} bytes</div>`);

  const back = mod.decompress(compressed);
  if (back.length !== SIZE) throw new Error(`length mismatch: ${back.length} vs ${SIZE}`);
  let bad = -1;
  for (let i = 0; i < SIZE; i++) if (back[i] !== src[i]) { bad = i; break; }
  if (bad >= 0) throw new Error(`byte ${bad} differs: ${back[bad]} vs ${src[bad]}`);
  log(`<div class="ok">✓ round-trip byte-exact over ${SIZE} bytes</div>`);

  verdict('<span class="ok">PASS — embind works with no eval</span>');
} catch (err) {
  log(`<div class="fail">✗ ${esc(err.name)}: ${esc(err.message)}</div>`);
  log(`<pre>${esc(err.stack || '')}</pre>`);
  verdict('<span class="fail">FAIL</span>');
}
