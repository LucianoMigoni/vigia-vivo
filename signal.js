// How the page on GitHub and this PC recognise each other. Shared by both sides and by the tests.
// PeerJS Cloud introduces them; the live view then travels between both ends over WebRTC, encrypted by it.
// PeerJS sees the introduction, so each end also proves with the password which certificates it sees:
// if anybody sat in the middle the certificates would differ and nothing would be sent.
const MIN_PASSWORD = 12
const PEER_OPTIONS = { serialization: 'raw', reliable: true }

const toHex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16))
const utf8 = (text) => new TextEncoder().encode(text)

/** 64 bytes in hex. The address of the page is the salt. */
async function deriveSecret (password, site) {
  const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveBits'])
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: utf8(site), iterations: 400_000 }, base, 512))
}

/** The PC's address at PeerJS, the token that stops others from taking it, and the key, which never leaves. */
const splitSecret = (secret) => ({ id: secret.slice(0, 32), token: secret.slice(32, 64), key: secret.slice(64) })

/** Every fingerprint counts: an extra one would let somebody else in. */
function fingerprints (sdp) {
  const found = [...sdp.matchAll(/^a=fingerprint:(.+?)\s*$/gim)].map((m) => m[1].toUpperCase())
  if (!found.length) throw new Error('Conexión sin certificado')
  return found.join()
}

const proofKey = (secret) => crypto.subtle.importKey('raw', fromHex(splitSecret(secret).key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const proofText = (side, pageSdp, pcSdp) => utf8(JSON.stringify([side, fingerprints(pageSdp), fingerprints(pcSdp)]))

const prove = async (secret, side, pageSdp, pcSdp) => toHex(await crypto.subtle.sign('HMAC', await proofKey(secret), proofText(side, pageSdp, pcSdp)))
const checkProof = async (secret, side, pageSdp, pcSdp, proof) => typeof proof === 'string' &&
  crypto.subtle.verify('HMAC', await proofKey(secret), fromHex(proof), proofText(side, pageSdp, pcSdp))

if (typeof module !== 'undefined') module.exports = { deriveSecret, splitSecret, prove, checkProof, MIN_PASSWORD }
