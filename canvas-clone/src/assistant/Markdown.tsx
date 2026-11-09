// Small Markdown subset for answers: paragraphs, headings, bullet/numbered lists, code blocks,
// inline code, bold, italic and http(s) links. Built as React elements (never HTML strings), so
// model output cannot inject markup.
import { Fragment, type ReactNode } from 'react'

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = []
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g
  let last = 0, m: RegExpExecArray | null
  while ((m = pattern.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}-${m.index}`
    if (m[1]) out.push(<code key={k}>{m[1].slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={k}>{inline(m[2].slice(2, -2), m.index)}</strong>)
    else if (m[3]) out.push(<em key={k}>{inline(m[3].slice(1, -1), m.index)}</em>)
    else if (m[4]) out.push(<a key={k} href={m[5]} target="_blank" rel="noopener noreferrer">{m[4].slice(1, m[4].indexOf(']'))}</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const LIST = /^\s*([-*•]|\d+[.)])\s+/

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^```/.test(line)) {
      const body: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++])
      i++
      blocks.push(<pre key={blocks.length}><code>{body.join('\n')}</code></pre>)
      continue
    }
    const heading = line.match(/^(#{1,3})\s+(.*)$/)
    if (heading) { blocks.push(<p key={blocks.length} className="as-md-heading">{inline(heading[2])}</p>); i++; continue }
    if (LIST.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line)
      const items: string[] = []
      while (i < lines.length && LIST.test(lines[i])) items.push(lines[i++].replace(LIST, ''))
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={blocks.length}>{items.map((item, n) => <li key={n}>{inline(item, n)}</li>)}</List>)
      continue
    }
    if (!line.trim()) { i++; continue }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^```|^#{1,3}\s/.test(lines[i]) && !LIST.test(lines[i])) para.push(lines[i++])
    blocks.push(<p key={blocks.length}>{para.map((p, n) => <Fragment key={n}>{n > 0 && <br />}{inline(p, n)}</Fragment>)}</p>)
  }
  return <>{blocks}</>
}
