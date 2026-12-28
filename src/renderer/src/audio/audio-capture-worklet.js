/* global AudioWorkletProcessor, registerProcessor */
class AudioChunkProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Float32Array(4096)
    this.offset = 0
    this.sumSquares = 0
  }

  process(inputs) {
    const channels = inputs[0]
    if (!channels || channels.length === 0) return true
    const length = channels[0].length
    const mono = new Float32Array(length)
    for (const channel of channels) {
      for (let index = 0; index < length; index++) mono[index] += channel[index] / channels.length
    }
    let inputOffset = 0
    while (inputOffset < mono.length) {
      const copyLength = Math.min(this.samples.length - this.offset, mono.length - inputOffset)
      const slice = mono.subarray(inputOffset, inputOffset + copyLength)
      this.samples.set(slice, this.offset)
      for (let index = 0; index < copyLength; index++) {
        const sample = slice[index]
        this.sumSquares += sample * sample
      }
      this.offset += copyLength
      inputOffset += copyLength
      if (this.offset === this.samples.length) {
        const chunk = this.samples
        const rms = Math.sqrt(this.sumSquares / chunk.length)
        this.samples = new Float32Array(4096)
        this.offset = 0
        this.sumSquares = 0
        this.port.postMessage({ samples: chunk, rms }, [chunk.buffer])
      }
    }
    return true
  }
}

registerProcessor('meetingai-audio-chunks', AudioChunkProcessor)
