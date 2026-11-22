import type { PageRef } from '../canvas/agent-protocol'

export type ActivityDetails =
  | { kind: 'transcript'; minutes: number; query: string; count?: number; partial?: boolean }
  | { kind: 'search'; query: string; count?: number; partial?: boolean }
  | { kind: 'read'; page: PageRef; pdfPage?: number; image?: boolean; partial?: boolean; limitations?: string[] }
  | { kind: 'history'; page: PageRef; count?: number }
  | { kind: 'edit' | 'create'; page?: PageRef }

export type Activity = ActivityDetails & { status: 'running' | 'done' | 'failed' | 'stopped' }

// Older conversations stored a line of text for each action.
export type ActivityEntry = Activity | string
