// Questions and answers of a meeting (Meet's Q&A tool), as a Yjs document shared through the room
// (channel "qa"):
//
//   questions        Y.Map  question id -> { text, author, authorName, at, answered }
//   upvotes:<id>     Y.Map  voter key -> 1   (one upvote per person and question)
//
// Anyone asks, upvotes and marks a question answered (rooms have no host); only the person who
// asked deletes it. Everything read from the document is checked.
import * as Y from 'yjs'

export type Question = {
  id: string
  text: string
  /** Voter key of the person who asked. */
  author: string
  authorName: string
  at: number
  answered: boolean
}
export type QuestionView = Question & { upvotes: number; mine: boolean }

export const QA_LIMITS = { text: 300, questions: 200, name: 40 }

const cleanName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, QA_LIMITS.name) : '')
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)

function readQuestion(id: string, value: unknown): Question | null {
  if (!value || typeof value !== 'object' || id.length > 64) return null
  const q = value as Record<string, unknown>
  if (!text(q.text, QA_LIMITS.text) || typeof q.author !== 'string' || !q.author || q.author.length > 64) return null
  const at = typeof q.at === 'number' && Number.isFinite(q.at) ? q.at : 0
  return { id, text: q.text.trim(), author: q.author, authorName: cleanName(q.authorName) || 'A participant', at, answered: q.answered === true }
}

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))

export class QADoc {
  readonly questions: Y.Map<unknown>

  constructor(readonly doc = new Y.Doc()) {
    this.questions = doc.getMap('questions')
  }

  private upvotes(id: string) { return this.doc.getMap<unknown>(`upvotes:${id}`) }

  /** Every question with its upvotes and whether this person upvoted it, oldest first. */
  list(voter: string): QuestionView[] {
    const list: QuestionView[] = []
    for (const [id, value] of this.questions) {
      const q = readQuestion(id, value)
      if (!q) continue
      const votes = this.upvotes(id)
      list.push({ ...q, upvotes: votes.size, mine: votes.get(voter) === 1 })
    }
    return list.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  }

  get(id: string): Question | null { return readQuestion(id, this.questions.get(id)) }

  /** Returns the new question's id, or null when the text is not valid. */
  ask(value: string, author: { key: string; name: string }): string | null {
    if (!text(value, QA_LIMITS.text)) return null
    const id = uid()
    this.doc.transact(() => {
      this.questions.set(id, { text: value.trim(), author: author.key, authorName: cleanName(author.name), at: Date.now(), answered: false })
      // Keep the document small: the oldest questions go first.
      const all = this.list('')
      for (const old of all.slice(0, Math.max(0, all.length - QA_LIMITS.questions))) this.removeNow(old.id)
    })
    return id
  }

  /** Adds or withdraws this person's upvote. */
  toggleUpvote(id: string, voter: string) {
    if (!this.get(id)) return
    const votes = this.upvotes(id)
    if (votes.get(voter) === 1) votes.delete(voter)
    else votes.set(voter, 1)
  }

  setAnswered(id: string, answered: boolean) {
    const raw = this.questions.get(id)
    if (this.get(id)) this.questions.set(id, { ...(raw as Record<string, unknown>), answered })
  }

  /** Only the person who asked can delete a question. */
  remove(id: string, voter: string) {
    if (this.get(id)?.author === voter) this.doc.transact(() => this.removeNow(id))
  }

  private removeNow(id: string) {
    this.questions.delete(id)
    const votes = this.upvotes(id)
    for (const key of [...votes.keys()]) votes.delete(key)
  }
}
