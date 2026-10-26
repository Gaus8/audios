import axios from 'axios'

export type Segment = {
  id: number
  start: number
  end: number
  text: string
  start_label: string
  end_label: string
}

export type Job = {
  id: string
  filename: string
  station?: string
  status: string
  duration?: number
  language?: string
  segments: Segment[]
  device?: string
  model?: string
  audio_url: string
  error?: string
}

export type JobListItem = {
  id: string
  filename: string
  duration?: number
  status?: string
  station?: string
}

export async function listJobs(): Promise<JobListItem[]> {
  const { data } = await axios.get<{ jobs: JobListItem[] }>('/api/jobs')
  return data.jobs
}

export async function getJob(id: string): Promise<Job> {
  const { data } = await axios.get<Job>(`/api/jobs/${id}`)
  return data
}

export async function deleteJob(id: string): Promise<void> {
  await axios.delete(`/api/jobs/${id}`)
}

export async function transcribeFile(
  file: File,
  station: string,
  onUploadProgress?: (pct: number) => void,
): Promise<Job> {
  const form = new FormData()
  form.append('file', file)
  form.append('station', station)
  const { data } = await axios.post<Job>('/api/transcribe', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60 * 60 * 1000,
    onUploadProgress: (e) => {
      if (!onUploadProgress || !e.total) return
      onUploadProgress(Math.round((e.loaded / e.total) * 100))
    },
  })
  return data
}
