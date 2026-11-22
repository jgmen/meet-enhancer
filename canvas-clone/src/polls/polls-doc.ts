// Polls of a meeting, as a Yjs document shared through the room (channel "polls"), so a poll
// survives its author leaving and reaches whoever opens the Polls window later.
//
//   polls          Y.Map  poll id -> { question, options, author, authorName, at, closed }
//   votes:<poll>   Y.Map  voter key -> { choice, name }
//
// One vote per person and poll: the voter key is a random id kept in this browser, and a new
// vote replaces that person's previous one. Everything read from the document is checked.
import * as Y from 'yjs'

export type Poll = {
  id: string
  question: string
  options: string[]
  /** Voter key of the person who created it. */
  author: string
  authorName: string
  at: number
  closed: boolean
}
export type Vote = { choice: number; name: string }
export type Tally = {
  counts: number[]
  total: number
  /** Names of the people who chose each option. */
  voters: string[][]
  /** This person's choice, or null. */
  mine: number | null
}

export const LIMITS = { question: 300, option: 120, minOptions: 2, maxOptions: 10, polls: 50, name: 40 }

const cleanName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, LIMITS.name) : '')
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)

/** The options of a new poll, or null when there are not enough distinct ones. */
export function cleanOptions(options: string[]): string[] | null {
  const kept = options.map((o) => o.trim()).filter(Boolean)
  if (kept.length < LIMITS.minOptions || kept.length > LIMITS.maxOptions) return null
  if (new Set(kept.map((o) => o.toLowerCase())).size !== kept.length) return null
  return kept.every((o) => text(o, LIMITS.option)) ? kept : null
}

function readPoll(id: string, value: unknown): Poll | null {
  if (!value || typeof value !== 'object' || id.length > 64) return null
  const p = value as Record<string, unknown>
  if (!text(p.question, LIMITS.question) || !Array.isArray(p.options) || typeof p.author !== 'string' || !p.author || p.author.length > 64) return null
  const options = p.options.every((o) => typeof o === 'string') ? cleanOptions(p.options as string[]) : null
  if (!options || options.length !== p.options.length) return null
  const at = typeof p.at === 'number' && Number.isFinite(p.at) ? p.at : 0
  return { id, question: p.question.trim(), options, author: p.author, authorName: cleanName(p.authorName) || 'A participant', at, closed: p.closed === true }
}

function readVote(value: unknown, options: number): Vote | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.choice !== 'number' || !Number.isInteger(v.choice) || v.choice < 0 || v.choice >= options) return null
  return { choice: v.choice, name: cleanName(v.name) || 'A participant' }
}

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))

export class PollsDoc {
  readonly polls: Y.Map<unknown>

  constructor(readonly doc = new Y.Doc()) {
    this.polls = doc.getMap('polls')
  }

  private votes(id: string) { return this.doc.getMap<unknown>(`votes:${id}`) }

  /** Newest first. */
  list(): Poll[] {
    const list: Poll[] = []
    for (const [id, value] of this.polls) { const poll = readPoll(id, value); if (poll) list.push(poll) }
    return list.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
  }

  get(id: string): Poll | null { return readPoll(id, this.polls.get(id)) }

  tally(poll: Poll, voter: string): Tally {
    const counts = poll.options.map(() => 0)
    const voters: string[][] = poll.options.map(() => [])
    let mine: number | null = null
    for (const [key, value] of this.votes(poll.id)) {
      const vote = readVote(value, poll.options.length)
      if (!vote) continue
      counts[vote.choice]++
      voters[vote.choice].push(vote.name)
      if (key === voter) mine = vote.choice
    }
    for (const names of voters) names.sort((a, b) => a.localeCompare(b))
    return { counts, total: counts.reduce((sum, n) => sum + n, 0), voters, mine }
  }

  /** Creates an open poll; returns its id, or null when the question or options are not valid. */
  create(question: string, options: string[], author: { key: string; name: string }): string | null {
    const kept = cleanOptions(options)
    if (!kept || !text(question, LIMITS.question)) return null
    const id = uid()
    this.doc.transact(() => {
      this.polls.set(id, { question: question.trim(), options: kept, author: author.key, authorName: cleanName(author.name), at: Date.now(), closed: false })
      // Keep the document small: the oldest polls go first.
      const all = this.list()
      for (const old of all.slice(LIMITS.polls)) this.removeNow(old.id)
    })
    return id
  }

  /** This person's vote; it replaces their previous one while the poll is open. */
  vote(id: string, voter: { key: string; name: string }, choice: number) {
    const poll = this.get(id)
    if (!poll || poll.closed || !Number.isInteger(choice) || choice < 0 || choice >= poll.options.length) return
    const votes = this.votes(id)
    const previous = readVote(votes.get(voter.key), poll.options.length)
    const name = cleanName(voter.name)
    if (previous?.choice === choice && previous.name === (name || 'A participant')) return
    votes.set(voter.key, { choice, name })
  }

  /** Withdraws this person's vote while the poll is open. */
  unvote(id: string, voter: string) {
    const poll = this.get(id)
    if (poll && !poll.closed && this.votes(id).has(voter)) this.votes(id).delete(voter)
  }

  setClosed(id: string, closed: boolean) {
    const raw = this.polls.get(id)
    if (!this.get(id)) return
    this.polls.set(id, { ...(raw as Record<string, unknown>), closed })
  }

  remove(id: string) { this.doc.transact(() => this.removeNow(id)) }

  private removeNow(id: string) {
    this.polls.delete(id)
    const votes = this.votes(id)
    for (const key of [...votes.keys()]) votes.delete(key)
  }
}
