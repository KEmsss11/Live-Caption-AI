export function isUsableLocalSuggestion(value: string, transcriptText: string): boolean {
  const text = value.replace(/\s+/g, ' ').trim()
  const words = text.toLocaleLowerCase().match(/[a-z0-9']+/g) ?? []
  if (words.length < 4 || words.length > 42) return false
  if (/^(?:transcript|captions?|pdf excerpts?)\b/i.test(text)) return false
  if (/based on recent captions|check it against the full conversation/i.test(text)) return false

  const uniqueRatio = new Set(words).size / words.length
  if (words.length >= 14 && uniqueRatio < 0.58) return false

  const phraseCounts = new Map<string, number>()
  for (let index = 0; index <= words.length - 3; index += 1) {
    const phrase = words.slice(index, index + 3).join(' ')
    const count = (phraseCounts.get(phrase) ?? 0) + 1
    if (count > 1) return false
    phraseCounts.set(phrase, count)
  }

  const transcriptWords = new Set(transcriptText.toLocaleLowerCase().match(/[a-z0-9']+/g) ?? [])
  const overlap = words.filter((word) => transcriptWords.has(word)).length / words.length
  return words.length < 12 || overlap < 0.82
}
