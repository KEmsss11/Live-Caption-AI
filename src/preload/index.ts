import { contextBridge, ipcRenderer } from 'electron'
import type { AssistantAnalysis } from '../renderer/src/localAssistantTypes'

contextBridge.exposeInMainWorld('meetingAI', {
  platform: process.platform,
  appVersion: process.env.npm_package_version ?? '0.1.0',
  getCloudAiSettings: () => ipcRenderer.invoke('cloud-ai:get-settings') as Promise<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; apiProtocol: 'responses' | 'chat-completions'; hasApiKey: boolean }>,
  saveCloudAiSettings: (settings: { enabled?: boolean; provider?: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model?: string; apiBaseUrl?: string; apiProtocol?: 'responses' | 'chat-completions'; apiKey?: string; clearApiKey?: boolean }) => ipcRenderer.invoke('cloud-ai:save-settings', settings) as Promise<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; apiProtocol: 'responses' | 'chat-completions'; hasApiKey: boolean }>,
  testCloudAiConnection: () => ipcRenderer.invoke('cloud-ai:test-connection') as Promise<string>,
  analyzeCloudAi: (lines: Array<{ source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>) => ipcRenderer.invoke('cloud-ai:analyze', lines) as Promise<AssistantAnalysis>,
  startStreamingCaptions: (source: 'microphone' | 'system') => ipcRenderer.send('caption:stream-start', source),
  stopStreamingCaptions: (source: 'microphone' | 'system') => ipcRenderer.send('caption:stream-stop', source),
  sendStreamingAudio: (source: 'microphone' | 'system', samples: Float32Array, sampleRate: number) => ipcRenderer.send('caption:stream-audio', source, samples, sampleRate),
  openCaptionOverlay: (history?: Array<{ id: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>) => ipcRenderer.send('caption:overlay-open', history),
  closeCaptionOverlay: () => ipcRenderer.send('caption:overlay-close'),
  minimizeCaptionOverlay: () => ipcRenderer.send('caption:overlay-minimize'),
  toggleCaptionOverlaySize: () => ipcRenderer.send('caption:overlay-toggle-size'),
  setCaptionOverlayPreferences: (preferences: { alwaysOnTop?: boolean; opacity?: number }) => ipcRenderer.send('caption:overlay-preferences', preferences),
  clearCaptionOverlay: () => ipcRenderer.send('caption:overlay-clear'),
  updateCaptionOverlay: (source: 'microphone' | 'system', text: string, id?: string, corrected = false) => ipcRenderer.send('caption:overlay-update', { source, text, id, corrected }),
  updateCaptionOverlayAssistant: (analysis: { intent: string; summary: string; questions: string[]; requests: string[]; problems: string[]; requirements: string[]; importantDetails: string[]; unresolvedIssues: string[]; recommendedResponse: string; nextSteps: string[]; followUpQuestions: string[]; evidenceUsed: string[]; confidence: 'low' | 'medium' | 'high' } | null, evidence: Array<{ documentId: string; fileName: string; page: number; excerpt: string; score: number; matchedTerms: number; queryTerms: number }>) => ipcRenderer.send('caption:overlay-assistant', { analysis, evidence }),
  onCaptionOverlay: (listener: (snapshot: { entries: Array<{ id: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>; live: { source: 'microphone' | 'system'; text: string }; assistant: { intent: string; summary: string; questions: string[]; requests: string[]; problems: string[]; requirements: string[]; importantDetails: string[]; unresolvedIssues: string[]; recommendedResponse: string; nextSteps: string[]; followUpQuestions: string[]; evidenceUsed: string[]; confidence: 'low' | 'medium' | 'high' } | null; evidence: Array<{ documentId: string; fileName: string; page: number; excerpt: string; score: number; matchedTerms: number; queryTerms: number }> }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: { entries: Array<{ id: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>; live: { source: 'microphone' | 'system'; text: string }; assistant: { intent: string; summary: string; questions: string[]; requests: string[]; problems: string[]; requirements: string[]; importantDetails: string[]; unresolvedIssues: string[]; recommendedResponse: string; nextSteps: string[]; followUpQuestions: string[]; evidenceUsed: string[]; confidence: 'low' | 'medium' | 'high' } | null; evidence: Array<{ documentId: string; fileName: string; page: number; excerpt: string; score: number; matchedTerms: number; queryTerms: number }> }) => listener(snapshot)
    ipcRenderer.on('caption:overlay-result', handler)
    return () => ipcRenderer.removeListener('caption:overlay-result', handler)
  },
  onCaptionOverlayState: (listener: (open: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, open: boolean) => listener(open)
    ipcRenderer.on('caption:overlay-state', handler)
    return () => ipcRenderer.removeListener('caption:overlay-state', handler)
  },
  onStreamingCaption: (listener: (caption: { source: 'microphone' | 'system'; text: string; final: boolean }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, caption: { source: 'microphone' | 'system'; text: string; final: boolean }) => listener(caption)
    ipcRenderer.on('caption:stream-result', handler)
    return () => ipcRenderer.removeListener('caption:stream-result', handler)
  },
  onStreamingError: (listener: (message: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, message: string) => listener(message)
    ipcRenderer.on('caption:stream-error', handler)
    return () => ipcRenderer.removeListener('caption:stream-error', handler)
  }
})
