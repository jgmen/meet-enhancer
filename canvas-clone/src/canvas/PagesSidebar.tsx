import { lazy, memo, Suspense, useMemo, useRef, useState, type DragEvent } from 'react'
import { generateHTML } from '@tiptap/react'
import { Icon } from './icons'
import type { AnyExtension } from '@tiptap/core'
import { Popover } from './Popover'
import type { CanvasPage, CanvasPageKind } from './types'

import { ErrorBoundary } from './ErrorBoundary'
const PdfThumb = lazy(() => import('./PdfThumb'))

interface PagesSidebarProps {
  pages: CanvasPage[]
  activeId: string
  collapsed: boolean
  extensions: AnyExtension[]
  onSelect: (id: string) => void
  onAdd: (kind: CanvasPageKind) => void
  onDelete: (id: string) => void
  onUploadPdf?: () => void
  onToggle: () => void
  /** Fills a drag of a page thumbnail (e.g. into the assistant). */
  onDragPage?: (event: DragEvent, page: CanvasPage, index: number) => void
}

const Thumb = memo(function Thumb({ page, index, active, extensions, canDelete, onSelect, onDelete, onDragPage }: {
  page: CanvasPage; index: number; active: boolean; extensions: AnyExtension[]; canDelete: boolean
  onSelect: (id: string) => void; onDelete: (id: string) => void
  onDragPage?: (event: DragEvent, page: CanvasPage, index: number) => void
}) {
  const [menu, setMenu] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const whiteboard = page.kind === 'whiteboard'
  const pdf = page.kind === 'pdf'
  const html = useMemo(() => {
    if (whiteboard || pdf || !page.content) return ''
    try { return generateHTML(page.content, extensions) } catch { return '' }
  }, [whiteboard, pdf, page.content, extensions])
  const kindLabel = whiteboard ? ', whiteboard' : pdf ? `, PDF${page.pdf?.name ? ` ${page.pdf.name}` : ''}` : ''

  return (
    <a
      href={`#page-${index + 1}`}
      className="lc-thumb"
      data-active={active}
      aria-current={active ? 'page' : undefined}
      onClick={(e) => { e.preventDefault(); onSelect(page.id) }}
      title={pdf ? page.pdf?.name : undefined}
      draggable={Boolean(onDragPage)}
      onDragStart={onDragPage ? (e) => onDragPage(e, page, index) : undefined}
    >
      <div className="lc-thumb__preview" aria-hidden="true">
        {whiteboard
          ? <div className="lc-thumb__board"><Icon name="draw" size={24} /></div>
          : pdf
            ? <ErrorBoundary label="PDF thumbnail" fallback={<div className="lc-thumb__board"><Icon name="pdf" size={24} /></div>}>
              <Suspense fallback={<div className="lc-thumb__board"><Icon name="pdf" size={24} /></div>}><PdfThumb pageId={page.id} file={page.pdf} /></Suspense>
            </ErrorBoundary>
            : <div className="lc-thumb__page" dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
      <div className="lc-thumb__footer">
        <p className="lc-thumb__num" style={{ margin: 0 }} aria-label={`Page ${index + 1}${kindLabel}`}>
          {whiteboard && <Icon name="draw" size={14} className="lc-thumb__kind" />}
          {pdf && <Icon name="pdf" size={14} className="lc-thumb__kind" />}{index + 1}
        </p>
        <button ref={btn} type="button" className="lc-icon-btn lc-icon-btn--sm lc-thumb__actions" aria-label="Page actions"
          aria-haspopup="menu" aria-expanded={menu}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenu((v) => !v) }}>
          <Icon name="moreHoriz" size={16} />
        </button>
        <Popover anchorRef={btn} open={menu} onClose={() => setMenu(false)} role="menu" ariaLabel="Page actions" className="lc-menu" placement="bottom-start">
          <button type="button" role="menuitem" className="lc-menu__item" disabled={!canDelete}
            style={canDelete ? undefined : { color: 'var(--lc-text-muted)', cursor: 'default' }}
            onClick={(e) => { e.stopPropagation(); if (canDelete) onDelete(page.id); setMenu(false) }}>
            Delete page
          </button>
        </Popover>
      </div>
    </a>
  )
})

export function PagesSidebar({ pages, activeId, collapsed, extensions, onSelect, onAdd, onDelete, onUploadPdf, onToggle, onDragPage }: PagesSidebarProps) {
  const [addMenu, setAddMenu] = useState(false)
  const addRef = useRef<HTMLButtonElement>(null)
  return (
    <nav className="lc-pages" aria-label="Pages">
      {!collapsed && (
        <>
          <div className="lc-pages__list">
            {pages.map((p, i) => (
              <Thumb key={p.id} page={p} index={i} active={p.id === activeId} extensions={extensions}
                canDelete={pages.length > 1} onSelect={onSelect} onDelete={onDelete} onDragPage={onDragPage} />
            ))}
          </div>
          <button ref={addRef} type="button" className="lc-icon-btn lc-pages__add" aria-label="Add page"
            aria-haspopup="menu" aria-expanded={addMenu} onClick={() => setAddMenu((v) => !v)}>
            <Icon name="add" />
          </button>
          <Popover anchorRef={addRef} open={addMenu} onClose={() => setAddMenu(false)} role="menu" ariaLabel="Add page" className="lc-menu" placement="bottom-start">
            <button type="button" role="menuitem" className="lc-menu__item" onClick={() => { onAdd('text'); setAddMenu(false) }}>
              <Icon name="notes" />Text page
            </button>
            <button type="button" role="menuitem" className="lc-menu__item" onClick={() => { onAdd('whiteboard'); setAddMenu(false) }}>
              <Icon name="draw" />Whiteboard
            </button>
            <button type="button" role="menuitem" className="lc-menu__item" onClick={() => { onAdd('pdf'); setAddMenu(false) }}>
              <Icon name="pdf" />PDF
            </button>
            {onUploadPdf && (
              <button type="button" role="menuitem" className="lc-menu__item" onClick={() => { onUploadPdf(); setAddMenu(false) }}>
                <Icon name="pdf" />Upload PDF file
              </button>
            )}
          </Popover>
        </>
      )}
      <button type="button" className="lc-icon-btn lc-icon-btn--outlined lc-pages__toggle" aria-label={collapsed ? 'Show pages' : 'Hide pages'} onClick={onToggle}>
        <Icon name={collapsed ? 'expandRight' : 'collapseLeft'} />
      </button>
    </nav>
  )
}
