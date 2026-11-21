// The mounted PDF viewer owns the current subpage, annotations and form state.
export type PdfPicture = { blob: Blob; number: number }
export const pdfPictures = new Map<string, () => Promise<PdfPicture>>()

// Re-encode displayed pixels to strip metadata and bound the request size.
export function encodePicture(image: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error('Image is not ready.')
  const scale = Math.min(1, 1600 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.82)
  if (url.length > 2000000) throw new Error('Image exceeds the visual context limit.')
  return url
}
