import type { ColorOption, TextSizeOption } from './types'

/**
 * Paleta observada nos seletores "Text color" / "Highlight color" (aria-label e
 * background de cada amostra). A grade é preenchida por coluna: 6 colunas × 3 linhas.
 */
const PALETTE_TAIL: ColorOption[] = [
  { name: 'Grey', value: '#a8a8b6' },
  { name: 'Black', value: '#121117' },
  { name: 'Light yellow', value: '#fff5c2' },
  { name: 'Yellow', value: '#ffdf3d' },
  { name: 'Dark yellow', value: '#966208' },
  { name: 'Light teal', value: '#d8f8f2' },
  { name: 'Teal', value: '#3ddabe' },
  { name: 'Dark teal', value: '#0d594b' },
  { name: 'Light blue', value: '#cce2ff' },
  { name: 'Blue', value: '#006af5' },
  { name: 'Dark blue', value: '#052f66' },
  { name: 'Light pink', value: '#ffdbe9' },
  { name: 'Pink', value: '#ff7aac' },
  { name: 'Dark pink', value: '#760530' },
  { name: 'Light red', value: '#ffe2e0' },
  { name: 'Red', value: '#f54238' },
  { name: 'Dark red', value: '#63110d' },
]

export const TEXT_COLORS: ColorOption[] = [{ name: 'White', value: '#ffffff' }, ...PALETTE_TAIL]
/** No realce, a primeira amostra é "None" (remove o realce). */
export const HIGHLIGHT_COLORS: ColorOption[] = [{ name: 'None', value: '' }, ...PALETTE_TAIL]

export const DEFAULT_TEXT_COLOR = '#121117'

/**
 * Apenas "Small" (20px/28px, padrão) foi observado. As demais opções são inferidas:
 * o menu não abriu durante a captura passiva.
 */
export const TEXT_SIZES: TextSizeOption[] = [
  { label: 'Small', value: null },
  { label: 'Medium', value: '24px' },
  { label: 'Large', value: '32px' },
  { label: 'Extra large', value: '40px' },
]

export const DEFAULT_PLACEHOLDER =
  'Start writing—together\n\nCreate examples, add exercises, edit, or review—everything is saved automatically and ready in the classroom when you need it.'
