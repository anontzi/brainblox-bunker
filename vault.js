// The Vault tab of the bunker: the player's open relay vault on Solana devnet (brainblox-openrelay).
// One ML-DSA-44 key, one vault: the same key and PIN as the game. Orders are signed offline with the PIN, then sent
// online to the open relay yard on Edgenet, where anyone can execute them; the official relayer runs any left after 120 seconds.
// The program checks every field; nobody else can move the vault. Not audited: one order takes at most 1 SOL.
import * as OR from './vendor/openrelay.js'
import { explorer as edgeExplorer, balance as edgeBalance, airdrop as edgeAirdrop } from './edgenet.js'
import qrcode from './vendor/qr.js'

const NET = {
  label: 'Solana devnet',
  program: 'eyr2uY8wPpvnEhGXC8knQF67HUWJgN1jJwNhM1s7kdm',
  relayer: 'https://relay.brainblox.world',
  tx: s => `https://explorer.solana.com/tx/${s}?cluster=devnet`,
  addr: a => `https://explorer.solana.com/address/${a}?cluster=devnet`,
}
try { NET.relayer = localStorage.getItem('brainblox-openrelay-relayer') || NET.relayer } catch {}
// Coming soon: on the public site the Vault can be looked at but not used while the team tests it.
// Team testers turn it on in their browser: localStorage['brainblox-vault-team'] = '1'.
let TEAM = false
try { TEAM = localStorage.getItem('brainblox-vault-team') === '1' } catch {}
const PREVIEW = !TEAM
const SOON = '<div class="warn soon"><b>Coming soon</b>Our team is still testing the vault on devnet. Look around all you like; nothing here can be used yet.</div>'
const FEE = 10_000n                // lamports for whoever sends the order (the relayer's minimum)
const LAMPORTS = 1_000_000_000n
const enc = s => btoa(String.fromCharCode(...s))
const sol = l => (Number(l) / 1e9).toLocaleString('en-US', { maximumFractionDigits: 6 })
const toLamports = s => { const m = String(s).trim().replace(',', '.').match(/^(\d+)(?:\.(\d{0,9}))?$/); return m ? BigInt(m[1]) * LAMPORTS + BigInt((m[2] || '').padEnd(9, '0')) : null }
const short = a => a.slice(0, 4) + '…' + a.slice(-4)
const validSol = a => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a || '')
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

