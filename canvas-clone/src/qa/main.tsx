// Entry embedded in Google Meet: the extension loads canvas/qa.html?meeting=<code>&lang=<pt|en> in an
// iframe inside its Q&A window (opened from Meeting tools). The questions are a Yjs document
// (qa-doc.ts) saved per meeting and synced over the room channel "qa" (tools/shared.tsx). A new
// question is also announced with { t:'qa-new', id, question, name }, which the extension
// (extension/meet-tool-pages.js) turns into a notice for people whose window is closed.
import { StrictMode, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '../index.css'
import '../canvas/canvas.css'
import '../polls/polls.css'
import './qa.css'
import { ErrorBoundary } from '../canvas/ErrorBoundary'
import { lang, useToolSession } from '../tools/shared'
import { QADoc } from './qa-doc'
import { QA } from './QA'

function MeetQA() {
  const session = useToolSession('qa', 'qa')
  const model = useMemo(() => (session ? new QADoc(session.doc) : null), [session?.doc])
  if (!session || !model) return null
  ;(window as unknown as { __qa?: QADoc }).__qa = model // for tests and debugging
  const { me, channel, status } = session
  return <QA model={model} me={me} status={status} lang={lang}
    onAsked={(q) => channel?.send({ t: 'qa-new', id: q.id, question: q.text.slice(0, 120), name: me.name.slice(0, 40) })} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary label="Q&A"><MeetQA /></ErrorBoundary></StrictMode>)
