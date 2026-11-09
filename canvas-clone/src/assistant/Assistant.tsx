// Private AI assistant: a chat with ChatGPT running on the person's own ChatGPT plan ("Continue
// with ChatGPT", no API key). Nothing is shared with the meeting; the conversation stays on this
// device. (Claude has no equivalent: Anthropic doesn't let other apps use a Claude plan.)
// Built from the Canvas pieces (tokens, buttons, menus, icons).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Icon } from '../canvas/icons'
import { Popover } from '../canvas/Popover'
import { Markdown } from './Markdown'
import { ChatError, USAGE_URL, authStatus, dismissAuthError, listModels, onAuthChange, signIn, signOut, streamAnswer, type AuthStatus, type ChatTurn, type Model } from './chatgpt'

type Area = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
type Tabs = { create(props: { url: string }): Promise<unknown> }
const chromeApi = (globalThis as { chrome?: { storage?: { local?: Area }; tabs?: Tabs } }).chrome
const store = {
  get: async <T,>(key: string): Promise<T | undefined> => { try { return (await chromeApi?.storage?.local?.get(key))?.[key] as T | undefined } catch { return undefined } },
  set: (key: string, value: unknown) => { void chromeApi?.storage?.local?.set({ [key]: value }).catch(() => {}) },
}
const openTab = (url: string) => { if (chromeApi?.tabs) void chromeApi.tabs.create({ url }); else window.open(url, '_blank', 'noopener') }

const SUGGESTIONS = ['Explain this concept with a simple example', 'Write 3 quick quiz questions about it', 'Summarize the key points in a list']
const AUTH_ERRORS: Record<string, string> = {
  declined: 'Sign-in was cancelled.',
  failed: 'Sign-in didn’t finish. Try again.',
  no_plan_scope: 'You signed in, but didn’t allow using your ChatGPT plan. Continue with ChatGPT again and allow it.',
}

