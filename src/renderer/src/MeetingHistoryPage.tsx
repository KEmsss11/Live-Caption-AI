import { useEffect, useMemo, useState } from 'react'
import { Download, FileClock, Search, Trash2 } from 'lucide-react'
import { formatMeetingExport, listMeetings, removeMeeting } from './meetingStore'
import type { MeetingRecord } from './meetingStore'

function duration(milliseconds: number): string {
  const totalMinutes = Math.max(0, Math.floor(milliseconds / 60_000))
  return totalMinutes < 60 ? `${totalMinutes} min` : `${Math.floor(totalMinutes / 60)} hr ${totalMinutes % 60} min`
}

function exportMeeting(meeting: MeetingRecord) {
  const blob = new Blob([formatMeetingExport(meeting)], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${meeting.title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'meeting'}.txt`
  anchor.click()
  URL.revokeObjectURL(url)
}

export default function MeetingHistoryPage() {
  const [meetings, setMeetings] = useState<MeetingRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    void listMeetings().then((records) => {
      setMeetings(records)
      setSelectedId(records[0]?.id ?? null)
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load meeting history.')).finally(() => setLoading(false))
  }, [])

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return normalized ? meetings.filter((meeting) => `${meeting.title} ${meeting.summary} ${meeting.captions.map((caption) => caption.correctedText ?? caption.text).join(' ')}`.toLocaleLowerCase().includes(normalized)) : meetings
  }, [meetings, query])
  const selected = filtered.find((meeting) => meeting.id === selectedId) ?? filtered[0] ?? null

  async function deleteRecord(meeting: MeetingRecord) {
    if (!window.confirm(`Delete “${meeting.title}” and its transcript? This cannot be undone.`)) return
    try {
      await removeMeeting(meeting.id)
      const next = meetings.filter((record) => record.id !== meeting.id)
      setMeetings(next)
      setSelectedId(next[0]?.id ?? null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete the meeting.')
    }
  }

  return <section className="history-page">
    <div className="history-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> MODULE 7 · LOCAL RECORDS</div><h1>Meeting History</h1><p className="subtitle">Transcripts and pattern-based notes saved on this device.</p></div><span className="history-count">{meetings.length} meeting{meetings.length === 1 ? '' : 's'}</span></div>
    <label className="history-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search titles, transcripts, and summaries…" /></label>
    {error && <p role="alert" className="documents-error">{error}</p>}
    {loading ? <div className="history-empty">Loading local meeting history…</div> : !filtered.length ? <div className="history-empty"><FileClock size={22} /><b>{meetings.length ? 'No matching meetings' : 'No saved meetings yet'}</b><span>{meetings.length ? 'Try a different search term.' : 'Start a live capture. Meeting History saves the transcript when the capture ends.'}</span></div> : <div className="history-layout">
      <div className="history-list">{filtered.map((meeting) => <button className={`history-card ${selected?.id === meeting.id ? 'selected' : ''}`} key={meeting.id} onClick={() => setSelectedId(meeting.id)}><b>{meeting.title}</b><span>{new Date(meeting.startedAt).toLocaleString()}</span><small>{duration(meeting.durationMs)} · {meeting.captions.length} lines</small></button>)}</div>
      {selected && <article className="history-detail"><header><div><h2>{selected.title}</h2><p>{new Date(selected.startedAt).toLocaleString()} · {duration(selected.durationMs)} · {selected.endedAt ? 'Completed' : 'Interrupted or active'}</p></div><div className="history-actions"><button onClick={() => exportMeeting(selected)} title="Export transcript and notes"><Download size={14} />Export</button><button className="history-delete" onClick={() => void deleteRecord(selected)} title="Delete meeting"><Trash2 size={14} /></button></div></header>
        <section className="history-insights"><div><h3>Summary</h3><p>{selected.summary}</p>{selected.aiAnalysis && <p className="history-note">Local model confidence: {selected.aiAnalysis.confidence}</p>}</div><div><h3>Action items</h3>{selected.actionItems.length ? <ul>{selected.actionItems.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p>None generated yet.</p>}</div><div><h3>Requirements</h3>{selected.requirements.length ? <ul>{selected.requirements.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p>None generated yet.</p>}</div><div><h3>Open questions and issues</h3>{selected.openItems.length ? <ul>{selected.openItems.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p>None generated yet.</p>}</div><div><h3>Questions and important details</h3>{selected.aiAnalysis && (selected.aiAnalysis.questions.length || selected.aiAnalysis.importantDetails.length) ? <ul>{[...selected.aiAnalysis.questions, ...selected.aiAnalysis.importantDetails].map((item, index) => <li key={`detail-${index}`}>{item}</li>)}</ul> : <p>None generated yet.</p>}</div><div><h3>Generated response guidance</h3>{selected.recommendations.length ? <ul>{selected.recommendations.map((item, index) => <li key={`${item.intent}-${index}`}><b>{item.intent}:</b> {item.response} <small>Follow-up: {item.followUp}</small></li>)}</ul> : <p>None generated yet.</p>}{selected.aiEvidence?.length ? <p className="history-note">PDF evidence: {selected.aiEvidence.map((item) => `${item.fileName}, p. ${item.page}`).join(' · ')}</p> : null}<p className="history-note">Verify generated guidance against the original conversation and cited PDF pages.</p></div></section>
        <div className="history-transcript-heading"><h3>Full transcript</h3><span>{selected.captions.length} lines · corrections shown when available</span></div><div className="history-transcript">{selected.captions.length ? selected.captions.map((caption, index) => <div className="history-transcript-line" key={`${caption.id ?? caption.at}-${index}`}><time>{caption.at}</time><span className={caption.source}>{caption.source === 'system' ? 'SYSTEM' : 'YOU'}</span><p>{caption.correctedText ?? caption.text}</p></div>) : <p className="history-empty-lines">No finalized transcript lines were saved.</p>}</div>
      </article>}
    </div>}
  </section>
}
