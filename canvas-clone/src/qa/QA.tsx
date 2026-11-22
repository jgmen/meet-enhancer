// Q&A window, laid out like Meet's own tools and the Polls window (shared pieces in tools/shared.tsx):
// ask a question, upvote others' questions (one per person), mark them answered.
import { useEffect, useRef, useState } from 'react'
import { Glyph, Outlined, ToolIntro, useDocVersion, type Lang, type Voter } from '../tools/shared'
import { QA_LIMITS, type QADoc, type QuestionView } from './qa-doc'
import type { SyncStatus } from '../sync/provider'

const COPY = {
  en: {
    intro: 'Everyone can ask questions and upvote the ones they want answered.',
    offline: 'Not connected to the meeting room. Questions reach the others when the room connects.',
    ask: 'Ask a question', yourQuestion: 'Your question', placeholder: 'Type your question', cancel: 'Cancel', send: 'Post',
    open: 'Open', answered: 'Answered', popular: 'Popular', recent: 'Recent', sort: 'Sort questions',
    noOpen: 'No questions yet', noAnswered: 'No answered questions yet',
    you: 'You', answeredChip: 'Answered',
    upvote: (n: number, mine: boolean) => `${mine ? 'Remove your upvote' : 'Upvote'} (${n} ${n === 1 ? 'upvote' : 'upvotes'})`,
    markAnswered: 'Mark as answered', reopen: 'Reopen', del: 'Delete question', confirmDel: 'Delete',
    empty: 'Write a question.',
  },
  pt: {
    intro: 'Todos podem fazer perguntas e dar +1 nas que querem ver respondidas.',
    offline: 'Sem conexão com a sala da reunião. As perguntas chegam aos outros quando a sala conectar.',
    ask: 'Fazer uma pergunta', yourQuestion: 'Sua pergunta', placeholder: 'Escreva sua pergunta', cancel: 'Cancelar', send: 'Enviar',
    open: 'Abertas', answered: 'Respondidas', popular: 'Populares', recent: 'Recentes', sort: 'Ordenar perguntas',
    noOpen: 'Nenhuma pergunta ainda', noAnswered: 'Nenhuma pergunta respondida ainda',
    you: 'Você', answeredChip: 'Respondida',
    upvote: (n: number, mine: boolean) => `${mine ? 'Tirar seu +1' : 'Dar +1'} (${n} ${n === 1 ? 'voto' : 'votos'})`,
    markAnswered: 'Marcar como respondida', reopen: 'Reabrir', del: 'Excluir pergunta', confirmDel: 'Excluir',
    empty: 'Escreva uma pergunta.',
  },
}
type Copy = typeof COPY.en

export function QA({ model, me, status, lang, onAsked }: {
  model: QADoc; me: Voter; status: SyncStatus | null; lang: Lang; onAsked(question: QuestionView): void
}) {
  const t = COPY[lang]
  useDocVersion(model.doc)
  const all = model.list(me.key)
  const [asking, setAsking] = useState(false)
  const [tab, setTab] = useState<'open' | 'answered'>('open')
  const [sort, setSort] = useState<'popular' | 'recent'>('popular')
  const open = all.filter((q) => !q.answered)
  const answered = all.filter((q) => q.answered)
  const shown = (tab === 'open' ? open : answered).slice()
    .sort(sort === 'popular' ? (a, b) => b.upvotes - a.upvotes || a.at - b.at : (a, b) => b.at - a.at)
  const time = (at: number) => new Date(at).toLocaleTimeString(lang === 'pt' ? 'pt-BR' : 'en', { hour: '2-digit', minute: '2-digit' })

  return <div className="lc-root pl-root" lang={lang}>
    <div className="pl-scroll">
      <ToolIntro text={t.intro} offline={status?.connected ? null : t.offline} />
      {asking
        ? <AskForm t={t} onCancel={() => setAsking(false)} onSend={(text) => {
          const id = model.ask(text, me)
          const question = id && model.list(me.key).find((q) => q.id === id)
          if (!question) return
          setAsking(false)
          setTab('open')
          onAsked(question)
        }} />
        : <button type="button" className="pl-start" onClick={() => setAsking(true)}><Glyph name="add" />{t.ask}</button>}

      <div className="qa-tabs" role="tablist">
        {(['open', 'answered'] as const).map((key) => <button key={key} type="button" role="tab" className="qa-tab" aria-selected={tab === key}
          onClick={() => setTab(key)}>{key === 'open' ? t.open : t.answered} ({key === 'open' ? open.length : answered.length})</button>)}
      </div>
      <div className="qa-chips" role="radiogroup" aria-label={t.sort}>
        {(['popular', 'recent'] as const).map((key) => <button key={key} type="button" role="radio" className="qa-chip" aria-checked={sort === key}
          onClick={() => setSort(key)}>{sort === key && <Glyph name="check" size={18} />}{key === 'popular' ? t.popular : t.recent}</button>)}
      </div>

      {shown.length === 0 && <div className="pl-empty"><Glyph name="question" size={48} /><p>{tab === 'open' ? t.noOpen : t.noAnswered}</p></div>}
      {shown.map((q) => <QuestionCard key={q.id} t={t} q={q} mine={q.author === me.key} time={time(q.at)}
        onUpvote={() => model.toggleUpvote(q.id, me.key)}
        onAnswered={(value) => model.setAnswered(q.id, value)}
        onRemove={() => model.remove(q.id, me.key)} />)}
    </div>
  </div>
}

