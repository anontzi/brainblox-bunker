// 24 words for a 32-byte ML-DSA-44 seed: BIP39 encoding (256 bits of seed + 8 checksum bits, 11 bits per word).
// The words are only a way to write the seed down. They are not a Solana wallet phrase.
import { sha256 } from './vendor/pq.js'
import { WORDS } from './vendor/bip39-english.js'

export function seedToWords(seed) {
  if (seed.length !== 32) throw new Error('seed must be 32 bytes')
  const bits = [...seed, sha256(seed)[0]].map(b => b.toString(2).padStart(8, '0')).join('')
  return Array.from({ length: 24 }, (_, i) => WORDS[parseInt(bits.slice(i * 11, i * 11 + 11), 2)])
}

// Returns the seed, or throws with a message a player can act on.
export function wordsToSeed(text) {
  const words = text.toLowerCase().trim().split(/[\s,]+/).filter(Boolean)
  if (words.length !== 24) throw new Error(`Enter all 24 words (you entered ${words.length}).`)
  const bad = words.filter(w => !WORDS.includes(w))
  if (bad.length) throw new Error(`Not a word from the list: ${bad.slice(0, 3).join(', ')}.`)
  const bits = words.map(w => WORDS.indexOf(w).toString(2).padStart(11, '0')).join('')
  const seed = Uint8Array.from({ length: 32 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2))
  if (sha256(seed)[0] !== parseInt(bits.slice(256), 2)) throw new Error('These words do not check out. Look for a word in the wrong place or misspelled.')
  return seed
}

export { WORDS }
