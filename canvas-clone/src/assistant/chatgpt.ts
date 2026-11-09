// ChatGPT on the person's own plan (Sign in with ChatGPT, plan usage). The service worker owns
// sign-in and tokens (extension/chatgpt-auth.js); this page asks it for a fresh access token and
// calls the public Responses API directly (the extension's host permission covers api.openai.com).
// Request rules from OpenAI's docs: `store: false` and `stream: true` on every request, system
// prompt in `instructions`, success only on `response.completed`.
export interface ChatTurn { role: 'user' | 'assistant'; content: string }
export interface Model { slug: string; name: string }
export type AuthStatus = { signedIn: boolean; profile: { name: string; email: string } | null; error: string | null; pending: boolean }

export class ChatError extends Error {
  constructor(public kind: 'limit' | 'not_eligible' | 'signin' | 'retry' | 'other', message: string) { super(message) }
}

type Runtime = {
  sendMessage(message: unknown): Promise<any>
  onMessage: { addListener(fn: (m: any) => void): void; removeListener(fn: (m: any) => void): void }
}
const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime
const API = 'https://api.openai.com/v1'
export const USAGE_URL = 'https://chatgpt.com/settings/usage'

const INSTRUCTIONS = [
  'You are a private assistant inside a Google Meet call. The person asking may be a teacher or a participant;',
  'only they see this conversation. Answer clearly and briefly, with short paragraphs or lists, and reply in the',
  "language of the question. When asked to explain, prefer simple examples. Say so when you don't know.",
].join(' ')

const ask = async <T,>(type: string): Promise<T> => {
  if (!runtime) throw new ChatError('other', 'Open the assistant from Google Meet with the extension installed.')
  return runtime.sendMessage({ type })
}
export const authStatus = () => ask<AuthStatus>('chatgpt-status')
export const signIn = () => ask<{ started?: boolean; error?: string }>('chatgpt-login')
export const signOut = () => ask('chatgpt-logout')
export const dismissAuthError = () => ask('chatgpt-dismiss-error')
/** Calls `fn` whenever the sign-in state changes (from any tab). */
export function onAuthChange(fn: () => void) {
  const listener = (m: { type?: string }) => { if (m?.type === 'chatgpt-auth-changed') fn() }
  runtime?.onMessage.addListener(listener)
  return () => runtime?.onMessage.removeListener(listener)
}

async function token(): Promise<string> {
  const r = await ask<{ token?: string | null; error?: string }>('chatgpt-token')
  if (r?.token) return r.token
  if (r?.error) throw new ChatError('retry', 'Could not reach OpenAI to renew the sign-in. Check your connection.')
  throw new ChatError('signin', 'Sign in with ChatGPT again.')
}

/** Models available on this person's plan, in OpenAI's order. */
export async function listModels(): Promise<Model[]> {
  const res = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${await token()}` } })
  if (!res.ok) throw await failure(res)
  const json = await res.json() as { models?: { slug?: string; visibility?: string; display_name?: string }[] }
  return (json.models ?? []).filter((m) => m.visibility === 'list' && m.slug).map((m) => ({ slug: m.slug!, name: m.display_name || m.slug! }))
}

/** Streams the answer; resolves 'truncated' when the response ended incomplete. */
export async function streamAnswer(model: string, turns: ChatTurn[], onText: (text: string) => void, signal: AbortSignal): Promise<'done' | 'truncated'> {
  const res = await fetch(`${API}/responses`, {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, instructions: INSTRUCTIONS, input: turns.map((t) => ({ role: t.role, content: t.content })), stream: true, store: false }),
  }).catch((error) => { if (signal.aborted) throw error; throw new ChatError('retry', 'Could not reach ChatGPT. Check your connection.') })
  if (!res.ok || !res.body) throw await failure(res)

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let cut: number
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
      if (!data || data === '[DONE]') continue
      let event: { type?: string; delta?: string; response?: { error?: { code?: string; message?: string } } }
      try { event = JSON.parse(data) } catch { continue }
      if (event.type === 'response.output_text.delta' && event.delta) onText(event.delta)
      else if (event.type === 'response.completed') return 'done'
      else if (event.type === 'response.incomplete') return 'truncated'
      else if (event.type === 'response.failed') throw fromCode(event.response?.error?.code, event.response?.error?.message)
    }
  }
  throw new ChatError('retry', 'The answer was interrupted. Try again.')
}

async function failure(res: Response) {
  const body = await res.json().catch(() => ({})) as { error?: { code?: string; message?: string }; detail?: string }
  if (body.error?.code) return fromCode(body.error.code, body.error.message)
  if (res.status === 401) return new ChatError('signin', 'Sign in with ChatGPT again.')
  if (res.status === 403) return new ChatError('not_eligible', 'Your ChatGPT plan can’t be used here.')
  if (res.status === 503) return new ChatError('retry', 'ChatGPT is busy right now. Try again in a moment.')
  return new ChatError('other', body.detail || body.error?.message || `ChatGPT returned an error (${res.status}).`)
}

// Error codes documented for plan usage.
function fromCode(code?: string, message?: string) {
  switch (code) {
    case 'subscription_sharing_usage_limit_exceeded': return new ChatError('limit', 'You’ve reached your ChatGPT plan’s usage limit for now.')
    case 'subscription_sharing_user_not_eligible':
    case 'subscription_sharing_route_not_supported':
    case 'chatpass_v2_scope_not_authorized':
    case 'chatpass_v2_invalid_authorization_context': return new ChatError('not_eligible', 'Your ChatGPT plan can’t be used here (Plus or Pro is required).')
    case 'subscription_sharing_invalid_user': return new ChatError('signin', 'Sign in with ChatGPT again.')
    case 'subscription_sharing_usage_unavailable':
    case 'subscription_sharing_user_unavailable': return new ChatError('retry', 'ChatGPT is busy right now. Try again in a moment.')
    default: return new ChatError('other', message || 'ChatGPT could not answer this.')
  }
}
