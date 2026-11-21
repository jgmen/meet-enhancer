import { Component, type ReactNode } from 'react'

/** A lazy chunk that is gone: the extension was rebuilt or updated while this page stayed open. */
export function isStaleChunk(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(message)
}

type Props = { children: ReactNode; label: string; compact?: boolean; fallback?: ReactNode }

/**
 * Keeps a failing part (whiteboard, PDF, thumbnail) from unmounting the whole Canvas.
 * Pages are saved as they change, so reloading the frame restores them.
 */
export class ErrorBoundary extends Component<Props, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) { return { error } }
  componentDidCatch(error: unknown) { console.error(`[canvas] ${this.props.label} failed`, error) }
  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    if (this.props.fallback !== undefined) return this.props.fallback
    const stale = isStaleChunk(error)
    // lc-root-portal carries the colour tokens even when the whole Canvas root failed.
    return <div className={this.props.compact ? 'lc-root-portal lc-crash lc-crash--compact' : 'lc-root-portal lc-crash'} role="alert">
      <p className="lc-crash__title">{stale ? 'The Canvas was updated' : `The ${this.props.label} stopped working`}</p>
      <p className="lc-crash__text">{stale
        ? 'Reload to load the new version. Your pages are saved.'
        : 'Reload the Canvas to continue. Your pages are saved.'}</p>
      <div className="lc-crash__actions">
        {!stale && <button className="lc-pill lc-pill--tonal" type="button" onClick={() => this.setState({ error: null })}>Try again</button>}
        <button className="lc-pill lc-pill--primary" type="button" onClick={() => location.reload()}>Reload</button>
      </div>
    </div>
  }
}
