import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Icon } from './icons'
import { ExerciseView, FlashcardView } from './StudyBlock'
import type { StudyBlock } from './study-blocks'
import { initialStudyState, studyMarks, type StudyMark, type StudyState } from './study-state'

/**
 * A session shared with the meeting (sync/study-live.ts). The leader studies and the others see
 * it; a watcher only reads, except for help: opening the hint and turning the card.
 */
export type StudyLiveRole =
  | { role: 'leader'; watchers: string[] }
  | { role: 'watcher'; name: string; watchers: string[]; help(patch: { hint?: boolean; flipped?: boolean }): void }

type Props = {
  title: string
  blocks: StudyBlock[]
  state: StudyState
  setState: Dispatch<SetStateAction<StudyState>>
  /** Leaves the session (a watcher stops watching; a leader ends it for everyone). */
  close(): void
  live?: StudyLiveRole
}

/** A study session kept on this screen only. */
export function LocalStudyMode(props: Omit<Props, 'state' | 'setState' | 'live'>) {
  const [state, setState] = useState(() => initialStudyState(props.blocks))
  return <StudyMode {...props} state={state} setState={setState} />
}

const names = (list: string[]) => list.length <= 2 ? list.join(' and ') : `${list.length} people`

/** Study session for Canvas flashcards and practice questions. */
export function StudyMode({ title, blocks, state, setState, close, live }: Props) {
  const { index, answers, submissions, ratings, tracking, flipped, finished, hint, helpedBy } = state
  const watcher = live?.role === 'watcher' ? live : null
  const [hasFlipped, setHasFlipped] = useState(false)
  const [swiping, setSwiping] = useState(false)
  const header = useRef<HTMLHeadingElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const flashcard = useRef<HTMLButtonElement>(null)
  const activeSwipe = useRef<Animation | null>(null)
  useEffect(() => {
    // A watcher's screen follows someone else: moving the focus there would interrupt them.
    if (!watcher) header.current?.focus({ preventScroll: true })
    if (!finished && blocks[index].type === 'exercise' && stage.current) stage.current.scrollTop = 0
  }, [blocks, index, finished, !watcher])
  useEffect(() => () => {
    const animation = activeSwipe.current
    activeSwipe.current = null
    animation?.cancel()
  }, [])

  const marks = studyMarks(blocks, state)
  const known = new Map(ratings.map(({ index, mark }) => [index, mark]))
  const right = marks.filter((mark) => mark === 'right').length
  const wrong = marks.filter((mark) => mark === 'wrong').length
  const practiced = submissions.filter(({ tracked }) => !tracked).length
  const scoredTotal = blocks.length - practiced
  const skipped = scoredTotal - right - wrong
  const last = index === blocks.length - 1
  const block = blocks[index]
  const isFlashcard = block.type === 'flashcard'
  const allCards = blocks.every((b) => b.type === 'flashcard')
  // Moving on closes the hint and forgets who helped.
  const go = (next: number) => { if (!watcher) setState((s) => ({ ...s, index: next, flipped: false, hint: false, helpedBy: null })) }
  const forward = () => {
    if (watcher) return
    if (last) setState((s) => ({ ...s, finished: true, hint: false, helpedBy: null }))
    else go(index + 1)
  }
  const answer = (choice: number) => {
    if (!watcher) setState((s) => s.answers[s.index] !== null ? s : {
      ...s,
      answers: s.answers.map((value, item) => item === s.index ? choice : value),
      submissions: [...s.submissions, { index: s.index, tracked: true }],
    })
  }
  const setHint = (open: boolean) => {
    if (watcher) watcher.help({ hint: open })
    else setState((s) => ({ ...s, hint: open, helpedBy: open ? null : s.helpedBy }))
  }
  const flip = () => {
    setHasFlipped(true)
    if (watcher) watcher.help({ flipped: !flipped })
    else setState((s) => ({ ...s, flipped: !s.flipped, helpedBy: null }))
  }
  const markCard = (mark: StudyMark) => {
    if (watcher || activeSwipe.current || !tracking) return
    setState((s) => ({ ...s, ratings: [...s.ratings, { index: s.index, mark, flipped: s.flipped }] }))
    swipeCard(mark, forward)
  }
  /** The card leaves to the right (got it) or to the left (still learning), then `done` runs. */
  const swipeCard = (mark: StudyMark, done: () => void) => {
    const card = flashcard.current
    if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      done()
      return
    }

    const direction = mark === 'right' ? 1 : -1
    const animation = card.animate([
      { transform: 'translateX(0) rotate(0)', opacity: 1 },
      { transform: `translateX(${direction * 90}%) translateY(8px) rotate(${direction * 10}deg)`, opacity: 0 },
    ], { duration: 260, easing: 'cubic-bezier(.3,0,.75,.35)', fill: 'forwards' })
    activeSwipe.current = animation
    setSwiping(true)
    const complete = () => {
      if (activeSwipe.current !== animation) return
      activeSwipe.current = null
      setSwiping(false)
      done()
    }
    void animation.finished.then(complete, complete)
  }
  // A watcher sees the same swipe when the person studying rates the card on screen. The next
  // card comes with the following state; if it never does, the card shows again.
  const seenRatings = useRef(ratings.length)
  useEffect(() => {
    const previous = seenRatings.current
    seenRatings.current = ratings.length
    const rating = ratings.at(-1)
    if (!watcher || ratings.length <= previous || !rating || finished || rating.index !== index || !isFlashcard || activeSwipe.current) return
    swipeCard(rating.mark, () => {})
    const animation = activeSwipe.current as Animation | null
    const restore = window.setTimeout(() => animation?.cancel(), 2000)
    return () => clearTimeout(restore)
  }, [ratings.length])
  // The next card arrived: drop what is left of the previous swipe.
  useEffect(() => {
    if (!watcher) return
    const animation = activeSwipe.current
    activeSwipe.current = null
    setSwiping(false)
    animation?.cancel()
  }, [index, finished])
  const undoRating = () => {
    const previous = ratings.at(-1)
    if (watcher || !previous || activeSwipe.current) return
    setState((s) => ({ ...s, ratings: s.ratings.slice(0, -1), finished: false, index: previous.index, flipped: previous.flipped, hint: false, helpedBy: null }))
  }
  const undoAnswer = () => {
    if (watcher || activeSwipe.current) return
    setState((s) => {
      const previous = s.submissions.at(-1)
      if (!previous) return s
      return {
        ...s, index: previous.index, finished: false, flipped: false, hint: false, helpedBy: null,
        answers: s.answers.map((value, item) => item === previous.index ? null : value),
        submissions: s.submissions.slice(0, -1),
      }
    })
  }
  const restart = () => { if (!watcher) setState(initialStudyState(blocks)) }
  const back = <button className="lc-pill lc-pill--tonal" type="button" onClick={() => go(index - 1)} disabled={index === 0 || swiping}>Back</button>
  const next = <button className="lc-pill lc-pill--primary" type="button" onClick={forward} disabled={swiping}>{last ? 'Finish' : 'Next'}</button>
  const trackingSwitch = <label className="lc-study-tracking">
    <input type="checkbox" role="switch" checked={tracking} disabled={swiping || Boolean(watcher)}
      onChange={(event) => { const on = event.currentTarget.checked; setState((s) => ({ ...s, tracking: on })) }} />
    Track learning
  </label>

  return <section className="lc-study-room" aria-label="Study mode" data-live={live?.role} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); return }
    if (watcher) return
    if (activeSwipe.current) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault()
      return
    }
    if (finished || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); go(index - 1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); forward() }
    const choice = 'abcde'.indexOf(event.key.toLowerCase())
    if (block.type === 'exercise' && choice >= 0 && choice < block.choices.length && answers[index] === null) answer(choice)
  }}>
    <header className="lc-study-room__header">
      <h2 ref={header} tabIndex={-1}>{title}</h2>
      <div className="lc-study-room__live">
        {watcher && <span className="lc-live-chip lc-live-chip--accent" role="status">
          <Icon name="visibility" size={18} />Watching {watcher.name}
        </span>}
        {live?.role === 'leader' && live.watchers.length > 0 && <span className="lc-live-chip" role="status" title={live.watchers.join(', ')}>
          <Icon name="visibility" size={18} />{names(live.watchers)} watching
        </span>}
        <button type="button" className="lc-icon-btn"
          aria-label={watcher ? 'Stop watching' : 'Close study mode'}
          title={watcher ? 'Stop watching' : live?.role === 'leader' && live.watchers.length ? 'Close for everyone' : undefined}
          onClick={close}><Icon name="close" /></button>
      </div>
    </header>
    <div className="lc-study-room__progress">
      <ol className="lc-study-room__segments" aria-label={`Item ${index + 1} of ${blocks.length}`}>
        {blocks.map((_, item) => <li key={item} data-done={finished || item <= index} data-mark={marks[item]} data-current={!finished && item === index} />)}
      </ol>
      <span className="lc-study-room__count">{finished ? blocks.length : index + 1} / {blocks.length}</span>
      <span className="lc-score lc-score--wrong" aria-label={`${wrong} ${allCards ? 'still learning' : 'incorrect'}`}><Icon name="close" size={18} />{wrong}</span>
      <span className="lc-score lc-score--right" aria-label={`${right} ${allCards ? 'known' : 'correct'}`}><Icon name="check" size={18} />{right}</span>
    </div>
    <div ref={stage} className="lc-study-room__stage">
      {finished ? <div className="lc-study-room__slide lc-study-summary" role="status">
        <p className="lc-study-summary__label">{watcher ? `${watcher.name} finished` : blocks.every((b) => b.type === 'exercise') ? 'Quiz complete' : 'Session complete'}</p>
        {scoredTotal > 0 && <p className="lc-study-summary__score"><strong>{right}</strong> / {scoredTotal}</p>}
        {!watcher && scoredTotal > 0 && <p className="lc-study-summary__text">{right === scoredTotal ? 'Perfect score. Great work!'
          : right >= scoredTotal * 0.7 ? 'Great work! Review the ones you missed to lock them in.'
          : 'Keep going. Review the items you missed and try again.'}</p>}
        <div className="lc-study-summary__chips">
          {scoredTotal > 0 && <>
            <span className="lc-score lc-score--right"><Icon name="check" size={18} />{right} {allCards ? 'known' : 'correct'}</span>
            <span className="lc-score lc-score--wrong"><Icon name="close" size={18} />{wrong} {allCards ? 'still learning' : 'incorrect'}</span>
          </>}
          {practiced > 0 && <span className="lc-score">{practiced} practiced</span>}
          {skipped > 0 && <span className="lc-score">{skipped} skipped</span>}
        </div>
      </div> : <div className={`lc-study-room__slide ${isFlashcard ? 'lc-study-room__slide--cards' : 'lc-study-room__slide--quiz'}`} key={index}>
        {block.type === 'exercise'
          ? <ExerciseView block={block} answer={answers[index]} position={index + 1}
            readOnly={Boolean(watcher)} hint={hint} onHint={setHint}
            hintNote={helpedBy ? `Opened by ${helpedBy}` : watcher && !hint ? `Open it to help ${watcher.name}` : undefined}
            navigation={watcher
              ? answers[index] === null && <p className="lc-live-wait">{watcher.name} is answering…</p>
              : <>{index > 0 && back}{next}</>}
            onAnswer={answer} />
          : <>
            <FlashcardView block={block} flipped={flipped} buttonRef={flashcard} disabled={swiping} onFlip={flip} />
            <footer className="lc-flash__controls" aria-label="Flashcard controls">
              {helpedBy && flipped ? <p className="lc-flash__hint">{helpedBy} turned the card</p>
                : watcher ? <p className="lc-flash__hint">{flipped ? `${watcher.name} sees the answer` : `Click the card to show ${watcher.name} the answer`}</p>
                : !hasFlipped && index === blocks.findIndex((item) => item.type === 'flashcard') &&
                  <p className="lc-flash__hint">Click the card to flip it</p>}
              {trackingSwitch}
              <div className="lc-flash__actions">
                {tracking ? <>
                  <button type="button" className="lc-study-action" title="Undo rating" aria-label="Undo rating"
                    disabled={ratings.length === 0 || swiping || Boolean(watcher)} onClick={undoRating}><Icon name="undo" size={20} /></button>
                  <button type="button" className="lc-study-action lc-flash__action--wrong" title="Still learning" aria-label="Still learning"
                    aria-pressed={known.get(index) === 'wrong'} disabled={swiping || Boolean(watcher)} onClick={() => markCard('wrong')}><Icon name="close" size={20} /></button>
                  <button type="button" className="lc-study-action lc-flash__action--right" title="Got it" aria-label="Got it"
                    aria-pressed={known.get(index) === 'right'} disabled={swiping || Boolean(watcher)} onClick={() => markCard('right')}><Icon name="check" size={20} /></button>
                </> : !watcher && <>{back}{next}</>}
              </div>
            </footer>
          </>}
      </div>}
    </div>
    {finished && !watcher && <footer className="lc-study-room__nav" aria-label="Study navigation">
      {ratings.length > 0 && <button className="lc-pill lc-pill--tonal" type="button" onClick={undoRating}><Icon name="undo" size={18} />Undo rating</button>}
      {submissions.length > 0 && <button className="lc-pill lc-pill--tonal" type="button" onClick={undoAnswer}><Icon name="undo" size={18} />Undo answer</button>}
      <button className="lc-pill lc-pill--tonal" type="button" onClick={() => setState((s) => ({ ...s, finished: false, index: 0, flipped: false, hint: false, helpedBy: null }))}>Review</button>
      <button className="lc-pill lc-pill--primary" type="button" onClick={restart}><Icon name="replay" size={18} />Start over</button>
    </footer>}
  </section>
}
