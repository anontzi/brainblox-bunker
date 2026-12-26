// bunker.brainblox.world: the Bunker moved to brainblox.world/bunker, so every Brainblox page shares one key.
// Built into anontzi/brainblox-bunker by tools/build-bunker-app.mjs.
//  - No key in this browser: go straight to brainblox.world/bunker.
//  - A key here: unlock it with the PIN, then one click moves it. The key stays encrypted under the PIN; it goes from this
//    page to a brainblox.world window in this browser with postMessage, sent only to that exact origin, never to a server.
//    If the browser already keeps a different key for brainblox.world, nothing is replaced: you get this key's 24 words to switch yourself.
import { ensureKey } from './auth.js'
import { seedToWords } from './phrase.js'

const MAIN = location.protocol + '//' + location.host.replace(/^bunker\./, '')
const TO = MAIN + '/bunker'
const LOCKED = 'brainblox-mldsa-locked', SEED = 'brainblox-mldsa-seed', SKIP = ['brainblox-pin-tries', SEED, 'brainblox-mldsa-address']
const app = document.getElementById('app')
const short = a => a.slice(0, 4) + '…' + a.slice(-4)
const hasKey = () => { try { return !!(localStorage.getItem(LOCKED) || localStorage.getItem(SEED)) } catch { return false } }

if (!hasKey()) location.replace(TO)
else start()

function items(withKey) {
  const out = {}
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k.startsWith('brainblox-') || SKIP.includes(k) || (!withKey && k === LOCKED)) continue
    out[k] = localStorage.getItem(k)
  }
  return out
}

async function start() {
  app.innerHTML = '<div class="card"><h1>The Bunker moved</h1><p>It now lives at <b>brainblox.world/bunker</b>, next to the game, so every Brainblox page uses the same key. Your key lives only in this browser. Unlock it with your PIN to move it there.</p></div>'
  const key = await ensureKey()
  app.innerHTML = `<div class="card"><h1>Move your key</h1>
    <p>The Bunker now lives at <b>brainblox.world/bunker</b>. Move your key (${short(key.address)}) there in one click. It stays locked with the same PIN, and it goes from this page to brainblox.world inside your browser, never through a server. Your orders, vault history and settings come along.</p>
    <div class="btns"><button class="go" id="mv">Move my key to brainblox.world</button></div>
    <p class="note" id="st"></p></div>`
  document.getElementById('mv').onclick = () => move(key)
}

function move(key) {
  const st = document.getElementById('st'), btn = document.getElementById('mv')
  const w = window.open(MAIN + '/bunker-move', 'bbmove', 'popup,width=480,height=560')
  if (!w) return blocked(key)
  btn.disabled = true; st.textContent = 'Opening brainblox.world…'
  let fallback = setTimeout(() => blocked(key), 15000), result = null
  addEventListener('message', function on(e) {
    if (e.origin !== MAIN || e.source !== w || !e.data) return
    if (e.data.t === 'hello') {
      clearTimeout(fallback)
      const d = e.data
      result = !d.hasKey ? 'moved' : d.addr === key.address || (!d.addr && (d.addrs || []).includes(key.address)) ? 'same' : d.addr ? 'other' : 'unknown'
      w.postMessage({ t: 'move', items: items(result === 'moved') }, MAIN)
    }
    if (e.data.t === 'done') {
      removeEventListener('message', on)
      w.close()
      if (result === 'other' || result === 'unknown') return other(key, result === 'unknown')
      st.textContent = result === 'moved' ? 'Moved. Opening the Bunker…' : 'Your browser already has this key for brainblox.world. Opening the Bunker…'
      setTimeout(() => location.replace(TO), 900)
    }
  })
}

function words(key) {
  return `<div class="words">${seedToWords(key.seed).map((w, i) => `<span><i>${i + 1}</i>${w}</span>`).join('')}</div>`
}

function other(key, unknown) {
  app.innerHTML = `<div class="card"><h1>${unknown ? 'Your browser already has a key for brainblox.world' : 'Your browser has another key for brainblox.world'}</h1>
    <p>${unknown ? 'Your browser already keeps a key for brainblox.world, and we cannot tell yet whether it is this one, so nothing was replaced.' : 'Your browser already keeps a different key for brainblox.world, so nothing was replaced.'} Your orders and vault history from here were copied over; they show up when you sign in there with this key (${short(key.address)}).</p>
    <p>${unknown ? '<b>Same 24 words?</b> Then just continue. ' : ''}<b>To use this key there:</b> on brainblox.world/bunker, press <b>Forgot your PIN? Sign in with your 24 words</b> and type this key's 24 words. <b>To keep the key that is there:</b> just continue.</p>
    <div class="btns"><button id="sw">Show this key's 24 words</button><a class="go" href="${TO}">Go to brainblox.world/bunker</a></div><div id="wd"></div></div>`
  document.getElementById('sw').onclick = () => { document.getElementById('wd').innerHTML = words(key) + '<p class="note">These words are your key. They are not a Solana wallet phrase. Never type them anywhere else.</p>' }
}

function blocked(key) {
  const st = document.getElementById('st'); if (!st) return
  document.getElementById('mv').disabled = false
  st.innerHTML = `Your browser did not open the brainblox.world window. Allow pop-ups for this site and press the button again, or sign in at <a href="${TO}">brainblox.world/bunker</a> with your 24 words. <button id="sw2">Show my 24 words</button><span id="wd2"></span>`
  document.getElementById('sw2').onclick = () => { document.getElementById('wd2').innerHTML = words(key) }
}
