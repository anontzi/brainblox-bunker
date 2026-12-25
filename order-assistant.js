// The bunker's order assistant: a chat that turns a message like "swap 0.2 SOL to USDC" into a swap order draft.
// Typed commands are read by the strict parser below. Anything else goes to Brainblox Q404-0.1 (q404.js),
// which rewrites free wording ("turn half a sol into usdc pls") into a command, and that command goes through the same
// parser. It runs entirely in the page, works offline, and never signs anything: the draft goes to the Swap form,
// which checks every field again, and the player signs there with their ML-DSA key.
import { CHAINS, ASSETS, asset, chainOf, validAddress, toUnits, fromUnits } from './assets.js'

const CHAIN_WORDS = { sol: ['sol', 'solana'], eth: ['eth', 'ethereum', 'mainnet'], base: ['base'], bsc: ['bsc', 'bnb', 'bnbchain', 'binance'], hood: ['hood', 'robinhood'] }
const chainFrom = w => Object.keys(CHAIN_WORDS).find(id => CHAIN_WORDS[id].includes(w.toLowerCase().replace(/[^a-z]/g, '')))
const chainName = id => chainOf(id)?.name || id
const SYMBOLS = [...new Set(ASSETS.map(a => a.symbol))]
const symbolOf = w => SYMBOLS.find(s => s.toLowerCase() === w.toLowerCase())
const ADDR = /\b(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})\b/g
const addrChainOk = (chain, s) => validAddress(chain, s)

export const EXAMPLES = ['swap 0.2 SOL to USDC', 'swap 50 USDC to ETH on Base', 'swap 1 SOL to USDT to <Solana address>', 'refund <address>']

export const HELP = [
  ['(your own words)', 'Say it any way, like: swp 1k usdc 2 sol pls. Brainblox Q404-0.1 reads it, typos and all, and shows what it understood'],
  ['swap <amount> <token> to <token>', 'Start an order. Example: swap 0.2 SOL to USDC'],
  ['… on <chain>', 'Pick a chain for a token. Example: swap 50 USDC on Solana to ETH on Base'],
  ['… to <address>', 'Set who receives it. Example: swap 1 SOL to USDT to 7xKX…'],
  ['refund <address>', 'Where coins go back if the swap cannot be done'],
  ['recipient <address>', 'Change who receives it'],
  ['amount <number>', 'Change the amount'],
  ['flip', 'Swap the direction'],
  ['show', 'Show the order so far'],
  ['review', 'Open the order in the Swap form to check and sign'],
  ['clear', 'Start over'],
  ['tokens', 'What you can swap'],
  ['help', 'This list'],
]

// Picks the asset for a symbol: on the chain the player named, else on the hint chain (the other side's chain,
// so "SOL to USDC" stays on Solana), else the first chain that lists it.
function pick(sym, chain, hint) {
  const all = ASSETS.filter(a => a.symbol === sym)
  if (chain) return all.find(a => a.chain === chain) || null
  return all.find(a => a.chain === hint) || all[0] || null
}

const blank = () => ({ from: null, to: null, amount: '', recipient: '', refundTo: '' })

