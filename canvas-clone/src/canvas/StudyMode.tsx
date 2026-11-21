import { useEffect, useRef, useState } from 'react'
import type { JSONContent } from '@tiptap/core'
import { Icon } from './icons'
import { ExerciseView, FlashcardView } from './StudyBlock'
import { isStudyBlock, type StudyBlock } from './study-blocks'

function textLines(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\n'
  return node.text ?? (node.content ?? []).map(textLines).join(node.type === 'orderedList' || node.type === 'listItem' ? '\n' : '')
}

function oldFlashcards(content: JSONContent | null): StudyBlock[] {
  const blocks: StudyBlock[] = []
  let prompt = ''
  for (const node of content?.content ?? []) {
    if (node.type !== 'paragraph' && node.type !== 'orderedList') continue
    for (const line of textLines(node).split('\n')) {
      const front = /^\s*(?:\d+[.)]\s*)?(?:Frente|Front)\s*:\s*(.+)$/i.exec(line)
      if (front) { prompt = front[1].trim(); continue }
      const back = /^\s*(?:Verso|Back)\s*:\s*(.+)$/i.exec(line)
      if (!back) { if (line.trim()) prompt = ''; continue }
      const block = { type: 'flashcard', prompt, answer: back[1].trim() }
      if (isStudyBlock(block)) blocks.push(block)
      prompt = ''
      if (blocks.length === 30) return blocks
    }
  }
  return blocks.length > 1 ? blocks : []
}

export function pageStudy(content: JSONContent | null) {
  const blocks: StudyBlock[] = []
  let heading = '', title = ''
  for (const node of content?.content ?? []) {
    if (node.type === 'heading') heading = (node.content ?? []).map((child) => child.text ?? '').join('')
    if (node.type !== 'blockquote' || !isStudyBlock(node.attrs?.study)) continue
    if (!blocks.length) title = heading
    blocks.push(node.attrs.study)
  }
  if (blocks.length) return { title: title || 'Study session', blocks, legacy: false }
  const previous = oldFlashcards(content)
  return { title: heading || 'Flashcards', blocks: previous, legacy: previous.length > 0 }
}

type Mark = 'right' | 'wrong'

function markFor(block: StudyBlock, answer: number | null | undefined, known: Mark | undefined): Mark | undefined {
  if (block.type === 'flashcard') return known
  return answer == null ? undefined : answer === block.correctIndex ? 'right' : 'wrong'
}

/** Full-size study session in the layout of Gemini's quizzes and flashcards, in Meet's dark colours. */
export function StudyMode({ title, blocks, close }: { title: string; blocks: StudyBlock[]; close(): void }) {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<(number | null)[]>(() => blocks.map(() => null))
  const [known, setKnown] = useState<(Mark | undefined)[]>(() => blocks.map(() => undefined))
  const [flipped, setFlipped] = useState(false)
  const [finished, setFinished] = useState(false)
  const header = useRef<HTMLHeadingElement>(null)
  useEffect(() => { header.current?.focus({ preventScroll: true }) }, [index, finished])

  const marks = blocks.map((block, item) => markFor(block, answers[item], known[item]))
  const right = marks.filter((mark) => mark === 'right').length
  const wrong = marks.filter((mark) => mark === 'wrong').length
  const last = index === blocks.length - 1
  const block = blocks[index]
  const allCards = blocks.every((b) => b.type === 'flashcard')
  const go = (next: number) => { setFlipped(false); setIndex(next) }
  const forward = () => last ? setFinished(true) : go(index + 1)
  const markCard = (mark: Mark) => { setKnown(known.map((value, item) => item === index ? mark : value)); forward() }
  const restart = () => {
    setAnswers(blocks.map(() => null)); setKnown(blocks.map(() => undefined)); setFinished(false); go(0)
  }

  return <section className="lc-study-room" aria-label="Study mode" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); return }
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
    <div className="lc-study-room__progress">
      <ol className="lc-study-room__segments" aria-label={`Item ${index + 1} of ${blocks.length}`}>
        {blocks.map((_, item) => <li key={item} data-done={finished || item <= index} />)}
      </ol>
      <span className="lc-study-room__count">{finished ? blocks.length : index + 1} / {blocks.length}</span>
      <span className="lc-score lc-score--wrong" aria-label={`${wrong} ${allCards ? 'still learning' : 'incorrect'}`}><Icon name="close" size={18} />{wrong}</span>
      <span className="lc-score lc-score--right" aria-label={`${right} ${allCards ? 'known' : 'correct'}`}><Icon name="check" size={18} />{right}</span>
    </div>
    <div className="lc-study-room__stage">
      {finished ? <div className="lc-study-room__slide lc-study-summary" role="status">
        <p className="lc-quiz__label">{blocks.every((b) => b.type === 'exercise') ? 'Quiz complete' : 'Session complete'}</p>
        <p className="lc-study-summary__score"><strong>{right}</strong> / {blocks.length}</p>
        <p className="lc-study-summary__text">{right === blocks.length ? 'Perfect score. Great work!'
          : right >= blocks.length * 0.7 ? 'Great work! Review the ones you missed to lock them in.'
          : 'Keep going. Review the items you missed and try again.'}</p>
        <div className="lc-study-summary__chips">
          <span className="lc-score lc-score--right"><Icon name="check" size={18} />{right} {allCards ? 'known' : 'correct'}</span>
          <span className="lc-score lc-score--wrong"><Icon name="close" size={18} />{wrong} {allCards ? 'still learning' : 'incorrect'}</span>
          {blocks.length - right - wrong > 0 && <span className="lc-score">{blocks.length - right - wrong} skipped</span>}
        </div>
      </div> : <div className="lc-study-room__slide" key={index}>
        {block.type === 'exercise'
          ? <ExerciseView block={block} number={index + 1} answer={answers[index]}
            onAnswer={(choice) => setAnswers(answers.map((value, item) => item === index ? choice : value))} />
          : <>
            <p className="lc-quiz__label">Card {index + 1}</p>
            <FlashcardView block={block} flipped={flipped} onFlip={() => setFlipped(!flipped)} />
            <div className="lc-flash__marks">
              <button type="button" className="lc-pill lc-pill--wrong" aria-pressed={known[index] === 'wrong'} onClick={() => markCard('wrong')}>
                <Icon name="close" size={18} />Still learning</button>
              <button type="button" className="lc-pill lc-pill--right" aria-pressed={known[index] === 'right'} onClick={() => markCard('right')}>
                <Icon name="check" size={18} />Got it</button>
            </div>
          </>}
      </div>}
    </div>
    <footer className="lc-study-room__nav" aria-label="Study navigation">
      {finished ? <>
        <button className="lc-pill lc-pill--tonal" type="button" onClick={() => { setFinished(false); go(0) }}>Review</button>
        <button className="lc-pill lc-pill--primary" type="button" onClick={restart}><Icon name="replay" size={18} />Start over</button>
      </> : <>
        <button className="lc-pill lc-pill--tonal" type="button" onClick={() => go(index - 1)} disabled={index === 0}>Back</button>
        <button className="lc-pill lc-pill--primary" type="button" onClick={forward}>{last ? 'Finish' : 'Next'}</button>
      </>}
    </footer>
  </section>
}
