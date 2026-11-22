// The meeting's live transcript, for the assistant. The extension's Transcribe tool
// (extension/transcribe/engine.js) keeps each meeting's finished sentences in this extension's
// IndexedDB, by meeting code; this page has the same origin, so it reads them directly, at the
// moment the model asks. Sentences still being spoken are not saved yet (about a second later).

export interface TranscriptEntry { id: string; start: number; end: number; speaker: string | null; self?: boolean; kind?: string; text: string; final?: boolean }
export interface TranscriptInfo { count: number; from: number; to: number; speakers: string[] }

const DB = 'meet-enhancer-transcripts'
const STORE = 'meetings'
/** About 15k tokens: a long class in full, or the most recent part of a longer one. */
const MAX_CHARS = 60000
const MAX_MATCHES = 40

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    // Same schema as the engine, in case the assistant opens before any transcription.
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'meeting' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadTranscript(meeting: string): Promise<TranscriptEntry[]> {
  try {
    const db = await open()
    const record = await new Promise<{ entries?: TranscriptEntry[] } | undefined>((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(meeting)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(undefined)
    })
    db.close()
    return (record?.entries ?? []).filter((e) => e && typeof e.text === 'string' && e.text.trim() && Number.isFinite(e.start))
      .sort((a, b) => a.start - b.start)
  } catch { return [] }
}

// This computer's microphone is the person using the assistant.
export const speakerOf = (e: TranscriptEntry) => e.self ? `${e.speaker || 'You'} (the person asking)` : e.speaker || 'Unidentified participant'
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const line = (e: TranscriptEntry) => `[${clock(e.start)}] ${speakerOf(e)}: ${e.text.trim()}`
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function describe(entries: TranscriptEntry[]): TranscriptInfo | null {
  if (!entries.length) return null
  return { count: entries.length, from: entries[0].start, to: entries[entries.length - 1].end || entries[entries.length - 1].start,
    speakers: [...new Set(entries.map(speakerOf))].slice(0, 12) }
}

/** One line for each request, so the model knows whether there is anything to read. */
export function transcriptNote(info: TranscriptInfo | null) {
  if (!info) return 'Meeting transcript note: no transcript of this call is available (Transcribe in Meeting tools is off or nothing was said yet).'
  return `Meeting transcript note: a live transcript of this call is available: ${info.count} sentences from ${clock(info.from)} to ${clock(info.to)}, speakers: ${info.speakers.join(', ')}. The time now is ${clock(Date.now())}. Call read_transcript for anything about what was said in the call.`
}

/**
 * The part of the transcript the model asked for: the last `minutes` (0 = all), or only the
 * sentences matching `query` with the ones around them.
 */
export function selectTranscript(entries: TranscriptEntry[], { lastMinutes, query }: { lastMinutes: number; query: string }) {
  const notes = ['Automatic speech recognition: words can be wrong and speaker names are estimates.']
  let chosen = entries
  if (lastMinutes > 0) {
    const since = Date.now() - lastMinutes * 60000
    chosen = chosen.filter((e) => (e.end || e.start) >= since)
  }
  let matches = 0
  const q = fold(query.trim())
  if (q) {
    const words = q.split(/\s+/).filter((w) => w.length > 1)
    const keep = new Set<number>()
    chosen.forEach((e, i) => {
      const hay = fold(`${speakerOf(e)} ${e.text}`)
      if (hay.includes(q) || (words.length > 1 && words.every((w) => hay.includes(w)))) {
        matches++
        if (matches <= MAX_MATCHES) for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j < chosen.length) keep.add(j)
      }
    })
    chosen = chosen.filter((_, i) => keep.has(i))
    if (matches > MAX_MATCHES) notes.push(`Only the first ${MAX_MATCHES} of ${matches} matches are included.`)
    if (!matches) notes.push(`No sentence matches “${query}”. Try other words, or read the recent part.`)
  }
  let lines = chosen.map(line)
  let truncated = false
  let size = lines.reduce((n, l) => n + l.length + 1, 0)
  while (size > MAX_CHARS && lines.length > 1) { size -= lines.shift()!.length + 1; truncated = true }
  if (truncated) notes.push('The beginning is omitted (too long). Ask with last_minutes or query for earlier parts.')
  return {
    sentences: lines.length, matches: q ? matches : undefined,
    from: chosen.length ? clock(chosen[0].start) : null, to: chosen.length ? clock(chosen[chosen.length - 1].start) : null,
    now: clock(Date.now()), notes, transcript: lines.join('\n'), truncated,
  }
}
