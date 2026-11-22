// Canvas code block: syntax colors (lowlight), a language picker, and download/copy buttons.
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { CodeActions, LANGUAGES, entry, lowlight } from './code'

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const language: string | null = node.attrs.language
  const known = entry(language)
  return (
    <NodeViewWrapper className="lc-code" spellCheck={false}>
      <div className="lc-code__head" contentEditable={false}>
        <select className="lc-code__lang" aria-label="Code language" disabled={!editor.isEditable}
          value={known?.[0] ?? language ?? ''} onChange={(e) => updateAttributes({ language: e.target.value || null })}>
          <option value="">Auto</option>
          {language && !known && <option value={language}>{language}</option>}
          {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <CodeActions text={() => node.textContent} language={language} />
      </div>
      <pre className="lc-code__pre"><NodeViewContent<'code'> as="code" className={language ? `language-${language}` : undefined} /></pre>
    </NodeViewWrapper>
  )
}

export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() { return ReactNodeViewRenderer(CodeBlockView) },
}).configure({ lowlight, defaultLanguage: null, HTMLAttributes: { spellcheck: 'false' } })
