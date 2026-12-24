// What the bunker can swap: each chain's native coin and its main USD stablecoins, as listed by NEAR Intents 1Click
// (GET https://1click.chaindefuser.com/v0/tokens, checked 2026-12-23). Shared by the game and the relayer.
export const CHAINS = [
  { id: 'sol', name: 'Solana', addr: 'sol' },
  { id: 'eth', name: 'Ethereum', addr: 'evm' },
  { id: 'base', name: 'Base', addr: 'evm' },
  { id: 'bsc', name: 'BNB Chain', addr: 'evm' },
  { id: 'hood', name: 'Robinhood Chain', addr: 'evm' },
]
export const ASSETS = [
  { chain: 'sol', symbol: 'SOL', decimals: 9, assetId: 'nep141:sol.omft.near' },
  { chain: 'sol', symbol: 'USDC', decimals: 6, assetId: 'nep141:sol-5ce3bf3a31af18be40ba30f721101b4341690186.omft.near', contract: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { chain: 'sol', symbol: 'USDT', decimals: 6, assetId: 'nep141:sol-c800a4bd850783ccb82c2b2c7e84175443606352.omft.near', contract: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
  { chain: 'eth', symbol: 'ETH', decimals: 18, assetId: 'nep141:eth.omft.near' },
  { chain: 'eth', symbol: 'USDC', decimals: 6, assetId: 'nep141:eth-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48.omft.near', contract: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
  { chain: 'eth', symbol: 'USDT', decimals: 6, assetId: 'nep141:eth-0xdac17f958d2ee523a2206206994597c13d831ec7.omft.near', contract: '0xdac17f958d2ee523a2206206994597c13d831ec7' },
  { chain: 'base', symbol: 'ETH', decimals: 18, assetId: 'nep141:base.omft.near' },
  { chain: 'base', symbol: 'USDC', decimals: 6, assetId: 'nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near', contract: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
  { chain: 'bsc', symbol: 'BNB', decimals: 18, assetId: 'nep141:bnb.omdep.near' },
  { chain: 'bsc', symbol: 'USDC', decimals: 18, assetId: 'nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near', contract: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' },
  { chain: 'bsc', symbol: 'USDT', decimals: 18, assetId: 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near', contract: '0x55d398326f99059ff775485246999027b3197955' },
  { chain: 'hood', symbol: 'ETH', decimals: 18, assetId: 'nep141:hood.omft.near' },
  { chain: 'hood', symbol: 'USDG', decimals: 6, assetId: 'nep141:hood-0x5fc5360d0400a0fd4f2af552add042d716f1d168.omft.near', contract: '0x5fc5360d0400a0fd4f2af552add042d716f1d168' },
  { chain: 'hood', symbol: 'USDe', decimals: 18, assetId: 'nep141:hood-0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34.omft.near', contract: '0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34' },
]
// Rough USD prices for the offline estimate only (the real price comes from the quote). Updated whenever the game is online.
export const PRICES = { SOL: 60.5, ETH: 1548.38, BNB: 460.66, USDC: 1, USDT: 1, USDG: 1, USDe: 1 }
export const FEE_BPS = 0                                         // Brainblox takes no fee

export const asset = id => ASSETS.find(a => a.assetId === id)
export const chainOf = id => CHAINS.find(c => c.id === id)
export const validAddress = (chain, s) => chainOf(chain)?.addr === 'evm'
  ? /^0x[0-9a-fA-F]{40}$/.test(s)
  : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)

// "1.5" with 9 decimals -> "1500000000"; null if not a positive number with at most that many decimals
export function toUnits(text, decimals) {
  const m = String(text).trim().match(/^(\d+)(?:\.(\d+))?$/); if (!m) return null
  const frac = (m[2] || ''); if (frac.length > decimals) return null
  const units = BigInt(m[1] + frac.padEnd(decimals, '0'))
  return units > 0n ? units.toString() : null
}
export function fromUnits(units, decimals, shown = 6) {
  const s = BigInt(units).toString().padStart(decimals + 1, '0'), i = s.slice(0, -decimals) || '0', f = decimals ? s.slice(-decimals) : ''
  const cut = f.slice(0, shown).replace(/0+$/, '')
  return cut ? `${i}.${cut}` : i
}
// The order a player signs. Kept small and in a fixed field order so its sha256 is the same everywhere.
export function orderText(o) {
  return JSON.stringify({ v: 1, owner: o.owner, from: o.from, to: o.to, amount: o.amount, recipient: o.recipient, refundTo: o.refundTo, t: o.t, n: o.n })
}
