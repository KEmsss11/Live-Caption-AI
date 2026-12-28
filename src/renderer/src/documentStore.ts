const DATABASE_NAME = 'meetingai-local-knowledge'
const STORE_NAME = 'documents'
export type PdfEvidence = { documentId: string; fileName: string; page: number; excerpt: string; score: number; matchedTerms: number; queryTerms: number }

const ignoredTerms = new Set(['about', 'after', 'again', 'also', 'and', 'are', 'because', 'been', 'before', 'being', 'could', 'does', 'from', 'have', 'here', 'into', 'just', 'like', 'need', 'needs', 'please', 'should', 'that', 'them', 'then', 'there', 'these', 'they', 'this', 'want', 'what', 'when', 'where', 'which', 'will', 'with', 'would', 'your', 'you'])

function searchTerms(query: string): string[] {
  return [...new Set(query.toLocaleLowerCase().match(/[a-z0-9]{3,}/g) ?? [])].filter((term) => !ignoredTerms.has(term)).slice(0, 16)
}

function makeExcerpt(text: string, terms: string[]): string {
  const lower = text.toLocaleLowerCase()
  const firstIndex = Math.min(...terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0))
  const start = Math.max(0, firstIndex - 65)
  return `${start ? '…' : ''}${text.slice(start, start + 275).trim()}${start + 275 < text.length ? '…' : ''}`
}

export async function getLocalDocumentCount(): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      if (!request.result.objectStoreNames.contains('meetings')) request.result.createObjectStore('meetings', { keyPath: 'id' })
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open the local document library.'))
    request.onsuccess = () => {
      const countRequest = request.result.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).count()
      countRequest.onsuccess = () => { resolve(countRequest.result); request.result.close() }
      countRequest.onerror = () => { reject(countRequest.error ?? new Error('Could not count local documents.')); request.result.close() }
    }
  })
}

export async function searchLocalDocuments(query: string, limit = 4): Promise<PdfEvidence[]> {
  const terms = searchTerms(query)
  if (!terms.length) return []
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      if (!request.result.objectStoreNames.contains('meetings')) request.result.createObjectStore('meetings', { keyPath: 'id' })
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open the local document library.'))
    request.onsuccess = () => {
      const database = request.result
      const read = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
      read.onerror = () => { reject(read.error ?? new Error('Could not search local documents.')); database.close() }
      read.onsuccess = () => {
        const results: PdfEvidence[] = []
        for (const document of read.result as Array<{ id: string; name: string; pages: Array<{ page: number; text: string }> }>) {
          for (const page of document.pages ?? []) {
            const lower = page.text.toLocaleLowerCase()
            const matched = terms.filter((term) => lower.includes(term))
            if (!matched.length) continue
            results.push({ documentId: document.id, fileName: document.name, page: page.page, excerpt: makeExcerpt(page.text, matched), score: matched.length / terms.length, matchedTerms: matched.length, queryTerms: terms.length })
          }
        }
        database.close()
        resolve(results.sort((a, b) => b.score - a.score || b.matchedTerms - a.matchedTerms).slice(0, limit))
      }
    }
  })
}
