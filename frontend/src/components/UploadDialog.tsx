import { useRef, useState } from 'react'
import { ChevronDown, FileAudio, FolderOpen, Loader2, Upload, X } from 'lucide-react'
import { MODEL_LABELS, type Client, type TranscriptionModel } from '../api'

const FORMATS = ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'wma', 'opus', 'aif', 'aiff', 'm4b',
  'mp4', 'mov', 'webm', 'mkv', 'avi', 'mpeg', 'mpg', 'wmv', 'm4v']
const MODELS: { id: TranscriptionModel; note: string }[] = [
  { id: 'small', note: 'Prioriza la velocidad' },
  { id: 'medium', note: 'Equilibra velocidad y precisión' },
  { id: 'large-v3', note: 'Prioriza la precisión' },
]

type Props = {
  clients: Client[]
  defaultClientIds: string[]
  onUpload: (
    file: File,
    model: TranscriptionModel,
    clientIds: string[] | undefined,
    voiceFilter: boolean,
    onProgress: (pct: number) => void,
  ) => Promise<void>
}

export function UploadDialog({ clients, defaultClientIds, onUpload }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const clientPicker = useRef<HTMLDetailsElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [model, setModel] = useState<TranscriptionModel>('small')
  const [voiceFilter, setVoiceFilter] = useState(false)
  const [clientSelection, setClientSelection] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const clientIds = clientSelection ?? defaultClientIds
  const selectedClients = clients.filter(({ id }) => clientIds.includes(id))
  const clientPickerText = selectedClients.length > 1
    ? String(selectedClients.length) + ' clientes seleccionados'
    : selectedClients[0]?.name ?? 'Seleccionar clientes'

  function toggleClient(id: string, checked: boolean) {
    setClientSelection((current) => {
      const selected = current ?? defaultClientIds
      return checked ? [...selected, id] : selected.filter((value) => value !== id)
    })
  }

  function selectFiles(selection: FileList | null) {
    if (!selection?.length) return
    const chosen = Array.from(selection)
    if (chosen.length > 2) {
      setError('Elige hasta dos archivos por subida.')
      return
    }
    for (const file of chosen) {
      const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
      if (!file.size || !file.name.includes('.') || !FORMATS.includes(extension)) {
        setError(!file.size ? `«${file.name}» está vacío.` : `El formato de «${file.name}» no está admitido.`)
        return
      }
    }
    setFiles(chosen)
    setError(null)
  }

  async function submit() {
    if (!files.length || uploading) return
    setUploading(true)
    setProgress(files.map(() => 0))
    setError(null)
    const results = await Promise.allSettled(files.map((file, index) =>
      onUpload(file, model, clients.length ? clientIds : undefined, voiceFilter,
        (value) => setProgress((current) => current.map((pct, i) => i === index ? value : pct))),
    ))
    const failed = files.filter((_, index) => results[index].status === 'rejected')
    setFiles(failed)
    setUploading(false)
    if (!failed.length) {
      dialog.current?.close()
      return
    }
    setError(results.flatMap((result, index) => {
      if (result.status === 'fulfilled') return []
      const detail: unknown = result.reason?.response?.data?.detail
      return [`${files[index].name}: ${typeof detail === 'string' ? detail : 'No se pudo subir.'}`]
    }).join(' '))
  }

  return (
    <>
      <button type="button" className="upload-primary upload-trigger" aria-label="Nueva transcripción"
        onClick={() => dialog.current?.showModal()}>
        <Upload size={18} aria-hidden="true" />
        <span className="upload-trigger-full">Nueva transcripción</span>
        <span className="upload-trigger-short">Subir audio</span>
      </button>
      <dialog ref={dialog} className="upload-dialog" aria-labelledby="upload-title"
        onCancel={(event) => {
          if (uploading) {
            event.preventDefault()
          } else if (clientPicker.current?.open) {
            event.preventDefault()
            clientPicker.current.open = false
            clientPicker.current.querySelector('summary')?.focus()
          }
        }}
        onClose={() => {
          setDragging(false)
          setError(null)
          if (clientPicker.current) clientPicker.current.open = false
        }}>
        <form className="upload-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <header className="upload-header">
            <h2 id="upload-title">Nueva transcripción</h2>
            <button type="button" className="upload-close" aria-label="Cerrar" disabled={uploading}
              onClick={() => dialog.current?.close()}><X size={22} /></button>
          </header>

          <section className={`upload-zone${dragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(!uploading) }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
            }}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              if (!uploading) selectFiles(event.dataTransfer.files)
            }}>
            <input ref={input} type="file" multiple hidden disabled={uploading}
              accept={FORMATS.map((extension) => `.${extension}`).join(',')}
              onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} />
            <span className="upload-zone-icon"><FileAudio size={24} /></span>
            <strong>{files.length ? `${files.length} ${files.length === 1 ? 'archivo seleccionado' : 'archivos seleccionados'}` : 'Arrastra hasta dos audios o videos aquí'}</strong>
            {files.length ? (
              <ul className="upload-file-list">
                {files.map((file, index) => <li key={index}>
                  {file.name}{uploading && <strong> {progress[index] ?? 0}%</strong>}
                </li>)}
              </ul>
            ) : <p>{FORMATS.map((extension) => extension.toUpperCase()).join(', ')}</p>}
            <button type="button" className="upload-browse" disabled={uploading}
              onClick={() => input.current?.click()}>
              <FolderOpen size={16} /> {files.length ? 'Cambiar archivos' : 'Elegir archivos'}
            </button>
          </section>

          <fieldset className="upload-modes" disabled={uploading}>
            <legend>Clientes para buscar menciones</legend>
            <details ref={clientPicker} className="upload-client-picker">
              <summary>
                <span>{clientPickerText}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </summary>
              {clients.length ? (
                <div className="upload-clients">
                  {clients.map(({ id, name }) => (
                    <label className="upload-model upload-client" key={id}>
                      <input type="checkbox" checked={clientIds.includes(id)}
                        onChange={(event) => toggleClient(id, event.target.checked)} />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              ) : <p className="upload-client-empty muted">Catálogo de clientes no disponible.</p>}
            </details>
            {files.length > 1 && <p className="upload-clients-note muted">La selección se aplica a ambos archivos.</p>}
          </fieldset>

          <fieldset className="upload-modes" disabled={uploading}>
            <legend>Modelo de transcripción</legend>
            <div className="upload-models">
              {MODELS.map(({ id, note }) => (
                <label className="upload-model" key={id}>
                  <input type="radio" name="model" value={id} checked={model === id}
                    onChange={() => setModel(id)} />
                  <span><strong>{MODEL_LABELS[id]}</strong><small>{note}</small></span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="upload-model">
            <input type="checkbox" checked={voiceFilter} disabled={uploading}
              onChange={(event) => setVoiceFilter(event.target.checked)} />
            <span><strong>Reducir música de fondo</strong><small>Prioriza las voces al transcribir.</small></span>
          </label>

          {error && <p className="upload-error" role="alert">{error}</p>}
          <button type="submit" className="upload-primary" disabled={!files.length || uploading}>
            {uploading ? <><Loader2 className="spin" size={18} /> Subiendo…</> : 'Iniciar transcripción'}
          </button>
        </form>
      </dialog>
    </>
  )
}
