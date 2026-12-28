import { env, pipeline } from '@huggingface/transformers'

type Source = 'microphone' | 'system'
type Input =
  | { type: 'load' }
  | { type: 'unload' }
  | { type: 'source-enabled'; source: Source; enabled: boolean }
  | { type: 'language'; language: 'auto' | 'english' | 'tagalog' }
  | { type: 'audio'; source: Source; sampleRate: number; samples: Float32Array }
  | { type: 'utterance'; source: Source; sampleRate: number; samples: Float32Array; id?: string }
type Output =
  | { type: 'status'; status: 'idle' | 'loading' | 'ready'; device?: 'GPU' | 'CPU' }
  | { type: 'transcript'; source: Source; text: string; final: boolean; id?: string }
  | { type: 'error'; message: string }

type Asr = ((audio: Float32Array, options?: Record<string, unknown>) => Promise<{ text?: string }>) & { dispose?: () => Promise<void> }
// Use the maintained timestamped exports. The base/small.en merged decoder
// exports can contain an invalid outer-scope logits output in some dtypes.
const BASE_MODEL_ID = 'onnx-community/whisper-base_timestamped'
const ENGLISH_MODEL_ID = 'onnx-community/whisper-medium.en_timestamped'
// Three-second windows retain useful context while producing captions sooner.
const SEGMENT_SECONDS = 3
const HOP_SECONDS = 1
const MAX_QUEUE_SECONDS = 15
const MAX_PENDING_UTTERANCES = 4
const TARGET_SAMPLE_RATE = 16_000

const queues = new Map<Source, Float32Array[]>()
const lengths = new Map<Source, number>()
const enabledSources = new Set<Source>(['microphone', 'system'])
const previousWindowText = new Map<Source, string>()
const pendingUtterances: Array<{ source: Source; sampleRate: number; samples: Float32Array; id?: string }> = []
let activeModelId: string | null = null
let activeTranscriberPromise: Promise<Asr> | null = null
let modelGeneration = 0
let inferenceBusy = false
let transcriptCounter = 0
let language: 'auto' | 'english' | 'tagalog' = 'auto'
let inferenceDevice: 'GPU' | 'CPU' = 'CPU'

const send = (message: Output) => self.postMessage(message)

function resampleTo16kFloat32(samples: Float32Array, inputRate: number): Float32Array {
  if (samples.length === 0) return new Float32Array(0)
  if (inputRate === TARGET_SAMPLE_RATE) return samples
  const outputLength = Math.max(1, Math.floor(samples.length * TARGET_SAMPLE_RATE / inputRate))
  const output = new Float32Array(outputLength)
  for (let index = 0; index < outputLength; index++) {
    const position = index * inputRate / TARGET_SAMPLE_RATE
    const leftIndex = Math.min(Math.floor(position), samples.length - 1)
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1)
    const fraction = position - leftIndex
    const sample = samples[leftIndex] + (samples[rightIndex] - samples[leftIndex]) * fraction
    output[index] = sample < -1 ? -1 : sample > 1 ? 1 : sample
  }
  return output
}

function trimQueue(source: Source, sampleRate: number): void {
  const queue = queues.get(source)
  if (!queue) return
  const maxSamples = Math.floor(sampleRate * MAX_QUEUE_SECONDS)
  let total = lengths.get(source) ?? 0
  while (total > maxSamples && queue.length) {
    const head = queue[0]
    const excess = total - maxSamples
    if (head.length <= excess) {
      queue.shift()
      total -= head.length
    } else {
      // Drop oldest audio slice to keep memory bounded when inference falls behind.
      queue[0] = head.subarray(excess)
      total -= excess
    }
  }
  lengths.set(source, total)
}

async function disposeActiveTranscriber(): Promise<void> {
  modelGeneration += 1
  const existing = activeTranscriberPromise
  activeTranscriberPromise = null
  activeModelId = null
  if (!existing) return
  try {
    const instance = await existing
    await instance.dispose?.()
  } catch {
    // Ignore errors while tearing down a failed or already-disposed pipeline.
  }
}

async function getTranscriber(): Promise<Asr> {
  const modelId = language === 'english' ? ENGLISH_MODEL_ID : BASE_MODEL_ID
  if (activeModelId === modelId && activeTranscriberPromise) return activeTranscriberPromise

  // Keep only one Whisper model resident in RAM at a time.
  if (activeTranscriberPromise) await disposeActiveTranscriber()

  const generation = ++modelGeneration
  activeModelId = modelId
  send({ type: 'status', status: 'loading' })
  env.useBrowserCache = true
  env.allowRemoteModels = true

  const promise = (async () => {
    const gpuAvailable = await (async () => {
      try {
        const gpuNavigator = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }
        return Boolean(await gpuNavigator.gpu?.requestAdapter())
      } catch { return false }
    })()
    if (gpuAvailable) {
      try {
        // These timestamped repos ship encoder_model_q4.onnx, but not
        // encoder_model_q4f16.onnx. q4 is available for both encoder and decoder.
        const gpuPipeline = await pipeline('automatic-speech-recognition', modelId, { device: 'webgpu', dtype: 'q4' })
        inferenceDevice = 'GPU'
        return gpuPipeline as unknown as Asr
      } catch {
        // Fall back to the widely supported CPU/WASM path if WebGPU initialization fails.
      }
    }
    inferenceDevice = 'CPU'
    return await pipeline('automatic-speech-recognition', modelId, { device: 'wasm', dtype: 'q4' }) as unknown as Asr
  })()

  activeTranscriberPromise = promise
  promise.then(async (instance) => {
    if (generation !== modelGeneration) {
      try { await instance.dispose?.() } catch { /* Already torn down. */ }
      return
    }
    send({ type: 'status', status: 'ready', device: inferenceDevice })
  }).catch((error: unknown) => {
    if (generation === modelGeneration) {
      activeTranscriberPromise = null
      activeModelId = null
      send({ type: 'status', status: 'idle' })
      send({ type: 'error', message: error instanceof Error ? error.message : 'Could not load the local Whisper model.' })
    }
  })

  return promise
}