function AskForm({ t, onCancel, onSend }: { t: Copy; onCancel(): void; onSend(text: string): void }) {
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { field.current?.focus() }, [])
  const send = () => { setTried(true); if (text.trim()) onSend(text) }
  return <form className="pl-card pl-form" aria-label={t.ask} onSubmit={(event) => { event.preventDefault(); send() }}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel() } }}>
    <Outlined label={t.yourQuestion}>
      <textarea ref={field} value={text} maxLength={QA_LIMITS.text} rows={3} placeholder={t.placeholder} aria-label={t.yourQuestion}
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } }} />
    </Outlined>
    <p className="pl-meta qa-count">{text.length} / {QA_LIMITS.text}</p>
    {tried && !text.trim() && <p className="pl-form__error" role="alert">{t.empty}</p>}
    <div className="pl-actions">
      <button type="button" className="pl-text-btn" onClick={onCancel}>{t.cancel}</button>
      <button type="submit" className="pl-filled-btn">{t.send}</button>
    </div>
  </form>
}

function QuestionCard({ t, q, mine, time, onUpvote, onAnswered, onRemove }: {
  t: Copy; q: QuestionView; mine: boolean; time: string
  onUpvote(): void; onAnswered(value: boolean): void; onRemove(): void
}) {
  const [confirmRemove, setConfirmRemove] = useState(false)
  useEffect(() => {
    if (!confirmRemove) return
    const timer = window.setTimeout(() => setConfirmRemove(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmRemove])
  return <article className="pl-card qa-card" data-answered={q.answered}>
    <header className="pl-card__head">
      <span className="qa-author">{mine ? t.you : q.authorName}</span>
      <span className="pl-meta">{time}</span>
      {q.answered && <span className="pl-status qa-answered"><Glyph name="checkCircle" size={16} />{t.answeredChip}</span>}
    </header>
    <p className="qa-text">{q.text}</p>
    <footer className="pl-actions">
      <button type="button" className="qa-upvote" aria-pressed={q.mine} aria-label={t.upvote(q.upvotes, q.mine)} title={t.upvote(q.upvotes, q.mine)} onClick={onUpvote}>
        <Glyph name={q.mine ? 'thumbUpFill' : 'thumbUp'} size={20} />{q.upvotes}
      </button>
      <span className="pl-actions__spacer" />
      {mine && (confirmRemove
        ? <button type="button" className="pl-text-btn pl-text-btn--danger" onClick={onRemove}>{t.confirmDel}</button>
        : <button type="button" className="pl-icon-btn" aria-label={t.del} title={t.del} onClick={() => setConfirmRemove(true)}><Glyph name="delete" /></button>)}
      <button type="button" className="pl-text-btn" onClick={() => onAnswered(!q.answered)}>{q.answered ? t.reopen : t.markAnswered}</button>
    </footer>
  </article>
}
