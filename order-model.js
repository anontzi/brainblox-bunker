// The Brainblox order model in the browser (Apache-2.0, see NOTICE). A two-layer bidirectional GRU, trained by
// model/train.py, that tags each word of a message and says what it is for: swap, help, show, clear, review, tokens or
// other. "turn half a sol into usdc pls" becomes "swap 0.5 SOL to USDC". It runs on this device with no network once
// order-model.bin is loaded. The result is only a suggestion: order-assistant.js reads it with the same strict parser as
// a typed command, and the Swap form checks every field again before anything is signed.
// Features must match model/features.py exactly.

const TOKEN = /0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}|\$?\d+(?:[.,]\d+)?[kK]?|\$?\d*\.\d+[kK]?|[A-Za-z$]+|->|→|=>|,/g
const SYMS = new Set(['sol', 'solana', 'sols', '$sol', 'usdc', '$usdc', 'usdt', 'tether', 'eth', 'ether', '$eth', 'bnb', 'usdg', 'usde'])
const CHAINWORDS = new Set(['solana', 'sol', 'ethereum', 'eth', 'mainnet', 'base', 'bsc', 'bnb', 'chain', 'binance', 'robinhood', 'hood'])
const AMTWORDS = new Set(['half', 'quarter', 'a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'and', 'setengah'])
const te = new TextEncoder()
function fnv(s) { let h = 0x811c9dc5; for (const b of te.encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h }
function shape(w) {
  if (/^0x[0-9a-fA-F]{40}$/.test(w)) return 3
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w)) return 2
  if (/^\$(\d+(?:[.,]\d+)?|\d*\.\d+)[kK]?$/.test(w)) return 8
  if (/^(\d+(?:[.,]\d+)?|\d*\.\d+)[kK]?$/.test(w)) return 1
  if (['->', '→', '=>', ','].includes(w)) return 4
  const l = w.toLowerCase()
  return SYMS.has(l) ? 5 : CHAINWORDS.has(l) ? 6 : AMTWORDS.has(l) ? 7 : 0
}
function feats(w, B) {
  const s = shape(w)
  if (s === 1 || s === 2 || s === 3 || s === 8) return [s, []]
  const l = w.toLowerCase(), p = '<' + l + '>'
  const f = ['w:' + l, 'p:' + l.slice(0, 3), 's:' + l.slice(-3)]
  for (let i = 0; i + 3 <= p.length; i++) f.push('t:' + p.slice(i, i + 3))
  for (let i = 0; i + 4 <= p.length; i++) f.push('q:' + p.slice(i, i + 4))
  return [s, f.slice(0, 24).map(x => 1 + fnv(x) % (B - 1))]
}

// order-model.bin: "BBXM", u32 header length, JSON header, then each tensor as float32 row scales + int8 values.
function parse(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf)
  if (String.fromCharCode(...u8.subarray(0, 4)) !== 'BBXM') throw new Error('not an order model')
  const n = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n)))
  let off = 8 + n; const W = {}
  for (const t of head.tensors) {
    const rows = t.shape.length === 2 ? t.shape[0] : 1, cols = t.shape.length === 2 ? t.shape[1] : t.shape[0]
    const sc = new Float32Array(buf.slice(off, off + rows * 4)); off += rows * 4
    const q = new Int8Array(buf, off, rows * cols); off += rows * cols
    const out = new Float32Array(rows * cols)
    for (let r = 0; r < rows; r++) { const s = sc[r]; for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * s }
    W[t.name] = { d: out, rows, cols }
  }
  return { head, W }
}
const sig = x => 1 / (1 + Math.exp(-x))
// One direction of one GRU layer over a sequence of input vectors (PyTorch's gate order: reset, update, new).
function gru(xs, W, name, H) {
  const wi = W[`gru.weight_ih_${name}`], wh = W[`gru.weight_hh_${name}`], bi = W[`gru.bias_ih_${name}`].d, bh = W[`gru.bias_hh_${name}`].d
  const I = wi.cols, out = []; let h = new Float32Array(H)
  const gi = new Float32Array(3 * H), gh = new Float32Array(3 * H)
  for (const x of xs) {
    for (let r = 0; r < 3 * H; r++) {
      let a = bi[r], b = bh[r]; const ri = r * I, rh = r * H
      for (let c = 0; c < I; c++) a += wi.d[ri + c] * x[c]
      for (let c = 0; c < H; c++) b += wh.d[rh + c] * h[c]
      gi[r] = a; gh[r] = b
    }
    const nh = new Float32Array(H)
    for (let k = 0; k < H; k++) {
      const rg = sig(gi[k] + gh[k]), z = sig(gi[H + k] + gh[H + k]), nn = Math.tanh(gi[2 * H + k] + rg * gh[2 * H + k])
      nh[k] = (1 - z) * nn + z * h[k]
    }
    h = nh; out.push(h)
  }
  return out
}
const cat = (a, b) => { const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o }
const softmax = lg => { const mx = Math.max(...lg), ex = lg.map(v => Math.exp(v - mx)), s = ex.reduce((a, v) => a + v, 0); return ex.map(v => v / s) }

