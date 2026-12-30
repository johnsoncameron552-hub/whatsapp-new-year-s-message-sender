// Loaded before the server on Android. Node 18, built without Unicode data, lacks two things the
// WhatsApp library expects.
const { webcrypto } = require('node:crypto')

globalThis.crypto ??= webcrypto

try {
  new TextDecoder('utf-8', { fatal: true })
} catch {
  const Basic = globalThis.TextDecoder
  globalThis.TextDecoder = class TextDecoder {
    constructor(label = 'utf-8', { fatal = false, ignoreBOM = false } = {}) {
      if (!fatal) return new Basic(label, { ignoreBOM })
      if (!/^utf-?8$/i.test(label)) throw new RangeError(`Unsupported encoding: ${label}`)
      Object.assign(this, { encoding: 'utf-8', fatal, ignoreBOM })
    }

    decode(input = new Uint8Array()) {
      const bytes = ArrayBuffer.isView(input) ? Buffer.from(input.buffer, input.byteOffset, input.byteLength) : Buffer.from(input)
      const text = bytes.toString('utf8')
      // Broken bytes turn into U+FFFD, which no longer matches the input.
      if (!Buffer.from(text, 'utf8').equals(bytes)) throw new TypeError('The encoded data was not valid for encoding utf-8')
      return !this.ignoreBOM && text.startsWith('\uFEFF') ? text.slice(1) : text
    }
  }
}
