// One EmbedPDF engine (PDFium in a Web Worker) for every PDF page and thumbnail of this window.
// Creating it costs nothing: PDFium boots on first use.
import { localEngine } from '@embedpdf/engine'
import { base64ToBytes } from './collab'

export const engine = localEngine()

/** Why a file can't be a PDF page, or null when it can. */
export async function checkPdf(bytes: Uint8Array): Promise<null | 'password' | 'invalid'> {
  try {
    const doc = await engine.open({ kind: 'bytes', bytes: bytes.slice() })
    try {
      const { pages } = await doc.pages.list()
      return pages.length ? null : 'invalid'
    } catch (error) {
      return /password|locked|encrypt/i.test(String((error as Error)?.message ?? error)) ? 'password' : 'invalid'
    } finally {
      void doc.close()
    }
  } catch (error) {
    return /password|locked|encrypt/i.test(String((error as Error)?.message ?? error)) ? 'password' : 'invalid'
  }
}

/** A PDF page's bytes (base64 in saved JSON pages). */
export const pdfBytes = (data: string | Uint8Array) => (typeof data === 'string' ? base64ToBytes(data) : data)