// What the words mean once tagged. Typos in token and chain names are matched to the nearest known name.
const SYM = { sol: 'SOL', solana: 'SOL', sols: 'SOL', $sol: 'SOL', usdc: 'USDC', $usdc: 'USDC', usdt: 'USDT', tether: 'USDT', eth: 'ETH', ether: 'ETH', $eth: 'ETH', bnb: 'BNB', usdg: 'USDG', usde: 'USDe' }
const CHAIN = { solana: 'solana', sol: 'solana', ethereum: 'ethereum', eth: 'ethereum', mainnet: 'ethereum', 'eth mainnet': 'ethereum', base: 'base', bsc: 'bsc', bnb: 'bsc', binance: 'bsc', 'bnb chain': 'bsc', 'binance chain': 'bsc', robinhood: 'robinhood', hood: 'robinhood', 'robinhood chain': 'robinhood' }
const STABLE = new Set(['USDC', 'USDT', 'USDG', 'USDe'])
function edits(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : 1e9)
  return d[a.length][b.length]
}
function nearest(word, table) {
  const w = word.toLowerCase(); if (table[w]) return table[w]
  let best = null, bd = 9
  for (const k of Object.keys(table)) { const e = edits(w, k); if (e < bd) { bd = e; best = k } }
  return best && bd <= (w.length >= 5 ? 2 : 1) ? table[best] : null
}
const NUMW = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
// "1k" 1000, "0,5" 0.5, "1,000" 1000, "two and a half" 2.5, "setengah" 0.5. Returns { n, usd } or null.
export function parseAmount(ws) {
  if (!ws.length) return null
  const num = ws.find(w => /^\$?(\d+(?:[.,]\d+)?|\d*\.\d+)[kK]?$/.test(w))
  if (num) {
    let s = num.replace('$', ''); const k = /[kK]$/.test(s) ? 1000 : 1; s = s.replace(/[kK]$/, '')
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
    const n = Number(s) * k; return Number.isFinite(n) && n > 0 ? { n: +n.toFixed(9), usd: num.startsWith('$') } : null
  }
  const l = ws.map(w => w.toLowerCase()), half = l.includes('half') || l.includes('setengah'), quarter = l.includes('quarter')
  const whole = l.map(w => NUMW[w]).filter(Boolean)
  const base = whole.length && (l.includes('and') || (!half && !quarter)) ? whole[0] : 0
  const n = base + (half ? 0.5 : 0) + (quarter && !half ? 0.25 : 0)
  return n > 0 ? { n, usd: false } : null
}

