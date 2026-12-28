import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, CheckCircle2, CircleHelp, Download, FileText, LoaderCircle, MessageSquareText, Send, Sparkles } from 'lucide-react'
import type { PdfEvidence } from './documentStore'
import type { AssistantAnalysis, AssistantContextLine } from './localAssistantTypes'

type ModelStatus = 'idle' | 'loading' | 'ready' | 'error'
type WorkerMessage =
  | { type: 'status'; status: 'loading' | 'ready'; device?: 'webgpu' | 'wasm'; progress?: number; file?: string }
  | { type: 'suggestion'; requestId: number; text: string }
  | { type: 'analysis'; requestId: number; analysis: AssistantAnalysis }
  | { type: 'error'; requestId?: number; message: string }

export default function RecommendationPanel({ lines, onOpenDocuments, onAnalysis, readOnly = false, sharedAnalysis = null, sharedEvidence = [] }: {
  lines: AssistantContextLine[]
  onOpenDocuments?: () => void
  onAnalysis?: (analysis: AssistantAnalysis, evidence: PdfEvidence[]) => void
  readOnly?: boolean
  sharedAnalysis?: AssistantAnalysis | null
  sharedEvidence?: PdfEvidence[]
}) {
  const worker = useRef<Worker | null>(null)
  const requestId = useRef(0)
  const lastCloudRequestAt = useRef(0)
  const evidenceByRequest = useRef(new Map<number, PdfEvidence[]>())
  const keyByRequest = useRef(new Map<number, string>())
  const context = useMemo(() => lines.slice(-4).map((line) => ({ source: line.source, at: line.at, text: line.correctedText?.trim() || line.text })), [lines])
  const contextKey = JSON.stringify(context)
  const [cloudSettings, setCloudSettings] = useState<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; hasApiKey: boolean } | null>(null)
  const [modelStatus, setModelStatus] = useState<ModelStatus>('idle')
  const [modelDevice, setModelDevice] = useState<'webgpu' | 'wasm'>('wasm')
  const [progress, setProgress] = useState<{ value: number; file: string }>({ value: 0, file: '' })
  const [result, setResult] = useState<{ key: string; analysis: AssistantAnalysis } | null>(null)
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null)
  const [analysisStatus, setAnalysisStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')
  const [evidence, setEvidence] = useState<PdfEvidence[]>([])

  useEffect(() => {
    if (readOnly) return
    let cancelled = false
    void window.meetingAI.getCloudAiSettings().then((settings) => { if (!cancelled) setCloudSettings(settings) }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not read Cloud AI settings.')
    })
    return () => { cancelled = true }
  }, [readOnly])

  const terminateWorker = useCallback(() => {
    worker.current?.terminate()
    worker.current = null
    evidenceByRequest.current.clear()
    keyByRequest.current.clear()
  }, [])

  const startLocalWorker = () => {
    terminateWorker()
    const assistantWorker = new Worker(new URL('./localAssistant.worker.ts', import.meta.url), { type: 'module' })
    worker.current = assistantWorker
    assistantWorker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data
      if (message.type === 'status') {
        setModelStatus(message.status)
        if (message.device) setModelDevice(message.device)
        if (typeof message.progress === 'number') setProgress({ value: message.progress, file: message.file ?? '' })
      } else if (message.type === 'suggestion') {
        if (message.requestId !== requestId.current) return
        setDraft({ key: keyByRequest.current.get(message.requestId) ?? '', text: message.text })
      } else if (message.type === 'analysis') {
        if (message.requestId !== requestId.current) return
        setResult({ key: keyByRequest.current.get(message.requestId) ?? '', analysis: message.analysis })
        setDraft(null)
        setAnalysisStatus('idle')
        onAnalysis?.(message.analysis, evidenceByRequest.current.get(message.requestId) ?? [])
        evidenceByRequest.current.delete(message.requestId)
        keyByRequest.current.delete(message.requestId)
      } else if (message.type === 'error') {
        if (message.requestId !== undefined && message.requestId !== requestId.current) return
        setError(message.message)
        if (message.requestId === undefined) setModelStatus('error')
        setAnalysisStatus('error')
        if (message.requestId !== undefined) {
          evidenceByRequest.current.delete(message.requestId)
          keyByRequest.current.delete(message.requestId)
        }
      }
    }
    setError('')
    setModelStatus('loading')
    assistantWorker.postMessage({ type: 'load' })
  }

  const unloadLocalModel = () => {
    terminateWorker()
    setModelStatus('idle')
    setProgress({ value: 0, file: '' })
    setDraft(null)
    setAnalysisStatus('idle')
    setError('')
  }

  useEffect(() => {
    if (readOnly || cloudSettings?.enabled) terminateWorker()
    return () => { terminateWorker() }
  }, [readOnly, cloudSettings?.enabled, terminateWorker])

  useEffect(() => {
    if (readOnly || !cloudSettings || (!cloudSettings.enabled && modelStatus !== 'ready')) return
    const currentRequest = ++requestId.current
    if (!context.length) return
    // Prune superseded request metadata so these maps stay bounded.
    evidenceByRequest.current.clear()
    keyByRequest.current.clear()
    keyByRequest.current.set(currentRequest, contextKey)
    let cancelled = false
    const timer = window.setTimeout(() => {
      setAnalysisStatus('loading')
      setError('')
      setDraft(null)
      if (cloudSettings.enabled) {
        lastCloudRequestAt.current = Date.now()
        void window.meetingAI.analyzeCloudAi(context).then((analysis) => {
          if (cancelled || currentRequest !== requestId.current) return
          setEvidence([])
          setResult({ key: contextKey, analysis })
          setAnalysisStatus('idle')
          onAnalysis?.(analysis, [])
        }).catch((cause: unknown) => {
          if (cancelled || currentRequest !== requestId.current) return
          setError(cause instanceof Error ? cause.message : 'Cloud AI analysis failed.')
          setAnalysisStatus('error')
        })
        return
      }
      // Fast local suggestions use transcript only. Keyword overlap is not
      // strong enough to treat a PDF page as relevant meeting evidence.
      setEvidence([])
      evidenceByRequest.current.set(currentRequest, [])
      worker.current?.postMessage({ type: 'analyze', requestId: currentRequest, lines: context, evidence: [] })
    }, cloudSettings.enabled ? Math.max(1_800, 8_000 - (Date.now() - lastCloudRequestAt.current)) : 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [readOnly, cloudSettings, modelStatus, context, contextKey, onAnalysis])

  const currentAnalysis = readOnly ? sharedAnalysis : result?.key === contextKey ? result.analysis : null
  const liveSuggestion = draft?.key === contextKey ? draft.text : ''
  const currentEvidence = readOnly ? sharedEvidence : evidence
  const providerName = cloudSettings?.provider === 'gemini' ? 'GEMINI' : cloudSettings?.provider === 'anthropic' ? 'CLAUDE' : cloudSettings?.provider === 'compatible' ? 'COMPATIBLE API' : 'OPENAI'
  const statusText = readOnly ? currentAnalysis ? 'ANALYSIS READY' : 'WAITING FOR LIVE AI' : cloudSettings?.enabled ? `${providerName} · ${cloudSettings.model}` : modelStatus === 'loading' ? `Loading local model${progress.value > 0 ? ` · ${Math.round(progress.value)}%` : ''}` : modelStatus === 'ready' ? `LOCAL READY · ${modelDevice === 'webgpu' ? 'GPU' : 'CPU'}` : modelStatus === 'error' ? 'MODEL ERROR' : 'MODEL NOT LOADED'

  return <aside className="recommendation-panel local-ai-panel" aria-label="Local AI meeting assistant">
    <div className="recommendation-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> {cloudSettings?.enabled ? 'CLOUD GENERATIVE AI' : 'LOCAL GENERATIVE AI'}</div><h2>Meeting assistant</h2><p>{cloudSettings?.enabled ? `${providerName} · ${cloudSettings.model} · transcript text only` : 'Qwen2.5 1.5B · English · on this device'}</p></div><span className={`recommendation-local ${modelStatus === 'error' ? 'model-error' : ''}`}><i />{statusText}</span></div>
    {!readOnly && cloudSettings && !cloudSettings.enabled && modelStatus !== 'ready' && <div className="local-model-card"><Sparkles size={15} /><div><b>{modelStatus === 'loading' ? 'Preparing the local model' : modelStatus === 'error' ? 'Local model could not load' : 'Load the local AI model'}</b><span>{modelStatus === 'loading' ? (progress.file ? `${progress.file} · ${Math.round(progress.value)}%` : 'The first load downloads about 1.3 GB. Later runs use the local cache on this drive.') : modelStatus === 'error' ? error : 'First use downloads about 1.3 GB. After it is cached, analysis runs locally and works offline.'}</span></div>{modelStatus !== 'loading' && <button onClick={startLocalWorker}>{modelStatus === 'error' ? 'Retry' : 'Load model'}</button>}</div>}
    {readOnly && !currentAnalysis && <div className="local-ai-empty"><MessageSquareText size={18} /><b>Waiting for local AI analysis</b><span>Open Live Meeting and load the local model to share analysis here.</span></div>}
    {!readOnly && modelStatus === 'ready' && !context.length && <div className="local-ai-empty"><MessageSquareText size={18} /><b>Waiting for conversation</b><span>Start an audio source to analyze the meeting.</span></div>}
    {!readOnly && modelStatus === 'ready' && context.length && !currentAnalysis && analysisStatus === 'loading' && !liveSuggestion && <div className="local-ai-empty"><LoaderCircle size={17} className="spin" /><b>Listening for a suggestion</b><span>The local model is reading the latest captions.</span></div>}
    {!readOnly && liveSuggestion && <section className="local-ai-live-suggestion"><h3><Sparkles size={12} />Live suggestion <span><LoaderCircle size={10} className="spin" /> Updating</span></h3><p>{liveSuggestion}</p></section>}
    {currentAnalysis?.mode === 'quick-local' && <div className="local-ai-results"><section className="local-ai-advice"><h3><Sparkles size={12} />Quick local suggestion</h3><p>{currentAnalysis.recommendedResponse}</p><small>Based on recent captions only. Check it against the full conversation.</small></section></div>}
    {currentAnalysis && currentAnalysis.mode !== 'quick-local' && <div className="local-ai-results">
      <section className="local-ai-summary"><span>MEETING SUMMARY</span><p>{currentAnalysis.summary}</p><div><b>Intent:</b> {currentAnalysis.intent}<small>Model confidence: {currentAnalysis.confidence}</small></div></section>
      <div className="local-ai-signal-grid">{[
        { label: 'Questions', items: currentAnalysis.questions, icon: CircleHelp },
        { label: 'Requests', items: currentAnalysis.requests, icon: Send },
        { label: 'Problems', items: currentAnalysis.problems, icon: AlertTriangle },
        { label: 'Requirements', items: currentAnalysis.requirements, icon: CheckCircle2 },
        { label: 'Important details', items: currentAnalysis.importantDetails, icon: FileText },
        { label: 'Unresolved issues', items: currentAnalysis.unresolvedIssues, icon: CircleHelp }
      ].filter((group) => group.items.length).map(({ label, items, icon: Icon }) => <section className="local-ai-group" key={label}><h3><Icon size={12} />{label}</h3><ul>{items.map((item, index) => <li key={`${label}-${index}`}>{item}</li>)}</ul></section>)}</div>
      <section className="local-ai-advice"><h3><MessageSquareText size={12} />Suggested response</h3><p>{currentAnalysis.recommendedResponse}</p></section>
      {currentAnalysis.nextSteps.length > 0 && <section className="local-ai-advice"><h3><CheckCircle2 size={12} />Next steps</h3><ol>{currentAnalysis.nextSteps.map((step, index) => <li key={`${step}-${index}`}>{step}</li>)}</ol></section>}
      {currentAnalysis.followUpQuestions.length > 0 && <section className="local-ai-advice"><h3><CircleHelp size={12} />Follow-up questions</h3><ul>{currentAnalysis.followUpQuestions.map((question, index) => <li key={`${question}-${index}`}>{question}</li>)}</ul></section>}
      <section className="local-ai-evidence"><h3><BookOpen size={12} />PDF evidence</h3>{currentEvidence.length ? currentEvidence.map((item) => <article key={`${item.documentId}-${item.page}`}><b>{item.fileName} · page {item.page}</b><p>{item.excerpt}</p>{!readOnly && <small>{item.matchedTerms}/{item.queryTerms} terms matched; relevance is not proof</small>}</article>) : <p>No relevant uploaded PDF passage was found. The response should be verified against an authoritative source.</p>}{currentAnalysis.evidenceUsed.length > 0 && <small>Model cited: {currentAnalysis.evidenceUsed.join(' · ')}</small>}</section>
    </div>}
    {analysisStatus === 'error' && <p role="alert" className="local-ai-error">{error}</p>}
    {modelStatus === 'ready' && analysisStatus === 'loading' && currentAnalysis && <div className="local-ai-updating"><LoaderCircle size={11} className="spin" />Updating analysis…</div>}
    {!readOnly && modelStatus === 'ready' && !cloudSettings?.enabled && <button className="recommendation-add-pdf" onClick={unloadLocalModel}>Unload local model (free RAM)</button>}
    {!readOnly && onOpenDocuments && modelStatus === 'ready' && <button className="recommendation-add-pdf" onClick={onOpenDocuments}><Download size={12} />Manage reference PDFs</button>}
  </aside>
}