async function runNextWork(preferredSampleRate?: number): Promise<void> {
  if (inferenceBusy) return

  // Prioritize finalized utterances first, one at a time, to avoid peak tensor spikes.
  const utterance = pendingUtterances.shift()
  if (utterance) {
    if (!enabledSources.has(utterance.source)) {
      void runNextWork(preferredSampleRate)
      return
    }
    inferenceBusy = true
    try {
      const transcriber = await getTranscriber()
      const normalized = resampleTo16kFloat32(utterance.samples, utterance.sampleRate)
      const result = await transcriber(normalized)
      const text = result.text?.trim()
      if (text && enabledSources.has(utterance.source)) send({ type: 'transcript', source: utterance.source, text, final: true, id: utterance.id })
    } catch (error) {
      send({ type: 'error', message: error instanceof Error ? error.message : 'Whisper could not refine the English transcript.' })
    } finally {
      inferenceBusy = false
      void runNextWork(preferredSampleRate)
    }
    return
  }

  if (!preferredSampleRate) return
  for (const source of enabledSources) {
    const queue = queues.get(source) ?? []
    const total = lengths.get(source) ?? 0
    const needed = Math.floor(preferredSampleRate * SEGMENT_SECONDS)
    const hop = Math.floor(preferredSampleRate * HOP_SECONDS)
    if (total < needed) continue

    inferenceBusy = true
    const input = new Float32Array(needed)
    let written = 0
    for (const block of queue) {
      const amount = Math.min(needed - written, block.length)
      input.set(block.subarray(0, amount), written)
      written += amount
      if (written >= needed) break
    }
    let remainingHop = hop
    while (remainingHop > 0 && queue.length) {
      const head = queue[0]
      const amount = Math.min(remainingHop, head.length)
      if (amount === head.length) queue.shift()
      else queue[0] = head.subarray(amount)
      remainingHop -= amount
    }
    lengths.set(source, total - hop)
    queues.set(source, queue)
    try {
      const transcriber = await getTranscriber()
      const normalized = resampleTo16kFloat32(input, preferredSampleRate)
      const result = await transcriber(normalized, { task: 'transcribe', ...(language === 'auto' ? {} : { language }) })
      if (result.text?.trim()) {
        const current = result.text.trim()
        const previous = previousWindowText.get(source) ?? ''
        const words = (value: string) => value.split(/\s+/).filter(Boolean)
        const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}']/gu, '')
        const oldWords = words(previous)
        const newWords = words(current)
        let overlap = 0
        for (let count = Math.min(10, oldWords.length, newWords.length); count > 0; count--) {
          const oldTail = oldWords.slice(-count).map(normalize)
          const newHead = newWords.slice(0, count).map(normalize)
          if (oldTail.every((word, index) => word === newHead[index])) { overlap = count; break }
        }
        const delta = newWords.slice(overlap).join(' ')
        previousWindowText.set(source, current)
        if (delta && enabledSources.has(source)) send({ type: 'transcript', source, text: delta, final: true, id: `${Date.now()}-${source}-${++transcriptCounter}` })
      }
    } catch (error) {
      send({ type: 'error', message: error instanceof Error ? error.message : 'Local transcription failed.' })
    } finally {
      inferenceBusy = false
      void runNextWork(preferredSampleRate)
    }
    return
  }
}

self.onmessage = (event: MessageEvent<Input>) => {
  const message = event.data
  if (message.type === 'load') {
    void getTranscriber().catch(() => undefined)
    return
  }
  if (message.type === 'unload') {
    queues.clear()
    lengths.clear()
    pendingUtterances.length = 0
    previousWindowText.clear()
    void disposeActiveTranscriber().then(() => send({ type: 'status', status: 'idle' }))
    return
  }
  if (message.type === 'source-enabled') {
    if (message.enabled) enabledSources.add(message.source)
    else {
      enabledSources.delete(message.source)
      queues.delete(message.source)
      lengths.delete(message.source)
      previousWindowText.delete(message.source)
    }
    return
  }
  if (message.type === 'language') {
    language = message.language
    return
  }
  if (message.type === 'utterance') {
    if (!enabledSources.has(message.source) || !message.samples.length) return
    if (pendingUtterances.length >= MAX_PENDING_UTTERANCES) pendingUtterances.shift()
    pendingUtterances.push({ source: message.source, sampleRate: message.sampleRate, samples: message.samples, id: message.id })
    void runNextWork()
    return
  }
  if (message.type !== 'audio') return
  if (!enabledSources.has(message.source)) return
  const queue = queues.get(message.source) ?? []
  queue.push(message.samples)
  queues.set(message.source, queue)
  lengths.set(message.source, (lengths.get(message.source) ?? 0) + message.samples.length)
  trimQueue(message.source, message.sampleRate)
  void runNextWork(message.sampleRate)
}
