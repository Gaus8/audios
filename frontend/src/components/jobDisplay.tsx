import type { JobListItem } from '../api'

function processingStageLabel(stage?: JobListItem['stage']) {
  switch (stage) {
    case 'queued':
      return 'En cola…'
    case 'converting':
      return 'Preparando el audio…'
    case 'filtering_voice':
      return 'Reduciendo música de fondo…'
    case 'loading_model':
      return 'Cargando Whisper…'
    case 'transcribing':
      return 'Reconociendo el audio…'
    case 'reviewing':
      return 'Revisando pausas…'
    default:
      return 'Iniciando…'
  }
}

export function JobStatus({ job }: { job: JobListItem }) {
  if (job.status === 'done') return <span className="job-complete">100%</span>
  if (job.status === 'error') return <span className="job-failed">Error</span>
  const percent = job.progress ?? 0
  return (
    <div className="job-progress">
      <div><span>{processingStageLabel(job.stage)}</span><strong>{percent}%</strong></div>
      <progress value={percent} max={100} aria-label={`Avance de ${job.filename}`} />
    </div>
  )
}

const uploadDateFormatter = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' })

export function formatUploadDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : uploadDateFormatter.format(date)
}

export function formatDuration(value?: number | null) {
  if (value == null) return '—'
  const seconds = Math.floor(value)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}
