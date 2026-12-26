// The standalone /bunker page (separate from the game). Offline: build a swap order and sign it with the ML-DSA-44 key.
// Online, only to sync: put the order on Solana Edgenet, wait for confirmation, get a deposit address from the relayer.
// Then turn the internet off again, send the deposit, and watch the wallet for the funds.
import { CHAINS, ASSETS, PRICES, asset, chainOf, validAddress, toUnits, fromUnits, orderText } from './assets.js'
import { signText, sendMemo, balance, airdrop, hex, explorer, rpc } from './edgenet.js'
import { sha256 } from './vendor/pq.js'
import qrcode from './vendor/qr.js'
import { ensureKey, confirmPin } from './auth.js'
import { rewardsScreen, savedBind, REWARDS_LIVE, recheckBind } from './rewards.js'
import { createAssistant, HELP, EXAMPLES } from './order-assistant.js'
import { loadOrderModel } from './q404.js'
import { startTeach } from './teach.js'
import { createVault } from './vault.js'

let RELAYER = 'https://swap.brainblox.world'
try { RELAYER = localStorage.getItem('brainblox-relayer') || RELAYER } catch {}
const enc = new TextEncoder()
const app = document.getElementById('app'), pill = document.getElementById('netPill')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const $ = s => app.querySelector(s)

// Everything must be in memory before the internet goes off, fonts included.
const orderModel = loadOrderModel('q404.bin').catch(() => null)   // Brainblox Q404-0.1, kept in memory for offline use
await Promise.allSettled(["400 20px 'Jersey 10'", '400 15px Inter', '600 15px Inter', "14px 'JetBrains Mono'", '700 24px Caveat'].map(f => document.fonts.load(f)))

// One listener for the whole page: the header pill, plus whatever the current screen wants to do.
let onNet = () => {}
const net = () => { const on = navigator.onLine; pill.textContent = on ? 'Online' : 'Offline'; pill.classList.toggle('on', on); onNet(on) }
addEventListener('online', net); addEventListener('offline', net)
const screen = (html, watch = () => {}) => { app._rw = null; app.innerHTML = html; onNet = watch; net(); scrollTo(0, 0) }
// A gate over the whole screen: the form or order behind it cannot be touched until the internet is in the state
// this step needs (off to build and sign, on to sync). It lifts by itself when the player switches.
const WIFI = off => `<svg viewBox="0 0 24 24" fill="none" stroke="#1E1650" stroke-width="2" stroke-linecap="round"><path d="M2 8.5a15 15 0 0 1 20 0"/><path d="M5 12a10 10 0 0 1 14 0"/><path d="M8.5 15.5a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="#1E1650"/>${off ? '<path d="M3 3l18 18" stroke="#c0263b" stroke-width="2.6"/>' : ''}</svg>`
// Before the page says "turn off your internet" it makes sure everything works offline: the Q404 model is in memory and,
// in the bunker app, the service worker has stored every file. On brainblox.world/bunker (no service worker) the open tab
// has everything loaded, so it only must not be reloaded while offline.
let offlineState = null
async function checkOffline() {
  const model = await Promise.race([orderModel.then(m => !!m), sleep(8000).then(() => false)])
  const sw = navigator.serviceWorker, reg = sw && await sw.getRegistration().catch(() => null)
  if (!reg) return offlineState = { ready: model, tab: true, have: 0, total: 0 }
  const worker = (await Promise.race([sw.ready, sleep(5000)]))?.active
  const ans = worker && await new Promise(res => {
    const ch = new MessageChannel(); ch.port1.onmessage = e => res(e.data); worker.postMessage('ready?', [ch.port2]); setTimeout(() => res(null), 3000)
  })
  return offlineState = { ready: model && !!ans && ans.have === ans.total, tab: false, have: ans?.have || 0, total: ans?.total || 0 }
}
function whenOfflineReady(update) {
  let stop = false
  ;(async () => { while (!stop) { const st = await checkOffline(); update(st); if (st.ready) return; await sleep(1000) } })()
  return () => { stop = true }
}

