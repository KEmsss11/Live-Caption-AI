import type { AssistantAnalysis } from '../localAssistantTypes'
import type { PdfEvidence } from '../documentStore'

export {}

declare global {
  interface Window {
    meetingAI: {
      platform: string
      appVersion: string
      getCloudAiSettings(): Promise<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; apiProtocol: 'responses' | 'chat-completions'; hasApiKey: boolean }>
      saveCloudAiSettings(settings: { enabled?: boolean; provider?: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model?: string; apiBaseUrl?: string; apiProtocol?: 'responses' | 'chat-completions'; apiKey?: string; clearApiKey?: boolean }): Promise<{ enabled: boolean; provider: 'openai' | 'gemini' | 'anthropic' | 'compatible'; model: string; apiBaseUrl: string; apiProtocol: 'responses' | 'chat-completions'; hasApiKey: boolean }>
      testCloudAiConnection(): Promise<string>
      analyzeCloudAi(lines: Array<{ source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>): Promise<AssistantAnalysis>
      startStreamingCaptions(source: 'microphone' | 'system'): void
      stopStreamingCaptions(source: 'microphone' | 'system'): void
      sendStreamingAudio(source: 'microphone' | 'system', samples: Float32Array, sampleRate: number): void
      openCaptionOverlay(history?: Array<{ id: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>): void
      closeCaptionOverlay(): void
      minimizeCaptionOverlay(): void
      toggleCaptionOverlaySize(): void
      setCaptionOverlayPreferences(preferences: { alwaysOnTop?: boolean; opacity?: number }): void
      updateCaptionOverlayAssistant(analysis: AssistantAnalysis | null, evidence: PdfEvidence[]): void
      clearCaptionOverlay(): void
      updateCaptionOverlay(source: 'microphone' | 'system', text: string, id?: string, corrected?: boolean): void
      onCaptionOverlay(listener: (snapshot: { entries: Array<{ id: string; source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }>; live: { source: 'microphone' | 'system'; text: string }; assistant: AssistantAnalysis | null; evidence: PdfEvidence[] }) => void): () => void
      onCaptionOverlayState(listener: (open: boolean) => void): () => void
      onStreamingCaption(listener: (caption: { source: 'microphone' | 'system'; text: string; final: boolean }) => void): () => void
      onStreamingError(listener: (message: string) => void): () => void
    }
  }
}
