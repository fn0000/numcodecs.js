/**
 * csp-test — round-trips every WASM codec through the packaged `dist/` build
 * under the platform's production Content-Security-Policy.
 *
 * Reason: external file, not inline, because the policy under test
 * (`script-src 'self'`, no 'unsafe-inline') blocks inline scripts outright —
 * an inline version silently does nothing and reads as a pass.
 */

const out = document.getElementById('out');
const esc = (s) => String(s).replace(/[<&]/g, (c) => ({ '<': '&lt;', '&': '&amp;' }[c]));
const log = (h) => out.insertAdjacentHTML('beforeend', h);

// Reason: a round-trip exercises the exact embind invoker path that CSP
// blocks — the failure was in how binding functions are CONSTRUCTED, not in
// compression itself. This needs no network and no shard-format guessing, and
// it verifies the codec still produces correct bytes rather than merely
// loading without throwing.
// Reason: `?dist=dist-upstream` runs the SAME assertions against the stock
// npm build. That control matters — a test that passes both before and after
// the fix proves nothing. The upstream run must FAIL here, and it does, which
// is what makes the passing run on `dist/` meaningful.
const DIST = new URLSearchParams(location.search).get('dist') || 'dist';
log(`<p>build under test: <code>./${esc(DIST)}/</code></p>`);

const CODECS = [
  { name: 'blosc', module: `./${DIST}/blosc.js`, config: { id: 'blosc' } },
  { name: 'zstd', module: `./${DIST}/zstd.js`, config: { id: 'zstd' } },
  { name: 'lz4', module: `./${DIST}/lz4.js`, config: { id: 'lz4' } },
];

// Reason: compressible but not trivially so — an all-zero buffer would pass
// even against a broken decoder that just handed back a zeroed allocation.
const SIZE = 64 * 1024;
const source = new Uint8Array(SIZE);
for (let i = 0; i < SIZE; i++) source[i] = (i * 7 + (i >> 8) * 31) & 0xff;

let allPassed = true;

for (const { name, module, config } of CODECS) {
  log(`<h2>${name}</h2>`);
  try {
    const { default: Codec } = await import(module);
    log('<div class="ok">✓ module imported</div>');

    const codec = Codec.fromConfig(config);
    log('<div class="ok">✓ codec instantiated — embind invokers built without eval</div>');

    const encoded = await codec.encode(source);
    log(`<div class="ok">✓ encoded ${SIZE} → ${encoded.byteLength} bytes</div>`);

    const decoded = new Uint8Array(await codec.decode(encoded));
    if (decoded.byteLength !== SIZE) {
      throw new Error(`length mismatch: got ${decoded.byteLength}, want ${SIZE}`);
    }
    let bad = -1;
    for (let i = 0; i < SIZE; i++) {
      if (decoded[i] !== source[i]) { bad = i; break; }
    }
    if (bad >= 0) {
      throw new Error(`byte ${bad} differs: got ${decoded[bad]}, want ${source[bad]}`);
    }
    log(`<div class="ok">✓ round-trip byte-exact over ${SIZE} bytes</div>`);
  } catch (err) {
    allPassed = false;
    log(`<div class="fail">✗ ${esc(err.name)}: ${esc(err.message)}</div>`);
    log(`<pre>${esc(err.stack || '')}</pre>`);
  }
}

document.getElementById('verdict').innerHTML = allPassed
  ? '<span class="ok">PASS — all three WASM codecs work under strict CSP</span>'
  : '<span class="fail">FAIL — at least one codec still needs unsafe-eval</span>';
