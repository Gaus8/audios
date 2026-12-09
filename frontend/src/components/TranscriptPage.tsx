import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { ArrowLeft, Clock, Download, Scissors, Search, Trash2 } from 'lucide-react'
import { deleteJob, getJob, MODEL_LABELS, type Job, type Mention, type MentionSpan } from '../api'
import { AppLink, navigate } from '../navigation'
import { formatDuration, formatUploadDate, JobStatus } from './jobDisplay'
import { Player } from './Player'
import { DeleteConfirmation } from './DeleteConfirmation'
import { AudioEditor } from './AudioEditor'

const EXPORTS = [
  { extension: 'pdf', label: 'Descargar PDF' },
  { extension: 'docx', label: 'Descargar Word' },
  { extension: 'txt', label: 'Descargar TXT' },
]

export function TranscriptPage({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [editingAudio, setEditingAudio] = useState(false)
  const [query, setQuery] = useState('')
  const [showTimestamps, setShowTimestamps] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [seekTo, setSeekTo] = useState<{ time: number; segmentId?: number } | null>(null)

  useEffect(() => {
    if (deleting) return
    const request = new AbortController()
    let timer: number | undefined
    async function load() {
      try {
        const data = await getJob(jobId, request.signal)
        if (request.signal.aborted) return
        setJob(data)
        setError(null)
        if (data.status !== 'processing') return
      } catch (cause) {
        if (request.signal.aborted) return
        const missing = isAxiosError(cause) && cause.response?.status === 404
        setError(missing ? 'No se encontró el archivo.' : 'No se pudo cargar la transcripción.')
        if (missing) {
          setJob(null)
          return
        }
      }
      timer = window.setTimeout(() => void load(), 3000)
    }
    void load()
    return () => {
      request.abort()
      window.clearTimeout(timer)
    }
  }, [jobId, deleting])

  useEffect(() => {
    if (seekTo?.segmentId === undefined) return
    document.getElementById(`segment-${seekTo.segmentId}`)?.scrollIntoView({ block: 'center' })
  }, [seekTo])

  const segmentsById = useMemo(() => new Map((job?.segments ?? []).map((segment) => [segment.id, segment])), [job?.segments])
  const highlightsBySegment = useMemo(() => {
    const highlights = new Map<number, MentionSpan[]>()
    for (const mention of job?.mentions ?? []) {
      for (const span of mention.spans) {
        const current = highlights.get(span.segment_id) ?? []
        current.push(span)
        highlights.set(span.segment_id, current)
      }
    }
    return highlights
  }, [job?.mentions])

  const paragraphs = useMemo(() => {
    const term = query.trim().toLowerCase()
    const segments = job?.segments ?? []
    return groupIntoParagraphs(segments, 50)
      .map((paragraph) => paragraph.filter((segment) => segment.text.toLowerCase().includes(term)))
      .filter((paragraph) => paragraph.length > 0)
  }, [job?.segments, query])

  function openMention(mention: Mention) {
    setQuery('')
    setSeekTo({ time: mention.time, segmentId: mention.spans[0]?.segment_id })
  }

  async function handleDelete() {
    if (!job || deleting) return
    setConfirmDelete(false)
    setDeleteError(null)
    setDeleting(true)
    try {
      await deleteJob(job.id)
      navigate('/', true)
    } catch (cause) {
      const detail = isAxiosError(cause) ? cause.response?.data?.detail : undefined
      setDeleting(false)
      setDeleteError(typeof detail === 'string' ? detail : 'No se pudo eliminar el archivo.')
    }
  }

  const canPlay = job?.status === 'done' || job?.stage === 'loading_model' ||
    job?.stage === 'filtering_voice' || job?.stage === 'transcribing' || job?.stage === 'reviewing'
  const exportBase = `/api/jobs/${jobId}`

  return (
    <div className="page transcript-page">
      <DeleteConfirmation filename={confirmDelete ? job?.filename ?? null : null}
        onCancel={() => setConfirmDelete(false)} onConfirm={() => void handleDelete()} />
      <header className="app-header">
        <AppLink className="btn" href="/"><ArrowLeft size={16} aria-hidden="true" /> Archivos</AppLink>
        <div className="brand">Transcriptor</div>
      </header>

      <main className="detail-main">
        {error && <p className="error" role="alert">{error}</p>}
        {deleteError && <p className="error" role="alert">{deleteError}</p>}
        {deleting ? <p role="status">Eliminando archivo…</p> : !job ? (
          !error && <p role="status">Cargando transcripción…</p>
        ) : (
          <div className="detail-grid">
            <section className="detail-card" aria-labelledby="transcript-title">
              <header className="detail-heading">
                <h1 id="transcript-title">{job.filename}</h1>
                <p className="muted">
                  {formatUploadDate(job.created_at)} · {formatDuration(job.duration)}
                  {job.model ? ` · ${MODEL_LABELS[job.model] ?? job.model}` : ''}
                </p>
              </header>

              {job.status === 'processing' ? <JobStatus job={job} /> : job.status === 'error' ? (
                <p className="job-failed">{job.error || 'No se pudo transcribir el archivo.'}</p>
              ) : (
                <>
                  {job.voice_filter && (
                    <p className="muted voice-filter-note">
                      {job.voice_filter_applied
                        ? 'Filtro de voz aplicado.'
                        : 'Filtro de voz no disponible. Se transcribió el audio original.'}
                      {job.voice_filter_applied && job.speech_duration != null && (
                        <> Voz detectada <strong>{formatDuration(job.speech_duration)}</strong> de {formatDuration(job.duration)}.</>
                      )}
                    </p>
                  )}
                  {!!job.clients?.length && (
                    <details className="transcript-mentions">
                      <summary>
                        {job.clients.length === 1 ? job.clients[0].name : 'Menciones de clientes'}
                        <span className="mention-count">
                          {job.mentions?.length ?? 0} {job.mentions?.length === 1 ? 'posible mención' : 'posibles menciones'}
                        </span>
                      </summary>
                      <div className="transcript-mention-groups">
                        {job.clients.map(({ id, name }) => {
                          const matches = job.mentions?.filter((mention) => mention.client_id === id) ?? []
                          return (
                            <section className="transcript-mention-group" key={id}>
                              {job.clients.length > 1 && <h2>{name}</h2>}
                              {matches.length ? (
                                <ul aria-label={`Menciones de ${name}`}>
                                  {matches.map((mention) => (
                                    <li key={`${mention.spans[0].segment_id}-${mention.spans[0].start}`}>
                                      <button type="button" onClick={() => openMention(mention)}>
                                        <span className="mention-time">{formatDuration(mention.time)}</span>
                                        <span>{mention.spans.map(({ segment_id, start, end }) => segmentsById.get(segment_id)?.text.slice(start, end)).join(' ')}</span>
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              ) : <p className="muted transcript-mentions-empty">Sin menciones detectadas.</p>}
                            </section>
                          )
                        })}
                      </div>
                    </details>
                  )}
                  <label className="search detail-search">
                    <Search size={16} aria-hidden="true" />
                    <span className="visually-hidden">Buscar en la transcripción</span>
                    <input value={query} onChange={(event) => setQuery(event.target.value)}
                      placeholder="Buscar en el texto…" />
                  </label>
                  <article className="transcript detail-transcript">
                    {paragraphs.length === 0 && (
                      <p>{query.trim() ? 'No se encontraron coincidencias.' : 'La transcripción no contiene texto.'}</p>
                    )}
                    {paragraphs.map((paragraph) => (
                      <p className="para" key={paragraph[0].id}>
                        {paragraph.map((seg, index) => {
                          const active = currentTime >= seg.start && currentTime < seg.end
                          return (
                            <span key={seg.id} id={`segment-${seg.id}`} className={`seg${active ? ' active' : ''}`}>
                              {index > 0 ? ' ' : null}
                              {showTimestamps && (
                                <>
                                  <button type="button" className="ts" onClick={() => setSeekTo({ time: seg.start })}
                                    title="Ir a este punto del audio">({seg.start_label})</button>{' '}
                                </>
                              )}
                              {highlight(seg.text, query, highlightsBySegment.get(seg.id))}
                            </span>
                          )
                        })}
                      </p>
                    ))}
                  </article>
                </>
              )}
            </section>

            <aside className="detail-tools" aria-label="Opciones de la transcripción">
              {job.status === 'done' && (
                <>
                  <h2>Exportar</h2>
                  {EXPORTS.map(({ extension, label }) => (
                    <a key={extension} className="btn" href={`${exportBase}/${extension}?timestamps=${showTimestamps}`} download>
                      <Download size={17} aria-hidden="true" />
                      {label}
                    </a>
                  ))}
                  <label className="detail-timestamps">
                    <input type="checkbox" checked={showTimestamps}
                      onChange={(event) => setShowTimestamps(event.target.checked)} />
                    <Clock size={16} aria-hidden="true" />
                    Marcas de tiempo
                  </label>
                  <p className="muted detail-note">Se aplica a la vista y a las descargas.</p>
                  <button type="button" className="btn" onClick={() => setEditingAudio(true)}>
                    <Scissors size={17} aria-hidden="true" /> Editar audio
                  </button>
                </>
              )}
              <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}
                disabled={job.status === 'processing' && job.stage !== 'queued'}>
                <Trash2 size={17} aria-hidden="true" /> Eliminar archivo
              </button>
            </aside>
          </div>
        )}
      </main>
      {!deleting && editingAudio && job ? (
        <AudioEditor job={job} initialTime={currentTime} onClose={(time) => {
          setEditingAudio(false)
          setSeekTo({ time })
        }} />
      ) : !deleting && canPlay && (
        <Player audioUrl={job?.audio_url} seekTo={seekTo} onTimeUpdate={setCurrentTime} />
      )}
    </div>
  )
}

function groupIntoParagraphs<T extends { start: number; end: number }>(
  segments: T[],
  windowSec: number,
): T[][] {
  if (segments.length === 0) return []
  const groups: T[][] = [[segments[0]]]
  let paraStart = segments[0].start

  for (let i = 1; i < segments.length; i++) {
    const cur = segments[i]
    if (cur.start - paraStart >= windowSec) {
      groups.push([cur])
      paraStart = cur.start
    } else {
      groups[groups.length - 1].push(cur)
    }
  }
  return groups
}

function highlight(text: string, query: string, mentions: MentionSpan[] = []) {
  const ranges = mentions.map(({ start, end }) => ({ start, end, mention: true }))
  const term = query.trim().toLowerCase()
  if (term) {
    const lower = text.toLowerCase()
    for (let start = lower.indexOf(term); start >= 0; start = lower.indexOf(term, start + term.length)) {
      ranges.push({ start, end: start + term.length, mention: false })
    }
  }
  if (!ranges.length) return text

  const merged: typeof ranges = []
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1)
    if (previous && previous.end > range.start) {
      previous.end = Math.max(previous.end, range.end)
      previous.mention ||= range.mention
    } else {
      merged.push(range)
    }
  }

  let cursor = 0
  return <>{merged.map(({ start, end, mention }) => {
    const before = text.slice(cursor, start)
    cursor = end
    return <span key={start}>{before}<mark className={mention ? 'transcript-mention' : undefined}>{text.slice(start, end)}</mark></span>
  })}{text.slice(cursor)}</>
}
