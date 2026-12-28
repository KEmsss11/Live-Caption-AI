/** Convert mono Float32 audio to signed PCM16 at the requested sample rate. */
export function resampleMonoPcm16(samples: Float32Array, inputRate: number, targetRate = 24_000): Int16Array {
  if (!Number.isFinite(inputRate) || !Number.isFinite(targetRate) || inputRate <= 0 || targetRate <= 0) {
    throw new RangeError('Sample rates must be positive finite numbers.')
  }
  if (samples.length === 0) return new Int16Array(0)

  const outputLength = Math.max(1, Math.floor(samples.length * targetRate / inputRate))
  const output = new Int16Array(outputLength)
  for (let index = 0; index < outputLength; index++) {
    const position = index * inputRate / targetRate
    const leftIndex = Math.min(Math.floor(position), samples.length - 1)
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1)
    const fraction = position - leftIndex
    const sample = Math.max(-1, Math.min(1, samples[leftIndex] + (samples[rightIndex] - samples[leftIndex]) * fraction))
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}
