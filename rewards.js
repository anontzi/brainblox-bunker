// Rewards wallet: a player binds one public Solana address to their ML-DSA-44 key, once and for good.
// No wallet connection: the player pastes the address of the wallet that holds $BBLX. Rewards only ever go to that
// address, so binding someone else's address gains nothing. The binding is an ML-DSA-signed memo on Solana Edgenet,
// sent with the same board account as XP syncs, so the leaderboard and the rewards script can read every binding.
// Rules (checked by leaderboard.html and rewards.mjs, which read the chain): the first binding of a key counts,
// and a wallet belongs to the first key that bound it.
import { sendMemo, balance, airdrop, explorer, rpc, b58, unb58, BOARD, signerOf as signer, memoText } from './edgenet.js'
import { ed25519 } from './vendor/pq.js'

// On: players can bind a wallet in the bunker, and snapshots run every 4 hours (rewards.mjs). The pool is filled by the team.
export const REWARDS_LIVE = true

export const bindText = wallet => `brainblox bind | wallet ${wallet} | ML-DSA-44`
export const parseBind = memo => (String(memo || '').match(/brainblox bind \| wallet ([1-9A-HJ-NP-Za-km-z]{32,44})\b/) || [])[1] || null

// A normal wallet address: base58 of 32 bytes that is a point on the ed25519 curve (program-derived addresses are not).
export function validWallet(s) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || '')) return false
  const bytes = unb58(s); if (b58(bytes) !== s) return false
  try { ed25519.Point.fromBytes(bytes); return true } catch { return false }
}
const short = a => a.slice(0, 6) + '…' + a.slice(-6)
const STORE = key => `brainblox-bind-${key.address}`
export function savedBind(key) { try { return JSON.parse(localStorage.getItem(STORE(key))) } catch { return null } }
const remember = (key, v) => { try { localStorage.setItem(STORE(key), JSON.stringify(v)) } catch {} }

// Every memo on the board, oldest first: [{ sig, memo, t }]. Edgenet returns the memo with each signature.
export async function readBoard(url, board = BOARD) {
  const all = []; let before
  for (;;) {
    const page = (await rpc('getSignaturesForAddress', [b58(board), { limit: 1000, ...(before ? { before } : {}) }], url)).filter(Boolean)
    all.push(...page.filter(s => !s.err).map(s => ({ sig: s.signature, memo: memoText(s.memo), t: (s.blockTime || 0) * 1000 })))
    if (page.length < 1000) break; before = page[page.length - 1].signature
  }
  return all.reverse()
}
export const signerOf = (sig, url) => signer(sig, url)
// Every binding on the board, oldest first: [{ player, wallet, tx, t }].
export async function readBinds(url) {
  const out = []
  for (const e of await readBoard(url)) {
    const wallet = parseBind(e.memo); if (!wallet) continue
    const player = await signerOf(e.sig, url); if (player) out.push({ player, wallet, tx: e.sig, t: e.t })
  }
  return out
}
// The rules above, applied to a list of bindings.
export function settle(binds) {
  const byPlayer = new Map(), owner = new Map()
  for (const b of binds) {
    if (byPlayer.has(b.player) || owner.has(b.wallet)) continue
    byPlayer.set(b.player, b); owner.set(b.wallet, b.player)
  }
  return byPlayer
}

// Solana resets Edgenet now and then, which wipes the binding memo. When online, check that this key's binding is still
// on chain; if it is gone, send the same binding again (same key, same wallet). If the wallet was bound to another key
// after the reset, nothing is sent: the board archive (tools/archive-board.mjs) keeps the original binding, and the
// rewards script reads the archive, so the first binding still wins. Returns what it did, for the tests.
export async function recheckBind(key, { live = REWARDS_LIVE, url } = {}) {
  const b = savedBind(key)
  if (!live || !b || !navigator.onLine) return 'skip'
  try {
    if ((await rpc('getSignatureStatuses', [[b.tx], { searchTransactionHistory: true }], url)).value[0]) return 'there'
    const all = settle(await readBinds(url)), mine = all.get(key.address)
    if (mine) { remember(key, { wallet: mine.wallet, tx: mine.tx }); return 'found' }
    if ([...all.values()].some(x => x.wallet === b.wallet)) return 'taken'
    if (await balance(key, url).catch(() => 0) < 1e7) { await airdrop(key, url); for (let n = 0; n < 20 && await balance(key, url).catch(() => 0) < 1e7; n++) await new Promise(r => setTimeout(r, 1000)) }
    remember(key, { wallet: b.wallet, tx: await sendMemo(key, bindText(b.wallet), url) }); return 'rebound'
  } catch { return 'error' }
}

