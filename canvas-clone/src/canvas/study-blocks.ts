// Shared wire format for model proposals, the editor and persisted study nodes.
export type Flashcard = { type: 'flashcard'; prompt: string; answer: string }
export type Exercise = { type: 'exercise'; prompt: string; choices: string[]; correctIndex: number; explanation: string; hint?: string }
export type StudyBlock = Flashcard | Exercise
export type StudyPlacement = 'new_page' | 'active_page'
export type StudyProposal = { title: string; placement: StudyPlacement; blocks: StudyBlock[] }

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)

export function isStudyBlock(value: unknown): value is StudyBlock {
  if (!isObject(value) || !text(value.prompt, 600)) return false
  if (value.type === 'flashcard') return Object.keys(value).length === 3 && text(value.answer, 1000)
  // Blocks saved before hints existed have five keys; newer ones carry a sixth, the hint.
  const keys = Object.keys(value).length
  if (value.type !== 'exercise' || !text(value.explanation, 1000)) return false
  if (!(keys === 5 && !('hint' in value)) && !(keys === 6 && text(value.hint, 400))) return false
  const { choices, correctIndex } = value
  return Array.isArray(choices) && choices.length >= 2 && choices.length <= 5 &&
    choices.every((choice) => text(choice, 240)) && new Set(choices.map((choice: string) => choice.trim().toLowerCase())).size === choices.length &&
    typeof correctIndex === 'number' && Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < choices.length
}

export function isStudyProposal(value: unknown): value is StudyProposal {
  return isObject(value) && Object.keys(value).length === 3 &&
    text(value.title, 120) && !/[\r\n\t]/.test(value.title) &&
    (value.placement === 'new_page' || value.placement === 'active_page') &&
    Array.isArray(value.blocks) && value.blocks.length > 0 && value.blocks.length <= 30 &&
    value.blocks.every(isStudyBlock) && JSON.stringify(value.blocks).length <= 16000
}

export function studyBlockText(block: StudyBlock): string {
  if (block.type === 'flashcard') return `Flashcard\n${block.prompt}\nAnswer: ${block.answer}`
  return [
    'Practice question', block.prompt,
    ...block.choices.map((choice, index) => `${index + 1}. ${choice}`),
    ...(block.hint ? [`Hint: ${block.hint}`] : []),
    `Correct answer: ${block.correctIndex + 1}. ${block.explanation}`,
  ].join('\n')
}
