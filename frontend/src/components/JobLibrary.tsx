import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { Archive, Eye, FileAudio, Folder, FolderInput, FolderPlus, LayoutGrid, List, Menu, Search, Trash2, X } from 'lucide-react'
import { createFolder, deleteJob, MODEL_LABELS, moveFiles, transcribeFile, type JobListItem, type TranscriptionModel } from '../api'
import { JobStatus, formatDuration, formatUploadDate } from './jobDisplay'
import { UploadDialog } from './UploadDialog'
import type { useLibrary } from './LibraryNotifications'
import { AppLink } from '../navigation'
import { DeleteConfirmation } from './DeleteConfirmation'

const ALL = 'all'
const UNFILED = 'unfiled'
const VIEW_KEY = 'transcriptor.library.view'

type Props = Pick<ReturnType<typeof useLibrary>, 'library' | 'setLibrary' | 'connectionError' | 'refresh' | 'reportUpload'>

export function JobLibrary({ library, setLibrary, connectionError, refresh, reportUpload }: Props) {
  const { jobs, folders, clients = [], default_client_ids } = library
  const [location, setLocation] = useState(ALL)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [view, setView] = useState<'table' | 'cards'>(() => localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'table')
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [destination, setDestination] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [fileToDelete, setFileToDelete] = useState<JobListItem | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 680px)')
    function closeOnDesktop() {
      if (!mobile.matches) setMenuOpen(false)
    }
    mobile.addEventListener('change', closeOnDesktop)
    return () => mobile.removeEventListener('change', closeOnDesktop)
  }, [])

  function closeMobileMenu() {
    if (!menuOpen) return
    setMenuOpen(false)
    menuButton.current?.focus()
  }

  function openLocation(id: string) {
    closeMobileMenu()
    setLocation(id)
    setSearch('')
    setSelected(new Set())
    setDestination('')
    setError(null)
  }

  function changeView(next: 'table' | 'cards') {
    setView(next)
    localStorage.setItem(VIEW_KEY, next)
    closeMobileMenu()
  }

  async function addFolder() {
    if (!draft?.trim() || saving) return
    setSaving(true)
    setError(null)
    try {
      const folder = await createFolder(draft.trim())
      setLibrary((current) => ({ ...current, folders: [...current.folders.filter((item) => item.id !== folder.id), folder] }))
      setDraft(null)
      openLocation(folder.id)
      void refresh()
    } catch (cause) {
      setError(apiError(cause, 'No se pudo crear la carpeta.'))
    } finally {
      setSaving(false)
    }
  }

  async function moveSelection() {
    if (!destination || !selectedIds.length || saving) return
    setSaving(true)
    setError(null)
    try {
      await moveFiles(selectedIds, destination === UNFILED ? null : destination)
      setSelected(new Set())
      setDestination('')
      await refresh()
    } catch (cause) {
      setError(apiError(cause, 'No se pudieron mover los archivos.'))
    } finally {
      setSaving(false)
    }
  }

  async function removeFile(item: JobListItem) {
    if (deletingId || saving) return
    setFileToDelete(null)
    setDeletingId(item.id)
    setError(null)
    try {
      await deleteJob(item.id)
      setSelected((previous) => new Set([...previous].filter((id) => id !== item.id)))
      setLibrary((current) => ({ ...current, jobs: current.jobs.filter((job) => job.id !== item.id) }))
    } catch (cause) {
      setError(apiError(cause, 'No se pudo eliminar el archivo.'))
    } finally {
      await refresh()
      setDeletingId(null)
    }
  }

  async function upload(
    file: File,
    model: TranscriptionModel,
    clientIds: string[] | undefined,
    voiceFilter: boolean,
    onProgress: (pct: number) => void,
  ) {
    const result = await transcribeFile(file, model, onProgress, currentFolder?.id, clientIds, voiceFilter)
    reportUpload(result)
  }

  function toggleFile(id: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectedIds = jobs.filter((job) => selected.has(job.id)).map((job) => job.id)
  const currentFolder = folders.find((folder) => folder.id === location)
  const folderNames = new Map(folders.map((folder) => [folder.id, folder.name]))
  const term = search.trim().toLocaleLowerCase()
  const visible = jobs.filter((job) => (
    (location === ALL || (location === UNFILED ? !job.folder_id : job.folder_id === location))
    && job.filename.toLocaleLowerCase().includes(term)
  ))
  const title = location === ALL ? 'Archivos' : location === UNFILED ? 'Sin carpeta' : currentFolder?.name ?? 'Carpeta'
  const emptyText = term ? 'No se encontraron archivos con ese nombre.' : 'Aún no hay archivos aquí.'
  const navigation = [
    { id: ALL, name: 'Todos los archivos', Icon: Archive },
    { id: UNFILED, name: 'Sin carpeta', Icon: FileAudio },
  ]

  return (
    <div className="page library-page">
      <DeleteConfirmation filename={fileToDelete?.filename ?? null} onCancel={() => setFileToDelete(null)}
        onConfirm={() => { if (fileToDelete) void removeFile(fileToDelete) }} />
      <div className={`library-navigation${menuOpen ? ' is-open' : ''}`}>
        <header className="app-header library-header">
          <div className="library-brand">
            <button type="button" ref={menuButton} className="btn library-menu-toggle"
              aria-label={menuOpen ? 'Cerrar menú de la biblioteca' : 'Abrir menú de la biblioteca'}
              aria-expanded={menuOpen} aria-controls="library-sidebar"
              onClick={() => setMenuOpen((open) => !open)}
              onKeyDown={(event) => { if (event.key === 'Escape') closeMobileMenu() }}>
              {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
            <div className="brand">Transcriptor</div>
          </div>
          <UploadDialog clients={clients} defaultClientIds={default_client_ids ?? []} onUpload={upload} />
        </header>

        <aside id="library-sidebar" className="library-sidebar"
          aria-label="Opciones de la biblioteca"
          onKeyDown={(event) => { if (event.key === 'Escape') closeMobileMenu() }}>
          <nav aria-label="Biblioteca">
            <h2>Biblioteca</h2>
            {navigation.map(({ id, name, Icon }) => (
              <button key={id} type="button" aria-current={location === id ? 'page' : undefined}
                onClick={() => openLocation(id)}><Icon size={18} aria-hidden="true" /> {name}</button>
            ))}
          </nav>

          <nav aria-label="Carpetas">
            <div className="folder-heading">
              <h2>Carpetas</h2>
              <button type="button" className="folder-add" title="Crear carpeta" aria-label="Crear carpeta"
                aria-expanded={draft !== null} onClick={() => setDraft(draft === null ? '' : null)}>
                <FolderPlus size={19} aria-hidden="true" />
              </button>
            </div>
            {draft !== null && (
              <form className="folder-form" onSubmit={(event) => { event.preventDefault(); void addFolder() }}>
                <input aria-label="Nombre de la carpeta" placeholder="Nombre de la carpeta" maxLength={60}
                  value={draft} onChange={(event) => setDraft(event.target.value)} />
                <button type="submit" disabled={saving || !draft.trim()}>Crear</button>
              </form>
            )}
            {folders.map((folder) => (
              <button key={folder.id} type="button" aria-current={location === folder.id ? 'page' : undefined}
                onClick={() => openLocation(folder.id)}>
                <Folder size={18} aria-hidden="true" /><span>{folder.name}</span>
              </button>
            ))}
            {!folders.length && draft === null && <p className="muted folder-empty">Aún no hay carpetas.</p>}
          </nav>

          <fieldset className="library-views">
            <legend>Vista</legend>
            <button type="button" aria-pressed={view === 'table'} onClick={() => changeView('table')}>
              <List size={17} aria-hidden="true" /> Tabla
            </button>
            <button type="button" aria-pressed={view === 'cards'} onClick={() => changeView('cards')}>
              <LayoutGrid size={16} aria-hidden="true" /> Tarjetas
            </button>
          </fieldset>
        </aside>
      </div>

        <main className="job-library" aria-labelledby="job-library-title" inert={menuOpen}>
          <div className="library-heading">
            <h1 id="job-library-title">{title}</h1>
            <label className="search library-search">
              <Search size={16} aria-hidden="true" />
              <span className="visually-hidden">Buscar archivos</span>
              <input value={search} onChange={(event) => {
                setSearch(event.target.value)
                setSelected(new Set())
              }} placeholder="Buscar archivos…" />
            </label>
          </div>
          {connectionError && <p className="library-error" role="alert">No se pudo conectar con el backend.</p>}
          {error && <p className="library-error" role="alert">{error}</p>}

          {selectedIds.length > 0 && (
            <form className="library-move" onSubmit={(event) => { event.preventDefault(); void moveSelection() }}>
              <span>{selectedIds.length} {selectedIds.length === 1 ? 'seleccionado' : 'seleccionados'}</span>
              <select aria-label="Carpeta de destino" value={destination}
                onChange={(event) => setDestination(event.target.value)} disabled={saving}>
                <option value="">Elegir destino</option>
                {location !== UNFILED && <option value={UNFILED}>Sin carpeta</option>}
                {folders.filter((folder) => folder.id !== location).map((folder) => (
                  <option key={folder.id} value={folder.id}>{folder.name}</option>
                ))}
              </select>
              <button className="btn" type="submit" disabled={saving || !!deletingId || !destination}>
                <FolderInput size={16} aria-hidden="true" /> Mover
              </button>
            </form>
          )}

          {!visible.length ? <p className="library-empty muted">{emptyText}</p> : view === 'table' ? (
            <div className="job-table-frame" role="region" aria-label="Tabla de archivos" tabIndex={0}>
              <table className="job-table" role="table">
                <thead role="rowgroup"><tr role="row">
                  <th scope="col"><span className="visually-hidden">Seleccionar</span></th>
                  <th scope="col">Nombre</th>
                  <th scope="col">Subido</th>
                  <th scope="col">Duración</th>
                  <th scope="col">Modo</th>
                  <th scope="col">Estado</th>
                  <th scope="col"><span className="visually-hidden">Acciones</span></th>
                </tr></thead>
                <tbody role="rowgroup">
                  {visible.map((item) => (
                    <tr key={item.id} role="row">
                      <td role="cell" className="job-select-cell"><FileSelection item={item} checked={selected.has(item.id)} onToggle={toggleFile} /></td>
                      <td role="cell" className="job-name-cell"><FileName item={item} folder={location === ALL ? folderNames.get(item.folder_id ?? '') : undefined} /></td>
                      <td role="cell" className="job-nowrap job-date-cell"><span className="job-mobile-label" aria-hidden="true">Subido</span>{formatUploadDate(item.created_at)}</td>
                      <td role="cell" className="job-nowrap"><span className="job-mobile-label" aria-hidden="true">Duración</span>{formatDuration(item.duration)}</td>
                      <td role="cell"><span className="job-mobile-label" aria-hidden="true">Modo</span><ModelBadge model={item.model} /></td>
                      <td role="cell" className="job-status-cell"><JobStatus job={item} /></td>
                      <td role="cell" className="job-actions-cell">
                        <FileActions item={item} disabled={!!deletingId || saving} onDelete={setFileToDelete} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="library-cards">
              {visible.map((item) => (
                <li className="library-card" key={item.id}>
                  <div className="library-card-heading">
                    <FileSelection item={item} checked={selected.has(item.id)} onToggle={toggleFile} />
                    <FileName item={item} folder={location === ALL ? folderNames.get(item.folder_id ?? '') : undefined} />
                    <FileActions item={item} disabled={!!deletingId || saving} onDelete={setFileToDelete} />
                  </div>
                  <dl>
                    <div><dt>Subido</dt><dd>{formatUploadDate(item.created_at)}</dd></div>
                    <div><dt>Duración</dt><dd>{formatDuration(item.duration)}</dd></div>
                    <div><dt>Modo</dt><dd><ModelBadge model={item.model} /></dd></div>
                  </dl>
                  <JobStatus job={item} />
                </li>
              ))}
            </ul>
          )}
        </main>
    </div>
  )
}

function ModelBadge({ model }: { model: JobListItem['model'] }) {
  if (!model) return '—'
  return <strong className="job-model" data-model={model}>{MODEL_LABELS[model] ?? model}</strong>
}

function FileName({ item, folder }: { item: JobListItem; folder?: string }) {
  return (
    <span className="job-name">
      <FileAudio size={18} aria-hidden="true" />
      <span>
        {item.filename}{folder && <small className="job-folder">{folder}</small>}
        {!!item.mention_count && <small className="job-mention-count">{item.mention_count} {item.mention_count === 1 ? 'posible mención' : 'posibles menciones'}</small>}
      </span>
    </span>
  )
}

function FileActions({ item, disabled, onDelete }: {
  item: JobListItem
  disabled: boolean
  onDelete: (item: JobListItem) => void
}) {
  const processing = item.status === 'processing'
  return (
    <div className="job-actions">
      {processing ? (
        <button type="button" className="btn job-view" disabled
          aria-label="Ver transcripción cuando esté lista" title="Disponible al terminar la transcripción">
          <Eye size={18} aria-hidden="true" />
        </button>
      ) : (
        <AppLink className="btn job-view" href={`/${item.id}`}
          aria-label={`Ver ${item.status === 'error' ? 'error' : 'transcripción'} de ${item.filename}`}
          title={item.status === 'error' ? 'Ver error' : 'Ver transcripción'}>
          <Eye size={18} aria-hidden="true" />
        </AppLink>
      )}
      <button className="btn btn-danger job-delete" type="button" disabled={disabled || (processing && item.stage !== 'queued')}
        aria-label={`Eliminar ${item.filename}`}
        title={processing && item.stage !== 'queued' ? 'Disponible cuando termine la transcripción' : 'Eliminar archivo'}
        onClick={() => onDelete(item)}>
        <Trash2 size={17} aria-hidden="true" />
      </button>
    </div>
  )
}

function FileSelection({ item, checked, onToggle }: { item: JobListItem; checked: boolean; onToggle: (id: string) => void }) {
  return <input className="file-selection" type="checkbox" checked={checked}
    aria-label={`Seleccionar ${item.filename}`} onChange={() => onToggle(item.id)} />
}

function apiError(cause: unknown, fallback: string) {
  const detail = isAxiosError(cause) ? cause.response?.data?.detail : undefined
  return typeof detail === 'string' ? detail : fallback
}
