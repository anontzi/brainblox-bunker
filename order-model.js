// The Brainblox order model in the browser: a small bidirectional GRU (trained by model/train.py) that tags each word
// of a free-form swap request, so "turn half a sol into usdc pls" becomes "swap 0.5 SOL to USDC". It runs on this
// device with no network once order-model.bin is loaded. The result is only a suggestion: order-assistant.js reads it
// with the same strict parser as a typed command, and the Swap form checks every field again before anything is signed.
// Features must match model/features.py exactly.

const TOKEN = /0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}|\d*\.\d+|\d+|[A-Za-z$]+|->|→|=>|,/g
const SYMS = new Set(['sol', 'solana', 'sols', '$sol', 'usdc', '$usdc', 'usdt', 'tether', 'eth', 'ether', '$eth', 'bnb', 'usdg', 'usde'])
const CHAINWORDS = new Set(['solana', 'sol', 'ethereum', 'eth', 'mainnet', 'base', 'bsc', 'bnb', 'chain', 'binance', 'robinhood', 'hood'])
const AMTWORDS = new Set(['half', 'quarter', 'a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'])
const te = new TextEncoder()
function fnv(s) { let h = 0x811c9dc5; for (const b of te.encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h }
function shape(w) {
  if (/^0x[0-9a-fA-F]{40}$/.test(w)) return 3
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w)) return 2
  if (/^(\d*\.\d+|\d+)$/.test(w)) return 1
  if (['->', '→', '=>', ','].includes(w)) return 4
  const l = w.toLowerCase()
  return SYMS.has(l) ? 5 : CHAINWORDS.has(l) ? 6 : AMTWORDS.has(l) ? 7 : 0
}
function feats(w, B) {
  const s = shape(w)
  if (s === 1 || s === 2 || s === 3) return [s, []]
  const l = w.toLowerCase(), p = '<' + l + '>'
  const f = ['w:' + l, 'p:' + l.slice(0, 3), 's:' + l.slice(-3)]
  for (let i = 0; i + 3 <= p.length; i++) f.push('t:' + p.slice(i, i + 3))
  return [s, f.slice(0, 16).map(x => 1 + fnv(x) % (B - 1))]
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
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * sc[r]
    W[t.name] = { d: out, rows, cols }
  }
  return { head, W }
}
const sig = x => 1 / (1 + Math.exp(-x))
function gru(xs, W, sfx, H) {
  const wi = W['gru.weight_ih_l0' + sfx], wh = W['gru.weight_hh_l0' + sfx], bi = W['gru.bias_ih_l0' + sfx].d, bh = W['gru.bias_hh_l0' + sfx].d
  const I = wi.cols, out = []; let h = new Float32Array(H)
  for (const x of xs) {
    const gi = new Float32Array(3 * H), gh = new Float32Array(3 * H)
    for (let r = 0; r < 3 * H; r++) {
      let a = bi[r], b = bh[r]
      for (let c = 0; c < I; c++) a += wi.d[r * I + c] * x[c]
      for (let c = 0; c < H; c++) b += wh.d[r * H + c] * h[c]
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

const SYM = { sol: 'SOL', solana: 'SOL', sols: 'SOL', $sol: 'SOL', usdc: 'USDC', $usdc: 'USDC', usdt: 'USDT', tether: 'USDT', eth: 'ETH', ether: 'ETH', $eth: 'ETH', bnb: 'BNB', usdg: 'USDG', usde: 'USDe' }
const CHAIN = { solana: 'solana', sol: 'solana', ethereum: 'ethereum', eth: 'ethereum', mainnet: 'ethereum', base: 'base', bsc: 'bsc', bnb: 'bsc', binance: 'bsc', 'bnb chain': 'bsc', robinhood: 'robinhood', hood: 'robinhood', 'robinhood chain': 'robinhood' }
const NUM = { half: 0.5, 'a quarter': 0.25, quarter: 0.25, a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

export async function loadOrderModel(url = 'order-model.bin') {
  const r = await fetch(url); if (!r.ok) throw new Error(`order model: ${r.status}`)
  const { head, W } = parse(await r.arrayBuffer()), { B, E, H, tags } = head
  // Tags for each token of the text, with how sure the model is.
  function tag(text) {
    const toks = text.match(TOKEN) || []
    const xs = toks.map(w => {
      const [s, ix] = feats(w, B), x = new Float32Array(E)
      for (let k = 0; k < E; k++) x[k] = W['shp.weight'].d[s * E + k]
      for (const i of ix) for (let k = 0; k < E; k++) x[k] += W['emb.weight'].d[i * E + k]
      return x.map(Math.tanh)
    })
    const f = gru(xs, W, '', H), b = gru([...xs].reverse(), W, '_reverse', H).reverse(), ow = W['out.weight'], ob = W['out.bias'].d
    return toks.map((w, j) => {
      const hcat = [...f[j], ...b[j]], lg = tags.map((_, t) => { let a = ob[t]; for (let c = 0; c < 2 * H; c++) a += ow.d[t * 2 * H + c] * hcat[c]; return a })
      const mx = Math.max(...lg), ex = lg.map(v => Math.exp(v - mx)), sum = ex.reduce((a, v) => a + v, 0)
      const best = lg.indexOf(mx); return { w, tag: tags[best], p: ex[best] / sum }
    })
  }
  // Free text to the assistant's own command, or null when the model does not find two tokens to swap.
  function translate(text) {
    const t = tag(text), pick = k => t.filter(x => x.tag === k).map(x => x.w)
    const F = SYM[(pick('FROM')[0] || '').toLowerCase()], T = SYM[(pick('TO')[0] || '').toLowerCase()]
    if (!F || !T) return null
    const fc = CHAIN[pick('FCH').join(' ').toLowerCase()] || CHAIN[(pick('FCH')[0] || '').toLowerCase()]
    const tc = CHAIN[pick('TCH').join(' ').toLowerCase()] || CHAIN[(pick('TCH')[0] || '').toLowerCase()]
    const a = pick('AMT'), aw = a.join(' ').toLowerCase()
    const digits = a.find(w => /^(\d*\.\d+|\d+)$/.test(w))
    const amt = digits ? digits.replace(/^\./, '0.') : /half/.test(aw) ? 0.5 : /quarter/.test(aw) ? 0.25 : a.map(w => NUM[w.toLowerCase()]).find(v => v > 1) ?? (a.length ? NUM[aw] ?? null : null)
    const rc = pick('RCPT')[0], rf = pick('REF')[0]
    const cmd = `swap ${amt != null ? amt + ' ' : ''}${F}${fc ? ' on ' + fc : ''} to ${T}${tc ? ' on ' + tc : ''}${rc ? ' to ' + rc : ''}${rf ? ' refund ' + rf : ''}`
    return { cmd, sure: Math.min(...t.filter(x => x.tag !== 'O').map(x => x.p)) }
  }
  return { tag, translate, bytes: r.headers.get('content-length') }
}
