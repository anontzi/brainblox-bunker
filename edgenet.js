// Small Solana Edgenet helpers for the browser: ML-DSA-44 keys, typed-signer addresses (SIMD-0759),
// v2 transactions with a memo, and a few RPC calls. Nothing here talks to a server of ours.
import { ml_dsa44, sha256, ed25519 } from './vendor/pq.js'

let override = null; try { override = localStorage.getItem('brainblox-rpc') } catch {}
export const RPC = override || 'https://edgenet.solana.com'   // the override exists only for testing
export const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
// Every XP sync also lists this read-only account, so the leaderboard can find all syncs in one query.
export const BOARD_SEED = 'brainblox xp board v1'
const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const enc = new TextEncoder()
export function b58(buf) {
  let n = 0n; for (const b of buf) n = n * 256n + BigInt(b)
  let s = ''; while (n) { s = A[Number(n % 58n)] + s; n /= 58n }
  for (const b of buf) { if (b) break; s = '1' + s }
  return s
}
export function unb58(s) {
  let n = 0n; for (const c of s) n = n * 58n + BigInt(A.indexOf(c))
  const out = new Uint8Array(32); for (let i = 31; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n }
  return out
}
export const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('')
const unhex = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16))
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length } return o }
const u32 = n => new Uint8Array(new Uint32Array([n]).buffer)
const u16 = n => new Uint8Array(new Uint16Array([n]).buffer)
const onCurve = a => { try { ed25519.Point.fromBytes(a); return true } catch { return false } }
export const BOARD = sha256(enc.encode(BOARD_SEED))
// Teach Q404 examples go to their own board, so many of them never push XP syncs out of the leaderboard's latest page
export const TEACH_BOARD = sha256(enc.encode('brainblox teach board v1'))

export function keyFromSeed(seed) {
  const keys = ml_dsa44.keygen(seed), kh = sha256(keys.publicKey)
  for (let bump = 255; bump >= 0; bump--) {
    const addr = sha256(cat(enc.encode('typed-signer'), [1], kh, [bump], new Uint8Array(32), enc.encode('ProgramDerivedAddress')))
    if (!onCurve(addr)) return { seed, keys, addr, bump, address: b58(addr) }
  }
}
export const signText = (key, text) => ml_dsa44.sign(enc.encode(text), key.keys.secretKey, { context: key.addr })
export const verifyText = (key, text, sig) => ml_dsa44.verify(sig, enc.encode(text), key.keys.publicKey, { context: key.addr })
export const seedHex = key => hex(key.seed)
export const keyFromHex = h => keyFromSeed(unhex(h))

export async function rpc(method, params, url = RPC) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result
}
// Who signed a transaction. Edgenet's json answer for v2 transactions may leave out the account list, so the raw
// transaction is read as a fallback: the first account key sits right after the 40-byte header and blockhash.
export async function signerOf(sig, url = RPC) {
  const j = await rpc('getTransaction', [sig, { encoding: 'json', maxSupportedTransactionVersion: 2 }], url).catch(() => null)
  const k = j?._addr || j?.transaction?.message?.accountKeys?.[0]
  if (typeof k === 'string') return k
  if (k?.pubkey) return k.pubkey
  const r = await rpc('getTransaction', [sig, { encoding: 'base64', maxSupportedTransactionVersion: 2 }], url).catch(() => null)
  if (!r?.transaction?.[0]) return null
  const tx = Uint8Array.from(atob(r.transaction[0]), c => c.charCodeAt(0))
  return tx[0] === 130 ? b58(tx.subarray(42, 74)) : null
}
// The memo text Edgenet returns with getSignaturesForAddress, without its "[length] " prefix.
export const memoText = m => String(m || '').replace(/^\[\d+\]\s*/, '')
export const balance = (key, url) => rpc('getBalance', [key.address], url).then(r => r.value)
export const airdrop = (key, url) => rpc('requestAirdrop', [key.address, 1e9], url)
export const explorer = (kind, id, url = RPC) => `https://explorer.solana.com/${kind}/${id}?cluster=custom&customUrl=${encodeURIComponent(url)}`

// A v2 transaction signed only with ML-DSA-44: send 0 lamports to yourself, plus a readable memo.
export async function sendMemo(key, text, url = RPC, board = BOARD) {
  const { value } = await rpc('getLatestBlockhash', [{ commitment: 'confirmed' }], url)
  const memo = enc.encode(text), transfer = cat(u32(2), new Uint8Array(8))
  const msg = cat([130, 1, 0, 3], u32(0b1100), unb58(value.blockhash), [2, 4], key.addr, new Uint8Array(32), unb58(MEMO), board,
    u32(50000), u32(1048576), [1, 2], u16(transfer.length), [2, 0], u16(memo.length), [0, 0], transfer, memo)
  const sig = ml_dsa44.sign(msg, key.keys.secretKey, { context: key.addr })
  const tx = cat(msg, [1, key.bump], key.keys.publicKey, sig)
  let bin = ''; for (const b of tx) bin += String.fromCharCode(b)
  return rpc('sendTransaction', [btoa(bin), { encoding: 'base64', skipPreflight: true }], url)
}
