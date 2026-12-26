# Brainblox Bunker (moved)

The Brainblox Bunker now lives at **https://brainblox.world/bunker**, on the same domain as the game, so your browser keeps one key for everything: the game, the bunker, Swap, Teach Q404 and the open relay Vault. It installs like an app from there ("Install" in the browser bar on a laptop, "Add to Home Screen" on a phone) and opens with the internet off after one visit.

**https://bunker.brainblox.world** is kept only to move a key your browser kept here:

- **No key here:** it goes straight to brainblox.world/bunker.
- **A key here:** unlock it with your PIN, then one click moves it to brainblox.world. The key stays encrypted under the same PIN. It goes from this page to a brainblox.world window in the same browser with `postMessage`, sent only to that exact origin and accepted only from this one; it never goes through a server. Your orders, vault history and settings come along. Items your browser already keeps for brainblox.world are never overwritten.
- **Your browser already keeps the same key for brainblox.world:** nothing changes, and you go on to the bunker.
- **Your browser keeps a different key for brainblox.world:** nothing is replaced. The page shows this key's 24 words, so you can switch to it there with "Forgot your PIN? Sign in with your 24 words", or keep the one that is there.

If your browser blocks the window, allow pop-ups for this site, or sign in at brainblox.world/bunker with your 24 words.

The old app kept itself on your device with a service worker. The new `sw.js` deletes its stored files and removes itself, so an installed copy opens this page and moves on.

This site is built from [anontzi/brainblox](https://github.com/anontzi/brainblox) with `node tools/build-bunker-app.mjs ../brainblox-bunker`. The other half of the move is `bunker-move.html` there.
