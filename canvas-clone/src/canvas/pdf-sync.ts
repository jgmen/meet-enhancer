// Shares a PDF page's annotations and form values through the canvas's Yjs document.
//
//   annots   annotation name -> EmbedPDF transfer bundle of that annotation (JSON); TOMBSTONE once
//            deleted, so deleting one the file came with also reaches everyone
//   form     field full name -> value (JSON: { value } | { checked } | { selectedValues })
//
// Each viewer keeps its own copy of the PDF in its engine. A change made here (EmbedPDF reports it
// with origin 'local') is written to the map; a change from the map is applied to the engine,
// muted so it isn't written back. Concurrent edits of one annotation: the map's last write wins
// and everyone applies the winner.
import type * as Y from 'yjs'
import { AnnotationTransfer, annotationKey, type Annotation, type AnnotationCapability, type AnnotationRef } from '@embedpdf/react/annotation'
import { toFieldRef, type FormCapability } from '@embedpdf/react/form'
import { LOCAL_ORIGIN } from './collab'

export const TOMBSTONE = '{"d":1}'

/** Applies one change at a time, in order; a failure is logged and the next one runs. */
function serial() {
  let queue: Promise<unknown> = Promise.resolve()
  return (task: () => Promise<unknown>) => { queue = queue.then(task).catch((error) => console.warn('[Canvas] PDF sync', error)) }
}

/** Keys whose engine events are ours to ignore: they come from applying the map. */
function mutes() {
  const counts = new Map<string, number>()
  return {
    has: (key: string) => counts.has(key),
    add: (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1),
    // Engine events can trail the promise that made them: release a little later.
    release: (key: string) => window.setTimeout(() => {
      const n = (counts.get(key) ?? 1) - 1
      if (n > 0) counts.set(key, n)
      else counts.delete(key)
    }, 400),
  }
}

export function bindAnnotations(api: AnnotationCapability, map: Y.Map<string>) {
  const doc = map.doc!
  const run = serial()
  const muted = mutes()
  // The same annotation has the same name everywhere (an import restores it); refs are per viewer.
  const keyOf = (a: Annotation) => (typeof a.nm === 'string' && a.nm) || annotationKey(a.ref)
  const refByKey = new Map<string, AnnotationRef>()
  const keyByRef = new Map<string, string>()
  const remember = (a: Annotation) => {
    const key = keyOf(a)
    refByKey.set(key, a.ref)
    keyByRef.set(annotationKey(a.ref), key)
    return key
  }
  const reindex = () => { for (const a of api.list()) remember(a) }
  reindex()

  const write = (key: string, value: string) => { if (map.get(key) !== value) doc.transact(() => map.set(key, value), LOCAL_ORIGIN) }
  const serialize = async (ref: AnnotationRef) => AnnotationTransfer.stringify(await api.export({ refs: [ref] }))

  // Popups travel with their annotation.
  const shared = (a: Annotation) => a.subtype !== 'popup'
  const publish = (a: Annotation) => {
    const key = keyOf(a)
    run(async () => {
      const ref = refByKey.get(key)
      if (ref && api.get(ref)) write(key, await serialize(ref))
    })
  }

  const apply = (key: string) => run(async () => {
    const value = map.get(key)
    const here = refByKey.get(key)
    const exists = here ? api.get(here) : null
    if (exists && value && value !== TOMBSTONE && (await serialize(exists.ref)) === value) return
    muted.add(key)
    try {
      if (exists) await api.delete(exists.ref)
      refByKey.delete(key)
      if (!value || value === TOMBSTONE) return
      const { annotations } = await api.import(await AnnotationTransfer.parse(value), { history: false })
      for (const a of annotations) remember(a)
    } finally { muted.release(key) }
  })

  const offs = [
    api.onCreated(({ annotation: a, origin }) => { const key = remember(a); if (origin.kind === 'local' && !muted.has(key) && shared(a)) publish(a) }),
    api.onUpdated(({ annotation: a, origin }) => { const key = remember(a); if (origin.kind === 'local' && !muted.has(key) && shared(a)) publish(a) }),
    api.onDeleted(({ refs, origin }) => {
      for (const ref of refs) {
        const id = annotationKey(ref)
        const key = keyByRef.get(id)
        keyByRef.delete(id)
        if (!key) continue
        if (refByKey.get(key) && annotationKey(refByKey.get(key)!) === id) refByKey.delete(key)
        if (origin.kind === 'local' && !muted.has(key)) write(key, TOMBSTONE)
      }
    }),
    api.onResynced(reindex),
  ]
  const observer = (event: Y.YMapEvent<string>, tr: Y.Transaction) => {
    if (tr.origin === LOCAL_ORIGIN) return
    for (const key of event.keysChanged) apply(key)
  }
  map.observe(observer)
  // What others did before this viewer opened the PDF (or while it was away).
  for (const key of map.keys()) apply(key)

  return () => { map.unobserve(observer); for (const off of offs) off() }
}

type FieldLike = { value?: unknown; checked?: unknown; selectedValues?: unknown }
/** A field's value as a value write takes it (null for buttons and signatures). */
function valueOf(field: FieldLike) {
  if (typeof field.checked === 'boolean') return { checked: field.checked }
  if (Array.isArray(field.selectedValues)) return { selectedValues: field.selectedValues.map(String) }
  if (typeof field.value === 'string' || field.value === null) return { value: field.value as string | null }
  return null
}

export function bindForm(api: FormCapability, map: Y.Map<string>) {
  const doc = map.doc!
  const run = serial()
  const muted = mutes()
  const apply = (name: string) => run(async () => {
    const raw = map.get(name)
    if (!raw) return
    const ref = toFieldRef(name)
    const here = api.getValue(ref)
    if (here && JSON.stringify(here) === raw) return
    muted.add(name)
    try { await api.setValue(ref, JSON.parse(raw)) } finally { muted.release(name) }
  })
  const off = api.onValueChanged(({ field, origin }) => {
    if (origin.kind !== 'local' || muted.has(field.name)) return
    const value = valueOf(field as FieldLike)
    if (!value) return
    const raw = JSON.stringify(value)
    if (map.get(field.name) !== raw) doc.transact(() => map.set(field.name, raw), LOCAL_ORIGIN)
  })
  const observer = (event: Y.YMapEvent<string>, tr: Y.Transaction) => {
    if (tr.origin === LOCAL_ORIGIN) return
    for (const name of event.keysChanged) apply(name)
  }
  map.observe(observer)
  for (const name of map.keys()) apply(name)
  return () => { map.unobserve(observer); off() }
}