function gateScreen(html, need, title, text, watch = () => {}, extra = '') {
  screen(`<div class="gated">${html}</div><div class="ngate" hidden><div class="box${need === 'online' ? ' on' : ''}">${WIFI(need === 'offline')}<b>${title}</b><p>${text}</p>${extra}</div></div>`, on => {
    const block = need === 'offline' ? on : !on
    app.querySelector('.ngate').hidden = !block
    app.querySelector('.gated').inert = block
    watch(on)
  })
  if (need !== 'offline') return
  // While it is not all stored yet, the gate says to keep the internet on; once it is, it says to turn it off.
  const box = app.querySelector('.ngate .box'), paint = st => {
    if (!box.isConnected) return stopCheck()
    if (st.ready) {
      box.className = 'box'
      box.innerHTML = `${WIFI(true)}<span class="rdy">✓ Ready offline${st.tab ? '' : `: ${st.total} of ${st.total} files on this device`}</span><b>${title}</b><p>${text}${st.tab ? ' Keep this tab open and do not reload it while you are offline.' : ''}</p>`
    } else {
      box.className = 'box wait'
      box.innerHTML = `${WIFI(false)}<b>Getting ready for offline</b><p>Keep your internet on for a moment. ${st.total ? `Saving the app on this device: ${st.have} of ${st.total} files.` : 'Loading the order model and the app files.'}</p>`
    }
  }
  const stopCheck = whenOfflineReady(paint)
  if (offlineState) paint(offlineState); else paint({ ready: false, have: 0, total: 0 })
}

screen(`<h1>Bunker</h1><p class="sub">Sign in with your ML-DSA-44 key.</p>`)
const key = await ensureKey()
recheckBind(key); addEventListener('online', () => recheckBind(key))   // puts the rewards binding back after an Edgenet reset
const STORE = `brainblox-bunker-page-${key.address}`
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) } catch { return null } }
const save = o => { try { o ? localStorage.setItem(STORE, JSON.stringify(o)) : localStorage.removeItem(STORE) } catch {} }
const chainName = id => chainOf(id)?.name || id
const assetsOn = chain => ASSETS.filter(a => a.chain === chain)
const label = a => `${a.symbol} on ${chainName(a.chain)}`
const prices = () => { try { return { ...PRICES, ...JSON.parse(localStorage.getItem('brainblox-prices') || '{}') } } catch { return PRICES } }