export function createAssistant(model = null) {
  let d = blank()
  const missing = () => {
    const m = []
    if (!d.from || !d.to) m.push('the tokens')
    if (!d.amount) m.push('the amount')
    if (!d.recipient) m.push(`the recipient (${d.to ? chainName(asset(d.to).chain) : 'destination'} address)`)
    if (!d.refundTo) m.push(`a refund address (${d.from ? chainName(asset(d.from).chain) : 'source'} address)`)
    return m
  }
  const line = () => {
    if (!d.from || !d.to) return 'No order yet.'
    const a = asset(d.from), b = asset(d.to)
    return `${d.amount || '?'} ${a.symbol} on ${chainName(a.chain)} → ${b.symbol} on ${chainName(b.chain)}` +
      `\nRecipient: ${d.recipient || '—'}\nRefund: ${d.refundTo || '—'}`
  }
  const next = () => {
    const m = missing()
    if (!m.length) return { text: `Order ready:\n${line()}\n\nSign it below with your ML-DSA key (offline, with your PIN).`, ready: true }
    return { text: `${line()}\n\nStill needed: ${m.join(', ')}.${m[0].startsWith('the recipient') ? ' Type: recipient <address>' : m[0].startsWith('a refund') ? ' Type: refund <address>' : ''}` }
  }
  // An address with no keyword: fill whichever side still needs one and fits.
  const placeAddress = s => {
    const a = d.from && asset(d.from), b = d.to && asset(d.to)
    if (b && !d.recipient && addrChainOk(b.chain, s)) { d.recipient = s; return true }
    if (a && !d.refundTo && addrChainOk(a.chain, s)) { d.refundTo = s; return true }
    return false
  }

  function reply(input) {
    const raw = input.trim(), low = raw.toLowerCase()
    if (!raw) return { text: '' }
    const words = low.split(/\s+/)
    const cmd = words[0]

    if (['help', 'commands', 'command', '?', '/help'].includes(cmd)) return { help: true, text: 'Here is everything I understand:' }
    if (['tokens', 'assets', 'coins', 'chains'].includes(cmd))
      return { text: CHAINS.map(c => `${c.name}: ${ASSETS.filter(a => a.chain === c.id).map(a => a.symbol).join(', ')}`).join('\n') }
    if (['clear', 'reset', 'cancel', 'new'].includes(cmd)) { d = blank(); return { text: 'Cleared. Start with something like: swap 0.2 SOL to USDC' } }
    if (['show', 'order', 'status'].includes(cmd)) return next()
    if (['review', 'sign', 'confirm', 'done', 'ok'].includes(cmd)) {
      const m = missing()
      return m.length ? { text: `Not yet. Still needed: ${m.join(', ')}.` } : { text: 'Opening it in the Swap form. Check every field, then sign with ML-DSA.', review: { ...d } }
    }
    if (cmd === 'flip' && words.length === 1) {
      if (!d.from || !d.to) return { text: 'There is no order to flip yet. Try: swap 0.2 SOL to USDC' }
      ;[d.from, d.to, d.recipient, d.refundTo] = [d.to, d.from, d.refundTo, d.recipient]
      d.amount = ''
      return { text: `Flipped. Set the new amount with: amount <number>\n\n${next().text}` }
    }
    if (['refund', 'recipient', 'receiver', 'send', 'to'].includes(cmd) && words.length >= 2 && !/^[\d.,]+$/.test(words[1])) {
      const s = raw.split(/\s+/)[1], side = cmd === 'refund' ? 'from' : 'to'
      if (!d[side]) return { text: 'Start the order first, then add addresses. Try: swap 0.2 SOL to USDC' }
      const chain = asset(d[side]).chain
      if (!addrChainOk(chain, s)) return { text: `That is not a ${chainName(chain)} address. ${chainOf(chain).addr === 'evm' ? 'It should start with 0x and have 40 hex characters.' : 'A Solana address is 32 to 44 letters and numbers.'}` }
      if (side === 'from') d.refundTo = s; else d.recipient = s
      return next()
    }
    if (cmd === 'amount') {
      if (!d.from) return { text: 'Start the order first. Try: swap 0.2 SOL to USDC' }
      const n = (words[1] || '').replace(',', '.'), a = asset(d.from)
      if (!toUnits(n, a.decimals)) return { text: `That amount does not work for ${a.symbol}. Use a positive number with at most ${a.decimals} decimals, like 0.25.` }
      d.amount = n; return next()
    }

    if (['swap', 'convert', 'exchange', 'trade'].includes(cmd)) {
      // swap <amount> <TOKEN> [on <chain>] to <TOKEN> [on <chain>] [to <address>] [refund <address>]
      const addrs = [...raw.matchAll(ADDR)].map(m => m[1])
      let rest = raw.replace(ADDR, ' ').split(/\s+/).slice(1).filter(Boolean)
      const refundIdx = rest.findIndex(w => w.toLowerCase() === 'refund')
      let refundAddr = null
      if (refundIdx >= 0 && addrs.length) { refundAddr = addrs.pop(); rest = rest.slice(0, refundIdx) }
      const m = rest.join(' ').match(/^([\d.,]+)?\s*([a-z]+)(?:\s+(?:on|from)\s+([a-z ]+?))?\s+(?:to|into|for|->|→)\s+([a-z]+)(?:\s+on\s+([a-z ]+?))?(?:\s+to)?\s*$/i)
      if (!m) return { unknown: true, text: 'I could not read that order. Write it like: swap 0.2 SOL to USDC' }
      const [, amt, s1, c1, s2, c2] = m
      const sym1 = symbolOf(s1), sym2 = symbolOf(s2)
      if (!sym1 || !sym2) return { soft: true, text: `I do not know ${!sym1 ? s1.toUpperCase() : s2.toUpperCase()}. Type "tokens" to see what you can swap.` }
      const ch1 = c1 ? chainFrom(c1) : null, ch2 = c2 ? chainFrom(c2) : null
      if ((c1 && !ch1) || (c2 && !ch2)) return { soft: true, text: `I do not know the chain "${c1 && !ch1 ? c1 : c2}". Chains: ${CHAINS.map(c => c.name).join(', ')}.` }
      const native = sym => ASSETS.find(a => a.symbol === sym && ['SOL', 'ETH', 'BNB'].includes(sym))
      const hint1 = ch1 || (ch2 && ASSETS.some(a => a.symbol === sym1 && a.chain === ch2) ? ch2 : null) || native(sym1)?.chain || (sym1 === 'USDC' || sym1 === 'USDT' ? 'sol' : null)
      const a = pick(sym1, ch1, hint1)
      const b = a && pick(sym2, ch2, a.chain)
      if (!a) return { text: `${sym1} is not on ${chainName(ch1)} here. Type "tokens" to see what is on each chain.` }
      if (!b) return { text: `${sym2} is not on ${chainName(ch2)} here. Type "tokens" to see what is on each chain.` }
      if (a.assetId === b.assetId) return { text: `From and to are the same (${a.symbol} on ${chainName(a.chain)}). Pick another token, or add "on <chain>".` }
      d = { ...blank(), from: a.assetId, to: b.assetId }
      if (amt) {
        const n = /^\d{1,3}(,\d{3})+$/.test(amt) ? amt.replace(/,/g, '') : amt.replace(',', '.')
        if (!toUnits(n, a.decimals)) return { soft: true, text: `That amount does not work for ${a.symbol}. Use a positive number with at most ${a.decimals} decimals.` }
        d.amount = n
      }
      for (const s of addrs) placeAddress(s)
      if (refundAddr) { if (addrChainOk(a.chain, refundAddr)) d.refundTo = refundAddr; else return { text: `The refund address is not a ${chainName(a.chain)} address.` } }
      return next()
    }

    // A bare address or number while an order is open.
    const lone = raw.match(/^\S+$/) && raw
    if (lone && d.from) {
      if (ADDR.test(lone)) { ADDR.lastIndex = 0; if (placeAddress(lone)) return next(); return { text: 'That address does not fit this order. Use "recipient <address>" or "refund <address>".' } }
      if (/^[\d.,]+$/.test(lone)) return reply('amount ' + lone)
    }
    ADDR.lastIndex = 0
    return { unknown: true, text: 'I only handle swap orders, so I did not get that. Try one of these, or type "help" for every command:' }
  }

  // Free wording: when the parser does not understand, Brainblox Q404-0.1 says what the message is for and, for a swap,
  // rewrites it as a command. Whatever it returns goes through the same parser as typed text.
  function answer(input) {
    const r = reply(input)
    if (!(r.unknown || r.soft) || !model) return r
    let t = null; try { t = model.translate(input) } catch {}
    if (!t) return r
    if (t.intent !== 'swap') return t.cmd && t.sure > 0.6 && r.unknown ? reply(t.cmd) : r
    if (!t.cmd) return r.soft ? r : { unknown: true, text: `Sounds like a swap, but I did not catch which token to swap ${t.missing === 'from' ? 'from' : 'to'}. Say it like: swap 0.2 SOL to USDC` }
    const r2 = reply(t.cmd)
    if (r2.unknown || r2.soft) return r
    const usd = t.usd ? `\nYou gave a dollar amount ($${t.usd}). I need the amount in ${t.from}: type amount <number>.` : ''
    const unsure = t.sure < 0.6 ? '\n(Not fully sure. Check it, or type "clear" and say it another way.)' : ''
    return { ...r2, read: t.cmd, text: `I read that as: ${t.cmd}${usd}${unsure}\n\n${r2.text}` }
  }
  return { reply: answer, get draft() { return { ...d } }, get active() { return !!(d.from || d.to) } }
}

export { fromUnits }
