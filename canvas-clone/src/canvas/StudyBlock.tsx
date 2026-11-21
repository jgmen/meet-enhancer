import Blockquote from '@tiptap/extension-blockquote'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Fragment, useId, useState } from 'react'
import { Icon } from './icons'
import { isStudyBlock, type Exercise, type Flashcard, type StudyBlock } from './study-blocks'

const LETTERS = 'ABCDE'

/** Plain text where `backticks` become inline code, as Gemini renders terms like `koma`. */
export function RichText({ text }: { text: string }) {
  return <>{text.split(/(`[^`\n]+`)/).map((part, i) => part.length > 2 && part.startsWith('`') && part.endsWith('`')
    ? <code key={i} className="lc-quiz__code">{part.slice(1, -1)}</code>
    : <Fragment key={i}>{part}</Fragment>)}</>
}

/** One multiple-choice question in the Gemini quiz layout. The answer is final once chosen. */
export function ExerciseView({ block, number, answer, onAnswer, compact = false }: {
  block: Exercise; number?: number; answer: number | null; onAnswer(index: number): void; compact?: boolean
}) {
  const id = useId()
  const answered = answer !== null
  return <div className={compact ? 'lc-quiz lc-quiz--compact' : 'lc-quiz'}>
    {number !== undefined && <p className="lc-quiz__label">Question {number}</p>}
    <p className="lc-quiz__prompt" id={id}><RichText text={block.prompt} /></p>
    <ul className="lc-quiz__options" aria-labelledby={id}>
      {block.choices.map((choice, index) => {
        const correct = index === block.correctIndex
        const state = !answered ? 'idle' : correct ? 'correct' : index === answer ? 'wrong' : 'idle'
        return <li key={index}>
          <button type="button" className="lc-quiz__option" data-state={state} aria-disabled={answered}
            aria-pressed={answer === index} onClick={() => { if (!answered) onAnswer(index) }}>
            <span className="lc-quiz__choice">
              <span className="lc-quiz__letter">{LETTERS[index]}.</span>
              <span><RichText text={choice} /></span>
            </span>
            {state === 'correct' && <span className="lc-quiz__feedback" role={answer === index ? 'status' : undefined}>
              <strong><Icon name="check" size={20} />{answer === index ? 'Correct!' : 'Right answer'}</strong>
              <span><RichText text={block.explanation} /></span>
            </span>}
            {state === 'wrong' && <span className="lc-quiz__feedback" role="status">
              <strong><Icon name="close" size={20} />Not quite</strong>
            </span>}
          </button>
        </li>
      })}
    </ul>
    {block.hint && <details className="lc-quiz__hint">
      <summary>Hint<Icon name="keyboardArrowDown" size={20} /></summary>
      <p><Icon name="lightbulb" size={18} /><span><RichText text={block.hint} /></span></p>
    </details>}
  </div>
}

/** A flashcard that turns over in place, like Gemini's study cards. */
export function FlashcardView({ block, flipped, onFlip, compact = false }: {
  block: Flashcard; flipped: boolean; onFlip(): void; compact?: boolean
}) {
  return <button type="button" className={compact ? 'lc-flash lc-flash--compact' : 'lc-flash'} aria-pressed={flipped}
    aria-label={flipped ? `Answer: ${block.answer}. Show the question` : `${block.prompt}. Reveal the answer`} onClick={onFlip}>
    <span className="lc-flash__inner">
      <span className="lc-flash__face lc-flash__front" aria-hidden={flipped}>
        <small>Question</small>
        <span className="lc-flash__text"><RichText text={block.prompt} /></span>
        <small className="lc-flash__cue">Click to reveal the answer</small>
      </span>
      <span className="lc-flash__face lc-flash__back" aria-hidden={!flipped}>
        <small>Answer</small>
        <span className="lc-flash__text"><RichText text={block.answer} /></span>
        <small className="lc-flash__cue">Click to see the question</small>
      </span>
    </span>
  </button>
}

/** The study block as it appears inside a text page. */
export function StudyCard({ block }: { block: StudyBlock }) {
  const [answer, setAnswer] = useState<number | null>(null)
  const [flipped, setFlipped] = useState(false)
  return <section className="lc-study-card">
    <small className="lc-study-card__kind">{block.type === 'flashcard' ? 'Flashcard' : 'Practice question'}</small>
    {block.type === 'flashcard'
      ? <FlashcardView block={block} flipped={flipped} onFlip={() => setFlipped(!flipped)} compact />
      : <>
        <ExerciseView block={block} answer={answer} onAnswer={setAnswer} compact />
        {answer !== null && answer !== block.correctIndex && <button className="lc-pill lc-pill--tonal" type="button"
          onClick={() => setAnswer(null)}><Icon name="replay" size={18} />Try again</button>}
      </>}
  </section>
}

function StudyNodeView({ node }: NodeViewProps) {
  const block: unknown = node.attrs.study
  if (!isStudyBlock(block)) return <NodeViewWrapper as="blockquote"><NodeViewContent /></NodeViewWrapper>
  return <NodeViewWrapper className="lc-study-node">
    <div contentEditable={false}><StudyCard key={JSON.stringify(block)} block={block} /></div>
    <div hidden><NodeViewContent /></div>
  </NodeViewWrapper>
}

/** The underlying blockquote also holds a readable version for older Canvas editors. */
export const StudyBlockquote = Blockquote.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      study: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-lc-study')
          if (!raw || raw.length > 16000) return null
          try { const block: unknown = JSON.parse(raw); return isStudyBlock(block) ? block : null }
          catch { return null }
        },
        renderHTML: (attributes) => isStudyBlock(attributes.study) ? { 'data-lc-study': JSON.stringify(attributes.study) } : {},
      },
    }
  },
  addNodeView() { return ReactNodeViewRenderer(StudyNodeView) },
})
