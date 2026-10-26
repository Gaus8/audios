import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, FileAudio, Loader2, Search, Trash2, Upload } from 'lucide-react'
import { deleteJob, getJob, listJobs, transcribeFile, type Job, type JobListItem } from './api'
import { Player } from './components/Player'

export default function App() {
  const [jobs, setJobs] = useState<JobListItem[]>([])
  const [job, setJob] = useState<Job | null>(null)
  const [station, setStation] = useState('Alerta Cartagena')
  const [uploading, setUploading] = useState(false)
  const [uploadPct, setUploadPct] = useState(0)
  const [query, setQuery] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [seekTo, setSeekTo] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refreshJobs = useCallback(async () => {
    try {
      setJobs(await listJobs())
      setError((prev) => (prev?.startsWith('Backend') ? null : prev))
    } catch {
      setError('Backend no conectado. Ejecuta start-backend.ps1 en otra terminal.')
    }
  }, [])

  useEffect(() => {
    void refreshJobs()
    const id = window.setInterval(() => {
      void refreshJobs()
    }, 4000)
    return () => window.clearInterval(id)
  }, [refreshJobs])

  const filtered = useMemo(() => {
    if (!job) return []
    const q = query.trim().toLowerCase()
    if (!q) return job.segments
    return job.segments.filter((s) => s.text.toLowerCase().includes(q))
  }, [job, query])

  async function handleUpload(file: File) {
    setError(null)
    setUploading(true)
    setUploadPct(0)
    try {
      const result = await transcribeFile(file, station, setUploadPct)
      setJob(result)
      setCurrentTime(0)
      setSeekTo(0)
      await refreshJobs()
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (e as { message?: string })?.message ||
        'Error al transcribir'
      setError(String(msg))
    } finally {
      setUploading(false)
    }
  }

  async function handleSelect(id: string) {
    setError(null)
    try {
      const data = await getJob(id)
      setJob(data)
      setCurrentTime(0)
      setSeekTo(0)
      if (data.station) setStation(data.station)
    } catch (e: unknown) {
      setError((e as { message?: string })?.message || 'No se pudo cargar')
    }
  }

  async function handleDelete(id: string, filename: string) {
    if (!window.confirm(`¿Eliminar “${filename}” y sus archivos del disco?`)) return
    setError(null)
    try {
      await deleteJob(id)
      if (job?.id === id) {
        setJob(null)
        setCurrentTime(0)
        setSeekTo(null)
        setQuery('')
      }
      await refreshJobs()
    } catch (e: unknown) {
      setError((e as { message?: string })?.message || 'No se pudo eliminar')
    }
  }

  const onTimeUpdate = useCallback((t: number) => setCurrentTime(t), [])

  return (
    <div className="page">
      <aside className="rail">
        <div className="brand">Transcriptor</div>

        <label className="field">
          Emisora
          <select value={station} onChange={(e) => setStation(e.target.value)} disabled={uploading}>
            <option>Alerta Cartagena</option>
            <option>Emisora 2</option>
            <option>Emisora 3</option>
            <option>Emisora 4</option>
          </select>
        </label>

        <label
          className={`drop ${uploading ? 'busy' : ''}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (uploading) return
            const f = e.dataTransfer.files?.[0]
            if (f) void handleUpload(f)
          }}
        >
          <input
            type="file"
            accept="audio/*,.m4a,.mp3,.wav"
            hidden
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleUpload(f)
              e.target.value = ''
            }}
          />
          {uploading ? (
            <>
              <Loader2 className="spin" size={28} />
              <strong>Transcribiendo…</strong>
              <span>{uploadPct < 100 ? `Subiendo ${uploadPct}%` : 'Whisper en GPU'}</span>
            </>
          ) : (
            <>
              <Upload size={28} />
              <strong>Cargar audio</strong>
              <span>.mp3 .m4a .wav</span>
            </>
          )}
        </label>

        <div className="recent">
          <h3>Recientes</h3>
          {jobs.length === 0 && <p className="muted">Sin archivos</p>}
          {jobs.map((j) => (
            <div key={j.id} className={`recent-row ${job?.id === j.id ? 'active' : ''}`}>
              <button
                type="button"
                className="recent-btn"
                onClick={() => void handleSelect(j.id)}
              >
                <FileAudio size={16} />
                <span>{j.filename}</span>
              </button>
              <button
                type="button"
                className="icon-del"
                title="Eliminar audio"
                aria-label={`Eliminar ${j.filename}`}
                onClick={(e) => {
                  e.stopPropagation()
                  void handleDelete(j.id, j.filename)
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      <main className="main">
        {error && <div className="error">{error}</div>}

        {!job ? (
          <div className="empty">
            <h1>Sube un bloque de emisora</h1>
            <p>Transcripción limpia con timestamps. Escucha a 1.5x–2x y edita el corte en 123 Apps.</p>
          </div>
        ) : (
          <>
            <header className="doc-head">
              <div>
                <h1>{job.filename}</h1>
                <p className="muted">
                  {Math.round(job.duration || 0)}s
                  {job.model ? ` · modelo ${job.model}` : ''}
                  {job.device ? ` · ${job.device}` : ''}
                </p>
              </div>
              <div className="actions">
                <div className="search">
                  <Search size={16} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar en el texto…"
                  />
                </div>
                <a className="btn" href={`/api/jobs/${job.id}/txt`} download>
                  <Download size={16} />
                  TXT
                </a>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void handleDelete(job.id, job.filename)}
                >
                  <Trash2 size={16} />
                  Eliminar
                </button>
              </div>
            </header>

            <article className="transcript">
              {filtered.map((seg) => {
                const active = currentTime >= seg.start && currentTime <= seg.end
                return (
                  <p key={seg.id} className={active ? 'active' : ''}>
                    <button
                      type="button"
                      className="ts"
                      onClick={() => setSeekTo(seg.start)}
                      title="Ir a este minuto"
                    >
                      ({seg.start_label})
                    </button>{' '}
                    {highlight(seg.text, query)}
                  </p>
                )
              })}
            </article>

            <Player audioUrl={job.audio_url} seekTo={seekTo} onTimeUpdate={onTimeUpdate} />
          </>
        )}
      </main>
    </div>
  )
}

function highlight(text: string, query: string) {
  const q = query.trim()
  if (!q) return text
  const idx = text.toLowerCase().indexOf(q.toLowerCase())
  if (idx < 0) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  )
}
