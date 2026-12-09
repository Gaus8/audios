import { useEffect, useRef, useState } from 'react'
import { Loader2, Pause, Play } from 'lucide-react'

type Props = {
  audioUrl?: string
  seekTo?: { time: number } | null
  onTimeUpdate: (t: number) => void
}

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3]

export function Player({ audioUrl, seekTo, onTimeUpdate }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const draggingRef = useRef(false)
  const lastSentRef = useRef(0)
  const [useFallback, setUseFallback] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const audio = audioRef.current
    if (!seekTo || !audio || !duration || error) return
    audio.currentTime = Math.min(seekTo.time, duration)
  }, [seekTo, duration, error])

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed
  }, [speed])

  if (!audioUrl) return null
  const source = useFallback ? `${audioUrl}?normalized=true` : audioUrl
  const loading = !duration && !error

  function commitSeek(t: number) {
    const el = audioRef.current
    if (!el || !Number.isFinite(t)) return
    try {
      el.currentTime = t
    } catch {
      return
    }
    setCurrent(t)
    onTimeUpdate(t)
  }

  function emitTime(t: number, force = false) {
    setCurrent(t)
    const now = performance.now()
    if (force || now - lastSentRef.current > 250) {
      lastSentRef.current = now
      onTimeUpdate(t)
    }
  }

  return (
    <div className="player">
        <audio
          ref={audioRef}
          src={source}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const value = e.currentTarget.duration
            setDuration(Number.isFinite(value) ? value : 0)
            e.currentTarget.playbackRate = speed
          }}
          onError={() => {
            setPlaying(false)
            setDuration(0)
            if (!useFallback) setUseFallback(true)
            else setError('No se pudo cargar el audio.')
          }}
          onTimeUpdate={(e) => {
            if (draggingRef.current) return
            emitTime(e.currentTarget.currentTime)
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onSeeked={(e) => emitTime(e.currentTarget.currentTime, true)}
        />

      <button
        type="button"
        className="play-btn"
        disabled={!!error}
        aria-label={playing ? 'Pausar audio' : 'Reproducir audio'}
        onClick={() => {
          const el = audioRef.current
          if (!el) return
          if (el.paused) {
            void el.play().catch((cause: unknown) => {
              if (cause instanceof DOMException && cause.name === 'AbortError') return
              if (!useFallback && el.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) setUseFallback(true)
              else setError('No se pudo iniciar la reproducción.')
            })
          }
          else el.pause()
        }}
      >
        {loading ? <Loader2 className="spin" size={18} /> : playing ? <Pause size={18} /> : <Play size={18} />}
      </button>

      <input
        className="seek"
        type="range"
        min={0}
        max={duration || 0}
        step={0.25}
        disabled={!duration || !!error}
        aria-label="Posición del audio"
        value={Math.min(current, duration || 0)}
        onPointerDown={() => {
          draggingRef.current = true
        }}
        onPointerUp={(e) => {
          draggingRef.current = false
          commitSeek(Number(e.currentTarget.value))
        }}
        onPointerCancel={() => {
          draggingRef.current = false
          setCurrent(audioRef.current?.currentTime ?? 0)
        }}
        onChange={(e) => {
          const t = Number(e.target.value)
          setCurrent(t)
          // Mientras arrastras solo movemos la UI; el salto real es al soltar
          if (!draggingRef.current) commitSeek(t)
        }}
      />

      <span className="time" role={error ? 'alert' : undefined}>
        {error ?? (loading ? 'Cargando…' : `${fmt(current)} / ${fmt(duration)}`)}
      </span>

      <div className="speeds">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className={speed === s ? 'active' : ''}
            aria-pressed={speed === s}
            disabled={!!error}
            onClick={() => setSpeed(s)}
          >
            {s}x
          </button>
        ))}
      </div>
    </div>
  )
}

function fmt(sec: number) {
  if (!sec || Number.isNaN(sec)) return '0:00'
  const s = Math.floor(sec)
  const m = Math.floor(s / 60)
  const r = s % 60
  const h = Math.floor(m / 60)
  if (h > 0) return `${h}:${(m % 60).toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`
  return `${m}:${r.toString().padStart(2, '0')}`
}
