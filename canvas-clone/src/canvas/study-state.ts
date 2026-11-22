// Progress of a study session, as one plain value: the study mode renders it, and a live session
// (sync/study-live.ts) sends it to the participants who watch.
import type { StudyBlock } from './study-blocks'

export type StudyMark = 'right' | 'wrong'
export type StudyRating = { index: number; mark: StudyMark; flipped: boolean }
type StudySubmission = { index: number; tracked: boolean }
export type StudyState = {
  index: number
  /** Chosen option per item (questions); null while unanswered. */
  answers: (number | null)[]
  /** Quiz submissions in order, with the tracking setting at the time of each answer. */
  submissions: StudySubmission[]
  /** Flashcard ratings in order, so the last one can be undone. */
  ratings: StudyRating[]
  tracking: boolean
  flipped: boolean
  finished: boolean
  /** The hint of the current question is open. */
  hint: boolean
  /** Who opened the hint or turned the card when it was not the person studying. */
  helpedBy: string | null
}

export const MAX_RATINGS = 300

export const initialStudyState = (blocks: StudyBlock[]): StudyState => ({
  index: 0, answers: blocks.map(() => null), submissions: [], ratings: [], tracking: true, flipped: false, finished: false, hint: false, helpedBy: null,
})

const isIndex = (value: unknown, length: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length

/** Checks a state received from another participant against the blocks it belongs to. */
export function readStudyState(value: unknown, blocks: StudyBlock[]): StudyState | null {
  if (!value || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (!isIndex(s.index, blocks.length) || !Array.isArray(s.answers) || s.answers.length !== blocks.length) return null
  const answers = s.answers.map((answer, item) => {
    const block = blocks[item]
    return block.type === 'exercise' && isIndex(answer, block.choices.length) ? answer : null
  })
  const submissions: StudySubmission[] = []
  const submitted = new Set<number>()
  // Older participants do not send submissions. Their answers count as tracked.
  if (Array.isArray(s.submissions) && s.submissions.length <= blocks.length) {
    for (const submission of s.submissions) {
      if (!submission || !isIndex(submission.index, blocks.length) || typeof submission.tracked !== 'boolean') continue
      const { index, tracked } = submission
      if (answers[index] === null || submitted.has(index)) continue
      submissions.push({ index, tracked })
      submitted.add(index)
    }
  }
  if (!Array.isArray(s.ratings) || s.ratings.length > MAX_RATINGS) return null
  const ratings: StudyRating[] = []
  for (const r of s.ratings as Record<string, unknown>[]) {
    if (!r || !isIndex(r.index, blocks.length) || (r.mark !== 'right' && r.mark !== 'wrong')) return null
    ratings.push({ index: r.index, mark: r.mark, flipped: r.flipped === true })
  }
  const helpedBy = typeof s.helpedBy === 'string' && s.helpedBy.trim() ? s.helpedBy.trim().slice(0, 40) : null
  return {
    index: s.index, answers, submissions, ratings, helpedBy,
    tracking: s.tracking !== false, flipped: s.flipped === true, finished: s.finished === true, hint: s.hint === true,
  }
}

/** Right / wrong per item: questions by the chosen option, flashcards by their last rating. */
export function studyMarks(blocks: StudyBlock[], state: StudyState): (StudyMark | undefined)[] {
  const known = new Map(state.ratings.map(({ index, mark }) => [index, mark]))
  const practiced = new Set(state.submissions.filter(({ tracked }) => !tracked).map(({ index }) => index))
  return blocks.map((block, item) => {
    if (block.type === 'flashcard') return known.get(item)
    const answer = state.answers[item]
    if (answer == null || practiced.has(item)) return undefined
    return answer === block.correctIndex ? 'right' : 'wrong'
  })
}
