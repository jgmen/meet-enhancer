// Chat answers in Markdown, parsed with the same lexer the Canvas uses (canvas/markdown.ts), so an
// answer looks the same in the chat and on a Canvas page. Built as React elements: model HTML is shown
// as text. Formulas go through KaTeX, which escapes its input (trust stays off).
import { Fragment, type ReactNode } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { CodeActions, entry, highlighted } from '../canvas/code'
import { lex, type Tok } from '../canvas/markdown'

function Formula({ latex, block }: { latex: string; block?: boolean }) {
  const html = katex.renderToString(latex, { displayMode: !!block, throwOnError: false, output: 'html' })
  return block ? <div className="as-md-math" dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />
}

function inline(tokens: Tok[] = []): ReactNode[] {
  return tokens.map((t, k) => {
    switch (t.type) {
      case 'strong': return <strong key={k}>{inline(t.tokens)}</strong>
      case 'em': return <em key={k}>{inline(t.tokens)}</em>
      case 'del': return <del key={k}>{inline(t.tokens)}</del>
      case 'codespan': return <code key={k}>{t.text}</code>
      case 'br': return <br key={k} />
      case 'inlineMath': return <Formula key={k} latex={t.text ?? ''} />
      case 'link': {
        const href = String(t.href ?? '')
        return /^https?:\/\//i.test(href) ? <a key={k} href={href} target="_blank" rel="noopener noreferrer">{inline(t.tokens)}</a> : <Fragment key={k}>{inline(t.tokens)}</Fragment>
      }
      case 'text': return t.tokens ? <Fragment key={k}>{inline(t.tokens)}</Fragment> : <Fragment key={k}>{t.text}</Fragment>
      default: return <Fragment key={k}>{t.text ?? t.raw}</Fragment>
    }
  })
}
const inlineOf = (t: Tok) => t.tokens ? inline(t.tokens) : t.text

function blocks(tokens: Tok[]): ReactNode[] {
  return tokens.map((t, k) => {
    switch (t.type) {
      case 'space': case 'def': return null
      case 'heading': {
        const H = `h${Math.min(3, Number(t.depth) || 1)}` as 'h1'
        return <H key={k}>{inlineOf(t)}</H>
      }
      case 'paragraph': return <p key={k}>{inlineOf(t)}</p>
      case 'text': return <Fragment key={k}>{inlineOf(t)}</Fragment>
      case 'code': {
        const code = t.text ?? ''
        const language = String(t.lang ?? '').split(/\s/)[0] || null
        return <div key={k} className="lc-code">
          <div className="lc-code__head">
            <span className="lc-code__label">{entry(language)?.[1] ?? language ?? 'Code'}</span>
            <CodeActions text={() => code} language={language} />
          </div>
          <pre className="lc-code__pre"><code>{highlighted(code, language)}</code></pre>
        </div>
      }
      case 'blockMath': return <Formula key={k} latex={t.text ?? ''} block />
      case 'list': {
        const items = (t.items as Tok[]).map((item, i) => <li key={i}>
          {item.task && <input type="checkbox" checked={!!item.checked} disabled />}
          {blocks(item.tokens ?? [])}
        </li>)
        return t.ordered ? <ol key={k} start={Number(t.start) || 1}>{items}</ol> : <ul key={k}>{items}</ul>
      }
      case 'blockquote': return <blockquote key={k}>{blocks(t.tokens ?? [])}</blockquote>
      case 'hr': return <hr key={k} />
      case 'table': {
        const align = (t.align as (string | null)[])
        return <div key={k} className="as-md-table"><table>
          <thead><tr>{(t.header as Tok[]).map((c, i) => <th key={i} style={{ textAlign: (align[i] ?? undefined) as 'left' }}>{inline(c.tokens)}</th>)}</tr></thead>
          <tbody>{(t.rows as Tok[][]).map((row, r) => <tr key={r}>{row.map((c, i) => <td key={i} style={{ textAlign: (align[i] ?? undefined) as 'left' }}>{inline(c.tokens)}</td>)}</tr>)}</tbody>
        </table></div>
      }
      default: return t.raw?.trim() ? <p key={k}>{t.raw.trim()}</p> : null
    }
  })
}

export function Markdown({ text }: { text: string }) {
  return <>{blocks(lex(text))}</>
}