// ---- 1. Build and sign, offline ----------------------------------------------------------------
const draft = { fromChain: 'sol', from: ASSETS[0].assetId, toChain: 'base', to: assetsOn('base')[1].assetId, amount: '', recipient: '', refundTo: '' }
function form() {
  const s = draft
  const opt = (list, sel) => list.map(c => `<option value="${c.id ?? c.assetId}"${(c.id ?? c.assetId) === sel ? ' selected' : ''}>${c.name ?? c.symbol}</option>`).join('')
  gateScreen(`<h1>Offline swap</h1><p class="sub">Fill in the order and sign it with the internet off.</p>
    <div class="two">
      <div class="side"><b>FROM</b>
        <div class="row"><div><label for="fc">Chain</label><select id="fc">${opt(CHAINS, s.fromChain)}</select></div>
        <div><label for="fa">Token</label><select id="fa">${opt(assetsOn(s.fromChain), s.from)}</select></div></div>
        <label for="am">Amount</label><input id="am" inputmode="decimal" placeholder="0.0" autocomplete="off"><div class="est" id="usd"></div>
        <label for="rf" id="fl"></label><input id="rf" autocomplete="off" spellcheck="false"></div>
      <div class="side"><b>TO</b>
        <div class="row"><div><label for="tc">Chain</label><select id="tc">${opt(CHAINS, s.toChain)}</select></div>
        <div><label for="ta">Token</label><select id="ta">${opt(assetsOn(s.toChain), s.to)}</select></div></div>
        <label>You get (estimate)</label><input id="get" readonly tabindex="-1"><div class="est"></div>
        <label for="rc" id="rl"></label><input id="rc" autocomplete="off" spellcheck="false"></div>
    </div>
    <div class="warn" id="gate"></div>
    <div class="err" id="err"></div>
    <div class="btns"><button class="go" id="sign" disabled>Sign with ML-DSA</button></div>
    <div class="note">If the swap cannot be done, coins go back to the refund address. No Brainblox fee, only the 1Click fee.</div>`, 'offline',
    'Turn off your internet', 'Wi-Fi off, or airplane mode. Orders are built and signed offline, so the form opens once you are offline.', () => check())
  $('#am').value = s.amount; $('#rc').value = s.recipient; $('#rf').value = s.refundTo
  function check() {
    const a = asset(s.from), b = asset(s.to), p = prices(), units = toUnits(s.amount, a.decimals), off = !navigator.onLine
    $('#usd').textContent = units ? `≈ $${(Number(s.amount) * (p[a.symbol] || 0)).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : ''
    $('#get').value = units && p[b.symbol] ? `≈ ${(Number(s.amount) * p[a.symbol] / p[b.symbol]).toLocaleString('en-US', { maximumFractionDigits: 6 })} ${b.symbol}` : `— ${b.symbol}`
    $('#rl').textContent = `Recipient (${chainName(b.chain)} address)`; $('#rc').placeholder = chainOf(b.chain).addr === 'evm' ? '0x…' : 'Solana address'
    $('#fl').textContent = `Refund address (${chainName(a.chain)})`; $('#rf').placeholder = chainOf(a.chain).addr === 'evm' ? '0x…' : 'Solana address'
    const okR = validAddress(b.chain, s.recipient), okF = validAddress(a.chain, s.refundTo)
    $('#rc').classList.toggle('bad', !!s.recipient && !okR); $('#rf').classList.toggle('bad', !!s.refundTo && !okF)
    const why = a.assetId === b.assetId ? 'From and to are the same.' : !units && s.amount ? 'Check the amount.' : s.recipient && !okR ? `That is not a ${chainName(b.chain)} address.` : s.refundTo && !okF ? `That is not a ${chainName(a.chain)} address.` : ''
    $('#err').textContent = why
    $('#gate').className = off ? 'warn ok' : 'warn'
    $('#gate').innerHTML = off ? '<b>You are offline.</b>Sign your order now.' : '<b>Turn off your internet.</b>Wi-Fi off, or airplane mode. Signing unlocks once you are offline.'
    $('#sign').disabled = !off || !!why || !units || !okR || !okF
  }
  $('#fc').onchange = e => { s.fromChain = e.target.value; s.from = assetsOn(s.fromChain)[0].assetId; s.refundTo = ''; form() }
  $('#tc').onchange = e => { s.toChain = e.target.value; s.to = assetsOn(s.toChain)[0].assetId; s.recipient = ''; form() }
  $('#fa').onchange = e => { s.from = e.target.value; check() }
  $('#ta').onchange = e => { s.to = e.target.value; check() }
  $('#am').oninput = e => { s.amount = e.target.value.replace(',', '.'); check() }
  $('#rc').oninput = e => { s.recipient = e.target.value.trim(); check() }
  $('#rf').oninput = e => { s.refundTo = e.target.value.trim(); check() }
  $('#sign').onclick = async () => {
    $('#sign').disabled = true
    if (!await confirmPin(key, 'sign this swap')) return check()
    signed(signOrder(s))
  }
  check()
}

// Sign a filled-in order with the ML-DSA key (after the PIN) and keep it as the current order.
function signOrder(s) {
  const a = asset(s.from)
  const order = { owner: key.address, from: s.from, to: s.to, amount: toUnits(s.amount, a.decimals), recipient: s.recipient, refundTo: s.refundTo, t: Date.now(), n: hex(crypto.getRandomValues(new Uint8Array(6))) }
  const text = orderText(order), o = { hash: hex(sha256(enc.encode(text))), order, sig: hex(signText(key, text)).slice(0, 64) }
  save(o); return o
}
const summary = o => { const a = asset(o.order.from), b = asset(o.order.to); return `${fromUnits(o.order.amount, a.decimals)} ${label(a)} → ${label(b)}` }

// ---- 2. Go online, only to sync ----------------------------------------------------------------
function signed(o, error = '') {
  let started = false
  gateScreen(`<h1>Order signed</h1><p class="sub">${summary(o)}</p>
    <label>Order hash (ML-DSA-44 signed)</label><div class="mono">${o.hash}</div>
    <div class="warn" id="gate"></div><div class="err">${error}</div>
    <div class="btns"><button id="drop">Discard order</button>${error ? '<button class="go" id="retry">Try again</button>' : ''}</div>`, 'online',
    'Turn your internet on', 'Your order is signed. Go online only long enough to put it on Edgenet and get your deposit address. It syncs by itself.', on => {
    $('#gate').innerHTML = on ? `<b>You are online.</b>${error ? 'The last sync did not finish.' : 'Syncing your order…'}` : '<b>Turn your internet on to sync.</b>Only long enough to put the order on Edgenet and get your deposit address.'
    if ($('#retry')) $('#retry').disabled = !on
    if (on && !error && !started) { started = true; sync(o) }
  }, '<div class="btns"><button class="small" id="drop2">Discard order</button></div>')
  $('#drop').onclick = () => { save(null); form() }
  $('#drop2').onclick = () => { if (confirm('Discard this signed order?')) { save(null); form() } }
  if ($('#retry')) $('#retry').onclick = () => sync(o)
}

async function confirmed(tx) {
  for (let i = 0; i < 30; i++) {
    const v = (await rpc('getSignatureStatuses', [[tx], { searchTransactionHistory: true }]).catch(() => null))?.value?.[0]
    if (v?.err) throw new Error('The transaction failed on Edgenet.')
    if (v && ['confirmed', 'finalized'].includes(v.confirmationStatus)) return true
    await sleep(1000)
  }
  return false
}

async function sync(o) {
  syncing = true; tabs.querySelectorAll('button').forEach(b => b.disabled = true)
  try { await syncing_(o) } finally { syncing = false; tabs.querySelectorAll('button').forEach(b => b.disabled = false) }
}
// Online: memo on Edgenet, wait for it, then the deposit address from the relayer. Used by the Swap tab and the chat.
async function syncCore(o, step) {
    fetch(RELAYER + '/prices').then(r => r.ok && r.json()).then(p => p && localStorage.setItem('brainblox-prices', JSON.stringify(p))).catch(() => {})
    if (!o.tx) {
      if (await balance(key).catch(() => 0) < 1e7) { step('Claiming free test SOL for gas…'); await airdrop(key); for (let n = 0; n < 20 && await balance(key).catch(() => 0) < 1e7; n++) await sleep(1000) }
      step('Putting your order on Solana Edgenet…')
      o.tx = await sendMemo(key, `bbx swap v1 ${o.hash}`); o.sent = Date.now(); save(o)
    }
    step('Waiting for Edgenet to confirm…')
    if (!await confirmed(o.tx)) {
      if (Date.now() - o.sent > 120e3) { delete o.tx; save(o) }      // its blockhash has expired: send a new one next time
      throw new Error('Edgenet has not confirmed the transaction yet.')
    }
    step('Confirmed. Asking for your deposit address…')
    const r = await fetch(RELAYER + '/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order: o.order, tx: o.tx }) })
    const j = await r.json().catch(() => ({ error: 'The relayer gave no answer.' }))
    if (!r.ok || !j.quote?.depositAddress) throw new Error(j.error || `Relayer ${r.status}`)
    o.quote = j.quote; save(o); return o
}
async function syncing_(o) {
  screen(`<h1>Syncing</h1><p class="sub" id="step">Checking gas on Edgenet…</p><div class="note">Keep your internet on until the deposit address appears.</div>`)
  const step = t => { const e = $('#step'); if (e) e.textContent = t }
  try { deposit(await syncCore(o, step)) }
  catch (e) { signed(o, e.message === 'Failed to fetch' ? 'Could not reach the network.' : e.message) }
}

// ---- 3. Tx hash and deposit address, then offline again ----------------------------------------
function deposit(o) {
  const q = o.quote, a = asset(o.order.from), b = asset(o.order.to), late = Date.now() > Date.parse(q.deadline)
  screen(`<h1>${late ? 'Deposit window closed' : `Send your ${a.symbol}`}</h1><p class="sub">${summary(o)}</p>
    <div class="warn" id="gate"></div>
    <label>Edgenet tx hash (confirmed)</label><div class="mono">${o.tx}</div>
    <button class="small" data-copy="${o.tx}">Copy tx hash</button> <a class="note" href="${explorer('tx', o.tx)}" target="_blank" rel="noopener">View on explorer (needs internet)</a>
    ${late ? '<div class="note">Do not send anything to this address now. If you already sent in time, check your wallet.</div>' : `
    <div class="dep"><canvas id="qr" aria-label="Deposit address QR code"></canvas><div>
      <div class="big">${q.amountInFormatted || fromUnits(o.order.amount, a.decimals)} ${a.symbol}</div>
      <div class="note" style="margin:0 0 6px">on <b>${chainName(a.chain)}</b>, exactly this coin, in one transfer</div>
      <label>Deposit address</label><div class="mono">${q.depositAddress}</div>
      ${q.depositMemo ? `<label>Memo (required)</label><div class="mono">${q.depositMemo}</div>` : ''}
      <button class="small" data-copy="${q.depositAddress}">Copy address</button></div></div>
    <div class="note">You get about <b>${q.amountOutFormatted} ${b.symbol}</b> on ${chainName(b.chain)}, sent to ${o.order.recipient}.
      Send before <b>${new Date(q.deadline).toLocaleString('en-US', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' })}</b>; a late deposit is refunded to ${o.order.refundTo}.
      Scan the QR with your phone wallet to pay while this computer stays offline.</div>`}
    <div class="btns"><button class="go" id="again">New order</button></div>`, on => {
    $('#gate').className = on ? 'warn' : 'warn ok'
    $('#gate').innerHTML = on ? '<b>Synced. You can turn your internet off now.</b>The order is already signed and on Edgenet; nothing here needs the internet any more. Send the deposit, for example by scanning the QR with your phone wallet.'
      : '<b>You are offline.</b>Send your deposit, then check your wallet and wait for the funds to arrive.'
  })
  app.querySelectorAll('[data-copy]').forEach(el => el.onclick = () => navigator.clipboard?.writeText(el.dataset.copy).then(() => el.textContent = 'Copied'))
  $('#again').onclick = () => { if (late || confirm('Start a new order? Copy this deposit address first if you have not sent yet.')) { save(null); draft.amount = ''; form() } }
  if (late) return
  const qr = qrcode(0, 'M'); qr.addData(q.depositAddress); qr.make()
  const n = qr.getModuleCount(), c = $('#qr'), sc = 6; c.width = c.height = (n + 8) * sc; const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#1E1650'
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + 4) * sc, (y + 4) * sc, sc, sc)
}


// ---- Assistant: a small keyword chat that fills in the swap order (order-assistant.js) --------------
// It runs in this page with no download and no network. It never signs: "review" opens the Swap form with the
// order filled in, and the player checks it and signs there as usual.
const assistant = createAssistant(await orderModel)
const log = [{ who: 'bot', text: `Tell me the swap you want, in your own words or as a command like "swap 0.2 SOL to USDC". I fill in the order, you check it and sign it with your ML-DSA key. Type "help" to see every command.`, ex: ['turn half a sol into usdc', ...EXAMPLES.slice(0, 2)] }]
const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
// The assistant also keeps the internet rule: build and sign offline, go online only to sync, then offline again.
// Until the player does what the current step needs, every answer is that reminder (help still works).
const stage = () => { const o = load(); return !o ? 'build' : o.quote ? 'deposit' : 'signed' }
function netRule(on) {
  const st = stage()
  if (st === 'build' && on) return 'You are online. Turn your internet off first (Wi-Fi off, or airplane mode): orders are built and signed offline. I will wait.'
  if (st === 'signed' && !on) return 'Your order is signed. Turn your internet on now, only long enough to sync it to Edgenet and get your deposit address.'
  if (st === 'signed' && on) return 'You are online. Your order is syncing; the deposit address appears here in a moment.'
  if (st === 'deposit' && on) return 'Your order is synced. You can turn your internet off now. Send the deposit from your wallet (scan the QR in the Swap tab with your phone) and wait for the funds.'
  return null
}
function chatScreen() {
  let lastOn = null
  screen(`<h1>Assistant</h1><p class="sub">Swap by chat, read by Brainblox Q404-0.1 on this device: build the order, sign it with your PIN offline, sync it online, send the deposit.</p>
    <div class="chat" id="chat"></div>
    <form class="ask" id="ask"><input id="q" placeholder="swap 0.2 SOL to USDC" autocomplete="off" spellcheck="false"><button class="go" type="submit">Send</button></form>
    <div class="chips"><button data-q="help">help</button><button data-q="tokens">tokens</button><button data-q="show">show</button><button data-q="clear">clear</button></div>`, on => {
    // Say something whenever the connection changes while the chat is open.
    if (lastOn === null) { lastOn = on; const r = netRule(on); if (r && log[log.length - 1]?.text !== r) { log.push({ who: 'bot', text: r, net: true }); draw() } return }
    if (on === lastOn) return
    lastOn = on
    const r = netRule(on)
    log.push({ who: 'bot', net: true, text: r || (stage() === 'build' ? 'You are offline now. Good. Tell me the swap you want, like "swap 0.2 SOL to USDC".' : stage() === 'deposit' ? 'You are offline. Send your deposit from your wallet, then wait for the funds to arrive.' : 'OK.') })
    draw()
  })
  function draw() {
    const box = $('#chat'); if (!box) return
    box.innerHTML = log.map(m => `<div class="msg ${m.who}${m.net ? ' net' : ''}">${esc(m.text)}${m.html || ''}${m.acts ? `<div class="ex">${m.acts.map(([a, l]) => `<button data-act="${a}"${m.done ? ' disabled' : ''}>${l}</button>`).join('')}</div>` : ''}${m.help ? `<table>${HELP.filter(([c]) => c !== 'review').map(([c, d]) => `<tr><td>${esc(c)}</td><td>${esc(d)}</td></tr>`).join('')}</table>` : ''}${m.ex ? `<div class="ex">${m.ex.map(e => `<button data-q="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}</div>`).join('')
    box.scrollTop = box.scrollHeight
  }
  let busy = false
  const say = async text => {
    if (!text.trim() || busy) return
    log.push({ who: 'me', text })
    const rule = netRule(navigator.onLine), isHelp = /^(help|commands?|\?|\/help|tokens|assets|coins|chains)\b/i.test(text.trim())
    if (rule && !isHelp && stage() !== 'deposit') { log.push({ who: 'bot', text: rule, net: true }); draw(); return }
    const r = assistant.reply(text)
    // Q404 answers in about 10 ms: a short "thinking" beat, then the answer types out, so it reads like a reply
    const m = { who: 'bot', text: '' }; log.push(m)
    const steps = ['reading your message', /\d/.test(text) ? 'working out the amount' : 'thinking', 'checking the order']
    busy = true
    for (const [i, st] of steps.entries()) {
      for (let d = 0; d < 3; d++) { m.text = st + '.'.repeat(d + 1); draw(); await sleep(110 + Math.random() * 60) }
      if (i === 0 && text.length < 8) break
    }
    const full = r.text, step = Math.max(2, Math.ceil(full.length / 60))
    for (let i = step; i < full.length; i += step) { m.text = full.slice(0, i); draw(); await sleep(16) }
    const ready = r.ready || r.review
    Object.assign(m, { text: r.review ? 'Order ready. Check it, then sign it here with your PIN.' : full, help: r.help, ex: r.unknown ? EXAMPLES : null, acts: ready ? [['sign', 'Sign with ML-DSA'], ['drop', 'Discard']] : null }); busy = false
    draw()
  }
  // The whole swap in the chat, with the internet rule: sign offline, sync online, deposit, then offline again.
  const netIs = want => new Promise(res => navigator.onLine === want ? res() : addEventListener(want ? 'online' : 'offline', () => res(), { once: true }))
  const bot = (text, extra = {}) => { const m = { who: 'bot', text, ...extra }; log.push(m); draw(); return m }
  async function act(a, m) {
    m.done = true; draw()
    if (a === 'drop') { assistant.reply('clear'); bot('Discarded. Tell me a new swap whenever you like.'); return }
    const d = assistant.reply('review').review
    if (!d) { bot('The order is not complete yet. Say "show" to see what is missing.'); return }
    if (load() && !confirm('You already have an order in progress. Replace it with this one? Only if you have not sent a deposit for it.')) { m.done = false; draw(); return }
    if (navigator.onLine) { bot('Turn your internet off first (Wi-Fi off, or airplane mode): orders are signed offline. I will wait.', { net: true }); await netIs(false) }
    if (!await confirmPin(key, 'sign this swap')) { m.done = false; bot('Not signed. Press Sign again when you are ready.'); return }
    const o = signOrder(d); assistant.reply('clear'); chatBusy = true
    bot(`Signed with ML-DSA-44 ✓ (${o.hash.slice(0, 12)}…)\nNow turn your internet on to sync it: only long enough to put it on Edgenet and get your deposit address.`, { net: true })
    await chatSync(o).finally(() => chatBusy = false)
  }
  async function chatSync(o) {
    for (;;) {
      await netIs(true)
      const st = bot('You are online. Syncing…')
      try { await syncCore(o, t => { st.text = t; draw() }); st.text = 'Synced ✓ The order is on Edgenet.'; draw(); break }
      catch (e) {
        st.text = `The sync did not finish: ${e.message === 'Failed to fetch' ? 'could not reach the network' : e.message}.`
        const t = bot('', { acts: [['retry', 'Try again']] })
        await new Promise(res => { retry = () => { t.done = true; res() } })
      }
    }
    const q = o.quote, a = asset(o.order.from), b = asset(o.order.to)
    const qr = qrcode(0, 'M'); qr.addData(q.depositAddress); qr.make()
    const n = qr.getModuleCount(), cv = document.createElement('canvas'), sc = 5; cv.width = cv.height = (n + 8) * sc
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#1E1650'
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + 4) * sc, (y + 4) * sc, sc, sc)
    bot(`Send exactly ${q.amountInFormatted || fromUnits(o.order.amount, a.decimals)} ${a.symbol} on ${chainName(a.chain)}, in one transfer, to:\n${q.depositAddress}${q.depositMemo ? `\nMemo (required): ${q.depositMemo}` : ''}\nYou get about ${q.amountOutFormatted} ${b.symbol} on ${chainName(b.chain)}. Send before ${new Date(q.deadline).toLocaleTimeString()}, or it is refunded to ${o.order.refundTo}.`,
      { html: `<img src="${cv.toDataURL()}" alt="Deposit address QR code" style="display:block;width:150px;height:150px;margin:8px 0;border-radius:8px;image-rendering:pixelated">`, acts: [['copy:' + q.depositAddress, 'Copy address']] })
    const wait = bot('Waiting for your deposit…')
    for (let seen = false; ;) {
      await sleep(8000)
      if (!navigator.onLine) { if (seen) return; continue }
      try {
        const p = new URLSearchParams({ depositAddress: q.depositAddress }); if (q.depositMemo) p.set('depositMemo', q.depositMemo)
        const j = await fetch(RELAYER + '/swap/status?' + p).then(r => r.json()), s = j?.status
        if (s === 'SUCCESS') { bot(`Swap done ✓ ${j.details?.amountOutFormatted || q.amountOutFormatted} ${b.symbol} sent to ${o.order.recipient}. You can turn your internet off again.`); return }
        if (s === 'REFUNDED' || s === 'FAILED') { bot(s === 'REFUNDED' ? `Refunded: your deposit went back to ${o.order.refundTo}.` : 'The swap failed. Nothing was swapped; check your refund address.'); return }
        if (!seen && (s === 'KNOWN_DEPOSIT_TX' || s === 'PROCESSING')) {
          seen = true; wait.text = 'Deposit seen ✓'
          bot('Your deposit is in. Turn your internet off now: 1Click finishes the swap by itself and the coins land in your wallet, even while you are offline.', { net: true })
        }
      } catch {}
    }
  }
  let retry = () => {}
  $('#ask').onsubmit = e => { e.preventDefault(); const q = $('#q'); say(q.value); q.value = ''; q.focus() }
  app.querySelector('.chips').onclick = e => { const q = e.target.closest('button')?.dataset.q; if (q) say(q) }
  $('#chat').onclick = e => {
    const btn = e.target.closest('button[data-act]')
    if (btn) {
      const a = btn.dataset.act, m = log.find(x => x.acts?.some(([k]) => k === a) && !x.done)
      if (a.startsWith('copy:')) return navigator.clipboard?.writeText(a.slice(5)).then(() => btn.textContent = 'Copied')
      if (a === 'retry') return retry()
      if (m) act(a, m)
      return
    }
    const q = e.target.closest('button')?.dataset.q; if (!q) return; if (q.includes('<')) { $('#q').value = q.replace(/\s*<[^>]+>/, ' ').trimEnd() + ' '; $('#q').focus() } else say(q) }
  draw(); $('#q').focus()
  // An order signed earlier and not synced yet: the chat picks it up and syncs it once the internet is on.
  if (stage() === 'signed' && !chatBusy) { chatBusy = true; bot('Your signed order is waiting. Turn your internet on to sync it.', { net: true }); chatSync(load()).finally(() => chatBusy = false) }
}
let chatBusy = false
function review(o) {
  if (load() && !confirm('You already have an order in progress. Replace it with this one? Only if you have not sent a deposit for it.')) return
  save(null)
  const a = asset(o.from), b = asset(o.to)
  Object.assign(draft, { fromChain: a.chain, from: a.assetId, toChain: b.chain, to: b.assetId, amount: o.amount, recipient: o.recipient, refundTo: o.refundTo })
  tab('swap')
}

