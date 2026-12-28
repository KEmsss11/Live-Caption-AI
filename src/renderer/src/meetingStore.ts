import type { AssistantAnalysis } from './localAssistantTypes'
import type { PdfEvidence } from './documentStore'

const DATABASE_NAME = 'meetingai-local-knowledge'
const STORE_NAME = 'meetings'
export type MeetingCaption = { id?: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }
export type MeetingRecord = {
  id: string
  title: string
  startedAt: string
  endedAt?: string
  durationMs: number
  captions: MeetingCaption[]
  summary: string
  actionItems: string[]
  requirements: string[]
  openItems: string[]
  recommendations: Array<{ intent: string; response: string; followUp: string }>
  aiAnalysis?: AssistantAnalysis
  aiEvidence?: PdfEvidence[]
}

function openMeetingDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('documents')) request.result.createObjectStore('documents', { keyPath: 'id' })
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open meeting history storage.'))
  })
}

export async function listMeetings(): Promise<MeetingRecord[]> {
  const database = await openMeetingDatabase()
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
    request.onsuccess = () => { database.close(); resolve((request.result as MeetingRecord[]).sort((a, b) => b.startedAt.localeCompare(a.startedAt))) }
    request.onerror = () => { database.close(); reject(request.error ?? new Error('Could not load meeting history.')) }
  })
}

export async function saveMeeting(record: MeetingRecord): Promise<void> {
  const database = await openMeetingDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const previousRequest = store.get(record.id)
    previousRequest.onsuccess = () => {
      const previous = previousRequest.result as MeetingRecord | undefined
      if (previous?.aiAnalysis && !record.aiAnalysis) {
        store.put({ ...record, aiAnalysis: previous.aiAnalysis, aiEvidence: previous.aiEvidence, summary: previous.summary, actionItems: previous.actionItems, requirements: previous.requirements, openItems: previous.openItems, recommendations: previous.recommendations })
      } else store.put(record)
    }
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not save the meeting.')) }
  })
}

export async function saveMeetingAnalysis(meetingId: string, analysis: AssistantAnalysis, evidence: PdfEvidence[]): Promise<void> {
  const database = await openMeetingDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(meetingId)
    request.onsuccess = () => {
      const meeting = request.result as MeetingRecord | undefined
      if (!meeting) return
      store.put({
        ...meeting,
        aiAnalysis: analysis,
        aiEvidence: evidence,
        summary: analysis.summary,
        actionItems: [...analysis.requests, ...analysis.nextSteps],
        requirements: analysis.requirements,
        openItems: analysis.unresolvedIssues,
        recommendations: [{ intent: analysis.intent, response: analysis.recommendedResponse, followUp: analysis.followUpQuestions.join(' ') }]
      })
    }
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not save local AI analysis.')) }
  })
}

export async function removeMeeting(id: string): Promise<void> {
  const database = await openMeetingDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(id)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not delete the meeting.')) }
  })
}

export async function updateSavedMeetingCaption(meetingId: string, captionId: string, correctedText: string): Promise<void> {
  const database = await openMeetingDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(meetingId)
    request.onsuccess = () => {
      const meeting = request.result as MeetingRecord | undefined
      if (!meeting) return
      const captions = meeting.captions.map((caption) => caption.id === captionId ? { ...caption, correctedText } : caption)
      const updated = createMeetingRecord(meeting.id, meeting.startedAt, captions, meeting.endedAt)
      store.put({ ...updated, title: meeting.title, aiAnalysis: meeting.aiAnalysis, aiEvidence: meeting.aiEvidence, ...(meeting.aiAnalysis ? { summary: meeting.summary, actionItems: meeting.actionItems, requirements: meeting.requirements, openItems: meeting.openItems, recommendations: meeting.recommendations } : {}) })
    }
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not update the corrected transcript.')) }
  })
}

export function createMeetingRecord(id: string, startedAt: string, captions: MeetingCaption[], endedAt?: string): MeetingRecord {
  return {
    id,
    title: `Meeting - ${new Date(startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
    startedAt,
    ...(endedAt ? { endedAt } : {}),
    durationMs: Math.max(0, new Date(endedAt ?? Date.now()).getTime() - new Date(startedAt).getTime()),
    captions,
    summary: captions.length ? 'Local AI summary will appear after the model analyzes this meeting.' : 'No finalized captions were captured.',
    actionItems: [],
    requirements: [],
    openItems: [],
    recommendations: []
  }
}

export function formatMeetingExport(meeting: MeetingRecord): string {
  const lines = [
    meeting.title,
    `Started: ${new Date(meeting.startedAt).toLocaleString()}`,
    `Ended: ${meeting.endedAt ? new Date(meeting.endedAt).toLocaleString() : 'In progress or interrupted'}`,
    `Duration: ${Math.floor(meeting.durationMs / 60_000)} minutes`,
    '', 'SUMMARY', meeting.summary, '',
    'ACTION ITEMS', ...(meeting.actionItems.length ? meeting.actionItems.map((item) => `- ${item}`) : ['- None detected']), '',
    'REQUIREMENTS', ...(meeting.requirements.length ? meeting.requirements.map((item) => `- ${item}`) : ['- None detected']), '',
    'OPEN QUESTIONS AND ISSUES', ...(meeting.openItems.length ? meeting.openItems.map((item) => `- ${item}`) : ['- None detected']), '',
    'GENERATED RESPONSE GUIDANCE', ...(meeting.recommendations.length ? meeting.recommendations.flatMap((item) => [`- ${item.intent}: ${item.response}`, `  Follow-up: ${item.followUp}`]) : ['- None generated']), '',
    'LOCAL AI EVIDENCE', ...(meeting.aiEvidence?.length ? meeting.aiEvidence.map((item) => `- ${item.fileName}, page ${item.page}: ${item.excerpt}`) : ['- No PDF evidence used']), '',
    'TRANSCRIPT'
  ]
  for (const caption of meeting.captions) lines.push(`[${caption.at}] ${caption.source === 'system' ? 'SYSTEM' : 'YOU'}: ${caption.correctedText ?? caption.text}`)
  return lines.join('\n')
}
