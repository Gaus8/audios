import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle, X } from 'lucide-react'
import { loadLibrary, type JobListItem, type Library } from '../api'
import { AppLink } from '../navigation'

type Notice = { id: number; title: string; filename: string; href?: string }
type UploadedFile = Pick<JobListItem, 'id' | 'filename'>

export function useLibrary() {
  const playChime = useNotificationSound()
  const [library, setLibrary] = useState<Library>({ jobs: [], folders: [], clients: [], default_client_ids: [] })
  const [connectionError, setConnectionError] = useState(false)
  const [notices, setNotices] = useState<Notice[]>([])
  const nextNoticeId = useRef(0)
  const processingIds = useRef(new Set<string>())
  const pendingRefresh = useRef<AbortController | null>(null)
  const uploads = useRef<BroadcastChannel | null>(null)

  const notify = useCallback((notice: Omit<Notice, 'id'>) => {
    const id = ++nextNoticeId.current
    setNotices((previous) => [...previous.slice(-2), { ...notice, id }])
    playChime()
  }, [playChime])

  const dismissNotice = useCallback((id: number) => {
    setNotices((previous) => previous.filter((notice) => notice.id !== id))
  }, [])

  const refresh = useCallback(async (force = true) => {
    if (pendingRefresh.current && !force) return
    pendingRefresh.current?.abort()
    const request = new AbortController()
    pendingRefresh.current = request
    try {
      const data = await loadLibrary(request.signal)
      if (request.signal.aborted) return
      for (const item of data.jobs) {
        if (item.status === 'done' && processingIds.current.has(item.id)) {
          notify({ title: 'Transcripción lista', filename: item.filename, href: `/${item.id}` })
        }
      }
      processingIds.current = new Set(data.jobs.filter((job) => job.status === 'processing').map((job) => job.id))
      setLibrary(data)
      setConnectionError(false)
    } catch {
      if (!request.signal.aborted) setConnectionError(true)
    } finally {
      if (pendingRefresh.current === request) pendingRefresh.current = null
    }
  }, [notify])

  const observeUpload = useCallback((file: UploadedFile) => {
    processingIds.current.add(file.id)
    void refresh()
  }, [refresh])

  const reportUpload = useCallback((file: UploadedFile) => {
    const info = { id: file.id, filename: file.filename }
    observeUpload(info)
    uploads.current?.postMessage(info)
  }, [observeUpload])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(false), 3000)
    const channel = typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel('transcriptor.uploads')
    uploads.current = channel
    channel?.addEventListener('message', (event: MessageEvent<UploadedFile>) => {
      const file = event.data
      if (file && /^[a-f0-9]{12}$/.test(file.id) && typeof file.filename === 'string') observeUpload(file)
    })
    return () => {
      window.clearInterval(timer)
      pendingRefresh.current?.abort()
      channel?.close()
      uploads.current = null
    }
  }, [observeUpload, refresh])

  return { library, setLibrary, connectionError, notices, dismissNotice, refresh, reportUpload }
}

function useNotificationSound() {
  const context = useRef<AudioContext | null>(null)
  const lastChime = useRef(-Infinity)

  useEffect(() => {
    function unlock() {
      if (typeof AudioContext === 'undefined') return
      try {
        const audio = context.current ?? new AudioContext()
        context.current = audio
        if (audio.state !== 'running') void audio.resume().catch(() => {})
      } catch {
        // Las notificaciones visuales siguen disponibles.
      }
    }

    window.addEventListener('pointerup', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('pointerup', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      const audio = context.current
      context.current = null
      if (audio && audio.state !== 'closed') void audio.close().catch(() => {})
    }
  }, [])

  return useCallback(() => {
    const audio = context.current
    if (!audio || audio.state !== 'running' || document.visibilityState !== 'visible') return
    if (performance.now() - lastChime.current < 350) return
    lastChime.current = performance.now()

    const start = audio.currentTime
    for (const [index, frequency] of [660, 880].entries()) {
      const time = start + index * 0.11
      const note = audio.createOscillator()
      const volume = audio.createGain()
      note.frequency.value = frequency
      volume.gain.setValueAtTime(0, time)
      volume.gain.linearRampToValueAtTime(0.04, time + 0.015)
      volume.gain.linearRampToValueAtTime(0, time + 0.14)
      note.connect(volume).connect(audio.destination)
      note.onended = () => { note.disconnect(); volume.disconnect() }
      note.start(time)
      note.stop(time + 0.15)
    }
  }, [])
}

export function LibraryNotifications({ notices, onDismiss }: { notices: Notice[]; onDismiss: (id: number) => void }) {
  return (
    <div className="library-notices" aria-label="Notificaciones">
      {notices.map((notice) => <UploadNotice key={notice.id} notice={notice} onDismiss={onDismiss} />)}
    </div>
  )
}

function UploadNotice({ notice, onDismiss }: { notice: Notice; onDismiss: (id: number) => void }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (hovered || focused) return
    const timer = window.setTimeout(() => onDismiss(notice.id), 6500)
    return () => window.clearTimeout(timer)
  }, [notice.id, onDismiss, hovered, focused])

  return (
    <div className="library-notice" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}>
      <CheckCircle size={19} aria-hidden="true" />
      <div>
        <span role="status"><strong>{notice.title}</strong><span>{notice.filename}</span></span>
        {notice.href && <AppLink href={notice.href} onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onDismiss(notice.id)
        }}>Abrir transcripción</AppLink>}
      </div>
      <button type="button" aria-label="Cerrar notificación" onClick={() => onDismiss(notice.id)}>
        <X size={17} aria-hidden="true" />
      </button>
    </div>
  )
}
