declare module 'sherpa-onnx-node' {
  type OnlineStream = {
    acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void
  }
  type OnlineRecognizerConfig = Record<string, unknown>
  export class OnlineRecognizer {
    constructor(config: OnlineRecognizerConfig)
    createStream(): OnlineStream
    isReady(stream: OnlineStream): boolean
    decode(stream: OnlineStream): void
    isEndpoint(stream: OnlineStream): boolean
    getResult(stream: OnlineStream): { text: string }
    reset(stream: OnlineStream): void
  }
}
