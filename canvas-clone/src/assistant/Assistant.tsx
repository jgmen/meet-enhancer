// Private AI assistant: a chat with ChatGPT running on the person's own ChatGPT plan ("Continue
// with ChatGPT", no API key). Nothing is shared with the meeting; the conversation stays on this
// device. (Claude has no equivalent: Anthropic doesn't let other apps use a Claude plan.)
// Built from the Canvas pieces (tokens, buttons, menus, icons).
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Icon } from '../canvas/icons'
import { Popover } from '../canvas/Popover'
import { Markdown } from './Markdown'
import { ChatError, USAGE_URL, authStatus, dismissAuthError, listModels, onAuthChange, signIn, signOut, type Attachment, type AuthStatus, type ChatTurn, type Model } from './chatgpt'
import { PAGE_DRAG_TYPE, PAGE_REQUEST, type PageDragInfo, type PagePayload } from '../canvas/page-drag-protocol'

import { snapshotScope, canvasRequest, pageLabel, type CanvasResults } from '../canvas/agent-protocol'
import type { Decision } from './agent'

type Area = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
type Tabs = { create(props: { url: string }): Promise<unknown> }
type Runtime = { sendMessage(message: unknown): Promise<unknown> }
const chromeApi = (globalThis as { chrome?: { storage?: { local?: Area }; tabs?: Tabs; runtime?: Runtime } }).chrome
const store = {
  get: async <T,>(key: string): Promise<T | undefined> => { try { return (await chromeApi?.storage?.local?.get(key))?.[key] as T | undefined } catch { return undefined } },
  set: (key: string, value: unknown) => { void chromeApi?.storage?.local?.set({ [key]: value }).catch(() => {}) },
}
const openTab = (url: string) => { if (chromeApi?.tabs) void chromeApi.tabs.create({ url }); else window.open(url, '_blank', 'noopener') }

// Meet's four-point sparkle (as in its AI features), drawn in the accent color.
const Sparkle = () => (
  <svg className="as-info__icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 3c.9 5.3 2.5 6.9 7.8 7.8-5.3.9-6.9 2.5-7.8 7.8-.9-5.3-2.5-6.9-7.8-7.8C7.5 9.9 9.1 8.3 10 3zm8.5-1.5c.4 2.1 1 2.7 3.1 3.1-2.1.4-2.7 1-3.1 3.1-.4-2.1-1-2.7-3.1-3.1 2.1-.4 2.7-1 3.1-3.1z"/></svg>
)
const STUDY_ACTIONS = [
  { label: 'Study summary', prompt: 'Create a study summary of the active Canvas page in a new text page. Cover the key concepts and include a short example when useful.' },
  { label: 'Practice questions', prompt: 'Create interactive multiple-choice exercises in a new text page using the topic already discussed, or the active Canvas page if no topic was given. Give feedback after each answer.' },
  { label: 'Flashcards', prompt: 'Create interactive flashcards in a new text page using the topic already discussed, or the active Canvas page if no topic was given. Give each card a prompt and a short answer to reveal.' },
  { label: 'Study guide', prompt: 'Create a step-by-step study guide based on the active Canvas page in a new text page. Finish with a review checklist.' },
]

const AUTH_ERRORS: Record<string, string> = {
  declined: 'Sign-in was cancelled.',
  failed: 'Sign-in didn’t finish. Try again.',
  no_plan_scope: 'You signed in, but didn’t allow using your ChatGPT plan. Continue with ChatGPT again and allow it.',
}

/** Asks the Canvas that started a page drag for the page's file (whiteboard image or PDF). */
async function fetchPage(info: PageDragInfo): Promise<Attachment> {
  if (!chromeApi?.runtime) throw new Error('Open the assistant from Google Meet with the extension installed.')
  const reply = await chromeApi.runtime.sendMessage({ type: PAGE_REQUEST, token: info.token }).catch(() => undefined) as PagePayload | undefined
  if (!reply) throw new Error('The Canvas didn’t answer. Drag the page again.')
  if (!reply.ok) throw new Error(reply.error)
  return { kind: reply.mime.startsWith('image/') ? 'image' : 'file', name: reply.name, dataUrl: reply.dataUrl }
}

