import { describe, expect, it } from 'vitest'
import { isUsableLocalSuggestion } from './localAssistantQuality'

describe('local quick suggestion quality gate', () => {
  it('rejects the repeated transcript-like output shown in the report', () => {
    const bad = 'Transcript Translated to be fact. To Be Fact. To Be To Answer A A A An An An An An An A N An AN AN AN AN AN AL A R R R BR BR NNN NNN'
    expect(isUsableLocalSuggestion(bad, 'Can you tell me examples of this type?')).toBe(false)
  })

  it('rejects an answer that mostly copies the transcript', () => {
    const transcript = 'Please provide examples of this type of information and explain what information is subject to it.'
    expect(isUsableLocalSuggestion(transcript, transcript)).toBe(false)
  })

  it('keeps a concise response that answers the meeting request', () => {
    const suggestion = 'Could you share one specific example so I can point you to the right information?'
    expect(isUsableLocalSuggestion(suggestion, 'Please provide examples of this type of information.')).toBe(true)
  })
})
