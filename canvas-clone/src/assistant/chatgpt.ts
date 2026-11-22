// ChatGPT on the person's own plan (Sign in with ChatGPT, plan usage). The service worker owns
// sign-in and tokens (extension/chatgpt-auth.js); this page asks it for a fresh access token and
// calls the public Responses API directly (the extension's host permission covers api.openai.com).
// Request rules from OpenAI's docs: `store: false` and `stream: true` on every request, system
// prompt in `instructions`, success only on `response.completed`.
import type { ActivityEntry } from './activity'

/**
 * Something sent with a question, dragged from the Canvas: a whiteboard image or a PDF
 * (`dataUrl`), or a text page (`text`, sent apart from the question like ChatGPT's pasted text).
 */
export type Attachment =
  | { kind: 'image' | 'file'; name: string; dataUrl: string }
  | { kind: 'text'; name: string; text: string }
export interface ChatTurn { role: 'user' | 'assistant'; content: string; attachments?: Attachment[]; canvasScope?: string | null; privateContext?: boolean; sources?: ActivityEntry[] }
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
  'They may bring pages from the meeting\'s shared Canvas: text, whiteboard drawings (as images) and PDFs.',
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

// Responses API input: files go as content parts of the question they came with.
export function toInput(turn: ChatTurn) {
  if (turn.role === 'assistant' || !turn.attachments?.length) return { role: turn.role, content: turn.content }
  return {
    role: turn.role,
    content: [
      ...turn.attachments.map((a) => a.kind === 'text'
        ? { type: 'input_text', text: `Canvas page "${a.name}":\n<<<\n${a.text}\n>>>` }
        : a.kind === 'image'
          ? { type: 'input_image', image_url: a.dataUrl, detail: 'auto' }
          : { type: 'input_file', filename: a.name, file_data: a.dataUrl }),
      { type: 'input_text', text: turn.content || 'Here is something from my canvas.' },
    ],
  }
}

export interface ResponseItem { type: string; name?: string; namespace?: string; arguments?: string; call_id?: string; [key: string]: unknown }
export class ToolsUnsupported extends Error {}

/** The completed output is authoritative. Partial function arguments never become actions. */
export async function streamResponse(model: string, input: unknown[], instructions: string, onText: (text: string) => void,
  signal: AbortSignal, tools?: unknown[]) {
  const res = await fetch(`${API}/responses`, {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, instructions: INSTRUCTIONS + ' ' + instructions, input, stream: true, store: false,
      ...(tools ? { tools, include: ['reasoning.encrypted_content'] } : {}) }),
  }).catch((error) => { if (signal.aborted) throw error; throw new ChatError('retry', 'Could not reach ChatGPT. Check your connection.') })
  if (tools && (res.status === 400 || res.status === 422)) {
    const body = await res.clone().json().catch(() => ({}))
    if (/tool|namespace/i.test([body.error?.param, body.error?.message, body.detail].join(' '))) throw new ToolsUnsupported()
  }
  if (!res.ok || !res.body) throw await failure(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '', text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let boundary: RegExpExecArray | null
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
        if (!data || data === '[DONE]') continue
        const event = JSON.parse(data)
        if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
          text += event.delta
          onText(event.delta)
        } else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
          const output: ResponseItem[] = Array.isArray(event.response?.output) ? event.response.output : []
          return { text, output, incomplete: event.type === 'response.incomplete' }
        } else if (event.type === 'response.failed' || event.type === 'error') {
          const error = event.response?.error ?? event.error ?? event
          throw fromCode(error.code, error.message)
        }
      }
    }
  } finally { await reader.cancel().catch(() => {}) }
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
