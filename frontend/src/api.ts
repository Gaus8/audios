import axios from 'axios'

export type TranscriptionModel = 'small' | 'medium' | 'large-v3'
export const MODEL_LABELS: Record<string, string> = {
  small: 'Turbo',
  medium: 'Balance',
  'large-v3': 'Precisión',
}

export type Segment = {
  id: number
  start: number
  end: number
  text: string
  start_label: string
  end_label: string
}

export type MentionSpan = { segment_id: number; start: number; end: number }
export type Client = { id: string; name: string }
export type Mention = { client_id: string; time: number; spans: MentionSpan[] }

export type JobListItem = {
  id: string
  filename: string
  station?: string
  status: string
  stage?: 'queued' | 'converting' | 'filtering_voice' | 'loading_model' | 'transcribing' | 'reviewing' | null
  duration?: number | null
  created_at?: string | null
  progress?: number
  model?: string | null
  folder_id?: string | null
  mention_count?: number
}

export type LibraryFolder = { id: string; name: string }
export type Library = {
  jobs: JobListItem[]
  folders: LibraryFolder[]
  clients: Client[]
  default_client_ids: string[]
}

export type Job = JobListItem & {
  language?: string
  clients: Client[]
  segments: Segment[]
  mentions?: Mention[]
  device?: string
  audio_url: string
  error?: string
  speech_duration?: number | null
  voice_filter?: boolean
  voice_filter_applied?: boolean | null
}

export async function loadLibrary(signal?: AbortSignal): Promise<Library> {
  const { data } = await axios.get<Library>('/api/jobs', { signal, timeout: 10000 })
  return data
}

export async function createFolder(name: string): Promise<LibraryFolder> {
  const { data } = await axios.post<LibraryFolder>('/api/library/folders', { name })
  return data
}

export async function moveFiles(ids: string[], folderId: string | null): Promise<void> {
  await axios.patch('/api/library/assignments', { ids, folder_id: folderId })
}

export async function getJob(id: string, signal?: AbortSignal): Promise<Job> {
  const { data } = await axios.get<Job>(`/api/jobs/${id}`, { signal, timeout: 10000 })
  return data
}

export async function deleteJob(id: string): Promise<void> {
  await axios.delete(`/api/jobs/${id}`)
}

export async function getWaveform(id: string, signal: AbortSignal) {
  const { data } = await axios.get<{ duration: number; peaks: number[] }>(
    `/api/jobs/${id}/waveform`, { signal, timeout: 15000 },
  )
  return data
}

export type ClipFormat = 'mp3' | 'wav'

export async function createClip(jobId: string, start: number, end: number, format: ClipFormat, fade: boolean) {
  const fadeDuration = fade ? Math.min(1, (end - start) / 2) : 0
  const { data } = await axios.post<{ download_url: string }>('/api/cut', {
    job_id: jobId, start, end, format, fade_in: fadeDuration, fade_out: fadeDuration,
  }, { timeout: 120000 })
  return data
}

/** Sube el archivo y devuelve el job en estado processing (Whisper sigue en el server). */
export async function transcribeFile(
  file: File,
  model: TranscriptionModel,
  onUploadProgress?: (pct: number) => void,
  folderId?: string,
  clientIds?: string[],
  voiceFilter = false,
): Promise<Job> {
  const form = new FormData()
  form.append('file', file)
  form.append('model', model)
  if (folderId) form.append('folder_id', folderId)
  if (clientIds !== undefined) form.append('client_ids', JSON.stringify(clientIds))
  if (voiceFilter) form.append('voice_filter', 'true')
  const { data } = await axios.post<Job>('/api/transcribe', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 10 * 60 * 1000,
    onUploadProgress: (e) => {
      if (!onUploadProgress || !e.total) return
      onUploadProgress(Math.round((e.loaded / e.total) * 100))
    },
  })
  return data
}