// Tabs: Assistant, Swap and Rewards wallet; the Vault (open relay, devnet) opens from the button next to Online/Offline. Swap reopens the current order where it was; a reload does the same.
const tabs = document.getElementById('tabs')
let syncing = false
const vaultBtn = document.getElementById('vaultBtn')
function tab(t) {
  tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t))
  vaultBtn.classList.toggle('on', t === 'vault')
  paintDrop(t)
  tabs.querySelector('[data-t="rewards"]').textContent = !REWARDS_LIVE ? 'Rewards · soon' : savedBind(key) ? 'Rewards wallet ✓' : 'Rewards wallet'
  if (t === 'assistant') return chatScreen()
  if (t === 'vault') return vault.open()
  if (t === 'rewards') { onNet = () => {}; scrollTo(0, 0); rewardsScreen(app, key, { onBound: () => { tabs.querySelector('[data-t="rewards"]').textContent = 'Rewards wallet ✓' } }); return }
  const current = load(); current?.quote ? deposit(current) : current ? signed(current) : form()
}
const vault = createVault({ app, key, screen, gateScreen, confirmPin })
// Teach Q404 opens over the current tab: examples for the next model's training data (teach.js)
let readyModel = null; orderModel.then(m => { readyModel = m })
const teach = startTeach({ getKey: () => key, getModel: () => readyModel })
// On phones the tabs are one dropdown in the header, where the Vault button is: it shows the current tab, its menu the others.
const tdrop = document.getElementById('tdrop'), tcur = document.getElementById('tcur'), tmenu = document.getElementById('tmenu')
function paintDrop(t) {
  const all = [...tabs.querySelectorAll('button')]
  const items = [{ t: 'vault', label: '🔐 Vault' }, ...all.map(b => ({ t: b.dataset.t, label: b.textContent }))]
  tcur.querySelector('span').textContent = items.find(i => i.t === t)?.label || ''
  tmenu.innerHTML = items.filter(i => i.t !== t).map(i => `<li><button data-t="${i.t}">${i.label}</button></li>`).join('')
}
tcur.onclick = e => { e.stopPropagation(); tmenu.hidden = !tmenu.hidden; tcur.setAttribute('aria-expanded', String(!tmenu.hidden)) }
tmenu.onclick = e => { const t = e.target.closest('button')?.dataset.t; tmenu.hidden = true; if (t === 'teach') return teach.toggle(true); if (t && !syncing) tab(t) }
document.addEventListener('click', e => { if (!e.target.closest('#tdrop')) tmenu.hidden = true })
tabs.hidden = false
tdrop.hidden = false
vaultBtn.hidden = false
vaultBtn.onclick = () => { if (!syncing) tab('vault') }
tabs.onclick = e => { const t = e.target.closest('button')?.dataset.t; if (t === 'teach') return teach.toggle(true); if (t && !syncing) tab(t) }
tab(load() ? 'swap' : 'vault')   // opens on the Vault, or on the swap order still in progress
