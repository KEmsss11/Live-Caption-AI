import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, AudioLines, BookOpen, Check, ChevronDown, CircleHelp, Clock3, Home, Maximize2, Minimize2, MoreHorizontal, Pin, PinOff, Plus, Search, Settings, ShieldCheck, Upload, X } from 'lucide-react'
import { createSystemAudioAdapter, MicrophoneAdapter } from './audio/adapters'
import DocumentsPage from './DocumentsPage'
import { getLocalDocumentCount } from './documentStore'
import RecommendationPanel from './RecommendationPanel'
import MeetingHistoryPage from './MeetingHistoryPage'
import { createMeetingRecord, listMeetings, saveMeeting, saveMeetingAnalysis, updateSavedMeetingCaption } from './meetingStore'
import type { MeetingRecord } from './meetingStore'
import type { AssistantAnalysis } from './localAssistantTypes'
import type { PdfEvidence } from './documentStore'
import type { AudioDevice, CapturedAudio } from './audio/types'

const navItems = [
  { label: 'Dashboard', icon: Home }, { label: 'Live Meeting', icon: AudioLines },
  { label: 'Documents', icon: BookOpen }, { label: 'Meeting History', icon: Clock3 },
  { label: 'Settings', icon: Settings }
]
type CaptionEntry = { id?: string; source: 'microphone' | 'system'; text: string; at: string; provisional?: boolean; correctedText?: string }
const CAPTION_STORAGE_KEY = 'meetingai-caption-history-v1'
const PROFILE_NAME_KEY = 'meetingai-profile-name-v1'
const MAX_LIVE_CAPTIONS = 300
const MAX_ENGLISH_BUFFER_SECONDS = 30
const MAX_CAPTION_MEETING_IDS = 200
const WHISPER_IDLE_UNLOAD_MS = 60_000
const APP_OPENED_AT = Date.now()

function appendLiveCaption(list: CaptionEntry[], entry: CaptionEntry): CaptionEntry[] {
  const next = list.length >= MAX_LIVE_CAPTIONS ? list.slice(list.length - MAX_LIVE_CAPTIONS + 1) : list.slice()
  next.push(entry)
  return next
}

function initialsFor(name: string): string {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return initials || 'ME'
}

