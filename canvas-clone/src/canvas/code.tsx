// Shared by Canvas code blocks and the assistant's chat: languages, syntax colors, download/copy.
import { useEffect, useState, type ReactNode } from 'react'
import { common, createLowlight } from 'lowlight'
import { Icon } from './icons'

export const lowlight = createLowlight(common)

/** Picker entries: value, label, file extension. */
export const LANGUAGES: [string, string, string][] = [
  ['c', 'C', 'c'], ['cpp', 'C++', 'cpp'], ['csharp', 'C#', 'cs'], ['java', 'Java', 'java'], ['kotlin', 'Kotlin', 'kt'],
  ['python', 'Python', 'py'], ['javascript', 'JavaScript', 'js'], ['typescript', 'TypeScript', 'ts'], ['go', 'Go', 'go'],
  ['rust', 'Rust', 'rs'], ['php', 'PHP', 'php'], ['ruby', 'Ruby', 'rb'], ['swift', 'Swift', 'swift'], ['sql', 'SQL', 'sql'],
  ['bash', 'Shell', 'sh'], ['xml', 'HTML', 'html'], ['css', 'CSS', 'css'], ['json', 'JSON', 'json'], ['yaml', 'YAML', 'yaml'],
  ['markdown', 'Markdown', 'md'], ['plaintext', 'Text', 'txt'],
]
const ALIASES: Record<string, string> = { 'c++': 'cpp', 'c#': 'csharp', sh: 'bash', shell: 'bash', zsh: 'bash', html: 'xml', yml: 'yaml', text: 'plaintext', jsx: 'javascript', tsx: 'typescript', py3: 'python' }
/** The picker entry for a language name or alias (js → javascript). */
export function entry(language: string | null) {
  if (!language) return undefined
  const lower = ALIASES[language.toLowerCase()] ?? language.toLowerCase()
  return LANGUAGES.find(([value, label, ext]) => value === lower || ext === lower || label.toLowerCase() === lower)
}

type Hast = { type: string; value?: string; tagName?: string; properties?: { className?: string[] }; children?: Hast[] }
function render(node: Hast, key: number): ReactNode {
  if (node.type === 'text') return node.value
  const children = node.children?.map(render)
  if (node.type !== 'element') return children
  return <span key={key} className={node.properties?.className?.join(' ')}>{children}</span>
}
/** Syntax-colored code as React elements (never HTML strings). Unknown or missing language: auto-detect. */
export function highlighted(code: string, language: string | null): ReactNode {
  const known = entry(language)?.[0] ?? (language && lowlight.registered(language) ? language : null)
  try {
    const tree = known ? lowlight.highlight(known, code) : lowlight.highlightAuto(code)
    return (tree.children as Hast[]).map(render)
  } catch { return code }
}

/** Download and copy buttons for a code card. */
export function CodeActions({ text, language }: { text: () => string; language: string | null }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(t)
  }, [copied])
  const copy = () => void navigator.clipboard.writeText(text()).then(() => setCopied(true), () => {})
  const download = () => {
    const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `code.${entry(language)?.[2] ?? 'txt'}` })
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <span className="lc-code__actions">
      <button type="button" className="lc-icon-btn lc-code__btn" aria-label="Download code" title="Download" onClick={download}>
        <Icon name="download" size={18} />
      </button>
      <button type="button" className="lc-icon-btn lc-code__btn" aria-label={copied ? 'Copied' : 'Copy code'} title={copied ? 'Copied' : 'Copy'} onClick={copy}>
        <Icon name={copied ? 'check' : 'contentCopy'} size={18} />
      </button>
    </span>
  )
}
