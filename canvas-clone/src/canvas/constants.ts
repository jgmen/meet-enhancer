import type { ColorOption, TextSizeOption } from './types'

/**
 * Google's dark-theme palette (as in Meet, Docs and Keep), readable on Meet's dark
 * surfaces. The grid fills column by column: 6 columns × 3 rows.
 */
export const DEFAULT_TEXT_COLOR = '#e3e3e3'
export const TEXT_COLORS: ColorOption[] = [
  { name: 'Default', value: DEFAULT_TEXT_COLOR },
  { name: 'White', value: '#ffffff' },
  { name: 'Grey', value: '#9aa0a6' },
  { name: 'Red', value: '#f28b82' },
  { name: 'Dark red', value: '#ee675c' },
  { name: 'Orange', value: '#fcad70' },
  { name: 'Yellow', value: '#fdd663' },
  { name: 'Dark yellow', value: '#fbbc04' },
  { name: 'Green', value: '#81c995' },
  { name: 'Dark green', value: '#34a853' },
  { name: 'Teal', value: '#78d9ec' },
  { name: 'Blue', value: '#8ab4f8' },
  { name: 'Dark blue', value: '#4285f4' },
  { name: 'Light blue', value: '#c2e7ff' },
  { name: 'Purple', value: '#c58af9' },
  { name: 'Dark purple', value: '#a142f4' },
  { name: 'Pink', value: '#ff8bcb' },
  { name: 'Dark pink', value: '#f538a0' },
]
/** Dark tones keep light text readable. The first swatch, "None", removes the highlight. */
export const HIGHLIGHT_COLORS: ColorOption[] = [
  { name: 'None', value: '' },
  { name: 'Grey', value: '#3c4043' },
  { name: 'Graphite', value: '#5f6368' },
  { name: 'Red', value: '#77172e' },
  { name: 'Orange', value: '#692b17' },
  { name: 'Yellow', value: '#7c4a03' },
  { name: 'Green', value: '#264d3b' },
  { name: 'Teal', value: '#0c625d' },
  { name: 'Blue', value: '#256377' },
  { name: 'Dark blue', value: '#284255' },
  { name: 'Purple', value: '#472e5b' },
  { name: 'Pink', value: '#6c394f' },
]

/**
 * `null` is the editor's base size, which follows the layout (smaller in narrow panels).
 */
export const TEXT_SIZES: TextSizeOption[] = [
  { label: 'Normal', value: null },
  { label: 'Medium', value: '24px' },
  { label: 'Large', value: '32px' },
  { label: 'Extra large', value: '40px' },
]

export const DEFAULT_PLACEHOLDER =
  'Start writing—together\n\nCreate examples, add exercises, edit, or review—everything is saved automatically and ready in the classroom when you need it.'
