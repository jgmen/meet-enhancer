// Entry embedded in Google Meet: the extension loads canvas/polls.html?meeting=<code>&lang=<pt|en> in
// an iframe inside its Polls window (opened from Meeting tools). The polls are a Yjs document
// (polls-doc.ts) saved per meeting and synced over the room channel "polls" (tools/shared.tsx). A
// new poll is also announced with { t:'poll-new', id, question, name }, which the extension
// (extension/meet-tool-pages.js) turns into a "Vote" notice for people whose window is closed.
import { StrictMode, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '../index.css'
import '../canvas/canvas.css'
import './polls.css'
import { ErrorBoundary } from '../canvas/ErrorBoundary'
import { lang, useToolSession } from '../tools/shared'
import { PollsDoc, type Poll } from './polls-doc'
import { Polls } from './Polls'

function MeetPolls() {
  const session = useToolSession('polls', 'polls')
  const model = useMemo(() => (session ? new PollsDoc(session.doc) : null), [session?.doc])
  if (!session || !model) return null
  ;(window as unknown as { __polls?: PollsDoc }).__polls = model // for tests and debugging
  const { me, channel, status } = session
  const announce = (poll: Poll) => channel?.send({ t: 'poll-new', id: poll.id, question: poll.question.slice(0, 120), name: me.name.slice(0, 40) })
  return <Polls model={model} me={me} status={status} lang={lang} onLaunched={announce} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary label="Polls"><MeetPolls /></ErrorBoundary></StrictMode>)
