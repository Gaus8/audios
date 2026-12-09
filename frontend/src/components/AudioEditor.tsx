import { useEffect, useMemo, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { Download, Pause, Play, RotateCcw, Scissors, X } from 'lucide-react'
import { createClip, getWaveform, type ClipFormat, type Job } from '../api'

const MIN_CLIP = 0.05

export function AudioEditor({ job, initialTime, onClose }: {
  job: Job
  initialTime: number
  onClose: (time: number) => void
}) {
  const editor = useRef<HTMLElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [waveform, setWaveform] = useState<{ duration: number; peaks: number[] } | null>(null)
  const [waveformFailed, setWaveformFailed] = useState(false)
  const [startText, setStartText] = useState('0:00.000')
  const [endText, setEndText] = useState<string | null>(null)
  const [format, setFormat] = useState<ClipFormat>('mp3')
  const [fade, setFade] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(initialTime)
  const [preview, setPreview] = useState<'audio' | 'selection'>('audio')
  const [speed, setSpeed] = useState(1)
  const [preferOriginal, setPreferOriginal] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [download, setDownload] = useState<{ selection: string; url: string } | null>(null)
  const duration = waveform?.duration ?? job.duration ?? 0
  const start = parseTime(startText)
  const end = endText === null ? duration : parseTime(endText)
  const valid = start !== null && end !== null && start >= 0 && end <= duration + 0.0005 &&
    end - start >= MIN_CLIP - 0.000001
  const selection = JSON.stringify([start, end, format, fade])
  const readyDownload = download?.selection === selection ? download.url : null
  const peaks = waveform?.peaks
  const wavePath = useMemo(() => peaks?.map((peak, index) => {
    const x = (index + 0.5) * 600 / peaks.length
    const height = Math.max(1, peak * 40)
    return `M${x} ${50 - height}v${height * 2}`
  }).join(' '), [peaks])

  useEffect(() => {
    editor.current?.focus({ preventScroll: true })
    const request = new AbortController()
    void getWaveform(job.id, request.signal)
      .then((data) => { if (!request.signal.aborted) setWaveform(data) })
      .catch(() => { if (!request.signal.aborted) setWaveformFailed(true) })
    return () => request.abort()
  }, [job.id])

  useEffect(() => {
    if (!playing) return
    let frame: number
    function track() {
      const player = audio.current
      if (!player || player.paused) return
      if (preview === 'selection' && end !== null && player.currentTime >= end) {
        player.pause()
        setPosition(end)
        return
      }
      setPosition(player.currentTime)
      frame = window.requestAnimationFrame(track)
    }
    frame = window.requestAnimationFrame(track)
    return () => window.cancelAnimationFrame(frame)
  }, [end, playing, preview])

  function stopPreview() {
    audio.current?.pause()
    setPlaying(false)
  }

  function changeBoundary(side: 'start' | 'end', value: string) {
    stopPreview()
    setExportError(null)
    if (side === 'start') setStartText(value)
    else setEndText(value)
  }

  function dragBoundary(side: 'start' | 'end', value: number) {
    const bound = side === 'start'
      ? Math.min(value, Math.max(0, (end ?? duration) - MIN_CLIP))
      : Math.max(value, (start ?? 0) + MIN_CLIP)
    changeBoundary(side, formatTime(Math.min(duration, bound)))
  }

  function reset() {
    stopPreview()
    setStartText('0:00.000')
    setEndText(null)
    setFade(false)
    setExportError(null)
  }

  function seek(time: number) {
    const player = audio.current
    const next = Math.min(duration, Math.max(0, time))
    if (player && player.readyState > 0) player.currentTime = next
    if (preview === 'selection' && (start === null || end === null || next < start || next >= end)) {
      stopPreview()
      setPreview('audio')
    }
    setPosition(next)
  }

  async function togglePreview(mode: 'audio' | 'selection') {
    const player = audio.current
    if (!player || !duration || (mode === 'selection' && !valid)) return
    if (!player.paused && preview === mode) {
      stopPreview()
      return
    }
    try {
      setPreview(mode)
      const next = mode === 'selection' ? start ?? 0 : position >= duration ? 0 : position
      player.currentTime = next
      setPosition(next)
      player.playbackRate = speed
      await player.play()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setPreviewError('No se pudo reproducir la selección.')
    }
  }

  async function exportClip() {
    if (!valid || start === null || end === null || saving) return
    const limit = Math.min(end, duration)
    stopPreview()
    setExportError(null)
    setSaving(true)
    try {
      const result = await createClip(job.id, start, limit, format, fade)
      setDownload({ selection, url: result.download_url })
    } catch (cause) {
      const detail = isAxiosError(cause) ? cause.response?.data?.detail : null
      setExportError(typeof detail === 'string' ? detail : 'No se pudo generar el recorte.')
    } finally {
      setSaving(false)
    }
  }

  const percentage = (seconds: number) => duration > 0 ? Math.min(100, Math.max(0, seconds / duration * 100)) : 0
  const left = percentage(start ?? 0)
  const right = percentage(end ?? duration)

  return (
    <section ref={editor} tabIndex={-1} className="audio-editor" aria-labelledby="audio-editor-title">
      <div className="audio-editor-content">
        <header className="upload-header audio-editor-heading">
          <div><h2 id="audio-editor-title"><Scissors size={21} aria-hidden="true" /> Editar audio</h2>
            <p className="muted" title={job.filename}>{job.filename}</p></div>
          <button type="button" className="upload-close" aria-label="Cerrar editor"
            onClick={() => { stopPreview(); onClose(position) }}><X size={22} aria-hidden="true" /></button>
        </header>

        <audio ref={audio} src={preferOriginal ? job.audio_url : `${job.audio_url}?normalized=true`}
          preload="metadata" onPlay={() => { setPreviewError(null); setPlaying(true) }}
          onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
          onTimeUpdate={(event) => {
            const player = event.currentTarget
            if (preview === 'selection' && !player.paused && end !== null && player.currentTime >= end) {
              player.pause()
              setPosition(end)
            }
          }}
          onLoadedMetadata={(event) => {
            setPreviewError(null)
            event.currentTarget.currentTime = Math.min(position, event.currentTarget.duration)
            event.currentTarget.playbackRate = speed
          }}
          onError={() => {
            if (!preferOriginal) setPreferOriginal(true)
            else setPreviewError('No se pudo cargar el audio para la vista previa.')
          }} />

        <div className="audio-editor-wave">
          <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 50h600" className="clip-wave-base" />
            {wavePath && <path d={wavePath} className="clip-wave-peaks" />}
          </svg>
          <div className="clip-scrub" aria-hidden="true"
            onPointerDown={(event) => {
              if (!duration || event.button !== 0) return
              const bounds = event.currentTarget.getBoundingClientRect()
              seek((event.clientX - bounds.left) / bounds.width * duration)
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              const bounds = event.currentTarget.getBoundingClientRect()
              seek((event.clientX - bounds.left) / bounds.width * duration)
            }} />
          {valid && <span className="clip-selection" style={{ left: `${left}%`, right: `${100 - right}%` }} />}
          <span className="clip-playhead" style={{ left: `${percentage(position)}%` }} />
          <input className="clip-handle clip-handle-start" type="range" min={0} max={duration}
            step={0.001} value={Math.min(start ?? 0, duration)} disabled={!duration || saving}
            aria-label="Arrastrar inicio" aria-valuetext={formatTime(start ?? 0)}
            onChange={(event) => dragBoundary('start', Number(event.target.value))} />
          <input className="clip-handle clip-handle-end" type="range" min={0} max={duration}
            step={0.001} value={Math.min(end ?? duration, duration)} disabled={!duration || saving}
            aria-label="Arrastrar fin" aria-valuetext={formatTime(end ?? duration)}
            onChange={(event) => dragBoundary('end', Number(event.target.value))} />
          {!peaks && <span className="clip-wave-message" role="status">
            {waveformFailed ? 'Forma de onda no disponible' : 'Cargando forma de onda…'}
          </span>}
        </div>
        <div className="clip-scale" aria-hidden="true">
          <span>0:00</span><span>{formatTime(duration)}</span>
        </div>
        <div className="clip-transport">
          <button className="btn" type="button" onClick={() => void togglePreview('audio')} disabled={!duration || saving}>
            {playing && preview === 'audio' ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {playing && preview === 'audio' ? 'Pausar audio' : 'Reproducir audio'}
          </button>
          <input type="range" min={0} max={duration} step={0.01} value={Math.min(position, duration)}
            aria-label="Posición del audio" aria-valuetext={formatTime(position)}
            disabled={!duration || saving} onChange={(event) => seek(Number(event.target.value))} />
          <span>{formatTime(position)}</span>
          <select aria-label="Velocidad de reproducción" value={speed} onChange={(event) => {
            const value = Number(event.target.value)
            setSpeed(value)
            if (audio.current) audio.current.playbackRate = value
          }}>
            {[0.75, 1, 1.25, 1.5, 2, 3].map((value) => <option key={value} value={value}>{value}×</option>)}
          </select>
        </div>

        <div className="clip-fields">
          <label>Inicio<input value={startText} disabled={saving} aria-description="Minutos y segundos. Por ejemplo, 1:25.500."
            onChange={(event) => changeBoundary('start', event.target.value)} /></label>
          <label>Fin<input value={endText ?? formatTime(duration)} disabled={saving} aria-description="Minutos y segundos. Por ejemplo, 1:25.500."
            onChange={(event) => changeBoundary('end', event.target.value)} /></label>
          <label>Formato<select value={format} disabled={saving}
            onChange={(event) => setFormat(event.target.value === 'wav' ? 'wav' : 'mp3')}>
            <option value="mp3">MP3</option><option value="wav">WAV</option>
          </select></label>
          <label className="clip-fade"><input type="checkbox" checked={fade} disabled={saving}
            onChange={(event) => setFade(event.target.checked)} /> Fundidos al exportar</label>
        </div>
        {!valid && duration > 0 && <p className="upload-error" role="status">
          Elige un tramo válido de al menos 0,05 segundos dentro del audio.
        </p>}
        {previewError && <p className="upload-error" role="alert">{previewError}</p>}
        {exportError && <p className="upload-error" role="alert">{exportError}</p>}

        <footer className="clip-actions">
          <button className="btn" type="button" onClick={() => void togglePreview('selection')} disabled={!valid || saving}>
            {playing && preview === 'selection' ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {playing && preview === 'selection' ? 'Pausar selección' : 'Previsualizar recorte'}
          </button>
          <button className="btn" type="button" onClick={reset} disabled={saving}>
            <RotateCcw size={16} aria-hidden="true" /> Restablecer
          </button>
          {readyDownload ? (
            <a className="upload-primary clip-export" href={readyDownload} download>
              <Download size={16} aria-hidden="true" /> Descargar recorte
            </a>
          ) : (
            <button className="upload-primary clip-export" type="button" onClick={() => void exportClip()}
              disabled={!valid || saving}>
              {saving ? 'Generando…' : 'Generar recorte'}
            </button>
          )}
        </footer>
      </div>
    </section>
  )
}

function formatTime(seconds: number) {
  const milliseconds = Math.round(seconds * 1000)
  const minutes = Math.floor(milliseconds / 60000)
  return `${minutes}:${((milliseconds % 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

function parseTime(value: string): number | null {
  const text = value.trim().replace(',', '.')
  if (!/^([0-9]+:){0,2}[0-9]+(\.[0-9]{1,3})?$/.test(text)) return null
  const parts = text.split(':').map(Number)
  if (parts.length > 1 && parts.at(-1)! >= 60) return null
  if (parts.length === 3 && parts[1] >= 60) return null
  const time = parts.reduce((total, part) => total * 60 + part)
  return Number.isFinite(time) ? time : null
}
