import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import QRCode from 'qrcode'
import makeWASocket, {
  DisconnectReason,
  WAMessageStatus,
  fetchLatestWaWebVersion,
  generateMessageIDV2,
  generateWAMessageFromContent,
  jidNormalizedUser,
  proto,
  useMultiFileAuthState
} from 'baileys'
import { ContactBook } from './contacts.js'
import { fileCache, readJson, writeJson } from './store.js'

const CONTACT_COLLECTION = 'critical_unblock_low'

function fileLogger(file) {
  const write = level => (obj, msg) => {
    const err = obj?.err ?? obj?.error
    const detail = err ? ` ${err.message ?? err}` : ''
    fs.appendFile(file, `${new Date().toISOString()} ${level} ${typeof obj === 'string' ? obj : msg ?? ''}${detail}\n`, () => {})
  }
  const quiet = () => {}
  const logger = { level: 'warn', trace: quiet, debug: quiet, info: quiet, warn: write('warn'), error: write('error') }
  logger.child = () => logger
  return logger
}

/** Give every failure a plain numeric `code`. */
const withCode = err => Object.assign(err, { code: err?.output?.statusCode })

/**
 * phase: starting | qr | code | qr-expired | unreachable | connecting | online | offline | replaced | blocked
 * Events: change, contacts, receipt {id, status, code}, posted (id)
 */
export class WhatsApp extends EventEmitter {
  constructor({ dir, findMessage = () => undefined, socketOptions = {} }) {
    super()
    this.dir = dir
    this.findMessage = findMessage
    this.socketOptions = socketOptions
    this.authDir = path.join(dir, 'whatsapp-login')
    this.contactsFile = path.join(dir, 'contacts.json')
    this.book = new ContactBook(readJson(this.contactsFile, {}))
    this.phase = 'starting'
    this.logger = fileLogger(path.join(dir, 'log.txt'))
  }

  get online() {
    return this.phase === 'online'
  }

  get me() {
    // While linking by phone number, `me` is only a claim. `account` arrives once WhatsApp agrees.
    const { me, account } = this.auth?.creds ?? {}
    if (!me?.id || !account) return undefined
    const id = jidNormalizedUser(me.id)
    return { id, lid: me.lid && jidNormalizedUser(me.lid), name: me.name, phone: `+${id.split('@')[0]}` }
  }

  contacts() {
    return this.book.list([this.me?.id, this.me?.lid])
  }

  setPhase(phase, extra = {}) {
    this.phase = phase
    this.qr = extra.qr
    this.code = extra.code
    this.problem = extra.problem
    this.emit('change')
  }