function formatMeetingDate(value: string): string {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return `Today, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function greetingFor(date = new Date()): string {
  const hour = date.getHours()
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

function App() {
  const [active, setActive] = useState('Dashboard')
  const [showPrivacy, setShowPrivacy] = useState(true)
  const [documentCount, setDocumentCount] = useState(0)
  const [displayName, setDisplayName] = useState(() => window.localStorage.getItem(PROFILE_NAME_KEY)?.trim() ?? '')
  const [meetings, setMeetings] = useState<MeetingRecord[]>([])
  const [dashboardPeriod, setDashboardPeriod] = useState<'7' | '30' | 'all'>('30')
  useEffect(() => {
    void getLocalDocumentCount().then(setDocumentCount).catch(() => undefined)
  }, [])
  useEffect(() => {
    if (active !== 'Dashboard') return
    void listMeetings().then(setMeetings).catch(() => setMeetings([]))
  }, [active])
  const periodMeetings = useMemo(() => {
    if (dashboardPeriod === 'all') return meetings
    const cutoff = APP_OPENED_AT - Number(dashboardPeriod) * 24 * 60 * 60 * 1000
    return meetings.filter((meeting) => new Date(meeting.startedAt).getTime() >= cutoff)
  }, [dashboardPeriod, meetings])
  const conversationHours = periodMeetings.reduce((total, meeting) => total + meeting.durationMs, 0) / 3_600_000
  const actionItemCount = periodMeetings.reduce((total, meeting) => total + meeting.actionItems.length, 0)
  const recentMeetings = meetings.slice(0, 3)
  const saveDisplayName = (value: string) => {
    const next = value.trim().slice(0, 48)
    setDisplayName(next)
    if (next) window.localStorage.setItem(PROFILE_NAME_KEY, next)
    else window.localStorage.removeItem(PROFILE_NAME_KEY)
  }
  if (new URLSearchParams(window.location.search).get('overlay') === '1') return <CaptionOverlay />

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><AudioLines size={19} strokeWidth={2.4} /></div><span>Meeting<span className="brand-ai">AI</span></span><span className="version">BETA</span></div>
      <div className="workspace-label">WORKSPACE</div>
      <button className="workspace-picker" onClick={() => setActive('Settings')}><div className="workspace-avatar">{initialsFor(displayName)}</div><div className="workspace-copy"><b>{displayName ? `${displayName}'s workspace` : 'Personal workspace'}</b><small>Private on this device</small></div><ChevronDown size={15} /></button>
      <div className="nav-label">MENU</div>
      <nav>{navItems.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'selected' : ''}`} onClick={() => setActive(label)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === 'Documents' && documentCount > 0 && <span className="nav-count">{documentCount}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><div><b>Need a hand?</b><small>Explore the quick guide</small></div><ArrowUpRight size={15} className="help-arrow" /></div><button className="profile" onClick={() => setActive('Settings')}><div className="profile-avatar">{initialsFor(displayName)}</div><div className="profile-copy"><b>{displayName || 'Set your name'}</b><small>Personal profile</small></div><MoreHorizontal size={18} /></button></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Search"><Search size={17} /></button><span className="top-divider" /><button className="status-pill"><span className="status-dot" /> All systems operational</button><button className="top-avatar" onClick={() => setActive('Settings')}>{initialsFor(displayName)}</button></div></header>
      <div className="page-content">
        {active === 'Documents' ? <DocumentsPage onCountChange={setDocumentCount} /> : active === 'Meeting History' ? <MeetingHistoryPage /> : active === 'Settings' ? <SettingsPage displayName={displayName} onSave={saveDisplayName} /> : <>
        {active === 'Live Meeting' && <LiveAudioConsole onOpenDocuments={() => setActive('Documents')} />}
        <div className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" /> YOUR MEETING WORKSPACE</div><h1>{greetingFor()}{displayName ? ", " + displayName : ""} <span className="wave">✳</span></h1><p className="subtitle">Your conversations, captured with clarity.</p></div><button className="primary-button" onClick={() => setActive('Live Meeting')}><Plus size={17} />Open live meeting<span className="button-shortcut">⌘ J</span></button></div>
        {showPrivacy && <section className="privacy-banner"><div className="privacy-symbol"><ShieldCheck size={19} /></div><div className="privacy-copy"><b>Your conversations stay yours.</b><span>Audio is only processed when you start a meeting. Your files and notes remain private to your workspace.</span></div><button onClick={() => setShowPrivacy(false)} aria-label="Dismiss privacy notice"><X size={16} /></button></section>}

        <div className="section-heading"><div><h2>Overview</h2><p>Totals from meetings saved on this device.</p></div><label className="dashboard-period-label"><span className="sr-only">Overview period</span><select className="period-select" value={dashboardPeriod} onChange={(event) => setDashboardPeriod(event.target.value as '7' | '30' | 'all')}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option></select></label></div>
        <div className="stats-grid">
          <article className="stat-card"><div className="stat-top"><span className="stat-icon purple"><AudioLines size={17} /></span><span className="stat-note">{dashboardPeriod === 'all' ? 'All time' : `Last ${dashboardPeriod} days`}</span></div><div className="stat-value">{periodMeetings.length}</div><div className="stat-caption">Meetings captured</div><div className="stat-footnote">Saved meeting sessions</div></article>
          <article className="stat-card"><div className="stat-top"><span className="stat-icon blue"><Clock3 size={17} /></span><span className="stat-note">Recorded duration</span></div><div className="stat-value">{conversationHours.toFixed(1)} <small>hrs</small></div><div className="stat-caption">Time in conversation</div><div className="stat-footnote">Based on saved session times</div></article>
          <article className="stat-card"><div className="stat-top"><span className="stat-icon green"><Check size={17} /></span><span className="stat-note">From local AI notes</span></div><div className="stat-value">{actionItemCount}</div><div className="stat-caption">Action items identified</div><div className="stat-footnote">No completion tracking yet</div></article>
        </div>

        <div className="content-grid"><section className="panel recent-panel"><div className="panel-heading"><div><h2>Recent meetings</h2><p>Pick up where you left off.</p></div><button className="text-link" onClick={() => setActive('Meeting History')}>View all <ArrowUpRight size={14} /></button></div><div className="meeting-list">{recentMeetings.length ? recentMeetings.map((meeting, index) => <MeetingRow key={meeting.id} initials={initialsFor(meeting.title)} color={['coral', 'blue', 'amber'][index % 3] ?? 'coral'} title={meeting.title} detail={`${meeting.captions.length} transcript entries`} time={formatMeetingDate(meeting.startedAt)} duration={`${Math.max(0, Math.round(meeting.durationMs / 60_000))} min`} tags={meeting.aiAnalysis?.intent ? [meeting.aiAnalysis.intent] : ['Meeting']} />) : <div className="dashboard-empty-meetings"><b>No meetings saved yet</b><span>Start a live meeting and saved sessions will appear here.</span><button onClick={() => setActive('Live Meeting')}>Open live meeting <ArrowUpRight size={12} /></button></div>}</div></section>

        <section className="panel right-panel"><div className="panel-heading"><div><h2>Your knowledge base</h2><p>Local PDF reference library.</p></div><button className="more-button" aria-label="Open documents" onClick={() => setActive('Documents')}><ArrowUpRight size={17} /></button></div><div className="knowledge-hero"><div className="knowledge-orb"><BookOpen size={20} /></div><div><b>{documentCount} documents indexed</b><span>{documentCount ? 'Search extracted text with page references.' : 'Add PDFs to search their page text.'}</span></div></div><button className="upload-button" onClick={() => setActive('Documents')}><Upload size={15} /> Manage documents</button></section></div>

        <footer className="footer"><span><span className="footer-dot"/> MeetingAI is ready when you are</span><span>Built for better conversations <span className="footer-star">✳</span></span></footer>
        </>}
      </div>
    </main>
  </div>
}

function SettingsPage({ displayName, onSave }: { displayName: string; onSave: (name: string) => void }) {
  const [name, setName] = useState(displayName)
  const [cloudSettings, setCloudSettings] = useState<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; apiProtocol: 'responses' | 'chat-completions'; hasApiKey: boolean } | null>(null)
  const [cloudEnabled, setCloudEnabled] = useState(false)
  const [cloudProvider, setCloudProvider] = useState<'openai' | 'gemini' | 'anthropic' | 'compatible'>('openai')
  const [cloudModel, setCloudModel] = useState('gpt-6.3-astra')
  const [cloudApiBaseUrl, setCloudApiBaseUrl] = useState('https://api.openai.com/v1')
  const [cloudApiProtocol, setCloudApiProtocol] = useState<'responses' | 'chat-completions'>('responses')
  const [apiKey, setApiKey] = useState('')
  const [cloudStatus, setCloudStatus] = useState('')
  const [cloudError, setCloudError] = useState('')
  const [cloudBusy, setCloudBusy] = useState(false)
  useEffect(() => {
    void window.meetingAI.getCloudAiSettings().then((settings) => {
      setCloudSettings(settings)
      setCloudEnabled(settings.enabled)
      setCloudProvider(settings.provider)
      setCloudModel(settings.model)
      setCloudApiBaseUrl(settings.apiBaseUrl)
      setCloudApiProtocol(settings.apiProtocol)
    }).catch((cause: unknown) => setCloudError(cause instanceof Error ? cause.message : 'Could not load Cloud AI settings.'))
  }, [])
  const saveCloudSettings = async (enabled = cloudEnabled, clearApiKey = false) => {
    setCloudBusy(true)
    setCloudError('')
    setCloudStatus('')
    try {
      const saved = await window.meetingAI.saveCloudAiSettings({ enabled, provider: cloudProvider, model: cloudModel, apiBaseUrl: cloudApiBaseUrl, apiProtocol: cloudApiProtocol, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...(clearApiKey ? { clearApiKey: true } : {}) })
      setCloudSettings(saved)
      setCloudEnabled(saved.enabled)
      setCloudProvider(saved.provider)
      setCloudModel(saved.model)
      setCloudApiBaseUrl(saved.apiBaseUrl)
      setCloudApiProtocol(saved.apiProtocol)
      setApiKey('')
      setCloudStatus('Cloud AI settings saved.')
    } catch (cause) {
      setCloudError(cause instanceof Error ? cause.message : 'Could not save Cloud AI settings.')
    } finally {
      setCloudBusy(false)
    }
  }
  const testCloudConnection = async () => {
    setCloudBusy(true)
    setCloudError('')
    setCloudStatus('')
    try {
      const saved = await window.meetingAI.saveCloudAiSettings({ enabled: cloudEnabled, provider: cloudProvider, model: cloudModel, apiBaseUrl: cloudApiBaseUrl, apiProtocol: cloudApiProtocol, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) })
      setCloudSettings(saved)
      setCloudProvider(saved.provider)
      setCloudModel(saved.model)
      setCloudApiBaseUrl(saved.apiBaseUrl)
      setCloudApiProtocol(saved.apiProtocol)
      setApiKey('')
      const result = await window.meetingAI.testCloudAiConnection()
      setCloudStatus(`Provider connected (${result}).`)
    } catch (cause) {
      setCloudError(cause instanceof Error ? cause.message : 'AI provider connection test failed.')
    } finally {
      setCloudBusy(false)
    }
  }
  const selectCloudProvider = (provider: 'openai' | 'gemini' | 'anthropic' | 'compatible') => {
    setCloudEnabled(false)
    setCloudProvider(provider)
    setCloudError('')
    if (provider === 'openai') {
      setCloudApiBaseUrl('https://api.openai.com/v1')
      setCloudApiProtocol('responses')
      setCloudModel('gpt-6.3-astra')
    } else if (provider === 'gemini') {
      setCloudApiBaseUrl('https://generativelanguage.googleapis.com/v1beta')
      setCloudApiProtocol('chat-completions')
      setCloudModel('gemini-helium')
    } else if (provider === 'anthropic') {
      setCloudApiBaseUrl('https://api.anthropic.com/v1')
      setCloudApiProtocol('chat-completions')
      setCloudModel('claude-sonnet-5-6')
    } else {
      setCloudApiBaseUrl('')
      setCloudApiProtocol('chat-completions')
      setCloudModel('')
    }
  }
  return <section className="settings-page">
    <div className="eyebrow"><span className="eyebrow-line" /> PERSONALIZE MEETINGAI</div>
    <h1>Settings</h1>
    <p className="subtitle">Your profile name is saved locally on this device.</p>
    <form className="settings-card" onSubmit={(event) => { event.preventDefault(); onSave(name) }}>
      <label htmlFor="profile-name">Your name</label>
      <input id="profile-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={48} placeholder="Enter your name" />
      <small>This name appears in your dashboard greeting and profile.</small>
      <button className="primary-button" type="submit">Save name</button>
    </form>
    <div className="settings-card cloud-ai-settings">
      <div><h2>Cloud AI</h2><p>Use OpenAI, Gemini, Claude, or another compatible provider.</p></div>
      <label className="cloud-ai-switch" htmlFor="cloud-ai-enabled"><input id="cloud-ai-enabled" type="checkbox" checked={cloudEnabled} onChange={(event) => setCloudEnabled(event.target.checked)} /><span>Use Cloud AI for live meeting analysis</span></label>
      <label htmlFor="cloud-ai-provider">Provider</label>
      <select id="cloud-ai-provider" value={cloudProvider} onChange={(event) => selectCloudProvider(event.target.value as 'openai' | 'gemini' | 'anthropic' | 'compatible')}><option value="openai">OpenAI</option><option value="gemini">Google Gemini</option><option value="anthropic">Anthropic Claude</option><option value="compatible">Other OpenAI-compatible API</option></select>
      <label htmlFor="cloud-ai-url">API base URL</label>
      <input id="cloud-ai-url" value={cloudApiBaseUrl} onChange={(event) => setCloudApiBaseUrl(event.target.value)} placeholder="Provider API base URL" />
      <small>Remote providers require HTTPS. Localhost HTTP is available for compatible local servers.</small>
      {(cloudProvider === 'openai' || cloudProvider === 'compatible') && <><label htmlFor="cloud-ai-protocol">API format</label><select id="cloud-ai-protocol" value={cloudApiProtocol} onChange={(event) => setCloudApiProtocol(event.target.value as 'responses' | 'chat-completions')}><option value="responses">OpenAI Responses API</option><option value="chat-completions">OpenAI-compatible Chat Completions</option></select></>}
      <label htmlFor="cloud-ai-model">Model name</label>
      <input id="cloud-ai-model" value={cloudModel} onChange={(event) => setCloudModel(event.target.value)} maxLength={160} placeholder="Model ID from your provider" />
      <label htmlFor="cloud-ai-key">Provider API key</label>
      <input id="cloud-ai-key" type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="new-password" placeholder={cloudSettings?.hasApiKey ? cloudSettings.provider !== cloudProvider ? 'Enter a key for the selected provider' : 'Saved securely; enter a new key to replace it' : cloudProvider === 'compatible' ? 'Paste your provider key (optional for localhost)' : 'Paste your provider API key'} />
      <small>Your key is encrypted in Windows secure storage. When enabled, recent transcript text is sent to your provider about every 8 seconds during active conversation; audio and PDFs stay on this device. API usage may incur charges.</small>
      {cloudSettings?.hasApiKey && <button className="settings-secondary-button" type="button" disabled={cloudBusy} onClick={() => void saveCloudSettings(false, true)}>Remove saved API key</button>}
      {cloudError && <p className="settings-feedback settings-feedback-error" role="alert">{cloudError}</p>}
      {cloudStatus && <p className="settings-feedback" role="status">{cloudStatus}</p>}
      <div className="cloud-ai-actions"><button className="primary-button" type="button" disabled={cloudBusy || !cloudModel.trim()} onClick={() => void saveCloudSettings()}>{cloudBusy ? 'Working…' : 'Save Cloud AI'}</button><button className="settings-secondary-button" type="button" disabled={cloudBusy} onClick={() => void testCloudConnection()}>{cloudBusy ? 'Please wait…' : 'Test connection'}</button></div>
    </div>
  </section>
}

function LiveAudioConsole({ onOpenDocuments }: { onOpenDocuments: () => void }) {
  const microphone = useRef(new MicrophoneAdapter())
  const system = useRef(createSystemAudioAdapter(window.meetingAI.platform))
  const worker = useRef<Worker | null>(null)
  const whisperIdleTimer = useRef<number | null>(null)
  const pipelines = useRef<Partial<Record<'microphone' | 'system', { context: AudioContext; nodes: AudioNode[] }>>>({})
  const meterRefs = useRef<Record<'microphone' | 'system', HTMLElement | null>>({ microphone: null, system: null })
  const meterState = useRef<Record<'microphone' | 'system', { smoothed: number; lastUpdate: number }>>({
    microphone: { smoothed: 0, lastUpdate: 0 },
    system: { smoothed: 0, lastUpdate: 0 }
  })
  const englishAudio = useRef(new Map<'microphone' | 'system', { chunks: Float32Array[]; length: number; sampleRate: number }>())
  const [devices, setDevices] = useState<AudioDevice[]>([])
  const [selectedDevice, setSelectedDevice] = useState('')
  const [streams, setStreams] = useState<Partial<Record<'microphone' | 'system', CapturedAudio>>>({})
  const streamsRef = useRef(streams)
  const [error, setError] = useState('')
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [inferenceDevice, setInferenceDevice] = useState<'GPU' | 'CPU' | null>(null)
  const [captions, setCaptions] = useState<CaptionEntry[]>(() => {
    try {
      const stored = window.localStorage.getItem(CAPTION_STORAGE_KEY)
      const parsed: unknown = stored ? JSON.parse(stored) : []
      return Array.isArray(parsed)
        ? parsed.filter((entry): entry is CaptionEntry => entry && (entry.source === 'microphone' || entry.source === 'system') && typeof entry.text === 'string' && typeof entry.at === 'string').slice(-MAX_LIVE_CAPTIONS)
        : []
    } catch { return [] }
  })
  const captionsRef = useRef<CaptionEntry[]>(captions)
  useEffect(() => { captionsRef.current = captions }, [captions])
  const [sessionCaptions, setSessionCaptions] = useState<CaptionEntry[]>([])
  const sessionCaptionsRef = useRef<CaptionEntry[]>([])
  const sessionIdRef = useRef<string | null>(null)
  const lastSessionIdRef = useRef<string | null>(null)
  const sessionStartedAtRef = useRef<string | null>(null)
  const captionMeetingIdsRef = useRef(new Map<string, string>())
  const [subtitle, setSubtitle] = useState<{ source: 'microphone' | 'system'; text: string } | null>(null)
  const [liveCaption, setLiveCaption] = useState<CaptionEntry | null>(null)
  const [overlayOpen, setOverlayOpen] = useState(false)
  const [includeMyVoice, setIncludeMyVoice] = useState(true)
  const analysisLines = useMemo(() => {
    const finalized = sessionCaptions.filter((caption) => includeMyVoice || caption.source !== 'microphone')
    if (!liveCaption || (!includeMyVoice && liveCaption.source === 'microphone')) return finalized
    return [...finalized, { ...liveCaption, provisional: true }]
  }, [sessionCaptions, liveCaption, includeMyVoice])
  const [transcriptionLanguage, setTranscriptionLanguage] = useState<'auto' | 'english' | 'tagalog'>('english')
  const includeMyVoiceRef = useRef(true)
  const utteranceCounter = useRef(0)
  const transcriptionLanguageRef = useRef<'auto' | 'english' | 'tagalog'>('english')

  const persistCurrentMeeting = useCallback((endedAt?: string) => {
    const id = sessionIdRef.current
    const startedAt = sessionStartedAtRef.current
    if (!id || !startedAt) return
    void saveMeeting(createMeetingRecord(id, startedAt, sessionCaptionsRef.current, endedAt)).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not save meeting history.'))
    if (endedAt) {
      lastSessionIdRef.current = id
      sessionIdRef.current = null
      sessionStartedAtRef.current = null
    }
  }, [])
  const appendSessionCaption = useCallback((caption: CaptionEntry) => {
    const next = [...sessionCaptionsRef.current, caption]
    sessionCaptionsRef.current = next
    setSessionCaptions(next)
    persistCurrentMeeting()
  }, [persistCurrentMeeting])
  const correctSessionCaption = useCallback((captionId: string, correctedText: string) => {
    const meetingId = captionMeetingIdsRef.current.get(captionId)
    if (!meetingId) return
    if (sessionIdRef.current === meetingId) {
      const next = sessionCaptionsRef.current.map((entry) => entry.id === captionId ? { ...entry, correctedText, provisional: false } : entry)
      sessionCaptionsRef.current = next
      setSessionCaptions(next)
      persistCurrentMeeting()
    } else {
      void updateSavedMeetingCaption(meetingId, captionId, correctedText).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not save the corrected transcript.'))
    }
  }, [persistCurrentMeeting])
  const handleAssistantResult = useCallback((analysis: AssistantAnalysis, evidence: PdfEvidence[]) => {
    window.meetingAI.updateCaptionOverlayAssistant(analysis, evidence)
    const meetingId = sessionIdRef.current ?? lastSessionIdRef.current
    if (meetingId) {
      void saveMeetingAnalysis(meetingId, analysis, evidence).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not save local AI analysis.'))
    }
  }, [])
  const clearCurrentSessionCaptions = () => {
    sessionCaptionsRef.current = []
    captionMeetingIdsRef.current.clear()
    setSessionCaptions([])
    window.meetingAI.updateCaptionOverlayAssistant(null, [])
    persistCurrentMeeting()
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(CAPTION_STORAGE_KEY, JSON.stringify(captions)) } catch { /* Keep captions available in the current session if storage is full. */ }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [captions])

  const cancelWhisperIdleUnload = useCallback(() => {
    if (whisperIdleTimer.current !== null) {
      window.clearTimeout(whisperIdleTimer.current)
      whisperIdleTimer.current = null
    }
  }, [])

  const scheduleWhisperIdleUnload = useCallback(() => {
    cancelWhisperIdleUnload()
    whisperIdleTimer.current = window.setTimeout(() => {
      whisperIdleTimer.current = null
      if (!streamsRef.current.microphone && !streamsRef.current.system) {
        worker.current?.postMessage({ type: 'unload' })
      }
    }, WHISPER_IDLE_UNLOAD_MS)
  }, [cancelWhisperIdleUnload])

  const ensureTranscriberWorker = useCallback(() => {
    if (worker.current) return worker.current
    const transcriber = new Worker(new URL('./audio/transcriber.worker.ts', import.meta.url), { type: 'module' })
    worker.current = transcriber
    transcriber.onmessage = (event: MessageEvent<{ type: string; status?: 'idle' | 'loading' | 'ready'; device?: 'GPU' | 'CPU'; source?: 'microphone' | 'system'; text?: string; message?: string; id?: string }>) => {
      const message = event.data
      if (message.type === 'status' && message.status) {
        setModelStatus(message.status)
        if (message.device) setInferenceDevice(message.device)
        else if (message.status === 'idle') setInferenceDevice(null)
      }
      if (message.type === 'transcript' && message.source && message.text) {
        window.meetingAI.updateCaptionOverlay(message.source, message.text, message.id, transcriptionLanguageRef.current === 'english' && Boolean(message.id))
        if (!(transcriptionLanguageRef.current === 'english' && message.id)) {
          if (transcriptionLanguageRef.current === 'english') setSubtitle({ source: message.source, text: message.text })
          else setSubtitle((current) => {
            if (!current || current.source !== message.source) return { source: message.source!, text: message.text! }
            const separator = /^[,.;:!?]/.test(message.text!) ? '' : ' '
            const combined = `${current.text}${separator}${message.text}`
            return { source: current.source, text: combined.length > 180 ? `…${combined.slice(-179)}` : combined }
          })
        }
        setCaptions((current) => {
          if (transcriptionLanguageRef.current === 'english' && message.id) {
            const index = current.findIndex((entry) => entry.id === message.id)
            if (index >= 0) return current.map((entry, entryIndex) => entryIndex === index ? { ...entry, correctedText: message.text!, provisional: false } : entry)
          }
          return appendLiveCaption(current, { id: message.id, source: message.source!, text: message.text!, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
        })
        if (transcriptionLanguageRef.current === 'english' && message.id) {
          correctSessionCaption(message.id, message.text)
        }
      }
      if (message.type === 'error') setError(message.message ?? 'Local transcription failed.')
    }
    transcriber.postMessage({ type: 'source-enabled', source: 'microphone', enabled: includeMyVoiceRef.current })
    transcriber.postMessage({ type: 'language', language: transcriptionLanguageRef.current })
    return transcriber
  }, [correctSessionCaption])

  useEffect(() => {
    const activePipelines = pipelines.current
    const removeStreamingListener = window.meetingAI.onStreamingCaption((caption) => {
      setSubtitle({ source: caption.source, text: caption.text })
      window.meetingAI.updateCaptionOverlay(caption.source, caption.text)
      if (transcriptionLanguageRef.current === 'english') {
        const at = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        if (!caption.final) {
          setLiveCaption({ source: caption.source, text: caption.text, at })
          return
        }
        const id = `${Date.now()}-${caption.source}-${++utteranceCounter.current}`
        if (sessionIdRef.current) {
          const map = captionMeetingIdsRef.current
          map.set(id, sessionIdRef.current)
          if (map.size > MAX_CAPTION_MEETING_IDS) {
            const oldestKey = map.keys().next().value
            if (oldestKey !== undefined) map.delete(oldestKey)
          }
        }
        setLiveCaption(null)
        const entry = { id, source: caption.source, text: caption.text, at, provisional: true }
        setCaptions((current) => appendLiveCaption(current, entry))
        appendSessionCaption(entry)
        window.meetingAI.updateCaptionOverlay(caption.source, caption.text, id)
        const buffered = englishAudio.current.get(caption.source)
        if (buffered?.length) {
          const samples = new Float32Array(buffered.length)
          let offset = 0
          for (const chunk of buffered.chunks) { samples.set(chunk, offset); offset += chunk.length }
          englishAudio.current.set(caption.source, { chunks: [], length: 0, sampleRate: buffered.sampleRate })
          worker.current?.postMessage({ type: 'utterance', source: caption.source, sampleRate: buffered.sampleRate, samples, id }, [samples.buffer])
        }
      } else if (caption.final) {
        const entry = { source: caption.source, text: caption.text, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }
        setCaptions((current) => appendLiveCaption(current, entry))
        appendSessionCaption(entry)
      }
    })
    const removeStreamingErrorListener = window.meetingAI.onStreamingError(setError)
    const removeOverlayStateListener = window.meetingAI.onCaptionOverlayState(setOverlayOpen)
    return () => {
      cancelWhisperIdleUnload()
      try { window.localStorage.setItem(CAPTION_STORAGE_KEY, JSON.stringify(captionsRef.current)) } catch { /* Ignore storage quota errors on exit. */ }
      removeStreamingListener()
      removeStreamingErrorListener()
      removeOverlayStateListener()
      window.meetingAI.stopStreamingCaptions('microphone')
      window.meetingAI.stopStreamingCaptions('system')
      worker.current?.terminate()
      worker.current = null
      Object.values(activePipelines).forEach((pipeline) => {
        pipeline?.nodes.forEach((node) => node.disconnect())
        void pipeline?.context.close()
      })
      persistCurrentMeeting(new Date().toISOString())
    }
  }, [appendSessionCaption, cancelWhisperIdleUnload, persistCurrentMeeting])

  useEffect(() => {
    includeMyVoiceRef.current = includeMyVoice
    worker.current?.postMessage({ type: 'source-enabled', source: 'microphone', enabled: includeMyVoice })
  }, [includeMyVoice])

  useEffect(() => {
    worker.current?.postMessage({ type: 'language', language: transcriptionLanguage })
    transcriptionLanguageRef.current = transcriptionLanguage
    for (const source of ['microphone', 'system'] as const) {
      if (streamsRef.current[source]) {
        window.meetingAI.stopStreamingCaptions(source)
        if (transcriptionLanguage === 'english') {
          const sampleRate = pipelines.current[source]?.context.sampleRate ?? 48_000
          englishAudio.current.set(source, { chunks: [], length: 0, sampleRate })
          window.meetingAI.startStreamingCaptions(source)
        } else {
          englishAudio.current.delete(source)
        }
        worker.current?.postMessage({ type: 'load' })
      }
    }
  }, [transcriptionLanguage])

  useEffect(() => {
    void microphone.current.listDevices().then(setDevices).catch(() => setDevices([]))
    const refresh = () => void microphone.current.listDevices().then(setDevices).catch(() => setDevices([]))
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', refresh)
      Object.values(streamsRef.current).forEach((capture) => capture?.stop())
    }
  }, [])

  const start = async (source: 'microphone' | 'system') => {
    try {
      setError('')
      cancelWhisperIdleUnload()
      const capture = source === 'microphone'
        ? await microphone.current.start(selectedDevice || undefined)
        : await system.current.start()
      const transcriber = ensureTranscriberWorker()
      if (transcriptionLanguageRef.current === 'english') window.meetingAI.startStreamingCaptions(source)
      transcriber.postMessage({ type: 'load' })
      const context = new AudioContext()
      await context.audioWorklet.addModule(new URL('./audio/audio-capture-worklet.js', import.meta.url))
      await context.resume()
      if (!sessionIdRef.current) {
        sessionIdRef.current = crypto.randomUUID()
        lastSessionIdRef.current = null
        sessionStartedAtRef.current = new Date().toISOString()
        sessionCaptionsRef.current = []
        setSessionCaptions([])
        window.meetingAI.updateCaptionOverlayAssistant(null, [])
        persistCurrentMeeting()
      }
      englishAudio.current.set(source, { chunks: [], length: 0, sampleRate: context.sampleRate })
      const sourceNode = context.createMediaStreamSource(capture.stream)
      const worklet = new AudioWorkletNode(context, 'meetingai-audio-chunks', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
      const mutedOutput = context.createGain()
      mutedOutput.gain.value = 0
      sourceNode.connect(worklet)
      worklet.connect(mutedOutput)
      mutedOutput.connect(context.destination)
      worklet.port.onmessage = (event: MessageEvent<{ samples: Float32Array; rms: number }>) => {
        const { samples, rms } = event.data
        // Update the level bar directly from the worklet RMS to avoid extra AudioContexts and rAF loops.
        const meter = meterRefs.current[source]
        if (meter) {
          const now = performance.now()
          const state = meterState.current[source]
          if (now - state.lastUpdate >= 33) {
            const decibels = rms > 0 ? 20 * Math.log10(rms) : -Infinity
            const target = Math.max(0, Math.min(100, ((decibels + 55) / 49) * 100))
            const response = target > state.smoothed ? 0.48 : 0.2
            state.smoothed += (target - state.smoothed) * response
            meter.style.width = `${state.smoothed.toFixed(1)}%`
            state.lastUpdate = now
          }
        }
        if (source === 'microphone' && !includeMyVoiceRef.current) return
        if (transcriptionLanguageRef.current === 'english') {
          window.meetingAI.sendStreamingAudio(source, samples, context.sampleRate)
          const buffer = englishAudio.current.get(source)
          if (buffer) {
            buffer.chunks.push(samples)
            buffer.length += samples.length
            const maxSamples = Math.floor(buffer.sampleRate * MAX_ENGLISH_BUFFER_SECONDS)
            while (buffer.length > maxSamples && buffer.chunks.length > 1) {
              const dropped = buffer.chunks.shift()!
              buffer.length -= dropped.length
            }
          }
        } else {
          worker.current?.postMessage({ type: 'audio', source, sampleRate: context.sampleRate, samples }, [samples.buffer])
        }
      }
      pipelines.current[source] = { context, nodes: [sourceNode, worklet, mutedOutput] }
      setStreams((current) => {
        current[source]?.stop()
        const next = { ...current, [source]: capture }
        streamsRef.current = next
        return next
      })
      if (source === 'microphone') setDevices(await microphone.current.listDevices())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Audio capture could not start.')
    }
  }

  const stop = (source: 'microphone' | 'system') => {
    const buffered = englishAudio.current.get(source)
    if (transcriptionLanguageRef.current === 'english' && buffered?.length) {
      const samples = new Float32Array(buffered.length)
      let offset = 0
      for (const chunk of buffered.chunks) { samples.set(chunk, offset); offset += chunk.length }
      worker.current?.postMessage({ type: 'utterance', source, sampleRate: buffered.sampleRate, samples }, [samples.buffer])
    }
    englishAudio.current.delete(source)
    streamsRef.current[source]?.stop()
    window.meetingAI.stopStreamingCaptions(source)
    const pipeline = pipelines.current[source]
    pipeline?.nodes.forEach((node) => node.disconnect())
    void pipeline?.context.close()
    delete pipelines.current[source]
    meterState.current[source].smoothed = 0
    if (meterRefs.current[source]) meterRefs.current[source]!.style.width = '0%'
    setStreams((current) => {
      const next = { ...current, [source]: undefined }
      streamsRef.current = next
      return next
    })
    const otherSource: 'microphone' | 'system' = source === 'microphone' ? 'system' : 'microphone'
    if (!streamsRef.current[otherSource]) {
      persistCurrentMeeting(new Date().toISOString())
      scheduleWhisperIdleUnload()
    }
  }

  return <section className="audio-console">
    <div className="audio-console-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> PHASE 2 · AUDIO INPUTS</div><h2>Audio capture</h2><p>Choose each source independently. Capture is controlled locally by this window.</p></div><span className="capture-consent"><span/> Capture is off until you start a source</span></div>
    <div className="audio-source-grid">
      <AudioSourceCard title="Microphone" detail="Your voice · audio input" icon={<MicIcon/>} active={Boolean(streams.microphone)} stream={streams.microphone?.stream} meterRef={(el) => { meterRefs.current.microphone = el }} onStart={() => void start('microphone')} onStop={() => stop('microphone')}>
        <select value={selectedDevice} onChange={(event) => setSelectedDevice(event.target.value)} aria-label="Microphone device"><option value="">System default microphone</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.label}</option>)}</select>
      </AudioSourceCard>
      <AudioSourceCard title="System audio" detail={window.meetingAI.platform === 'win32' ? 'Windows output · loopback' : `Not available yet on ${window.meetingAI.platform}`} icon={<AudioLines size={17}/>} active={Boolean(streams.system)} stream={streams.system?.stream} meterRef={(el) => { meterRefs.current.system = el }} disabled={window.meetingAI.platform !== 'win32'} onStart={() => void start('system')} onStop={() => stop('system')} />
    </div>
    <div className="live-analysis-grid"><CaptionPanel modelStatus={modelStatus} inferenceDevice={inferenceDevice} captions={captions} liveCaption={liveCaption} subtitle={subtitle} includeMyVoice={includeMyVoice} onToggleVoice={() => { const next = !includeMyVoice; setIncludeMyVoice(next); if (!next) setSubtitle((current) => current?.source === 'microphone' ? null : current) }} onClearHistory={() => { setCaptions([]); clearCurrentSessionCaptions(); setLiveCaption(null); window.localStorage.removeItem(CAPTION_STORAGE_KEY); window.meetingAI.clearCaptionOverlay() }} language={transcriptionLanguage} onLanguageChange={setTranscriptionLanguage} overlayOpen={overlayOpen} onToggleOverlay={() => { if (overlayOpen) window.meetingAI.closeCaptionOverlay(); else { window.meetingAI.openCaptionOverlay(captions.map((caption, index) => ({ id: caption.id ?? `stored-${index}-${caption.at}`, source: caption.source, text: caption.text, ...(caption.correctedText ? { correctedText: caption.correctedText } : {}), at: caption.at }))); if (liveCaption) window.meetingAI.updateCaptionOverlay(liveCaption.source, liveCaption.text); else if (subtitle) window.meetingAI.updateCaptionOverlay(subtitle.source, subtitle.text) } }} />
      <div className="assistant-panels"><RecommendationPanel lines={analysisLines} onOpenDocuments={onOpenDocuments} onAnalysis={handleAssistantResult} /></div>
    </div>
    {error && <p className="audio-error" role="alert">{error}</p>}
  </section>
}

function CaptionOverlay() {
  type Snapshot = { entries: CaptionEntry[]; live: { source: 'microphone' | 'system'; text: string }; assistant: AssistantAnalysis | null; evidence: PdfEvidence[] }
  const [snapshot, setSnapshot] = useState<Snapshot>({ entries: [], live: { source: 'system', text: '' }, assistant: null, evidence: [] })
  const [alwaysOnTop, setAlwaysOnTop] = useState(() => window.localStorage.getItem('meetingai-overlay-topmost') !== 'false')
  const [opacity, setOpacity] = useState(() => {
    const saved = Number(window.localStorage.getItem('meetingai-overlay-opacity'))
    return Number.isFinite(saved) && saved >= 0.55 && saved <= 1 ? saved : 0.92
  })
  const conversation = useRef<HTMLDivElement>(null)
  useEffect(() => {
    document.documentElement.classList.add('overlay-page')
    const removeCaptionListener = window.meetingAI.onCaptionOverlay(setSnapshot)
    return () => {
      document.documentElement.classList.remove('overlay-page')
      removeCaptionListener()
    }
  }, [])
  useEffect(() => {
    if (conversation.current) conversation.current.scrollTop = conversation.current.scrollHeight
  }, [snapshot])
  useEffect(() => {
    window.localStorage.setItem('meetingai-overlay-topmost', String(alwaysOnTop))
    window.localStorage.setItem('meetingai-overlay-opacity', String(opacity))
    window.meetingAI.setCaptionOverlayPreferences({ alwaysOnTop, opacity })
  }, [alwaysOnTop, opacity])
  return <section className="caption-overlay-window" aria-live="polite">
    <header className="overlay-titlebar"><div className="overlay-title"><b>MEETINGAI ASSISTANT</b><small>Ctrl + Shift + Alt + O</small></div><div className="overlay-window-controls">
      <button type="button" aria-label={alwaysOnTop ? 'Turn always on top off' : 'Keep always on top'} title={alwaysOnTop ? 'Always on top: on' : 'Always on top: off'} onClick={() => setAlwaysOnTop((current) => !current)}>{alwaysOnTop ? <Pin size={14} /> : <PinOff size={14} />}</button>
      <button type="button" aria-label="Maximize or restore floating assistant" title="Maximize or restore" onClick={() => window.meetingAI.toggleCaptionOverlaySize()}><Maximize2 size={14} /></button>
      <button type="button" aria-label="Minimize floating assistant" title="Minimize" onClick={() => window.meetingAI.minimizeCaptionOverlay()}><Minimize2 size={14} /></button>
      <button type="button" aria-label="Close floating assistant" title="Close" onClick={() => window.meetingAI.closeCaptionOverlay()}><X size={15} /></button>
    </div></header>
    <div className="overlay-preferences"><label htmlFor="overlay-opacity">Transparency</label><input id="overlay-opacity" type="range" min="0.55" max="1" step="0.05" value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} /><span>{Math.round(opacity * 100)}%</span><small>Drag the top bar to move</small></div>
    <div className="floating-assistant-content">
      <section className="floating-caption-panel"><div className="floating-panel-heading"><b>Live captions</b><span>{snapshot.entries.length} saved lines</span></div><div className="caption-overlay-conversation" ref={conversation}>
        {snapshot.entries.map((entry) => <article className="overlay-caption-entry" key={entry.id}>
          <span className={`overlay-caption-source ${entry.source}`}>{entry.source === 'microphone' ? 'YOU' : 'SYSTEM'} <time>{entry.at}</time></span>
          {entry.correctedText ? <small className="overlay-caption-model">WHISPER FINAL</small> : null}
          <p>{entry.correctedText ?? entry.text}</p>
          {entry.correctedText && entry.correctedText.trim() !== entry.text.trim() ? <small>SHERPA LIVE HEARD: {entry.text}</small> : null}
        </article>)}
        {snapshot.live.text ? <article className="overlay-caption-entry overlay-caption-live"><span className={`overlay-caption-source ${snapshot.live.source}`}>{snapshot.live.source === 'microphone' ? 'YOU' : 'SYSTEM'} · LIVE</span><p>{snapshot.live.text}</p></article> : null}
        {!snapshot.entries.length && !snapshot.live.text ? <p className="overlay-caption-empty">Waiting for captions…</p> : null}
      </div></section>
      <RecommendationPanel lines={snapshot.entries} readOnly sharedAnalysis={snapshot.assistant} sharedEvidence={snapshot.evidence} />
    </div>
  </section>
}

function CaptionPanel({ modelStatus, inferenceDevice, captions, liveCaption, subtitle, includeMyVoice, onToggleVoice, onClearHistory, language, onLanguageChange, overlayOpen, onToggleOverlay }: { modelStatus: 'idle' | 'loading' | 'ready'; inferenceDevice: 'GPU' | 'CPU' | null; captions: CaptionEntry[]; liveCaption: CaptionEntry | null; subtitle: { source: 'microphone' | 'system'; text: string } | null; includeMyVoice: boolean; onToggleVoice: () => void; onClearHistory: () => void; language: 'auto' | 'english' | 'tagalog'; onLanguageChange: (language: 'auto' | 'english' | 'tagalog') => void; overlayOpen: boolean; onToggleOverlay: () => void }) {
  const visibleCaptions = captions.filter((caption) => includeMyVoice || caption.source !== 'microphone')
  const visibleLiveCaption = liveCaption && (includeMyVoice || liveCaption.source !== 'microphone') ? liveCaption : null
  const captionList = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (captionList.current) captionList.current.scrollTop = captionList.current.scrollHeight
  }, [visibleCaptions.length, visibleLiveCaption?.text])
  const statusClass = language === 'english' ? 'ready' : modelStatus
  const statusLabel = language === 'english' ? modelStatus === 'ready' ? `SHERPA LIVE | WHISPER MEDIUM.EN | ${inferenceDevice ?? 'LOCAL'}` : modelStatus === 'loading' ? 'SHERPA LIVE | LOADING WHISPER MEDIUM.EN' : 'SHERPA ENGLISH STREAMING' : modelStatus === 'ready' ? `WHISPER BASE | ${inferenceDevice ?? 'LOCAL'}` : modelStatus === 'loading' ? 'LOADING LOCAL MODEL' : 'MODEL STARTS WITH AUDIO'
  return <div className="caption-box">
    <div className="caption-heading"><b>Local live captions</b><div className="caption-options">
      <button className="overlay-toggle" type="button" aria-pressed={overlayOpen} onClick={onToggleOverlay}>{overlayOpen ? 'Hide overlay' : 'Floating overlay'}</button>
      <button className="clear-caption-history" type="button" onClick={onClearHistory} disabled={!captions.length}>Clear history</button>
      <div className="voice-toggle"><span>Include my voice</span><button type="button" role="switch" aria-label="Include my voice in live captions" aria-checked={includeMyVoice} onClick={onToggleVoice} className={`toggle-track ${includeMyVoice ? 'enabled' : ''}`}><i/></button></div>
      <select className="caption-language" aria-label="Transcription language" value={language} onChange={(event) => onLanguageChange(event.target.value as 'auto' | 'english' | 'tagalog')}><option value="auto">Auto language</option><option value="english">English</option><option value="tagalog">Filipino</option></select>
      <span className={`model-status ${statusClass}`}><i/>{statusLabel}</span>
    </div></div>
    <div className="subtitle-live" aria-live="polite"><span className={`caption-source ${subtitle?.source ?? 'system'}`}>{subtitle ? subtitle.source === 'microphone' ? 'YOU' : 'SYSTEM' : 'CAPTIONS'}</span><p>{subtitle?.text ?? 'Your live subtitles will appear here…'}</p></div>
    <div className="caption-list" ref={captionList}>{visibleCaptions.length || visibleLiveCaption ? <>{visibleCaptions.map((caption, index) => <div className={`caption-line${caption.provisional ? ' provisional' : ''}`} key={caption.id ?? `${caption.at}-${index}`}><time>{caption.at}</time><span className={`caption-source ${caption.source}`}>{caption.source === 'microphone' ? 'YOU' : 'SYSTEM'}</span><p>{caption.correctedText ? <small className="caption-engine-label">WHISPER FINAL: </small> : null}{caption.correctedText ?? caption.text}{caption.provisional ? <small className="caption-correction-status"> · SHERPA LIVE, CORRECTING</small> : null}{caption.correctedText && caption.correctedText.trim() !== caption.text.trim() ? <small className="caption-live-version">SHERPA LIVE HEARD: {caption.text}</small> : null}</p></div>)}{visibleLiveCaption ? <div className="caption-line live" key="live-caption"><time>{visibleLiveCaption.at}</time><span className={`caption-source ${visibleLiveCaption.source}`}>{visibleLiveCaption.source === 'microphone' ? 'YOU' : 'SYSTEM'}</span><p>{visibleLiveCaption.text}<small className="caption-correction-status"> · SHERPA LIVE</small></p></div> : null}</> : <p className="caption-empty">Start an audio source to load Whisper locally and see captions here. The first model download needs an internet connection; audio is transcribed on this device.</p>}</div>
  </div>
}

function MicIcon() { return <AudioLines size={17}/> }

function AudioSourceCard({ title, detail, icon, active, stream, meterRef, disabled = false, onStart, onStop, children }: { title: string; detail: string; icon: ReactNode; active: boolean; stream?: MediaStream; meterRef: (el: HTMLElement | null) => void; disabled?: boolean; onStart: () => void; onStop: () => void; children?: ReactNode }) {
  const [paused, setPaused] = useState(false)
  const localMeterRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!stream) return
    const handleEnded = () => onStop()
    const tracks = stream.getAudioTracks()
    tracks.forEach((track) => track.addEventListener('ended', handleEnded))
    return () => tracks.forEach((track) => track.removeEventListener('ended', handleEnded))
  }, [stream, onStop])
  useEffect(() => {
    if ((!stream || paused) && localMeterRef.current) localMeterRef.current.style.width = '0%'
  }, [stream, paused])
  useEffect(() => { stream?.getAudioTracks().forEach((track) => { track.enabled = !paused }) }, [stream, paused])
  return <article className="audio-source-card"><div className="audio-source-head"><span className={`audio-source-icon ${active ? 'active' : ''}`}>{icon}</span><div className="audio-source-info"><b>{title}</b><small>{active ? paused ? 'Paused' : 'Capturing' : detail}</small></div><span className={`audio-state ${active ? 'on' : ''}`}><i/>{active ? paused ? 'PAUSED' : 'LIVE' : disabled ? 'UNAVAILABLE' : 'OFF'}</span></div>
    {children && <div className="device-select">{children}</div>}
    <div className="meter-track" role="meter" aria-label={`${title} audio level`} aria-valuemin={0} aria-valuemax={100}><i ref={(el) => { localMeterRef.current = el; meterRef(el) }}/></div>
    <div className="audio-source-actions">{active ? <><button className="audio-secondary" onClick={() => setPaused((value) => !value)}>{paused ? 'Resume' : 'Pause'}</button><button className="audio-stop" onClick={() => { setPaused(false); onStop() }}>Stop capture</button></> : <button className="audio-start" disabled={disabled} onClick={onStart}>Start {title.toLowerCase()}</button>}</div>
  </article>
}

function MeetingRow({ initials, color, title, detail, time, duration, tags }: { initials: string; color: string; title: string; detail: string; time: string; duration: string; tags: string[] }) {
  return <div className="meeting-row"><div className={`meeting-avatar ${color}`}>{initials}</div><div className="meeting-info"><b>{title}</b><span>{detail}</span></div><div className="meeting-meta"><span>{time}</span><small><Clock3 size={12}/>{duration}</small></div><div className="meeting-tags">{tags.map(tag=><span key={tag}>{tag}</span>)}</div><button className="row-more" aria-label="Meeting options"><MoreHorizontal size={18}/></button></div>
}

export default App
