import { useSyncExternalStore } from 'react'
import { JobLibrary } from './components/JobLibrary'
import { LibraryNotifications, useLibrary } from './components/LibraryNotifications'
import { TranscriptPage } from './components/TranscriptPage'
import { AppLink } from './navigation'

function subscribeToPath(listener: () => void) {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

function getPath() {
  return window.location.pathname.replace(/\/$/, '')
}

export default function App() {
  const path = useSyncExternalStore(subscribeToPath, getPath)
  const jobId = /^\/([a-f0-9]{12})$/.exec(path)?.[1]
  const library = useLibrary()
  return (
    <>
      <LibraryNotifications notices={library.notices} onDismiss={library.dismissNotice} />
      {jobId ? <TranscriptPage key={jobId} jobId={jobId} /> : path ? (
        <main className="empty"><h1>Página no encontrada</h1><AppLink href="/">Volver a archivos</AppLink></main>
      ) : <JobLibrary {...library} />}
    </>
  )
}
