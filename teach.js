// Teach Q404: players write swap orders the way they would say them, in any language, and fix what Brainblox
// Q404-0.1 got wrong. Each example is kept in this browser, signed with the player's ML-DSA-44 key when it is sent
// as a memo on Solana Edgenet (on its own board account, TEACH_BOARD, apart from XP syncs), and earns XP. tools/build-dataset.mjs reads every example from the chain, filters
// them with the same rules as check() below, and builds the training dataset for the next model, which goes on
// Solana mainnet with tools/upload-dataset.mjs.
import { createOrderModel } from './q404.js'
import { sendMemo, balance, airdrop, explorer, rpc, TEACH_BOARD } from './edgenet.js'

export const TOKENS = ['SOL', 'USDC', 'USDT', 'ETH', 'BNB', 'USDG', 'USDe']
export const CHAINS = ['solana', 'ethereum', 'base', 'bsc', 'robinhood']
export const MAX_LEN = 140, DAILY = 30, XP_EACH = 5
// Examples in the box, a different language each time it opens: any language works
export const SAMPLES = ['swpa ne kee 0.2 sol naar usdc aub', 'échange 0,5 sol contre usdc stp', 'tausche 10 usdc gegen eth auf base',
  'обменяй 0.2 sol на usdc', '把0.2个sol换成usdc', 'cambia 1 sol a usdt porfa', '0.3 solを usdcに交換して', 'troca 50 usdc por sol']
const DAY = 864e5
// The game is played offline, so q404.bin is fetched as soon as this module loads, while the page is still online.
const early = typeof window !== 'undefined' && navigator.onLine ? fetch('q404.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null) : null

// Wallet addresses never go on chain with a sentence: they become <address>.
// Q404-0.1 once for the whole page: Teach Q404 uses it, and in Lite and Core the game's chat uses it to spot swap orders.
let q404p = null
export const loadQ404 = () => q404p ||= (early || Promise.resolve(null)).then(b => b || fetch('q404.bin').then(r => r.ok ? r.arrayBuffer() : null))
  .then(b => b && createOrderModel(b)).catch(() => null)
export const clean = text => String(text || '').replace(/0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}/g, '<address>').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
// One example, with short keys to keep the memo small:
// { v, q: the model that read it, t: text, i: 'swap' or 'other', f, fc, to, tc: tokens and chains, g: what Q404 read, ok: Q404 was right }
// No amount: players teach language, not numbers.
export const teachMemo = ex => `brainblox teach v1 | ${JSON.stringify(ex)}`
export function parseTeach(memo) {
  const m = String(memo || '').match(/brainblox teach v1 \| (\{.*\})\s*$/)
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}
// The rules an example must pass, here before it is saved and again when the dataset is built. null means it passes.
export function check(ex) {
  if (!ex || ex.v !== 1 || typeof ex.t !== 'string') return 'Not a teach example.'
  const t = ex.t
  if (t !== clean(t)) return 'The text must be cleaned first.'
  if (t.replace(/<address>/g, '').replace(/[^\p{L}]/gu, '').length < 3) return 'Write a real sentence (a few words at least).'
  if (ex.i === 'other') return null
  if (ex.i !== 'swap') return 'Unknown kind of message.'
  if (!TOKENS.includes(ex.f) || !TOKENS.includes(ex.to)) return 'Pick both tokens.'
  if (ex.f === ex.to && (ex.fc || '') === (ex.tc || '')) return 'From and To are the same.'
  if (ex.fc && !CHAINS.includes(ex.fc) || ex.tc && !CHAINS.includes(ex.tc)) return 'Unknown chain.'
  // Players teach language only: what the message is and which tokens and chains it names. Amounts are never taught by
  // players, so nobody can teach Q404 that "0.2" means 20; Q404 learns numbers only from our own generated data.
  if ('a' in ex) return 'Amounts are not taught.'
  return null
}
// "swap 0.2 SOL on base to USDC on solana to <x> refund <y>" into the fields of an example.
export function fieldsOf(cmd) {
  const m = String(cmd || '').match(/^swap (?:([\d.]+) )?(\S+)(?: on (\S+))? to (\S+)(?: on (\S+))?/)
  if (!m) return null
  return { a: m[1] ? Number(m[1]) : null, f: m[2], fc: m[3] || '', to: m[4], tc: m[5] || '' }
}
export const cmdOf = ex => ex.i !== 'swap' ? 'not a swap order' : `swap ${ex.f}${ex.fc ? ' on ' + ex.fc : ''} → ${ex.to}${ex.tc ? ' on ' + ex.tc : ''}`