// Load from a URL (browser) or build from the file's bytes (Node: createOrderModel(fs.readFileSync(path))).
export async function loadOrderModel(url = 'order-model.bin') {
  const r = await fetch(url); if (!r.ok) throw new Error(`order model: ${r.status}`)
  return createOrderModel(await r.arrayBuffer())
}
export function createOrderModel(bytes) {
  const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const { head, W } = parse(buf), { B, E, H, tags } = head, intents = head.intents || ['swap'], layers = head.layers || 1
  const sfx = (l, rev) => `l${l}` + (rev ? '_reverse' : '')
  // Tags for every word, with how sure the model is, and the message's intent.
  function read(text) {
    const toks = text.match(TOKEN) || []
    if (!toks.length) return { words: [], intent: 'other', intentP: 1 }
    let xs = toks.map(w => {
      const [s, ix] = feats(w, B), x = new Float32Array(E)
      for (let k = 0; k < E; k++) x[k] = W['shp.weight'].d[s * E + k]
      for (const i of ix) for (let k = 0; k < E; k++) x[k] += W['emb.weight'].d[i * E + k]
      return x.map(Math.tanh)
    })
    for (let l = 0; l < layers; l++) {
      const f = gru(xs, W, sfx(l, false), H), b = gru([...xs].reverse(), W, sfx(l, true), H).reverse()
      xs = f.map((v, j) => cat(v, b[j]))
    }
    const ow = W['out.weight'], ob = W['out.bias'].d, D = 2 * H
    const words = toks.map((w, j) => {
      const lg = tags.map((_, t) => { let a = ob[t]; for (let c = 0; c < D; c++) a += ow.d[t * D + c] * xs[j][c]; return a })
      const p = softmax(lg), best = p.indexOf(Math.max(...p)); return { w, tag: tags[best], p: p[best] }
    })
    let intent = 'swap', intentP = 1
    if (W['intent.weight']) {
      const mean = new Float32Array(D), mx = new Float32Array(D).fill(-1e9)
      for (const v of xs) for (let c = 0; c < D; c++) { mean[c] += v[c] / xs.length; mx[c] = Math.max(mx[c], v[c]) }
      const z = cat(mean, mx), iw = W['intent.weight'], ib = W['intent.bias'].d
      const p = softmax(intents.map((_, t) => { let a = ib[t]; for (let c = 0; c < 2 * D; c++) a += iw.d[t * 2 * D + c] * z[c]; return a }))
      intentP = Math.max(...p); intent = intents[p.indexOf(intentP)]
    }
    return { words, intent, intentP }
  }
  // Free text to the assistant's own command: { intent, cmd, sure, usd, missing }. cmd is null when nothing usable was found.
  function translate(text) {
    // Chat shorthand between two token names: "0.4 sol 2 usdc", "sol ke usdc" mean "to".
    text = text.replace(/(\$?[a-z]{3,7})\s+(2|ke|into2)\s+(?=\$?[a-z])/gi, (m, a) => SYM[a.toLowerCase()] || nearest(a, SYM) ? `${a} to ` : m)
    const { words: t, intent, intentP } = read(text)
    if (intent !== 'swap') return { intent, cmd: intent === 'other' ? null : intent, sure: intentP }
    // "sol", "eth" and "bnb" name both a token and a chain. When a side has no token but its chain word is also a
    // token name ("swap 10 usdc to sol"), that word is the token.
    for (const [tok, ch] of [['FROM', 'FCH'], ['TO', 'TCH']]) {
      if (t.some(x => x.tag === tok)) continue
      const c = t.filter(x => x.tag === ch && SYM[x.w.toLowerCase()])
      if (c.length === 1 && t.filter(x => x.tag === ch).length === 1) c[0].tag = tok
    }
    const pick = k => t.filter(x => x.tag === k).map(x => x.w)
    const F = pick('FROM')[0] && nearest(pick('FROM')[0], SYM), T = pick('TO')[0] && nearest(pick('TO')[0], SYM)
    if (!F || !T) return { intent: 'swap', cmd: null, sure: intentP, missing: !F ? 'from' : 'to' }
    const chainOf = k => { const ws = pick(k); return ws.length ? (CHAIN[ws.join(' ').toLowerCase()] || nearest(ws[0], CHAIN)) : null }
    const fc = chainOf('FCH'), tc = chainOf('TCH'), amt = parseAmount(pick('AMT'))
    const usdOnly = !!amt?.usd && !STABLE.has(F)        // "$50 of sol": a dollar amount is not a SOL amount
    const n = amt && !usdOnly ? amt.n : null
    const rc = pick('RCPT')[0], rf = pick('REF')[0]
    const cmd = `swap ${n != null ? n + ' ' : ''}${F}${fc ? ' on ' + fc : ''} to ${T}${tc ? ' on ' + tc : ''}${rc ? ' to ' + rc : ''}${rf ? ' refund ' + rf : ''}`
    const sure = Math.min(intentP, ...t.filter(x => x.tag !== 'O').map(x => x.p))
    return { intent: 'swap', cmd, sure, usd: usdOnly ? amt.n : null, from: F }
  }
  return { read, translate, version: head.v }
}
