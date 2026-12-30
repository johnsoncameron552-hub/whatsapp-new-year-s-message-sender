import { EventEmitter } from 'node:events'
import { fillMessage } from '../public/message.js'

const MINUTE = 60_000
/** WhatsApp takes scheduled messages 10 minutes to 14 days ahead. One spare minute on each side. */
const HANDOVER_MIN = 11 * MINUTE
const HANDOVER_MAX = 14 * 24 * 60 * MINUTE - MINUTE
/** If the computer slept through midnight, still send for this long after. Later than that, ask. */
export const LATE_LIMIT = 6 * 60 * MINUTE
const MAX_IN_FLIGHT = 8
const RETRY_DELAYS = [5_000, 20_000, 60_000, 130_000, 300_000]

/** Codes that mean "no clear answer" (lost connection, timeout), as opposed to "WhatsApp said no". */
const NO_ANSWER = new Set([undefined, 408, 409, 428, 500, 502, 503])

/**
 * waiting   this computer sends it at `at`
 * sending   on its way right now
 * sent / delivered
 * queued    about to be handed to WhatsApp
 * handing   being handed over right now
 * handed    WhatsApp has it and posts it at `at`
 * unsure    handed over, but WhatsApp never confirmed; not retried, so nobody gets it twice
 * failed    WhatsApp refused it
 * missed    the computer was off for too long after `at`
 */
export const ACTIVE = new Set(['waiting', 'sending', 'queued', 'handing', 'handed', 'unsure'])

export class Jobs extends EventEmitter {
  constructor({ wa, saved = [], device = 'computer', now = Date.now, gap = () => 900 + Math.random() * 900 }) {
    super()
    this.wa = wa
    this.device = device
    this.now = now
    this.gap = gap
    this.nextStart = 0
    this.list = saved.map(job => {
      // The app was closed mid-send. Sending again reuses the message id, so WhatsApp sees a
      // repeat of the same message. A handover has no such safety net.
      if (job.status === 'sending') return { ...job, status: 'waiting' }
      if (job.status === 'handing') return { ...job, status: 'unsure' }
      return job
    })
    wa.on('receipt', ({ id, status, code }) => this.onReceipt(id, status, code))
    wa.on('posted', id => this.onReceipt(id, 'sent'))
  }

  get(id) {
    return this.list.find(j => j.id === id)
  }

  change(job, fields) {
    Object.assign(job, fields)
    this.emit('change')
  }

  /** Returns the names that were skipped because they already have a message lined up. */
  add(recipients, { template, at, handover }) {
    const skipped = []
    for (const { contact, call } of recipients) {
      const busy = this.list.some(j => j.contactId === contact.id && ACTIVE.has(j.status))
      if (busy) {
        skipped.push(contact.name)
        continue
      }
      this.list = this.list.filter(j => j.contactId !== contact.id)
      this.list.push({
        id: this.wa.newMessageId(),
        contactId: contact.id,
        name: contact.name,
        text: fillMessage(template, call),
        at,
        status: handover ? 'queued' : 'waiting',
        tries: 0
      })
    }
    this.emit('change')
    return skipped
  }

  async cancel(id) {
    const job = this.get(id)
    if (!job) return
    if (job.status === 'sending' || job.status === 'handing') {
      throw new Error(`${job.name}'s message is going out right now. Try again in a few seconds.`)
    }
    if ((job.status === 'handed' || job.status === 'unsure') && job.at > this.now()) {
      if (!this.wa.online) throw new Error('Connect to WhatsApp first. It is holding this message, so it has to be told.')
      await this.wa.unschedule(job.contactId, job.id)
    }
    this.list = this.list.filter(j => j !== job)
    this.emit('change')
  }

  /** Called several times a second. Starts at most one message per call. */
  tick() {
    const now = this.now()
    for (const job of this.list) {
      if (job.status === 'waiting' && now - job.at > LATE_LIMIT) this.change(job, { status: 'missed' })
      const lead = job.at - now
      if (job.status === 'queued' && (lead < HANDOVER_MIN || lead > HANDOVER_MAX)) {
        this.change(job, {
          status: 'waiting',
          note: `WhatsApp only takes messages 10 minutes to 14 days ahead, so this ${this.device} sends it.`
        })
      }
    }
    if (!this.wa.online || now < this.nextStart) return
    const inFlight = this.list.filter(j => j.status === 'sending' || j.status === 'handing').length
    if (inFlight >= MAX_IN_FLIGHT) return

    const ready = j => (j.retryAt ?? 0) <= now
    const job = this.list.find(j => j.status === 'waiting' && j.at <= now && ready(j))
      ?? this.list.find(j => j.status === 'queued' && ready(j))
    if (!job) return
    this.nextStart = now + this.gap()
    return job.status === 'waiting' ? this.send(job) : this.handOver(job)
  }

  async send(job) {
    this.change(job, { status: 'sending', tries: job.tries + 1 })
    try {
      const raw = await this.wa.send(job.contactId, job.text, job.id)
      // A delivery receipt can beat the send's own confirmation.
      this.change(job, { raw, sentAt: this.now(), error: undefined, ...(job.status === 'sending' && { status: 'sent' }) })
    } catch (err) {
      if (job.status === 'delivered') return
      const delay = NO_ANSWER.has(err.code) ? RETRY_DELAYS[job.tries - 1] : undefined
      this.change(job, delay === undefined
        ? { status: 'failed', error: explain(err) }
        : { status: 'waiting', retryAt: this.now() + delay, error: explain(err) })
    }
  }

  async handOver(job) {
    this.change(job, { status: 'handing', tries: job.tries + 1 })
    try {
      const raw = await this.wa.schedule(job.contactId, job.text, job.id, job.at)
      this.change(job, { raw, status: 'handed', error: undefined })
    } catch (err) {
      if (err.code === 428 && job.tries <= RETRY_DELAYS.length) {
        // The connection was down, so nothing left this computer.
        this.change(job, { status: 'queued', retryAt: this.now() + RETRY_DELAYS[job.tries - 1] })
      } else if (NO_ANSWER.has(err.code)) {
        this.change(job, { status: 'unsure', error: explain(err) })
      } else {
        this.change(job, {
          status: 'waiting',
          tries: 0,
          id: this.wa.newMessageId(),
          note: `WhatsApp would not take it early (${explain(err)}), so this ${this.device} sends it.`
        })
      }
    }
  }

  onReceipt(id, status, code) {
    const job = this.get(id)
    if (!job) return
    if (status === 'error') {
      if (job.status !== 'delivered') this.change(job, { status: 'failed', error: explain({ code }) })
    } else if (status === 'delivered' || job.status === 'handed' || job.status === 'unsure') {
      this.change(job, { status, sentAt: job.sentAt ?? this.now() })
    }
  }

  /** True while the computer itself still has something to do, so it must not fall asleep. */
  get needsComputer() {
    return this.list.some(j => ['waiting', 'sending', 'queued', 'handing'].includes(j.status))
  }
}

export function explain({ code, message } = {}) {
  switch (code) {
    case 463: return 'WhatsApp is not letting this account start new chats right now (463)'
    case 419: return 'that chat already has the maximum number of scheduled messages (419)'
    case 408: return 'WhatsApp did not answer in time'
    case 428: return 'the connection dropped'
    default: return code ? `WhatsApp error ${code}` : message || 'unknown error'
  }
}
