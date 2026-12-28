import { describe, expect, it } from 'vitest'
import { createMeetingRecord, formatMeetingExport } from './meetingStore'

describe('meeting history records', () => {
  it('creates a durable session record and leaves AI notes for the local model', () => {
    const record = createMeetingRecord('meeting-1', '2026-12-26T10:00:00.000Z', [
      { source: 'system', text: 'Could you send the report by Friday?', at: '10:01:00' },
      { source: 'system', text: 'The invoice export is not working.', at: '10:02:00' },
      { source: 'system', text: 'We need to keep the monthly report under ten pages.', at: '10:03:00' }
    ], '2026-12-26T10:20:00.000Z')
    expect(record.durationMs).toBe(20 * 60_000)
    expect(record.captions).toHaveLength(3)
    expect(record.actionItems).toEqual([])
    expect(record.requirements).toEqual([])
    expect(record.openItems).toEqual([])
    expect(record.recommendations).toEqual([])
    expect(record.summary).toContain('Local AI summary will appear')
  })

  it('exports notes and the corrected transcript text', () => {
    const record = createMeetingRecord('meeting-2', '2026-12-26T10:00:00.000Z', [
      { id: 'line-1', source: 'microphone', text: 'I need help.', correctedText: 'I need the new invoice.', at: '10:01:00' }
    ])
    const output = formatMeetingExport(record)
    expect(output).toContain('TRANSCRIPT')
    expect(output).toContain('[10:01:00] YOU: I need the new invoice.')
    expect(output).not.toContain('[10:01:00] YOU: I need help.')
  })
})
