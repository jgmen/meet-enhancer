// Entry embedded in Google Meet: the extension loads canvas/assistant.html?meeting=<code> in an
// iframe inside its own MeetUI window (docked right). Private: no room connection here.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from '../canvas/ErrorBoundary'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '../index.css'
import '../canvas/canvas.css'
import './assistant.css'
import { Assistant } from './Assistant'

const meeting = new URLSearchParams(location.search).get('meeting') || 'default'
createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary label="assistant"><Assistant meeting={meeting} /></ErrorBoundary></StrictMode>)