export function Assistant({ meeting }: { meeting: string }) {
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [models, setModels] = useState<Model[]>([])
  const [model, setModel] = useState<string | null>(null)
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ChatError | null>(null)
  const [menu, setMenu] = useState(false)
  const [welcome, setWelcome] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const chatKey = `assistantChat:${meeting}`

  const refresh = () => authStatus().then(setAuth).catch(() => setAuth({ signedIn: false, profile: null, error: null, pending: false }))
  useEffect(() => {
    void refresh()
    void store.get<ChatTurn[]>(chatKey).then((t) => { if (Array.isArray(t)) setTurns(t) })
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
  useEffect(() => { const el = listRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [turns, busy, error])
  useEffect(() => () => abort.current?.abort(), [])

  if (!auth) return null

  if (!auth.signedIn) {
    return (
      <div className="lc-root as-root">
        <div className="as-launch">
          <span className="as-empty__icon"><Icon name="chatgpt" size={28} /></span>
          <p className="as-empty__title">Your AI assistant</p>
          <p className="as-empty__text">Use your ChatGPT plan right here in the meeting. Only you see this chat; nothing is shared with the meeting.</p>
          {auth.error && AUTH_ERRORS[auth.error] && <p className="as-field__error" role="alert">{AUTH_ERRORS[auth.error]}</p>}
          {auth.pending
            ? <p className="as-empty__text" role="status">Finish signing in in the ChatGPT tab…</p>
            : null}
          <button type="button" className="lc-btn lc-btn--primary" onClick={() => { void dismissAuthError(); void signIn().then(() => void refresh()) }}>
            <Icon name="chatgpt" size={18} />
            {auth.pending ? 'Open sign-in again' : 'Continue with ChatGPT'}
          </button>
          <p className="as-note">Requires ChatGPT Plus or Pro. Requests count toward your plan’s usage, not an API key.</p>
        </div>
      </div>
    )
  }

  const current = models.find((m) => m.slug === model)

  async function run(base: ChatTurn[]) {
    if (!model) return
    setBusy(true); setError(null); stick.current = true
    const controller = new AbortController(); abort.current = controller
    let answer = ''
    setTurns([...base, { role: 'assistant', content: '' }])
    try {
      const end = await streamAnswer(model, base, (text) => { answer += text; setTurns([...base, { role: 'assistant', content: answer }]) }, controller.signal)
      if (end === 'truncated') answer += '\n\n*(The answer was cut off.)*'
      const final = answer ? [...base, { role: 'assistant' as const, content: answer }] : base
      setTurns(final); store.set(chatKey, final.slice(-60))
    } catch (e) {
      const final = answer ? [...base, { role: 'assistant' as const, content: answer }] : base
      setTurns(final); store.set(chatKey, final.slice(-60))
      if (!controller.signal.aborted) {
        const err = e instanceof ChatError ? e : new ChatError('other', String(e))
        setError(err)
        if (err.kind === 'signin') void refresh()
      }
    } finally {
      setBusy(false); abort.current = null; inputRef.current?.focus()
    }
  }

  function send(text: string) {
    const content = text.trim()
    if (!content || busy || !model) return
    setDraft('')
    // An unanswered question (after an error) is merged so roles keep alternating.
    const last = turns[turns.length - 1]
    void run(last?.role === 'user'
      ? [...turns.slice(0, -1), { role: 'user', content: `${last.content}\n\n${content}` }]
      : [...turns, { role: 'user', content }])
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft) }
  }
  const choose = (action: () => void) => () => { setMenu(false); action() }

  return (
    <div className="lc-root as-root">
      <div className="as-bar">
        <button ref={menuRef} type="button" className="lc-select as-provider" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <Icon name="chatgpt" size={18} />
          <span>ChatGPT</span>
          {current && <span className="as-model">{current.name}</span>}
          <Icon name="arrowDropDown" size={20} />
        </button>
        <Popover anchorRef={menuRef} open={menu} onClose={() => setMenu(false)} role="menu" ariaLabel="Assistant" className="lc-menu" placement="bottom-start">
          {auth.profile?.email && <p className="as-menu-account">{auth.profile.name || auth.profile.email}<span>{auth.profile.email}</span></p>}
          {models.map((m) => (
            <button key={m.slug} type="button" role="menuitemradio" aria-checked={m.slug === model} className="lc-menu__item"
              onClick={choose(() => { setModel(m.slug); store.set('assistantModel', m.slug) })}>
              {m.name}
            </button>
          ))}
          <button type="button" role="menuitem" className="lc-menu__item" onClick={choose(() => openTab(USAGE_URL))}>Manage usage</button>
          <button type="button" role="menuitem" className="lc-menu__item" onClick={choose(() => { abort.current?.abort(); void signOut().then(() => void refresh()) })}>Sign out</button>
        </Popover>
        <div className="as-bar__spacer" />
        <button type="button" className="lc-icon-btn" aria-label="New chat" title="New chat" disabled={busy || !turns.length}
          onClick={() => { setTurns([]); setError(null); store.set(chatKey, []); inputRef.current?.focus() }}>
          <Icon name="add" />
        </button>
      </div>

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

      <div className="as-list" ref={listRef} aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }}>
        {!turns.length && !busy && (
          <div className="as-launch">
            <span className="as-empty__icon"><Icon name="chatgpt" size={28} /></span>
            <p className="as-empty__title">Ask anything</p>
            <p className="as-empty__text">Using your ChatGPT plan · <button type="button" className="as-link" onClick={() => openTab(USAGE_URL)}>Manage usage</button></p>
            <div className="as-suggestions">
              {SUGGESTIONS.map((s) => <button key={s} type="button" className="as-chip" onClick={() => { setDraft(s); inputRef.current?.focus() }}>{s}</button>)}
            </div>
          </div>
        )}
        {turns.map((turn, i) => turn.role === 'user'
          ? <div key={i} className="as-msg as-msg--user">{turn.content}</div>
          : <div key={i} className="as-msg as-msg--assistant">{turn.content ? <Markdown text={turn.content} /> : <span className="as-typing" aria-label="Thinking"><i /><i /><i /></span>}</div>)}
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

      <form className="as-composer" onSubmit={(e: FormEvent) => { e.preventDefault(); send(draft) }}>
        <textarea ref={inputRef} rows={1} value={draft} placeholder="Ask ChatGPT" aria-label="Message ChatGPT"
          onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px` }}
          onKeyDown={onKey} />
        {busy
          ? <button type="button" className="lc-icon-btn as-send" aria-label="Stop" title="Stop" onClick={() => abort.current?.abort()}><Icon name="stop" /></button>
          : <button type="submit" className="lc-icon-btn as-send" aria-label="Send" title="Send" disabled={!draft.trim() || !model}><Icon name="send" /></button>}
      </form>
    </div>
  )
}
