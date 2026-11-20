// First page of a PDF page, for its thumbnail in the pages sidebar. Loaded on demand.
import { useEffect, useState } from 'react'
import { engine, pdfBytes } from './pdf-engine'
import { Icon } from './icons'
import type { PdfFile } from './types'

const WIDTH = 112 // px, 2x the thumbnail
const cache = new Map<string, { data: string | Uint8Array; url: Promise<string> }>()

async function firstPage(data: string | Uint8Array) {
  const doc = await engine.open({ kind: 'bytes', bytes: pdfBytes(data).slice() })
  try {
    const { pages } = await doc.pages.list()
    const image = await doc.page(pages[0].ref).render.image({ viewport: { kind: 'width', width: WIDTH } })
    return (await image.objectUrl()).url
  } finally {
    void doc.close()
  }
}

export default function PdfThumb({ pageId, file }: { pageId: string; file: PdfFile | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null)
  const data = file?.data
  useEffect(() => {
    setUrl(null)
    if (!data || (typeof data !== 'string' && !data.length)) return
    let hit = cache.get(pageId)
    if (!hit || hit.data !== data) { hit = { data, url: firstPage(data) }; cache.set(pageId, hit) }
    let alive = true
    hit.url.then((u) => { if (alive) setUrl(u) }, () => {})
    return () => { alive = false }
  }, [pageId, data])
  return (
    <div className="lc-thumb__board lc-thumb__pdf">
      {url ? <img src={url} alt="" /> : <Icon name="pdf" size={24} />}
    </div>
  )
}