function AttachmentChip({ item, onRemove }: { item: Attachment; onRemove?: () => void }) {
  const words = item.kind === 'text' ? item.text.split(/\s+/).filter(Boolean).length : 0
  return <span className="as-attachment" title={item.name}>
    {item.kind === 'image' ? <img src={item.dataUrl} alt="" />
      : item.kind === 'text' ? <Icon name="notes" size={20} className="as-attachment__text" />
      : <Icon name="pdf" size={20} />}
    <span className="as-attachment__name">{item.name}</span>
    {item.kind === 'text' && <span className="as-attachment__meta">{words === 1 ? '1 word' : `${words.toLocaleString()} words`}</span>}
    {onRemove && <button type="button" className="lc-icon-btn lc-icon-btn--sm" aria-label={`Remove ${item.name}`} onClick={onRemove}><Icon name="close" size={16} /></button>}
  </span>
}

export function Assistant({ meeting }: { meeting: string }) {
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [models, setModels] = useState<Model[]>([])
  const [model, setModel] = useState<string | null>(null)
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [draft, setDraft] = useState('')
  // Canvas pages dragged in for the next message.
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [loadingPages, setLoadingPages] = useState(0)
  const [dropError, setDropError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const [review, setReview] = useState<(Decision & { choose(value: string | null): void }) | null>(null)
  const [activity, setActivity] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ChatError | null>(null)
  const [menu, setMenu] = useState(false)
  const [studyMenu, setStudyMenu] = useState(false)
  const studyRef = useRef<HTMLButtonElement>(null)
  const [welcome, setWelcome] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const chatKey = `assistantChat:${meeting}`
  const draftKey = `assistantDraft:${meeting}`
  const changeDraft = (text: string) => { setDraft(text); store.set(draftKey, text) }

  const refresh = () => authStatus().then(setAuth).catch(() => setAuth({ signedIn: false, profile: null, error: null, pending: false }))
  useEffect(() => {
    void refresh()
    void store.get<ChatTurn[]>(chatKey).then((t) => { if (Array.isArray(t)) setTurns(t) })
    void store.get<string>(draftKey).then(text => { if (typeof text === 'string') setDraft(text) })
    void store.get<string>('assistantModel').then((m) => { if (m) setModel(m) })
    return onAuthChange(() => void refresh())
  }, [chatKey])
  useEffect(() => {
    if (!auth?.signedIn) return
    void store.get<boolean>('assistantPlanNoticeSeen').then((seen) => setWelcome(!seen))
    listModels().then((list) => {
      setModels(list)
      setModel((current) => (current && list.some((m) => m.slug === current) ? current : list[0]?.slug ?? null))
    }).catch((e) => setError(e instanceof ChatError ? e : new ChatError('other', String(e))))
  }, [auth?.signedIn])
  useEffect(() => { const el = listRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [turns, busy, error, review, activity])
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    const input = inputRef.current
    if (!input || !auth?.signedIn) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`
    input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden'
  }, [draft, auth?.signedIn])

  if (!auth) return null

  if (!auth.signedIn) {
    return (
      <div className="lc-root as-root">
        <div className="as-launch as-launch--signin">
          <div className="as-welcome-header">
            <span className="as-brand"><Icon name="chatgpt" size={28} /></span>
            <h2 className="as-empty__title">Your AI assistant</h2>
            <p className="as-empty__text">Review Canvas pages and turn your notes into next steps.</p>
          </div>
          <section className="as-start-guide" aria-label="Getting started">
            <span className="as-guide-icon"><Icon name="notes" size={20} /></span>
            <div>
              <h3>Start with a Canvas page</h3>
              <p>Open the Canvas and ask about the selected page. Review and confirm edits here.</p>
            </div>
          </section>
          <div className="as-signin-section">
            {auth.error && AUTH_ERRORS[auth.error] && <p className="as-field__error" role="alert">{AUTH_ERRORS[auth.error]}</p>}
            {auth.pending
              ? <p className="as-empty__text" role="status">Finish signing in in the ChatGPT tab…</p>
              : null}
            <button type="button" className="lc-btn lc-btn--primary as-signin" onClick={() => { void dismissAuthError(); void signIn().then(() => void refresh()) }}>
              <Icon name="chatgpt" size={22} />
              {auth.pending ? 'Open sign-in again' : 'Continue with ChatGPT'}
            </button>
            <p className="as-note">Requires ChatGPT Plus or Pro.</p>
          </div>
          <p className="as-privacy"><Icon name="lock" size={16} /><span>Only you can see this chat. The assistant doesn’t listen to the meeting.</span></p>
        </div>
      </div>
    )
  }

  const current = models.find((m) => m.slug === model)

  async function run(base: ChatTurn[]) {
    if (!model || abort.current) return
    setBusy(true); setError(null); setActivity([]); stick.current = true
    const controller = new AbortController(); abort.current = controller
    const signal = controller.signal
    let answer = '', capture: CanvasResults['capture'] | null = null, viewed = false
    let privateContext = !!base.at(-1)?.attachments?.length
    const traces: string[] = []
    const trace = (note: string) => { traces.push(note); setActivity([...traces]) }
    const decide = (decision: Decision) => new Promise<string | null>((resolve) => {
      signal.throwIfAborted()
      const stop = () => choose(null)
      const choose = (value: string | null) => {
        signal.removeEventListener('abort', stop); setReview(null); resolve(value)
      }
      signal.addEventListener('abort', stop, { once: true })
      setReview({ ...decision, choose })
    })
    const finish = () => {
      const canvasScope = viewed ? snapshotScope(capture?.snapshot) : null
      const question = { ...base[base.length - 1], canvasScope, privateContext }
      const final: ChatTurn[] = [...base.slice(0, -1), question]
      if (answer) final.push({ role: 'assistant', content: answer, canvasScope, privateContext, sources: traces })
      setTurns(final); store.set(chatKey, final.slice(-60))
    }
    setTurns([...base, { role: 'assistant', content: '' }])
    try {
      try { capture = await canvasRequest({ op: 'capture' }) } catch { /* chat also works before the Canvas is opened */ }
      // The page label appears only when the model decides to look at the Canvas.
      const showViewed = () => {
        if (viewed || !capture) return
        viewed = true
        const { page, truncated, limitations } = capture.snapshot
        const pictureStatus = page.kind === 'whiteboard' && capture.pictures.length ? ' · whiteboard image included' : ''
        trace(`${pageLabel(page)}${pictureStatus}${truncated ? ' · truncated' : ''} ${limitations.join(' ')}`.trim())
      }
      const { runAgent } = await import('./agent')
      const result = await runAgent({
        model, turns: base, capture, signal, decide, trace: (note) => { privateContext = true; trace(note) }, viewed: showViewed,
        display: (delta) => { answer += delta; setTurns([...base, { role: 'assistant', content: answer }]) },
      })
      answer = result.answer; privateContext ||= result.expanded
      finish()
    } catch (e) {
      finish()
      if (!controller.signal.aborted) {
        const err = e instanceof ChatError ? e : new ChatError('other', String(e))
        setError(err)
        if (err.kind === 'signin') void refresh()
      }
    } finally {
      setBusy(false); setReview(null); setActivity([]); abort.current = null; inputRef.current?.focus()
    }
  }

  function send(text: string) {
    const content = text.trim()
    if ((!content && !attachments.length) || busy || !model || loadingPages) return
    changeDraft(''); setAttachments([]); setDropError(null)
    const files = attachments.length ? attachments : undefined
    void run([...turns, { role: 'user', content, attachments: files }])

  }

  // Canvas pages dropped anywhere on the assistant: text goes into the message, a whiteboard
  // (as an image) or a PDF is attached to it.
  const isPageDrag = (e: DragEvent) => e.dataTransfer.types.includes(PAGE_DRAG_TYPE)
  const dropHandlers = {
    onDragEnter: (e: DragEvent) => { if (!isPageDrag(e)) return; e.preventDefault(); dragDepth.current++; setDragging(true) },
    onDragOver: (e: DragEvent) => { if (!isPageDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
    onDragLeave: (e: DragEvent) => { if (!isPageDrag(e)) return; if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false) } },
    onDrop: (e: DragEvent) => {
      if (!isPageDrag(e)) return
      e.preventDefault(); e.stopPropagation()
      dragDepth.current = 0; setDragging(false); setDropError(null)
      let info: PageDragInfo
      try { info = JSON.parse(e.dataTransfer.getData(PAGE_DRAG_TYPE)) as PageDragInfo } catch { return }
      if (info.kind === 'text') {
        const text = (info.text ?? '').trim()
        if (!text) { setDropError(`${info.name} is empty.`); return }
        // Like ChatGPT's pasted text: the page stays apart from the question, as an attachment.
        const page: Attachment = { kind: 'text', name: info.name, text }
        setAttachments((list) => [...list.filter((a) => a.name !== page.name), page])
        inputRef.current?.focus()
        return
      }
      setLoadingPages((n) => n + 1)
      fetchPage(info)
        .then((file) => setAttachments((list) => [...list.filter((a) => a.name !== file.name), file]))
        .catch((err: Error) => setDropError(err.message))
        .finally(() => { setLoadingPages((n) => n - 1); inputRef.current?.focus() })
    },
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft) }
  }
  const choose = (action: () => void) => () => { setMenu(false); action() }

  return (
    <div className="lc-root as-root" {...dropHandlers}>
      {dragging && <div className="as-dropzone" aria-hidden="true"><Icon name="add" size={28} /><span>Drop to add to your message</span></div>}
      {welcome && (
        <div className="as-notice" role="dialog" aria-label="You're using your ChatGPT plan">
          <p className="as-notice__title">You’re using your ChatGPT plan</p>
          <p>Questions here count toward your ChatGPT plan’s usage. Only you see this chat.</p>
          <div className="as-actions">
            <button type="button" className="lc-btn" onClick={() => openTab(USAGE_URL)}>Manage usage</button>
            <button type="button" className="lc-btn lc-btn--primary" onClick={() => { setWelcome(false); store.set('assistantPlanNoticeSeen', true) }}>Got it</button>
          </div>
        </div>
      )}

      {!turns.length && !busy && (
        <div className="as-card as-info">
          <p className="as-info__title"><Sparkle />Only you see this conversation</p>
          <p>ChatGPT can see the selected Canvas page, including drawings, images and the current PDF page. You can ask about it directly.</p>
        </div>
      )}

      <div className="as-list" ref={listRef} aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }}>
        {turns.map((turn, i) => turn.role === 'user'
          ? <div key={i} className="as-msg as-msg--user">
              {!!turn.attachments?.length && <span className="as-attachments">{turn.attachments.map((a, j) => <AttachmentChip key={j} item={a} />)}</span>}
              {turn.content}
            </div>
          : <div key={i} className="as-msg as-msg--assistant">{turn.sources?.map((note, j) => <small className="as-source" key={j}>{note}</small>)}{turn.content ? <Markdown text={turn.content} /> : <span className="as-typing" aria-label="Thinking"><i /><i /><i /></span>}</div>)}
        {activity.map((note, i) => <small key={i} className="as-source">{note}</small>)}
        {review && <section className="as-card as-review" aria-label="Canvas review">
          <strong>{review.title}</strong>
          {review.preview && <pre>{review.preview}</pre>}
          <div className="as-actions">
            {review.options.map((o) => <button type="button" key={o.value} className="lc-btn lc-btn--primary" onClick={() => review.choose(o.value)}>{o.label}</button>)}
            <button type="button" className="lc-btn" onClick={() => review.choose(null)}>Cancel</button>
          </div>
        </section>}
        {error && (
          <div className="as-error" role="alert">
            <p>{error.message}</p>
            {error.kind === 'limit' && <button type="button" className="lc-btn" onClick={() => openTab(USAGE_URL)}>Manage usage</button>}
            {error.kind === 'signin' && <button type="button" className="lc-btn" onClick={() => void signIn()}>Continue with ChatGPT</button>}
            {(error.kind === 'retry' || error.kind === 'other') && turns[turns.length - 1]?.role === 'user' &&
              <button type="button" className="lc-btn" onClick={() => void run(turns)}>Retry</button>}
          </div>
        )}
      </div>

      {(attachments.length > 0 || loadingPages > 0 || dropError) && (
        <div className="as-pending">
          {attachments.map((a, i) => <AttachmentChip key={a.name} item={a} onRemove={() => setAttachments((list) => list.filter((_, j) => j !== i))} />)}
          {loadingPages > 0 && <span className="as-attachment as-attachment--loading" role="status">Adding page…</span>}
          {dropError && <p className="as-field__error" role="alert">{dropError}</p>}
        </div>
      )}
      <div className="as-study">
        <button ref={studyRef} type="button" className="lc-btn" disabled={busy || !model}
          aria-haspopup="menu" aria-expanded={studyMenu} onClick={() => setStudyMenu((open) => !open)}>Study material</button>
        <Popover anchorRef={studyRef} open={studyMenu} onClose={() => setStudyMenu(false)}
          role="menu" ariaLabel="Study material" className="lc-menu" placement="top-start">
          {STUDY_ACTIONS.map(({ label, prompt }) => (
            <button key={label} type="button" role="menuitem" className="lc-menu__item" onClick={() => {
              setStudyMenu(false)
              void run([...turns, { role: 'user', content: prompt }])
            }}>{label}</button>
          ))}
        </Popover>
      </div>
      <form className="as-composer" onSubmit={(e: FormEvent) => { e.preventDefault(); send(draft) }}>
        <textarea ref={inputRef} rows={1} value={draft} placeholder="Message ChatGPT" aria-label="Message ChatGPT"
          onChange={(e) => changeDraft(e.target.value)}
          onKeyDown={onKey} />
        {/* Model and account menu in the message box: one card above the conversation, like Meet's chat. */}
        <button ref={menuRef} type="button" className="as-model-chip" aria-haspopup="menu" aria-expanded={menu} aria-label="ChatGPT model and account" onClick={() => setMenu((v) => !v)}>
          <span>{current?.name ?? 'ChatGPT'}</span>
          <Icon name="arrowDropDown" size={20} />
        </button>
        {busy
          ? <button type="button" className="lc-icon-btn as-send" aria-label="Stop" onClick={() => abort.current?.abort()}><Icon name="stop" size={24} /></button>
          : <button type="submit" className="lc-icon-btn as-send" aria-label="Send" disabled={(!draft.trim() && !attachments.length) || !model || loadingPages > 0}><Icon name="send" size={24} /></button>}
      </form>
        <Popover anchorRef={menuRef} open={menu} onClose={() => setMenu(false)} role="menu" ariaLabel="Assistant" className="lc-menu" placement="top-start">
          {auth.profile?.email && <p className="as-menu-account">{auth.profile.name || auth.profile.email}<span>{auth.profile.email}</span></p>}
          <button type="button" role="menuitem" className="lc-menu__item" disabled={busy || !turns.length}
            onClick={choose(() => { setTurns([]); setError(null); setAttachments([]); setDropError(null); store.set(chatKey, []); inputRef.current?.focus() })}>New chat</button>
          {models.map((m) => (
            <button key={m.slug} type="button" role="menuitemradio" aria-checked={m.slug === model} className="lc-menu__item"
              onClick={choose(() => { setModel(m.slug); store.set('assistantModel', m.slug) })}>
              {m.name}
            </button>
          ))}
          <button type="button" role="menuitem" className="lc-menu__item" onClick={choose(() => openTab(USAGE_URL))}>Manage usage</button>
          <button type="button" role="menuitem" className="lc-menu__item" onClick={choose(() => { abort.current?.abort(); void signOut().then(() => void refresh()) })}>Sign out</button>
        </Popover>
    </div>
  )
}
