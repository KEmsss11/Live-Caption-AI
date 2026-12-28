import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Search, Trash2, Upload } from 'lucide-react'
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist'

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

type PageText = { page: number; text: string }
type KnowledgeDocument = { id: string; name: string; size: number; addedAt: string; pageCount: number; pages: PageText[] }
const DATABASE_NAME = 'meetingai-local-knowledge'
const STORE_NAME = 'documents'

function openDocumentDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      if (!request.result.objectStoreNames.contains('meetings')) request.result.createObjectStore('meetings', { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open the local document library.'))
  })
}

async function readDocuments(): Promise<KnowledgeDocument[]> {
  const database = await openDocumentDatabase()
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
    request.onsuccess = () => { database.close(); resolve((request.result as KnowledgeDocument[]).sort((a, b) => b.addedAt.localeCompare(a.addedAt))) }
    request.onerror = () => { database.close(); reject(request.error ?? new Error('Could not read the local document library.')) }
  })
}

async function saveDocument(document: KnowledgeDocument): Promise<void> {
  const database = await openDocumentDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(document)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not save the document locally.')) }
  })
}

async function deleteDocument(id: string): Promise<void> {
  const database = await openDocumentDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(id)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not remove the document.')) }
  })
}

async function extractPdf(file: File): Promise<KnowledgeDocument> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const pdf = await getDocument({ data: bytes }).promise
  const pages: PageText[] = []
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items.map((item) => 'str' in item ? item.str : '').join(' ').replace(/\s+/g, ' ').trim()
    pages.push({ page: pageNumber, text })
    page.cleanup()
  }
  await pdf.destroy()
  return { id: crypto.randomUUID(), name: file.name, size: file.size, addedAt: new Date().toISOString(), pageCount: pages.length, pages }
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function snippet(text: string, query: string): string {
  const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
  if (index < 0) return text.slice(0, 190)
  const start = Math.max(0, index - 65)
  return `${start ? '…' : ''}${text.slice(start, Math.min(text.length, index + query.length + 125))}${start + 190 < text.length ? '…' : ''}`
}

export default function DocumentsPage({ onCountChange }: { onCountChange: (count: number) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    void readDocuments().then((loaded) => { setDocuments(loaded); onCountChange(loaded.length) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load documents.'))
  }, [onCountChange])

  const matchingDocuments = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    if (!normalized) return documents.map((document) => ({ document, matches: [] as Array<{ page: number; text: string }> }))
    return documents.map((document) => ({
      document,
      matches: document.pages.filter((page) => page.text.toLocaleLowerCase().includes(normalized)).map((page) => ({ page: page.page, text: snippet(page.text, query.trim()) }))
    })).filter(({ document, matches }) => document.name.toLocaleLowerCase().includes(normalized) || matches.length > 0)
  }, [documents, query])

  async function importFiles(fileList: FileList | File[]) {
    const pdfFiles = Array.from(fileList).filter((file) => file.type === 'application/pdf' || file.name.toLocaleLowerCase().endsWith('.pdf'))
    if (!pdfFiles.length) { setError('Choose one or more PDF files.'); return }
    setBusy(true)
    setError('')
    try {
      const imported: KnowledgeDocument[] = []
      for (const file of pdfFiles) {
        const document = await extractPdf(file)
        await saveDocument(document)
        imported.push(document)
      }
      setDocuments((current) => [...imported, ...current])
      onCountChange(documents.length + imported.length)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'PDF import failed. This file may be encrypted or damaged.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function removeDocument(document: KnowledgeDocument) {
    try {
      await deleteDocument(document.id)
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      onCountChange(documents.length - 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove this document.')
    }
  }

  return <section className="documents-page">
    <div className="documents-title-row"><div><div className="eyebrow"><span className="eyebrow-line" /> MODULE 3 · LOCAL PDF KNOWLEDGE</div><h1>Documents</h1><p className="subtitle">Add reference PDFs and search their extracted text by page.</p></div><button className="documents-add-button" onClick={() => input.current?.click()} disabled={busy}><Upload size={15} />{busy ? 'Indexing…' : 'Add PDFs'}</button><input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(event) => { if (event.target.files) void importFiles(event.target.files) }} /></div>
    <div className="documents-summary"><div><b>{documents.length}</b><span>documents indexed</span></div><div><b>{documents.reduce((sum, document) => sum + document.pageCount, 0)}</b><span>pages extracted</span></div><small>Files and extracted text stay in this app’s local browser storage.</small></div>
    <label className="documents-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search document names and contents…" /><kbd>PDF text</kbd></label>
    {error && <div role="alert" className="documents-error">{error}</div>}
    <div className={`documents-dropzone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); void importFiles(event.dataTransfer.files) }}>
      <Upload size={18} /><span>Drop PDF files here or <button onClick={() => input.current?.click()}>browse your computer</button></span><small>Text PDFs are searchable by page. Scanned image PDFs need OCR, which is not included yet.</small>
    </div>
    <div className="documents-results-heading"><h2>{query.trim() ? `Search results (${matchingDocuments.length})` : 'Your library'}</h2>{busy && <span className="model-status loading"><i />Extracting PDF text</span>}</div>
    {matchingDocuments.length ? <div className="documents-library">{matchingDocuments.map(({ document, matches }) => <article className="knowledge-document" key={document.id}>
      <div className="knowledge-document-head"><span className="knowledge-document-icon"><FileText size={18} /></span><div><b title={document.name}>{document.name}</b><small>PDF · {document.pageCount} pages · {formatSize(document.size)} · Added {new Date(document.addedAt).toLocaleDateString()}</small></div><button className="document-remove" aria-label={`Remove ${document.name}`} title="Remove document" onClick={() => void removeDocument(document)}><Trash2 size={15} /></button></div>
      {query.trim() && (matches.length ? <div className="document-matches">{matches.slice(0, 8).map((match) => <div className="document-match" key={`${document.id}-${match.page}`}><span>Page {match.page}</span><p>{match.text}</p></div>)}{matches.length > 8 && <small className="match-overflow">and {matches.length - 8} more matching pages</small>}</div> : <p className="document-name-match">Name matches. No page text contains “{query.trim()}”.</p>)}
    </article>)}</div> : <div className="documents-empty"><BookOpenEmpty /> <b>{query.trim() ? 'No matching pages or documents' : 'Your document library is empty'}</b><span>{query.trim() ? 'Try a shorter search term.' : 'Add PDFs to build a local, page-aware reference library.'}</span></div>}
  </section>
}

function BookOpenEmpty() { return <span className="documents-empty-icon"><FileText size={21} /></span> }
