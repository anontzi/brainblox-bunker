# Brainblox Bunker

**https://bunker.brainblox.world** is the Brainblox bunker as its own app: build a swap order, sign it offline with your ML-DSA-44 key, go online only to sync it, then turn the internet off again.

It is a PWA. Open it once with the internet on and every file is kept on your device by a service worker. The Swap tab waits until all of them are stored and shows "Ready offline" before it asks you to turn the internet off. After that it opens in airplane mode, and you can install it like an app ("Install" in the browser bar on a laptop, "Add to Home Screen" on a phone).

## How it works
1. **Sign in.** Make an ML-DSA-44 key or bring yours back with your 24 words. The key is made in your browser and never leaves it. A new key shows its 24 words once; tick that you wrote them down, then pick a 6-digit PIN. After that the PIN is all you need on this device. Signing a swap order asks for the PIN again, every time. Keys are kept per site, so if you already play on brainblox.world, enter the same 24 words here once.
2. **Assistant.** Tell it the swap in your own words, like `turn half a sol into usdc`, or as a command like `swap 50 USDC to ETH on Base`, then the recipient and refund addresses. Free wording is read by Brainblox Q404-0.1 (`q404.bin`, 3.8 MB, our own model that runs on your device with the internet off, also on Solana mainnet in 5,218 transactions with an ML-DSA-44 signed [manifest](https://solscan.io/tx/5fhYw9P9RtoXuUikowMg3hkkqe9G8AkadSYB4UYLjoiJokJoxzBPhj4wkYAsrsa2it9ry7AKUKSpGbFbvbwJCYU2); [how it was trained](https://github.com/anontzi/brainblox/tree/main/model)). It asks for what is missing, answers anything it does not understand with examples, and `help` lists every command. Once the order is complete you sign it right in the chat with your PIN (offline), turn the internet on to sync it, and get the deposit address with a QR code; when the deposit is seen, it tells you to go offline again. The Swap tab is the manual form.
3. **Sign offline.** While you are online the whole Swap form is locked behind a "Turn off your internet" gate, and a signed order waits behind "Turn your internet on" until you sync. The Swap form checks every field again. The Sign button only works with the internet off. The Assistant also keeps reminding you until you turn it off.
4. **Sync.** Turn the internet on. A memo `bbx swap v1 <sha256 of the order>` goes to Solana Edgenet in a transaction signed with the same ML-DSA key. The swap relayer checks that memo, then asks NEAR Intents 1Click for a quote with a deposit address.
5. **Deposit, offline again.** Turn the internet off. Send the deposit from any wallet or exchange, for example by scanning the QR with your phone wallet. 1Click swaps and delivers to your recipient, or refunds to your refund address.


**Teach Q404.** The Teach Q404 tab helps train the next version of our model: write a swap order in any language (`swpa ne kee 0.2 sol naar usdc aub`), press ✓ if Q404 read it right or fix it, and press Send. Each example earns 5 XP and goes to Solana Edgenet as a memo signed with your ML-DSA-44 key; wallet addresses are replaced with `<address>`. Every new version of Q404 ships with its full training dataset on Solana mainnet. [How it works](https://github.com/anontzi/brainblox#teach-q404)

**Rewards wallet.** The Rewards wallet tab binds the Solana wallet that holds your $BBLX to your ML-DSA key: paste its public address and tick that it is for good, and one memo signed with your key goes to Solana Edgenet. No wallet connection, nothing to sign in your wallet. Snapshots of $BBLX held run every 4 hours; payouts start once the final rules are announced. Details: [Rewards in the game repo](https://github.com/anontzi/brainblox#rewards).

**Vault (open relay, Solana devnet), coming soon.** The Vault button next to Online/Offline opens your open relay vault: one vault per ML-DSA-44 key, made by sending SOL to its address and pressing Activate, with orders signed offline with your PIN and posted to the open relay yard on Solana Edgenet, where anyone can execute them (the official relayer runs any order nobody executes within 120 seconds). While our team tests it, the Vault can be looked at but not used: every action is locked. On phones the tabs move into a dropdown in the header. Details: [brainblox-openrelay](https://github.com/anontzi/brainblox-openrelay).

Neither the app nor the relayer ever holds your coins. Brainblox takes no fee; only the 1Click fee applies.

What you can swap: SOL, USDC and USDT on Solana; ETH, USDC and USDT on Ethereum; ETH and USDC on Base; BNB, USDC and USDT on BNB Chain; ETH, USDG and USDe on Robinhood Chain.

## Network
- Solana Edgenet, Solana's post-quantum test cluster, for the ML-DSA-signed order memo (gas is free test SOL, claimed for you).
- The swap relayer at `https://swap.brainblox.world`. It checks the memo on Edgenet and asks 1Click for the deposit address; it never holds coins.
- NEAR Intents 1Click for the swap itself, on mainnet.

## Source
This app is built from the game repo, [anontzi/brainblox](https://github.com/anontzi/brainblox), with `node tools/build-bunker-app.mjs ../brainblox-bunker`. The order, signing and checking code is the same code the game uses. Every change is in the [Brainblox changelog](https://brainblox.world/changelog).

Run it yourself: serve this folder with any static server (`python3 -m http.server`) and open it.

## License
Apache License 2.0, see [LICENSE](LICENSE). Keep the [NOTICE](NOTICE) file and the credit "Brainblox (brainblox.world)" in any copy or derivative work.