async function relayer(path, body) {
  const r = await fetch(NET.relayer + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  const j = await r.json().catch(() => ({ error: 'the relayer did not answer' }))
  if (!r.ok || j.error) throw new Error(j.error || 'HTTP ' + r.status)
  return j
}

export function createVault({ app, key, screen: screen0, gateScreen, confirmPin, setBusy }) {
  const screen = PREVIEW ? (h, ...a) => screen0(SOON + h, ...a) : screen0
  const $ = s => app.querySelector(s)
  const STORE = `brainblox-vault-${key.address}`
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || { history: [] } } catch { return { history: [] } } }
  const save = s => { try { localStorage.setItem(STORE, JSON.stringify(s)) } catch {} }
  const pk = enc(key.keys.publicKey)
  let info = null

  async function home() {
    if (PREVIEW) return preview()
    const st = load()
    if (st.pending) return st.pending.signature ? sendScreen(st.pending) : home2()
    return home2()
  }

  // Preview: the screens with a made-up empty vault at the key's real address, every action locked. No relayer needed.
  async function preview(open = false) {
    const { vault } = await OR.vaultFor(NET.program, key.keys.publicKey)
    info = { vault, state: open ? 'open' : 'none', rent: '53272000', balance: open ? '53272000' : '0', next: '0' }
    open ? openScreen() : makeScreen()
    for (const id of ['#act', '#cp', '#send', '#close', '#rf']) { const b = $(id); if (b) b.disabled = true }
    app.querySelectorAll('.addr, #vqr').forEach(e => e.classList.add('blur'))
    app.querySelectorAll('a.ghost').forEach(a => a.remove())
    const t = document.createElement('div'); t.className = 'btns'
    t.innerHTML = `<button class="ghost" id="vpv">${open ? 'Back to making a vault' : 'See an open vault'}</button>`
    t.style.marginBottom = '16px'
    app.querySelector('.soon').after(t); $('#vpv').onclick = () => preview(!open)
    const w = app.querySelector('.warn:not(.soon)')
    if (w && !open) { w.classList.remove('ok'); w.innerHTML = '<b>When it opens</b>You send at least 0.069 SOL to your vault address and press Activate. About 0.053 SOL of it is a rent deposit, given back when you close the vault. Do not send anything yet.' }
  }

  async function home2() {
    if (PREVIEW) return preview()
    screen(`<h1>Vault</h1><p class="sub">Your open relay vault on ${NET.label}. Only your ML-DSA key can move it.</p><div class="note" id="vs">Reading your vault…</div>`, on => { if (on && !info) refresh() })
    if (navigator.onLine) refresh()
    else $('#vs').innerHTML = '<b>Turn your internet on</b> to read your vault. Orders are still signed offline.'
  }

  async function refresh() {
    try { info = await relayer('/vault/' + encodeURIComponent(pk)) } catch (e) { $('#vs') && ($('#vs').innerHTML = `Could not reach the relayer${/fetch/i.test(e.message) ? "" : ": " + esc(e.message)}. Check your internet and try again in a moment. <button class="ghost" id="vretry">Try again</button>`); $('#vretry') && ($('#vretry').onclick = () => { info = null; home2() }); return }
    info.state === 'open' ? openScreen() : makeScreen()
  }

  function qr(canvas, text) {
    const q = qrcode(0, 'M'); q.addData(text); q.make()
    const n = q.getModuleCount(), sc = 5; canvas.width = canvas.height = (n + 8) * sc; const g = canvas.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#1E1650'
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * sc, (y + 4) * sc, sc, sc)
  }

  // ---- No vault yet (or closed): send SOL to its address, then activate ----
  function makeScreen() {
    const rent = BigInt(info.rent), bal = BigInt(info.balance), enough = bal >= rent
    const min = rent + 15_728_000n   // the rent plus a little to send: 0.069 SOL at today's rent
    const up3 = l => ((l + 999_999n) / 1_000_000n * 1_000_000n)   // rounded up to 0.001 SOL
    screen(`<h1>Make your vault</h1><p class="sub">${info.state === 'closed' ? 'Your vault is closed. Send SOL to the same address to open it again.' : 'One vault per key, the same in the game, the bunker and the open relay page.'}</p>
      <div class="vgrid"><canvas id="vqr" aria-label="QR code of your vault address"></canvas><div>
        <label>Vault address (${NET.label})</label><div class="addr" id="va">${info.vault}</div>
        <div class="btns"><button class="ghost" id="cp">Copy address</button><a class="ghost" href="${NET.addr(info.vault)}" target="_blank" rel="noopener">Explorer ↗</a></div>
        <div class="warn${enough ? ' ok' : ''}"><b>${enough ? 'Ready to activate' : `Send at least ${sol(up3(min))} SOL`}</b>${enough ? `It holds ${sol(bal)} SOL.` : `About ${(Number(rent) / 1e9).toFixed(3)} SOL becomes the vault's rent deposit, given back when you close it. It holds ${sol(bal)} SOL now.`} This is devnet SOL: get some at <a href="https://faucet.solana.com" target="_blank" rel="noopener">faucet.solana.com</a>.</div>
      </div></div>
      <div class="err" id="err"></div>
      <div class="btns"><button class="go" id="act" ${enough ? '' : 'disabled'}>Activate my vault</button><button class="ghost" id="rf">Check again</button></div>
      <div class="note">Activating locks your ML-DSA public key into the vault, forever. Our relayer pays the transaction fee. Not audited yet: keep at most 1 SOL in your vault.</div>`)
    qr($('#vqr'), info.vault)
    $('#cp').onclick = () => navigator.clipboard?.writeText(info.vault).then(() => { $('#cp').textContent = 'Copied' })
    $('#rf').onclick = () => { info = null; home2() }
    $('#act').onclick = async () => {
      $('#act').disabled = true; $('#act').textContent = 'Activating…'; $('#err').textContent = ''
      try { const r = await relayer('/vault', { publicKey: pk }); const st = load(); st.history.unshift({ kind: 'activate', tx: r.signature, at: Date.now() }); save(st); info = null; home2() }
      catch (e) { $('#err').textContent = e.message; $('#act').disabled = false; $('#act').textContent = 'Activate my vault' }
    }
  }

  // Orders posted to the yard that have not run yet: their numbers are taken, so the next order comes after them.
  const waiting = () => load().history.filter(h => (h.via === 'yard' || h.via === 'board') && h.number != null && BigInt(h.number) >= BigInt(info.next))
  const nextToSign = () => waiting().reduce((n, h) => (BigInt(h.number) + 1n > n ? BigInt(h.number) + 1n : n), BigInt(info.next))

  // ---- Open vault: balance, send, close, history ----
  function openScreen() {
    const rent = BigInt(info.rent), bal = BigInt(info.balance), free = bal > rent ? bal - rent : 0n, st = load()
    const hist = st.history.slice(0, 12).map(h => `<li><span>${h.kind === 'activate' ? 'Vault activated' : h.kind === 'close' ? `Closed to ${short(h.to)}` : `Sent ${sol(h.amount)} SOL to ${short(h.to)}`}</span><span>${h.via === 'yard' || h.via === 'board' ? `${h.number != null && BigInt(h.number) >= BigInt(info.next) ? 'waiting in the yard · ' : ''}<a href="${edgeExplorer('tx', h.tx)}" target="_blank" rel="noopener">yard ↗</a>` : h.tx ? `<a href="${NET.tx(h.tx)}" target="_blank" rel="noopener">tx ↗</a>` : ''}</span></li>`).join('')
    screen(`<h1>Your vault</h1><p class="sub">On ${NET.label}. Only your ML-DSA key can move it.</p>
      <div class="vstats"><div><label>Can send</label><b>${sol(free)} SOL</b></div><div><label>Rent deposit</label><b>${sol(rent)} SOL</b></div><div><label>Next order</label><b>#${info.next}</b></div></div>
      ${bal > LAMPORTS ? '<div class="warn"><b>More than 1 SOL</b>Not audited yet: keep at most 1 SOL in your vault.</div>' : ''}
      ${waiting().length ? `<div class="warn"><b>${waiting().length === 1 ? 'An order is waiting in the yard' : waiting().length + ' orders are waiting in the yard'}</b>Orders run in order: a new one runs only after ${waiting().map(h => '#' + h.number).join(', ')}. Anyone can execute it on the <a href="https://brainblox.world/openrelay" target="_blank" rel="noopener">open relay page</a>.</div>` : ''}
      <label>Vault address</label><div class="addr">${info.vault}</div>
      <div class="btns"><button class="go" id="send">Send SOL</button><button class="ghost" id="close">Close vault</button><button class="ghost" id="rf">Refresh</button></div>
      <h2 class="vh">History on this device</h2><ul class="vhist">${hist || '<li><span>Nothing yet.</span></li>'}</ul>
      <div class="note">Top up from any wallet by sending devnet SOL to the vault address. One order takes at most 1 SOL, fee included.</div>`)
    $('#send').onclick = () => form('send', free)
    $('#close').onclick = () => form('close', bal)
    $('#rf').onclick = () => { info = null; home2() }
  }

  // ---- Fill in and sign, offline ----
  function form(kind, max) {
    const closing = kind === 'close', d = { to: '', amount: '' }
    gateScreen(`<h1>${closing ? 'Close your vault' : 'Send from your vault'}</h1><p class="sub">${closing ? 'Everything in the vault, the rent deposit included, goes to the address you pick, minus the sender fee.' : 'Fill in the order and sign it with the internet off.'}</p>
      <label for="vto">To (Solana address)</label><input id="vto" autocomplete="off" spellcheck="false" placeholder="Solana address">
      ${closing ? '' : `<label for="vam">Amount (SOL)</label><input id="vam" inputmode="decimal" placeholder="0.0" autocomplete="off"><div class="est">Up to ${sol([max - FEE, LAMPORTS - FEE].reduce((a, b) => (a < b ? a : b)) > 0n ? [max - FEE, LAMPORTS - FEE].reduce((a, b) => (a < b ? a : b)) : 0n)} SOL in one order. Sender fee: ${sol(FEE)} SOL.</div>`}
      <div class="err" id="err"></div>
      <div class="btns"><button class="go" id="sg" disabled>Sign with ML-DSA</button><button class="ghost" id="bk">Back</button></div>
      <div class="note">The order expires in one hour. Whoever sends it cannot change the address, the amount or the fee.</div>`, 'offline',
      'Turn off your internet', 'Wi-Fi off, or airplane mode. Vault orders are signed offline, like swaps.', () => check())
    function check() {
      if (!$('#sg')) return
      const a = closing ? 0n : toLamports(d.amount)
      const why = d.to && !validSol(d.to) ? 'That is not a Solana address.' : !closing && d.amount && a === null ? 'Check the amount.'
        : !closing && a !== null && a + FEE > OR.MAX_PER_ORDER ? 'One order takes at most 1 SOL, fee included.'
        : !closing && a !== null && a + FEE > max ? 'More than the vault can send.' : closing && max > OR.MAX_PER_ORDER + BigInt(info.rent) ? 'A close takes at most 1 SOL plus the rent: send some out first.' : ''
      $('#err').textContent = why
      $('#sg').disabled = navigator.onLine || !!why || !validSol(d.to) || (!closing && !(a > 0n))
    }
    $('#vto').oninput = e => { d.to = e.target.value.trim(); check() }
    if (!closing) $('#vam').oninput = e => { d.amount = e.target.value; check() }
    $('#bk').onclick = () => openScreen()
    $('#sg').onclick = async () => {
      $('#sg').disabled = true
      if (!await confirmPin(key, closing ? 'close your vault' : 'send from your vault')) return check()
      const amount = closing ? 0n : toLamports(d.amount)
      const number = nextToSign()
      const order = OR.encodeOrder({ network: OR.NETWORK.devnet, program: NET.program, vault: info.vault, number,
        expires: BigInt(Math.floor(Date.now() / 1000) + 3600), kind: closing ? OR.KIND.closeVault : OR.KIND.sendSol, destination: d.to, amount, fee: FEE })
      const signature = OR.signOrder(order, key.keys.secretKey)
      const pending = { kind, to: d.to, amount: amount.toString(), number: String(number), order: enc(order), signature: enc(signature), at: Date.now() }
      const st = load(); st.pending = pending; save(st)
      sendScreen(pending)
    }
    check()
  }

  // ---- Send it, online: to the open relay yard ----
  function sendScreen(p) {
    const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
    const what = p.kind === 'close' ? `Close the vault to ${short(p.to)}` : `Send ${sol(p.amount)} SOL to ${short(p.to)}`
    gateScreen(`<h1>Signed</h1><p class="sub">${what} · order #${p.number}. Now send it.</p>
      <div class="warn"><b>It goes in the open relay yard</b>Posted on Solana Edgenet with your own ML-DSA key. Anyone can execute it on the open relay page and earn the ${sol(FEE)} SOL fee. If nobody executes it within 120 seconds, our official relayer does.</div>
      <div class="err" id="err"></div><div class="note" id="res"></div>
      <div class="btns"><button class="go" id="viaB">Post to the yard</button><button class="ghost" id="drop">Throw this order away</button></div>`, 'online',
      'Turn your internet on', 'The order is signed. Go online to send it.')
    const done = (via, tx) => {
      const st = load(); st.pending = null
      st.history.unshift({ kind: p.kind, to: p.to, amount: p.amount, number: p.number, via, tx, at: Date.now() }); save(st)
      info = null
      screen(`<h1>${via === 'yard' ? 'Posted' : 'Sent'}</h1><p class="sub">${what}.</p>
        <div class="warn ok"><b>${via === 'yard' ? 'In the open relay yard' : 'Done'}</b>${via === 'yard' ? 'Anyone can execute it now on the open relay page. If nobody does within 120 seconds, our official relayer does. Your vault pays once it runs.' : 'The relayer brought it on chain.'} <a href="${via === 'yard' ? edgeExplorer('tx', tx) : NET.tx(tx)}" target="_blank" rel="noopener">See the transaction ↗</a></div>
        <div class="btns"><button class="go" id="bk">Back to my vault</button></div>`)
      $('#bk').onclick = () => home2()
    }
    $('#viaB').onclick = async () => {
      $('#viaB').disabled = true; $('#err').textContent = ''
      try {
        if (await edgeBalance(key) < 100_000) { $('#res').textContent = 'Getting Edgenet gas from the faucet…'; await edgeAirdrop(key); for (let i = 0; i < 20 && await edgeBalance(key) < 100_000; i++) await new Promise(r => setTimeout(r, 1500)) }
        $('#res').textContent = 'Posting to the yard…'
        const tx = await OR.postToYard(key, dec(p.order), dec(p.signature))
        done('yard', tx)
      } catch (e) { $('#err').textContent = e.message; $('#res').textContent = ''; $('#viaB').disabled = false }
    }
    $('#drop').onclick = () => { const st = load(); st.pending = null; save(st); info = null; home2() }
  }

  return { open: home }
}
