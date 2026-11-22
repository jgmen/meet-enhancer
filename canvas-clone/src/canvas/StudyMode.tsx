import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { ExerciseView, FlashcardView } from './StudyBlock'
import type { StudyBlock } from './study-blocks'

type Mark = 'right' | 'wrong'
type Rating = { index: number; mark: Mark; flipped: boolean }

function markFor(block: StudyBlock, answer: number | null | undefined, known: Mark | undefined): Mark | undefined {
  if (block.type === 'flashcard') return known
  return answer == null ? undefined : answer === block.correctIndex ? 'right' : 'wrong'
}

/** Study session for Canvas flashcards and practice questions. */
export function StudyMode({ title, blocks, close }: { title: string; blocks: StudyBlock[]; close(): void }) {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<(number | null)[]>(() => blocks.map(() => null))
  const [ratings, setRatings] = useState<Rating[]>([])
  const [tracking, setTracking] = useState(true)
  const [flipped, setFlipped] = useState(false)
  const [hasFlipped, setHasFlipped] = useState(false)
  const [finished, setFinished] = useState(false)
  const [swiping, setSwiping] = useState(false)
  const header = useRef<HTMLHeadingElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const flashcard = useRef<HTMLButtonElement>(null)
  const activeSwipe = useRef<Animation | null>(null)
  useEffect(() => {
    header.current?.focus({ preventScroll: true })
    if (!finished && blocks[index].type === 'exercise' && stage.current) stage.current.scrollTop = 0
  }, [blocks, index, finished])
  useEffect(() => () => {
    const animation = activeSwipe.current
    activeSwipe.current = null
    animation?.cancel()
  }, [])

  const known = new Map(ratings.map(({ index, mark }) => [index, mark]))
  const marks = blocks.map((block, item) => markFor(block, answers[item], known.get(item)))
  const right = marks.filter((mark) => mark === 'right').length
  const wrong = marks.filter((mark) => mark === 'wrong').length
  const last = index === blocks.length - 1
  const block = blocks[index]
  const isFlashcard = block.type === 'flashcard'
  const allCards = blocks.every((b) => b.type === 'flashcard')
  const go = (next: number) => { setFlipped(false); setIndex(next) }
  const forward = () => last ? setFinished(true) : go(index + 1)
  const markCard = (mark: Mark) => {
    if (activeSwipe.current || !tracking) return
    setRatings((previous) => [...previous, { index, mark, flipped }])
    const card = flashcard.current
    if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      forward()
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
      forward()
    }
    void animation.finished.then(complete, complete)
  }
  const undoRating = () => {
    const previous = ratings.at(-1)
    if (!previous || activeSwipe.current) return
    setRatings(ratings.slice(0, -1))
    setFinished(false)
    setIndex(previous.index)
    setFlipped(previous.flipped)
  }
  const restart = () => {
    setAnswers(blocks.map(() => null)); setRatings([]); setFinished(false); go(0)
  }
  const back = <button className="lc-pill lc-pill--tonal" type="button" onClick={() => go(index - 1)} disabled={index === 0 || swiping}>Back</button>
  const next = <button className="lc-pill lc-pill--primary" type="button" onClick={forward} disabled={swiping}>{last ? 'Finish' : 'Next'}</button>

  return <section className="lc-study-room" aria-label="Study mode" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); return }
    if (activeSwipe.current) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault()
      return
    }
    if (finished || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); go(index - 1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); forward() }
    const choice = 'abcde'.indexOf(event.key.toLowerCase())
    if (block.type === 'exercise' && choice >= 0 && choice < block.choices.length && answers[index] === null) {
      setAnswers(answers.map((value, item) => item === index ? choice : value))
    }
  }}>
    <header className="lc-study-room__header">
      <h2 ref={header} tabIndex={-1}>{title}</h2>
      <button type="button" className="lc-icon-btn" aria-label="Close study mode" onClick={close}><Icon name="close" /></button>
    </header>
    {(finished || isFlashcard) && <div className="lc-study-room__progress">
      <ol className="lc-study-room__segments" aria-label={`Item ${index + 1} of ${blocks.length}`}>
        {blocks.map((_, item) => <li key={item} data-done={finished || item <= index} />)}
      </ol>
      <span className="lc-study-room__count">{finished ? blocks.length : index + 1} / {blocks.length}</span>
      <span className="lc-score lc-score--wrong" aria-label={`${wrong} ${allCards ? 'still learning' : 'incorrect'}`}><Icon name="close" size={18} />{wrong}</span>
      <span className="lc-score lc-score--right" aria-label={`${right} ${allCards ? 'known' : 'correct'}`}><Icon name="check" size={18} />{right}</span>
    </div>}
    <div ref={stage} className="lc-study-room__stage">
      {finished ? <div className="lc-study-room__slide lc-study-summary" role="status">
        <p className="lc-study-summary__label">{blocks.every((b) => b.type === 'exercise') ? 'Quiz complete' : 'Session complete'}</p>
        <p className="lc-study-summary__score"><strong>{right}</strong> / {blocks.length}</p>
        <p className="lc-study-summary__text">{right === blocks.length ? 'Perfect score. Great work!'
          : right >= blocks.length * 0.7 ? 'Great work! Review the ones you missed to lock them in.'
          : 'Keep going. Review the items you missed and try again.'}</p>
        <div className="lc-study-summary__chips">
          <span className="lc-score lc-score--right"><Icon name="check" size={18} />{right} {allCards ? 'known' : 'correct'}</span>
          <span className="lc-score lc-score--wrong"><Icon name="close" size={18} />{wrong} {allCards ? 'still learning' : 'incorrect'}</span>
          {blocks.length - right - wrong > 0 && <span className="lc-score">{blocks.length - right - wrong} skipped</span>}
        </div>
      </div> : <div className={`lc-study-room__slide ${isFlashcard ? 'lc-study-room__slide--cards' : 'lc-study-room__slide--quiz'}`} key={index}>
        {block.type === 'exercise'
          ? <ExerciseView block={block} answer={answers[index]} position={index + 1} total={blocks.length}
            navigation={<>{index > 0 && back}{next}</>}
            onAnswer={(choice) => setAnswers(answers.map((value, item) => item === index ? choice : value))} />
          : <>
            <FlashcardView block={block} flipped={flipped} buttonRef={flashcard} disabled={swiping}
              onFlip={() => { setFlipped(!flipped); setHasFlipped(true) }} />
            <footer className="lc-flash__controls" aria-label="Flashcard controls">
              {!hasFlipped && index === blocks.findIndex((item) => item.type === 'flashcard') &&
                <p className="lc-flash__hint">Click the card to flip it</p>}
              <label className="lc-flash__tracking">
                <input type="checkbox" role="switch" checked={tracking} disabled={swiping}
                  onChange={(event) => setTracking(event.currentTarget.checked)} />
                Track learning
              </label>
              <div className="lc-flash__actions">
                {tracking ? <>
                  <button type="button" className="lc-flash__action" title="Undo rating" aria-label="Undo rating"
                    disabled={ratings.length === 0 || swiping} onClick={undoRating}><Icon name="undo" size={20} /></button>
                  <button type="button" className="lc-flash__action lc-flash__action--wrong" title="Still learning" aria-label="Still learning"
                    aria-pressed={known.get(index) === 'wrong'} disabled={swiping} onClick={() => markCard('wrong')}><Icon name="close" size={20} /></button>
                  <button type="button" className="lc-flash__action lc-flash__action--right" title="Got it" aria-label="Got it"
                    aria-pressed={known.get(index) === 'right'} disabled={swiping} onClick={() => markCard('right')}><Icon name="check" size={20} /></button>
                </> : <>{back}{next}</>}
              </div>
            </footer>
          </>}
      </div>}
    </div>
    {finished && <footer className="lc-study-room__nav" aria-label="Study navigation">
      {ratings.length > 0 && <button className="lc-pill lc-pill--tonal" type="button" onClick={undoRating}><Icon name="undo" size={18} />Undo rating</button>}
      <button className="lc-pill lc-pill--tonal" type="button" onClick={() => { setFinished(false); go(0) }}>Review</button>
      <button className="lc-pill lc-pill--primary" type="button" onClick={restart}><Icon name="replay" size={18} />Start over</button>
    </footer>}
  </section>
}
