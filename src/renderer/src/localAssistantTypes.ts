export type AssistantAnalysis = {
  mode?: 'quick-local'
  intent: string
  summary: string
  questions: string[]
  requests: string[]
  problems: string[]
  requirements: string[]
  importantDetails: string[]
  unresolvedIssues: string[]
  recommendedResponse: string
  nextSteps: string[]
  followUpQuestions: string[]
  evidenceUsed: string[]
  confidence: 'low' | 'medium' | 'high'
}

export type AssistantContextLine = { source: 'microphone' | 'system'; text: string; correctedText?: string; at: string }
export type AssistantEvidence = { fileName: string; page: number; excerpt: string }