// The Rewards wallet screen. root: an element to draw into. back: called by the Back button.
export function rewardsScreen(root, key, { back, title = 'h1', onBound } = {}) {
  let busy = false, err = '', taken = null
  const me = {}; root._rw = me                       // another screen drawn into root clears this, and we stop
  const $ = s => root.querySelector(s)
  const off = () => { removeEventListener('online', draw); removeEventListener('offline', draw) }
  addEventListener('online', draw); addEventListener('offline', draw)
  function draw() {
    if (!root.isConnected || root._rw !== me) return off()
    const bound = savedBind(key)
    if (bound) {
      root.innerHTML = `<${title}>Rewards wallet</${title}><p class="sub">Bound to your ML-DSA key for good.</p>
        <label>Wallet</label><div class="mono">${bound.wallet}</div>
        <label>Edgenet tx</label><div class="mono">${bound.tx}</div>
        <a class="note" href="${explorer('tx', bound.tx)}" target="_blank" rel="noopener">View on explorer (needs internet)</a>
        <div class="note">Rewards go only to this address. Keep your $BBLX there and keep playing: each time the pool is filled, the XP you synced and the $BBLX you held since the last fill count together. What you earned stays yours if you sell later.</div>
        ${back ? '<div class="btns"><button class="ghost" id="back">Back</button></div>' : ''}`
      if (back) $('#back').onclick = () => { off(); back() }
      return
    }
    const v = $('#wl')?.value?.trim() ?? '', ok = validWallet(v), on = navigator.onLine, sure = $('#sure')?.checked
    root.innerHTML = `<${title}>Rewards wallet</${title}><p class="sub">Paste the public address of the Solana wallet that holds your $BBLX. No wallet connection, no signing in your wallet.</p>
      <label for="wl">Solana address</label><input id="wl" autocomplete="off" spellcheck="false" placeholder="Solana address">
      <label class="chk" style="display:flex;gap:10px;align-items:flex-start;margin-top:12px"><input type="checkbox" id="sure" style="width:auto;margin-top:3px"> I understand this is for good: one key, one wallet, it cannot be changed.</label>
      <div class="warn${on ? ' ok' : ''}" id="gate">${on ? '<b>You are online.</b> Binding sends one memo signed with your ML-DSA key to Solana Edgenet.' : '<b>Turn your internet on to bind.</b> It sends one memo to Solana Edgenet.'}</div>
      <div class="err" id="err">${err}</div>
      <div class="btns">${back ? '<button class="ghost" id="back">Back</button>' : ''}<button class="go" id="bind" disabled>${busy ? 'Binding…' : 'Bind forever'}</button></div>
      <div class="note">Rewards only ever go to this address, so binding an address that is not yours gains nothing.${taken ? ` That address is already bound to another key; if it is yours, see the README for how to claim it from the wallet itself.` : ''}</div>`
    const input = $('#wl'); input.value = v; $('#sure').checked = !!sure
    const check = () => {
      const val = input.value.trim(), good = validWallet(val)
      input.classList.toggle('bad', !!val && !good)
      $('#err').textContent = val && !good ? 'That is not a Solana wallet address.' : err
      $('#bind').disabled = busy || !good || !navigator.onLine || !$('#sure').checked
    }
    input.oninput = () => { err = ''; taken = null; check() }; $('#sure').onchange = check; check()
    if (back) $('#back').onclick = () => { off(); back() }
    $('#bind').onclick = () => bind(input.value.trim())
  }
  function soon() {
    root.innerHTML = `<${title}>Rewards wallet</${title}><p class="sub"><b style="background:#FFE98A;border:2px solid #1E1650;border-radius:999px;padding:2px 10px;font-weight:600">Coming soon</b> How rewards will work, before they start:</p>
      <div class="note" style="font-size:14px;line-height:1.6;color:#1E1650">
      1. Paste the public address of the Solana wallet that holds your $BBLX. No wallet connection, no signing in your wallet.<br>
      2. It is bound to your ML-DSA key for good: one key, one wallet. Rewards only ever go to that address.<br>
      3. Snapshots of the $BBLX you hold run all the time, at random moments. Each time the pool is filled, the XP you synced and the $BBLX you held since the last fill count together: score = √XP × √$BBLX. Playing and holding are both needed.<br>
      4. Your share of each fill is your score over everyone's, sent in SOL to your wallet once it reaches 0.01 SOL. Nothing to claim, and nothing expires: if you sell, the time you held still counts at the next fill.</div>
      <label for="wl">Solana address</label><input id="wl" placeholder="Opens when rewards start" disabled>
      <div class="warn">Binding is not open yet. The start and the final rules will be announced on X first. Nothing is promised until then.</div>
      <div class="btns">${back ? '<button class="ghost" id="back">Back</button>' : ''}<button class="go" disabled>Coming soon</button></div>`
    if (back) $('#back').onclick = () => back()
  }
  async function bind(wallet) {
    busy = true; err = ''; draw()
    try {
      const all = settle(await readBinds())
      const mine = all.get(key.address)
      if (mine) { remember(key, { wallet: mine.wallet, tx: mine.tx }); onBound?.(); busy = false; return draw() }   // bound earlier, from another device
      if ([...all.values()].some(b => b.wallet === wallet)) { taken = wallet; throw new Error('That address is already bound to another key.') }
      if (await balance(key).catch(() => 0) < 1e7) { await airdrop(key); for (let n = 0; n < 20 && await balance(key).catch(() => 0) < 1e7; n++) await new Promise(r => setTimeout(r, 1000)) }
      const tx = await sendMemo(key, bindText(wallet))
      remember(key, { wallet, tx }); onBound?.()
    } catch (e) { err = e.message === 'Failed to fetch' ? 'Could not reach Edgenet.' : e.message }
    busy = false; draw()
  }
  if (!REWARDS_LIVE) { soon(); return { short } }
  draw()
  return { short }
}
