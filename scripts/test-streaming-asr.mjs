import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sherpa from 'sherpa-onnx-node'

const { OnlineRecognizer, readWave } = sherpa
const dirname = path.dirname(fileURLToPath(import.meta.url))
const modelDir = path.resolve(dirname, '../models/sherpa-onnx-streaming-zipformer-en-2023-06-26')
const recognizer = new OnlineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: path.join(modelDir, 'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx'),
      decoder: path.join(modelDir, 'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx'),
      joiner: path.join(modelDir, 'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx')
    },
    tokens: path.join(modelDir, 'tokens.txt'),
    numThreads: 2,
    provider: 'cpu'
  },
  decodingMethod: 'greedy_search',
  enableEndpoint: true
})

const audio = readWave(path.join(modelDir, 'test_wavs', '0.wav'))
const stream = recognizer.createStream()
const started = performance.now()
let partialUpdates = 0
let firstPartialMs = null
let lastText = ''
for (let offset = 0; offset < audio.samples.length; offset += 3_200) {
  stream.acceptWaveform({ samples: audio.samples.subarray(offset, offset + 3_200), sampleRate: audio.sampleRate })
  while (recognizer.isReady(stream)) recognizer.decode(stream)
  const partialText = recognizer.getResult(stream).text.trim()
  if (partialText && partialText !== lastText) {
    partialUpdates++
    if (firstPartialMs === null) firstPartialMs = Math.round(performance.now() - started)
    lastText = partialText
  }
}
stream.inputFinished()
while (recognizer.isReady(stream)) recognizer.decode(stream)
const elapsedMs = Math.round(performance.now() - started)
const result = recognizer.getResult(stream).text.trim()
if (!result) throw new Error('Streaming ASR returned an empty transcript.')
process.stdout.write(JSON.stringify({ sampleRate: audio.sampleRate, durationSeconds: audio.samples.length / audio.sampleRate, elapsedMs, firstPartialMs, partialUpdates, transcript: result }, null, 2) + '\n')
