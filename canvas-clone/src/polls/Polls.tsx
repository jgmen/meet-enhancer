// Polls window, laid out like Meet's own tools (Timer, measured 2026-11-22): a line saying who can
// use it, outlined cards, outlined text fields with the label on the border, a text "Cancel" and a
// filled pill to start. Results follow Meet's polls: option, votes on the right, a bar below.
// Icons are Material Symbols outlined, the glyphs of Meet's Google Symbols font.
import { useEffect, useId, useRef, useState } from 'react'
import { Glyph, Outlined, ToolIntro, useDocVersion, type Lang, type Voter } from '../tools/shared'
import { LIMITS, cleanOptions, type Poll, type PollsDoc, type Tally } from './polls-doc'
import type { SyncStatus } from '../sync/provider'

export type { Voter }

const COPY = {
  en: {
    intro: 'Everyone can start a poll and vote. Each person has one vote.',
    offline: 'Not connected to the meeting room. Polls reach the others when the room connects.',
    start: 'Start a poll', empty: 'No polls yet',
    question: 'Question', ask: 'Ask a question', options: 'Options', option: (n: number) => `Option ${n}`,
    addOption: 'Add option', removeOption: (n: number) => `Remove option ${n}`,
    cancel: 'Cancel', launch: 'Launch', newPoll: 'New poll',
    needQuestion: 'Write a question.', needOptions: 'Add at least two options.', different: 'Each option must be different.', check: 'Check the options.',
    live: 'Live', ended: 'Ended', yours: 'Your poll', by: (name: string) => `By ${name}`,
    votes: (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`,
    vote: 'Vote', change: 'Change vote', remove: 'Remove vote', end: 'End poll', reopen: 'Reopen',
    del: 'Delete poll', confirmDel: 'Delete for everyone', yourVote: 'your vote',
    pick: 'Choose an option and select Vote.', canChange: 'You can change your vote until the poll ends.',
    notVoted: 'You haven’t voted yet.',
    over: 'Voting has ended.', overMissed: 'Voting has ended. You didn’t vote.',
  },
  pt: {
    intro: 'Todos podem iniciar uma enquete e votar. Cada pessoa tem um voto.',
    offline: 'Sem conexão com a sala da reunião. As enquetes chegam aos outros quando a sala conectar.',
    start: 'Iniciar uma enquete', empty: 'Nenhuma enquete ainda',
    question: 'Pergunta', ask: 'Faça uma pergunta', options: 'Opções', option: (n: number) => `Opção ${n}`,
    addOption: 'Adicionar opção', removeOption: (n: number) => `Remover a opção ${n}`,
    cancel: 'Cancelar', launch: 'Iniciar', newPoll: 'Nova enquete',
    needQuestion: 'Escreva uma pergunta.', needOptions: 'Adicione pelo menos duas opções.', different: 'As opções precisam ser diferentes.', check: 'Confira as opções.',
    live: 'Ao vivo', ended: 'Encerrada', yours: 'Sua enquete', by: (name: string) => `De ${name}`,
    votes: (n: number) => `${n} ${n === 1 ? 'voto' : 'votos'}`,
    vote: 'Votar', change: 'Mudar voto', remove: 'Remover voto', end: 'Encerrar enquete', reopen: 'Reabrir',
    del: 'Excluir enquete', confirmDel: 'Excluir para todos', yourVote: 'seu voto',
    pick: 'Escolha uma opção e toque em Votar.', canChange: 'Você pode mudar o voto até a enquete ser encerrada.',
    notVoted: 'Você ainda não votou.',
    over: 'A votação foi encerrada.', overMissed: 'A votação foi encerrada. Você não votou.',
  },
}
type Copy = typeof COPY.en

const percent = (count: number, total: number) => (total ? Math.round((count / total) * 100) : 0)

/** Polls window: start a poll, vote once per poll, and see the results as percentages. */
export function Polls({ model, me, status, lang, onLaunched }: {
  model: PollsDoc; me: Voter; status: SyncStatus | null; lang: Lang; onLaunched(poll: Poll): void
}) {
  const t = COPY[lang]
  useDocVersion(model.doc)
  const polls = model.list()
  const [creating, setCreating] = useState(false)
  return <div className="lc-root pl-root" lang={lang}>
    <div className="pl-scroll">
      <ToolIntro text={t.intro} offline={status?.connected ? null : t.offline} />
      {creating
        ? <PollForm t={t} onCancel={() => setCreating(false)} onLaunch={(question, options) => {
          const id = model.create(question, options, me)
          const created = id && model.get(id)
          if (!created) return
          setCreating(false)
          onLaunched(created)
        }} />
        : <button type="button" className="pl-start" onClick={() => setCreating(true)}><Glyph name="add" />{t.start}</button>}
      {!creating && polls.length === 0 && <div className="pl-empty">
        <Glyph name="poll" size={48} />
        <p>{t.empty}</p>
      </div>}
      {polls.map((p) => <PollCard key={p.id} t={t} poll={p} tally={model.tally(p, me.key)} mine={p.author === me.key}
        onVote={(choice) => model.vote(p.id, me, choice)}
        onUnvote={() => model.unvote(p.id, me.key)}
        onClose={(closed) => model.setClosed(p.id, closed)}
        onRemove={() => model.remove(p.id)} />)}
    </div>
  </div>
}

function PollForm({ t, onCancel, onLaunch }: { t: Copy; onCancel(): void; onLaunch(question: string, options: string[]): void }) {
  const id = useId()
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState(['', ''])
  const [tried, setTried] = useState(false)
  const questionRef = useRef<HTMLTextAreaElement>(null)
  const added = useRef(false)
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => { questionRef.current?.focus() }, [])
  useEffect(() => {
    if (!added.current) return
    added.current = false
    list.current?.querySelectorAll('input')[options.length - 1]?.focus()
  }, [options.length])

  const filled = options.map((o) => o.trim()).filter(Boolean)
  const duplicate = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length
  const error = !question.trim() ? t.needQuestion
    : filled.length < LIMITS.minOptions ? t.needOptions
    : duplicate ? t.different
    : !cleanOptions(options) ? t.check : null
  const submit = () => { setTried(true); if (!error) onLaunch(question, options) }
  const setOption = (index: number, value: string) => setOptions((all) => all.map((o, i) => (i === index ? value : o)))
  const addOption = () => {
    if (options.length >= LIMITS.maxOptions) return
    added.current = true
    setOptions((all) => [...all, ''])
  }

  return <form className="pl-card pl-form" aria-label={t.newPoll} onSubmit={(event) => { event.preventDefault(); submit() }}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel() } }}>
    <h3 className="pl-card__title">{t.newPoll}</h3>
    <Outlined label={t.question}>
      <textarea ref={questionRef} value={question} maxLength={LIMITS.question} rows={2} placeholder={t.ask} aria-label={t.question}
        onChange={(event) => setQuestion(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); list.current?.querySelector('input')?.focus() } }} />
    </Outlined>
    <ol className="pl-form__options" ref={list} aria-label={t.options}>
      {options.map((option, index) => <li key={index}>
        <Outlined label={t.option(index + 1)}>
          <input value={option} maxLength={LIMITS.option} aria-label={t.option(index + 1)}
            onChange={(event) => setOption(index, event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              const next = list.current?.querySelectorAll('input')[index + 1]
              if (next) next.focus()
              else if (option.trim() && options.length < LIMITS.maxOptions) addOption()
              else submit()
            }} />
        </Outlined>
        {options.length > LIMITS.minOptions && <button type="button" className="pl-icon-btn" aria-label={t.removeOption(index + 1)}
          title={t.removeOption(index + 1)} onClick={() => setOptions((all) => all.filter((_, i) => i !== index))}><Glyph name="delete" /></button>}
      </li>)}
    </ol>
    {options.length < LIMITS.maxOptions && <button type="button" className="pl-text-btn pl-add" onClick={addOption}>
      <Glyph name="add" />{t.addOption}
    </button>}
    {tried && error && <p className="pl-form__error" id={`${id}-error`} role="alert">{error}</p>}
    <div className="pl-actions">
      <button type="button" className="pl-text-btn" onClick={onCancel}>{t.cancel}</button>
      <button type="submit" className="pl-filled-btn" aria-describedby={tried && error ? `${id}-error` : undefined}>{t.launch}</button>
    </div>
  </form>
}

function PollCard({ t, poll, tally, mine, onVote, onUnvote, onClose, onRemove }: {
  t: Copy; poll: Poll; tally: Tally; mine: boolean
  onVote(choice: number): void; onUnvote(): void; onClose(closed: boolean): void; onRemove(): void
}) {
  const id = useId()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [changing, setChanging] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  useEffect(() => {
    if (!confirmRemove) return
    const timer = window.setTimeout(() => setConfirmRemove(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmRemove])
  const voted = tally.mine !== null
  // Choosing: before voting, or changing the vote, while the poll is open. The author sees the
  // results first and opens the options with Vote.
  const choosing = !poll.closed && (changing || (!voted && !mine))
  const results = !choosing
  const top = Math.max(...tally.counts)
  const submit = () => {
    if (picked === null) return
    onVote(picked)
    setChanging(false)
    setPicked(null)
  }

  return <article className="pl-card" aria-labelledby={`${id}-q`} data-closed={poll.closed}>
    <header className="pl-card__head">
      <span className={`pl-status${poll.closed ? '' : ' pl-status--live'}`}>{poll.closed ? t.ended : t.live}</span>
      <span className="pl-meta">{mine ? t.yours : t.by(poll.authorName)} · {t.votes(tally.total)}</span>
    </header>
    <h3 className="pl-card__title" id={`${id}-q`}>{poll.question}</h3>
    {choosing
      ? <div className="pl-choices" role="radiogroup" aria-labelledby={`${id}-q`}>
        {poll.options.map((option, index) => <label key={index} className="pl-choice">
          <input type="radio" name={`${id}-choice`} checked={(picked ?? (changing ? tally.mine : null)) === index}
            onChange={() => setPicked(index)} />
          <span>{option}</span>
        </label>)}
      </div>
      : null}
    {results && <ul className="pl-results" aria-label={t.votes(tally.total)}>
      {poll.options.map((option, index) => {
        const share = percent(tally.counts[index], tally.total)
        const chosen = tally.mine === index
        return <li key={index} className="pl-result" data-leading={tally.total > 0 && tally.counts[index] === top} data-mine={chosen}>
          <div className="pl-result__row">
            <span className="pl-result__label">{option}{chosen && <span className="pl-result__mine" title={t.yourVote}><Glyph name="check" size={18} /></span>}</span>
            <span className="pl-result__count">{t.votes(tally.counts[index])} · {share}%</span>
          </div>
          <div className="pl-bar" role="presentation"><i style={{ width: `${share}%` }} /></div>
          {mine && tally.voters[index].length > 0 && <p className="pl-voters">{tally.voters[index].join(', ')}</p>}
        </li>
      })}
    </ul>}
    <p className="pl-meta pl-hint">{poll.closed ? (voted ? t.over : t.overMissed) : choosing ? t.pick : voted ? t.canChange : t.notVoted}</p>
    <footer className="pl-actions">
      {mine && (confirmRemove
        ? <button type="button" className="pl-text-btn pl-text-btn--danger" onClick={onRemove}>{t.confirmDel}</button>
        : <button type="button" className="pl-icon-btn" aria-label={t.del} title={t.del} onClick={() => setConfirmRemove(true)}><Glyph name="delete" /></button>)}
      <span className="pl-actions__spacer" />
      {mine && <button type="button" className="pl-text-btn" onClick={() => onClose(!poll.closed)}>{poll.closed ? t.reopen : t.end}</button>}
      {voted && !poll.closed && !changing && <>
        <button type="button" className="pl-text-btn" onClick={onUnvote}>{t.remove}</button>
        <button type="button" className="pl-text-btn" onClick={() => setChanging(true)}>{t.change}</button>
      </>}
      {!voted && !poll.closed && !choosing && <button type="button" className="pl-filled-btn" onClick={() => setChanging(true)}>{t.vote}</button>}
      {changing && <button type="button" className="pl-text-btn" onClick={() => { setChanging(false); setPicked(null) }}>{t.cancel}</button>}
      {choosing && <button type="button" className="pl-filled-btn" disabled={picked === null} onClick={submit}>{t.vote}</button>}
    </footer>
  </article>
}
