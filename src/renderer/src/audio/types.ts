export type AudioSource = 'microphone' | 'system'

export interface AudioDevice {
  id: string
  label: string
}

export interface CapturedAudio {
  source: AudioSource
  stream: MediaStream
  stop(): void
}

export interface AudioAdapter {
  readonly source: AudioSource
  listDevices(): Promise<AudioDevice[]>
  start(deviceId?: string): Promise<CapturedAudio>
}
