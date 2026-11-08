import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { LessonCanvas, type CanvasPage } from './canvas'

const STORAGE_KEY = 'lesson-canvas-demo'
const load = (): CanvasPage[] | undefined => {
  try { const v = localStorage.getItem(STORAGE_KEY); return v ? JSON.parse(v) : undefined } catch { return undefined }
}

const people = [
  { id: 't1', name: 'Natascha' },
  { id: 't2', name: 'Leticia' },
  { id: 't3', name: 'Benjamin' },
]

function Demo() {
  const [person, setPerson] = useState('t1')
  return (
    <div style={{ height: '100vh' }}>
      <LessonCanvas
        defaultPages={load()}
        onPagesChange={(p) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)) } catch { /* storage unavailable */ } }}
        people={people}
        currentPersonId={person}
        onPersonChange={setPerson}
        onHome={() => console.log('home')}
        onUploadPdf={() => alert('Upload de PDF: conecte seu backend aqui.')}
        onRate={(r, c) => console.log('rating', r, c)}
      />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>)
