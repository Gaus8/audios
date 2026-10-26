import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'

type Props = {
  audioUrl?: string
  seekTo?: number | null
  onTimeUpdate: (t: number) => void
}

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3]

export function Player({ audioUrl, seekTo, onTimeUpdate }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.pause()
    el.load()
    setPlaying(false)
    setCurrent(0)
  }, [audioUrl])

  useEffect(() => {
    if (seekTo == null || !audioRef.current) return
    audioRef.current.currentTime = seekTo
    setCurrent(seekTo)
    onTimeUpdate(seekTo)
  }, [seekTo, onTimeUpdate])

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed
  }, [speed])

  if (!audioUrl) return null

  return (
    <div className="player">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime
          setCurrent(t)
          onTimeUpdate(t)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />

      <button
        type="button"
        className="play-btn"
        onClick={() => {
          const el = audioRef.current
          if (!el) return
          if (el.paused) void el.play()
          else el.pause()
        }}
      >
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>

      <input
        className="seek"
        type="range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={Math.min(current, duration || 0)}
        onChange={(e) => {
          const t = Number(e.target.value)
          if (audioRef.current) audioRef.current.currentTime = t
          setCurrent(t)
          onTimeUpdate(t)
        }}
      />

      <span className="time">
        {fmt(current)} / {fmt(duration)}
      </span>

      <div className="speeds">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className={speed === s ? 'active' : ''}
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
