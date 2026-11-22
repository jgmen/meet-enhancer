import { Icon } from '../canvas/icons'
import type { PageRef } from '../canvas/agent-protocol'
import type { Activity, ActivityEntry } from './activity'

type Translate = (english: string, portuguese: string) => string
type ActivityLabel = { title: string; lines: string[]; status: Activity['status'] }

function pageName(page: PageRef, t: Translate) {
  const kind = { text: t('Text', 'Texto'), whiteboard: t('Whiteboard', 'Quadro branco'), pdf: 'PDF' }[page.kind]
  return [t(`Page ${page.number}`, `Página ${page.number}`), kind, page.name].filter(Boolean).join(' · ')
}

function describe(entry: ActivityEntry, t: Translate): ActivityLabel {
  if (typeof entry === 'string') {
    const title = entry.startsWith('Meeting transcript ·')
      ? t('Transcript checked', 'Transcrição consultada')
      : /^(?:Read )?Page \d+ \(/.test(entry)
        ? t('Canvas page checked', 'Página do Canvas consultada')
        : t('Assistant activity', 'Atividade do assistente')
    return { title, lines: [entry], status: 'done' }
  }
  const { status, kind } = entry
  const running = status === 'running'
  const lines: string[] = []
  let title: string
  switch (kind) {
    case 'transcript': {
      title = entry.query
        ? running ? t('Searching the transcript…', 'Buscando na transcrição…') : t('Transcript search', 'Busca na transcrição')
        : running ? t('Reading the transcript…', 'Consultando a transcrição…') : t('Transcript checked', 'Transcrição consultada')
      if (entry.query) lines.push(`“${entry.query}”`)
      const period = entry.minutes ? t(`Last ${entry.minutes} min`, `Últimos ${entry.minutes} min`) : t('Whole meeting', 'Reunião inteira')
      const count = entry.count
      const result = count === undefined ? ''
        : count === 0 ? t('No excerpts found', 'Nenhum trecho encontrado')
        : count === 1 ? t('1 excerpt', '1 trecho') : t(`${count} excerpts`, `${count} trechos`)
      lines.push([period, result].filter(Boolean).join(' · '))
      if (entry.partial) lines.push(t('Beginning omitted', 'Início omitido'))
      break
    }
    case 'search': {
      title = running ? t('Searching Canvas pages…', 'Buscando no Canvas…') : t('Canvas search', 'Busca no Canvas')
      lines.push(`“${entry.query}”`)
      const count = entry.count
      if (count !== undefined) lines.push(count === 0 ? t('No pages found', 'Nenhuma página encontrada')
        : count === 1 ? t('1 matching page', '1 página encontrada') : t(`${count} matching pages`, `${count} páginas encontradas`))
      if (entry.partial) lines.push(t('Partial search', 'Busca parcial'))
      break
    }
    case 'read':
      title = running ? t('Reading the Canvas…', 'Consultando o Canvas…') : t('Canvas page checked', 'Página do Canvas consultada')
      lines.push(pageName(entry.page, t))
      if (entry.pdfPage) lines.push(t(`PDF page ${entry.pdfPage}`, `Página ${entry.pdfPage} do PDF`))
      if (entry.image && !(entry.limitations?.length)) lines.push(t('Whiteboard image included', 'Imagem do quadro incluída'))
      if (entry.partial) lines.push(t('Partial content', 'Conteúdo parcial'))
      lines.push(...(entry.limitations ?? []))
      break
    case 'history':
      title = running ? t('Checking page history…', 'Consultando o histórico…') : t('Page history checked', 'Histórico da página consultado')
      lines.push(pageName(entry.page, t))
      if (entry.count !== undefined) lines.push(entry.count === 1 ? t('1 saved version', '1 versão salva') : t(`${entry.count} saved versions`, `${entry.count} versões salvas`))
      break
    case 'edit':
    case 'create':
      title = kind === 'edit'
        ? running ? t('Editing the Canvas…', 'Editando o Canvas…') : t('Canvas edited', 'Canvas editado')
        : running ? t('Creating a Canvas page…', 'Criando página no Canvas…') : t('Canvas page created', 'Página criada no Canvas')
      if (entry.page) lines.push(pageName(entry.page, t))
      else if (kind === 'create') lines.push(t('Shared text page', 'Página de texto compartilhada'))
      break
  }
  if (status === 'failed' || status === 'stopped') {
    const name = {
      transcript: t('Transcript check', 'Consulta à transcrição'), search: t('Canvas search', 'Busca no Canvas'),
      read: t('Page check', 'Consulta à página'), history: t('History check', 'Consulta ao histórico'),
      edit: t('Canvas edit', 'Edição no Canvas'), create: t('Page creation', 'Criação da página'),
    }[kind]
    title = status === 'failed' ? t(`${name} failed`, `Falha · ${name}`) : t(`${name} stopped`, `${name} interrompida`)
  }
  return { title, lines, status }
}

export function AgentActivity({ entries, t }: { entries: ActivityEntry[]; t: Translate }) {
  const labels = entries.map((entry) => describe(entry, t))
  const latest = labels.at(-1)
  if (!latest) return null
  return <details className="as-activity">
    <summary className="as-activity__summary" data-status={latest.status}>
      {latest.status === 'running' && <span className="as-activity__spinner" aria-hidden="true" />}
      {(latest.status === 'failed' || latest.status === 'stopped') && <Icon name="close" size={14} />}
      <span className="as-activity__title">{latest.title}</span>
      <Icon name="keyboardArrowDown" className="as-activity__chevron" size={16} />
    </summary>
    <ul className="as-activity__list">
      {labels.map(({ title, lines }, i) => <li key={i} className="as-source">
        {labels.length > 1 && <strong>{title}</strong>}
        {lines.map((line, j) => <span className="as-activity__detail" key={j}>{line}</span>)}
      </li>)}
    </ul>
  </details>
}