  async start() {
    fs.mkdirSync(this.authDir, { recursive: true, mode: 0o700 })
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir)
    this.auth = state
    this.scheduledCache ??= fileCache(path.join(this.dir, 'handed-over.json'))
    // An outdated version number is the usual reason WhatsApp refuses new logins (error 405).
    const { version } = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000), ...this.socketOptions.options })
    const sock = makeWASocket({
      version,
      auth: state,
      logger: this.logger,
      autoConnect: false,
      syncFullHistory: false,
      markOnlineOnConnect: false, // otherwise the phone stops getting notifications
      scheduledMessageCache: this.scheduledCache,
      getMessage: async key => {
        const raw = this.findMessage(key.id)
        return raw && proto.Message.decode(Buffer.from(raw, 'base64'))
      },
      ...this.socketOptions
    })
    this.sock = sock
    this.listen(sock, saveCreds)
    this.connect()
  }

  connect() {
    this.setPhase('connecting')
    // Failures also arrive as a connection.update, which is where they are handled.
    this.sock.connect().catch(() => {})
  }

  /** The way in when the camera is on the very phone being linked. */
  async linkWithNumber(number) {
    const code = await this.sock.requestPairingCode(number)
    this.setPhase('code', { code })
  }

  listen(sock, saveCreds) {
    const ev = sock.ev
    ev.on('creds.update', saveCreds)
    ev.on('connection.update', update => this.onConnection(sock, update))

    const book = this.book
    let timer
    const booked = () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        // Anyone still known only by private id might also be saved under their number.
        for (const lid of book.unlinked()) {
          book.link(lid, await sock.signalRepository.lidMapping.getPNForLID(lid).catch(() => undefined))
        }
        if (book !== this.book) return // logged out meanwhile
        writeJson(this.contactsFile, book)
        this.emit('contacts')
      }, 400)
    }
    ev.on('messaging-history.set', ({ contacts, chats, lidPnMappings = [] }) => {
      for (const { lid, pn } of lidPnMappings) book.link(lid, pn)
      book.add(contacts)
      book.markChats(chats)
      booked()
    })
    ev.on('lid-mapping.update', ({ lid, pn }) => { book.link(lid, pn); booked() })
    ev.on('contacts.upsert', contacts => { book.add(contacts, { saved: true }); booked() })
    ev.on('contacts.update', contacts => { book.update(contacts); booked() })
    ev.on('chats.upsert', chats => { book.markChats(chats); booked() })

    ev.on('messages.update', updates => {
      for (const { key, update } of updates) {
        if (!key.fromMe || update.status == null) continue
        if (update.status === WAMessageStatus.ERROR) {
          this.emit('receipt', { id: key.id, status: 'error', code: Number(update.messageStubParameters?.[0]) || undefined })
        } else if (update.status >= WAMessageStatus.DELIVERY_ACK) {
          this.emit('receipt', { id: key.id, status: 'delivered' })
        }
      }
    })
    ev.on('messages.upsert', ({ messages, type }) => {
      // A handed-over message comes back in readable form once WhatsApp has posted it.
      for (const m of messages) {
        if (type === 'notify' && m.key.fromMe && m.message && !m.message.conditionalRevealMessage) this.emit('posted', m.key.id)
      }
    })
  }

  async onConnection(sock, { connection, qr, lastDisconnect }) {
    if (sock !== this.sock) return
    if (qr && this.phase === 'code') return // new QR codes keep coming while the typed code is still good
    if (qr) return this.setPhase('qr', { problem: this.problem, qr: await QRCode.toDataURL(qr, { margin: 1, width: 560 }) })
    if (connection === 'open') return this.setPhase('online')
    if (connection !== 'close') return

    const code = lastDisconnect?.error?.output?.statusCode
    switch (code) {
      case DisconnectReason.restartRequired: // normal right after scanning
        return this.setPhase('connecting')
      case DisconnectReason.loggedOut:
        return this.forget()
      case DisconnectReason.connectionReplaced:
        return this.setPhase('replaced')
      case DisconnectReason.forbidden:
        return this.setPhase('blocked', { problem: 'WhatsApp refused this account (403). Open WhatsApp on your phone to see why.' })
      default:
        if (!this.me && this.phase === 'code') return this.setPhase('connecting', { problem: 'That code ran out. Get a new one.' })
        if (!this.me) return this.setPhase(this.phase === 'qr' ? 'qr-expired' : 'unreachable', { problem: lastDisconnect?.error?.message })
        return this.setPhase('offline', { problem: lastDisconnect?.error?.message })
    }
  }

  /** Throw away the login and contacts, then start again with a new QR code. */
  forget() {
    this.forgetting ??= this.startOver().finally(() => { this.forgetting = undefined })
    return this.forgetting
  }

  async startOver() {
    const old = this.sock
    this.sock = undefined
    this.setPhase('starting')
    await old?.destroy().catch(() => {})
    fs.rmSync(this.authDir, { recursive: true, force: true })
    fs.rmSync(this.contactsFile, { force: true })
    this.book = new ContactBook()
    this.scheduledCache?.flushAll()
    this.emit('contacts')
    await this.start()
  }

  async logout() {
    const sock = this.sock
    await sock?.logout().catch(() => {}) // the phone may already have removed this computer
    if (this.sock === sock || this.forgetting) await this.forget()
  }

  /** Ask WhatsApp for the whole address book again, not just what changed. */
  async rescan() {
    await this.sock.authState.keys.set({ 'app-state-sync-version': { [CONTACT_COLLECTION]: null } })
    await this.sock.resyncAppState([CONTACT_COLLECTION], true)
  }

  newMessageId() {
    return generateMessageIDV2(this.auth?.creds.me?.id)
  }

  /** Resolves once WhatsApp's server has confirmed the message. */
  async send(jid, text, messageId) {
    try {
      const { message } = generateWAMessageFromContent(jid, { extendedTextMessage: { text } }, { userJid: this.me.id, messageId })
      // `awaitServerAck` is what sendMessage itself uses for scheduled messages. It is missing from
      // the public types, which is one reason package.json pins the exact Baileys version.
      await this.sock.relayMessage(jid, message, { messageId, awaitServerAck: true })
      return encode(message)
    } catch (err) {
      throw withCode(err)
    }
  }

  async schedule(jid, text, messageId, at) {
    try {
      const sent = await this.sock.sendMessage(jid, { text }, { messageId, scheduledTimestamp: new Date(at) })
      return encode(sent.message)
    } catch (err) {
      throw withCode(err)
    }
  }

  async unschedule(jid, id) {
    await this.sock.unscheduleMessage(jid, { id, remoteJid: jid, fromMe: true })
  }
}

const encode = message => Buffer.from(proto.Message.encode(message).finish()).toString('base64')
