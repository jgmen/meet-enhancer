import Blockquote from '@tiptap/extension-blockquote'
import { Fragment, useId, type ReactNode, type Ref } from 'react'
import { Icon } from './icons'
import { isStudyBlock, type Exercise, type Flashcard } from './study-blocks'

const LETTERS = 'ABCDE'

/** Plain text where `backticks` become inline code, as Gemini renders terms like `koma`. */
export function RichText({ text }: { text: string }) {
  return <>{text.split(/(`[^`\n]+`)/).map((part, i) => part.length > 2 && part.startsWith('`') && part.endsWith('`')
    ? <code key={i} className="lc-quiz__code">{part.slice(1, -1)}</code>
    : <Fragment key={i}>{part}</Fragment>)}</>
}

/**
 * One multiple-choice question. The answer is final once chosen. `readOnly` shows someone else's
 * question (a live session): the options cannot be chosen, the hint can still be opened.
 */
export function ExerciseView({ block, answer, position, onAnswer, navigation, hint, onHint, hintNote, readOnly = false }: {
  block: Exercise; answer: number | null; position: number; onAnswer(index: number): void; navigation: ReactNode
  hint: boolean; onHint(open: boolean): void; hintNote?: string; readOnly?: boolean
}) {
  const id = useId()
  const answered = answer !== null
  const correct = answer === block.correctIndex
  const prompt = block.prompt.replace(new RegExp(`^\\s*${position}[.)]\\s+(?=\\S)`), '')
  const prefixes = block.choices.map((choice) => /^\s*([A-E])([.)])\s+(?=\S)/i.exec(choice))
  const labeledChoices = prefixes.every((prefix, index) => prefix?.[1].toUpperCase() === LETTERS[index])
  return <div className="lc-quiz">
    <h3 className="lc-quiz__prompt" id={id}><RichText text={prompt} /></h3>
    <ul className="lc-quiz__options" aria-labelledby={id}>
      {block.choices.map((choice, index) => {
        const letter = LETTERS[index]
        const prefix = prefixes[index]
        const label = prefix && prefix[1].toUpperCase() === letter && (labeledChoices || prefix[2] === ')')
          ? choice.slice(prefix[0].length) : choice
        const state = !answered ? 'idle' : index === block.correctIndex ? 'correct' : index === answer ? 'wrong' : 'idle'
        const result = state !== 'idle' ? `${id}-result-${index}` : undefined
        return <li key={index}>
          <button type="button" className="lc-quiz__option" data-state={state} aria-disabled={answered || readOnly}
            aria-pressed={answer === index} aria-describedby={result} onClick={() => { if (!answered && !readOnly) onAnswer(index) }}>
            <span className="lc-quiz__letter">{letter}.</span>
            <span><RichText text={label} /></span>
            {result && <>
              <Icon name={state === 'correct' ? 'check' : 'close'} size={19} className="lc-quiz__result" />
              <span id={result} hidden>{state === 'correct' ? 'Right answer' : 'Incorrect answer'}</span>
            </>}
          </button>
        </li>
      })}
    </ul>
    <div role="status">
      {answered && <div className="lc-quiz__feedback" data-state={correct ? 'correct' : 'wrong'}>
        <strong>{correct ? 'Correct!' : `Not quite. Answer ${LETTERS[block.correctIndex]} is correct.`}</strong>
        <p><RichText text={block.explanation} /></p>
      </div>}
    </div>
    <div className="lc-quiz__controls">
      {block.hint && <button type="button" className="lc-quiz__hint" aria-expanded={hint} aria-controls={`${id}-hint`}
        onClick={() => onHint(!hint)}>
        {hint ? 'Hide hint' : 'Hint'}<Icon name="keyboardArrowDown" size={18} className="lc-quiz__hint-chevron" />
        {hintNote && <span className="lc-quiz__hint-note">{hintNote}</span>}
      </button>}
      <nav className="lc-quiz__nav" aria-label="Study navigation">{navigation}</nav>
    </div>
    {block.hint && <div className="lc-quiz__hint-panel" id={`${id}-hint`} aria-hidden={!hint}>
      <div><p><RichText text={block.hint} /></p></div>
    </div>}
  </div>
}

/** A flashcard that turns over in place, like Gemini's study cards. */
export function FlashcardView({ block, flipped, onFlip, disabled = false, buttonRef }: {
  block: Flashcard; flipped: boolean; onFlip(): void; disabled?: boolean; buttonRef?: Ref<HTMLButtonElement>
}) {
  return <button ref={buttonRef} type="button" className="lc-flash" aria-pressed={flipped} disabled={disabled}
    aria-label={flipped ? `Answer: ${block.answer}. Show the question` : `${block.prompt}. Reveal the answer`} onClick={onFlip}>
    <span className="lc-flash__inner">
      <span className="lc-flash__face lc-flash__front" aria-hidden={flipped}>
        <span className="lc-flash__text"><RichText text={block.prompt} /></span>
      </span>
      <span className="lc-flash__face lc-flash__back" aria-hidden={!flipped}>
        <span className="lc-flash__text"><RichText text={block.answer} /></span>
      </span>
    </span>
  </button>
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
})