export function startTeach({ getKey, onTaught, getModel }) {
  let model = null, open = false, guess = null, n = Math.floor(Math.random() * SAMPLES.length)
  const store = () => `brainblox-teach-${getKey()?.address}`
  const load = () => { try { return JSON.parse(localStorage.getItem(store()) || '[]') } catch { return [] } }
  const save = list => { try { localStorage.setItem(store(), JSON.stringify(list)) } catch {} }

  const st = document.createElement('style')
  st.textContent = `#teach{position:fixed;background:#fff;color:#1E1650;border:2px solid #1E1650;border-radius:14px;box-shadow:4px 4px 0 #1E1650;padding:14px 18px;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,94vw);max-height:92vh;overflow:auto;font:400 15px/1.4 Inter,sans-serif;display:none;z-index:60}
  #teach b.t{font:400 30px 'Jersey 10',sans-serif}#teach .d{color:#6b5fa0;font-size:13px}#teach p{margin:4px 0 10px;color:#3d3566}
  #teach textarea{width:100%;height:64px;font:400 17px Inter,sans-serif;padding:8px 10px;border:2px solid #1E1650;border-radius:10px;resize:none}
  #teach button{font:600 14px Inter,sans-serif;padding:8px 16px;border-radius:999px;border:2px solid #1E1650;background:#3B2FC9;color:#fff;cursor:pointer}
  #teach button.ghost{background:#fff;color:#1E1650}#teach button:disabled{opacity:.45;cursor:default}
  #teach .out{margin-top:12px;padding:12px;border:2px solid #3B2FC9;border-radius:12px;background:#F4F1FF}
  #teach .g{font:600 13px Inter,sans-serif;color:#3B2FC9}#teach .g b{display:block;font-size:20px;color:#1E1650;margin-top:2px}
  #teach .f{display:grid;grid-template-columns:auto 1fr 1fr;gap:6px 8px;align-items:center;margin:10px 0}
  #teach .f span{font:600 13px Inter,sans-serif;color:#3d3566}#teach select,#teach input[type=text]{font:500 15px Inter,sans-serif;padding:6px 8px;border:2px solid #1E1650;border-radius:8px;background:#fff;min-width:0}
  #teach label.not{display:flex;gap:8px;align-items:center;justify-content:flex-start;font:400 14px Inter,sans-serif;color:#1E1650;margin:8px 0 0;text-transform:none;letter-spacing:0}#teach label.not input{width:auto;height:auto;margin:0;flex:0 0 auto}#teach .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
  #teach small{display:block;color:#6b5fa0;margin-top:8px;min-height:1.2em}#teach small.bad{color:#c2255c}#teach small a{color:#3B2FC9}
  #teach .foot{border-top:2px dashed #ECE9FF;margin-top:12px;padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}`
  document.head.append(st)
  const opt = (list, none) => (none ? `<option value="">${none}</option>` : '') + list.map(v => `<option>${v}</option>`).join('')
  const box = document.createElement('div'); box.id = 'teach'; box.className = 'box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Teach Q404')
  box.innerHTML = `<b class="t">Teach Q404</b> <span class="d">(Esc closes)</span>
    <p>Write a swap order the way you would say it, in any language, with slang or typos. Q404 reads it, and you fix anything it got wrong: what the message is and which tokens and chains it names (amounts are not taught). Each example earns ${XP_EACH} XP and goes into the training data for the next version, which ships with its full dataset on Solana mainnet.</p>
    <textarea id="tqIn" maxlength="${MAX_LEN}" placeholder=""></textarea>
    <div class="row"><button id="tqRead">Read it</button><span class="d" id="tqLen"></span><span class="d" style="margin-left:auto">This panel teaches Q404, it does not answer. To ask or swap, press T (chat).</span></div>
    <div class="out" id="tqOut" hidden>
      <div class="g">Q404 read<b id="tqG"></b></div>
      <label class="not"><input type="checkbox" id="tqNot"> This is not a swap order</label>
      <div class="f" id="tqF">
        <span>From</span><select id="tqFt">${opt(TOKENS)}</select><select id="tqFc">${opt(CHAINS, 'any chain')}</select>
        <span>To</span><select id="tqTt">${opt(TOKENS)}</select><select id="tqTc">${opt(CHAINS, 'any chain')}</select>
      </div>
      <button id="tqSave">✓ Q404 got it right</button>
    </div>
    <small id="tqNote"></small>
    <div class="foot"><span class="d" id="tqQ"></span><span class="row" style="margin:0"><button class="ghost" id="tqClose">Close</button><button id="tqSend">Send</button></span></div>`
  document.body.append(box)
  const q = s => box.querySelector(s), note = (html, bad) => { q('#tqNote').innerHTML = html; q('#tqNote').className = bad ? 'bad' : '' }

  function current() {
    if (q('#tqNot').checked) return { i: 'other' }
    return { i: 'swap', f: q('#tqFt').value, fc: q('#tqFc').value, to: q('#tqTt').value, tc: q('#tqTc').value }
  }
  const same = (x, y) => x.i === y.i && (x.i !== 'swap' || x.f === y.f && (x.fc || '') === (y.fc || '') && x.to === y.to && (x.tc || '') === (y.tc || ''))
  function edited() {
    if (!guess) return
    const fixed = !same(current(), guess)
    q('#tqSave').textContent = fixed ? 'Save my fix' : '✓ Q404 got it right'
    q('#tqF').style.opacity = q('#tqNot').checked ? .35 : 1
    q('#tqF').querySelectorAll('select,input').forEach(e => e.disabled = q('#tqNot').checked)
  }
  box.querySelectorAll('#tqF select,#tqF input,#tqNot').forEach(e => { e.oninput = edited; e.onchange = edited })

  async function read() {
    const text = clean(q('#tqIn').value)
    if (!text) { note('Write an order first.', true); return }
    note('Reading…')
    model ||= getModel?.() || await loadQ404()
    if (!model) { note('Could not load Q404 (q404.bin). Turn your internet on once and reload; after that it works offline.', true); return }
    const r = model.translate(text), fl = r.intent === 'swap' && fieldsOf(r.cmd)
    guess = fl ? { i: 'swap', f: fl.f, fc: fl.fc, to: fl.to, tc: fl.tc } : r.intent === 'swap' ? { i: 'swap', f: TOKENS.includes(r.from) ? r.from : 'SOL', fc: '', to: 'USDC', tc: '' } : { i: 'other' }
    guess.g = fl ? cmdOf(guess) : r.intent === 'swap' ? 'a swap, but it missed a token' : 'not a swap order'
    q('#tqG').textContent = guess.g
    q('#tqNot').checked = guess.i === 'other'
    if (guess.i === 'swap') { q('#tqFt').value = guess.f; q('#tqFc').value = guess.fc; q('#tqTt').value = guess.to; q('#tqTc').value = guess.tc }
    q('#tqOut').hidden = false; note(''); edited()
    if (!fl && r.intent === 'swap') q('#tqSave').textContent = 'Save my fix'
  }
  function keep() {
    const text = clean(q('#tqIn').value), list = load(), now = Date.now()
    const ex = { v: 1, q: 'Q404-0.1', t: text, ...current(), g: guess.g }
    ex.ok = guess.g !== 'a swap, but it missed a token' && same(current(), guess)
    if (ex.i !== 'swap') { delete ex.f; delete ex.fc; delete ex.to; delete ex.tc }
    if (ex.fc === '') delete ex.fc; if (ex.tc === '') delete ex.tc
    const bad = check(ex); if (bad) { note(bad, true); return }
    if (list.some(e => e.ex.t.toLowerCase() === text.toLowerCase())) { note('You already taught this one. Try another way of saying it.', true); return }
    if (list.filter(e => now - e.at < DAY).length >= DAILY) { note(`That is ${DAILY} today, the daily limit. Come back tomorrow.`, true); return }
    list.push({ ex, at: now, tx: null }); save(list)
    onTaught?.(ex)
    q('#tqIn').value = ''; q('#tqOut').hidden = true; guess = null
    note(`+${XP_EACH} XP. Saved here; it is signed with your ML-DSA-44 key when you send it.`)
    draw(); q('#tqIn').focus()
  }
  async function send() {
    if (!navigator.onLine) { note('Turn your internet on to send. Your examples stay saved here until then.', true); return }
    const key = getKey(), list = load(), todo = list.filter(e => !e.tx)
    if (!todo.length) return
    const btn = q('#tqSend'); btn.disabled = true
    try {
      if (await balance(key).catch(() => 0) < 1e7) {
        note('Claiming free test SOL for gas…'); await airdrop(key)
        for (let n = 0; n < 20 && await balance(key).catch(() => 0) < 1e7; n++) await new Promise(r => setTimeout(r, 1000))
      }
      let last = ''
      for (const [n, e] of todo.entries()) {
        note(`Signing with ML-DSA-44 and sending ${n + 1} of ${todo.length}…`)
        e.tx = last = await sendMemo(key, teachMemo(e.ex), undefined, TEACH_BOARD); save(list)
      }
      checked = true; note(`Sent ${todo.length} to Edgenet. <a href="${explorer('tx', last)}" target="_blank" rel="noopener">View the last one ↗</a>`)
    } catch (err) { note(`Sending failed (${err.message}). What was not sent stays saved here; try again in a moment.`, true) }
    btn.disabled = false; draw()
  }
  // Solana resets Edgenet now and then, which wipes every memo. When online, check that the last example sent is still
  // on chain; if it is gone, every example counts as not sent again, so one Send puts them back (they stay saved here).
  let checked = false
  async function recheck() {
    const list = load(), last = [...list].reverse().find(e => e.tx)
    if (checked || !last || !navigator.onLine) return
    try {
      const st = (await rpc('getSignatureStatuses', [[last.tx], { searchTransactionHistory: true }])).value[0]
      checked = true
      if (!st) { for (const e of list) e.tx = null; save(list); note('Edgenet was reset, so your sent examples are gone from the chain. They are still saved here: press Send to put them back.', true); draw() }
    } catch {}
  }
  function draw() {
    const list = load(), wait = list.filter(e => !e.tx).length
    q('#tqQ').textContent = `${list.length} taught · ${wait} waiting to send`
    q('#tqSend').textContent = wait ? `Send ${wait} to Edgenet` : list.length ? 'All sent' : 'Send'
    q('#tqSend').disabled = !wait
    q('#tqLen').textContent = `${q('#tqIn').value.length}/${MAX_LEN}`
  }
  q('#tqIn').oninput = () => { draw(); if (guess) { q('#tqOut').hidden = true; guess = null } }
  q('#tqIn').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); read() } }
  q('#tqRead').onclick = read; q('#tqSave').onclick = keep; q('#tqSend').onclick = send; q('#tqClose').onclick = () => toggle(false)
  box.addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false); e.stopPropagation() })
  addEventListener('online', () => { draw(); recheck() }); addEventListener('offline', draw)

  function toggle(on = !open) {
    if (on && !getKey()) return
    open = on; box.style.display = on ? 'block' : 'none'
    if (on) { recheck(); q('#tqIn').placeholder = 'e.g. ' + SAMPLES[n++ % SAMPLES.length]; document.exitPointerLock?.(); draw(); setTimeout(() => q('#tqIn').focus(), 30) }
  }
  return { get open() { return open }, toggle, _read: read, _keep: keep }
}
