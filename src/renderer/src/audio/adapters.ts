import type { AudioAdapter, AudioDevice, AudioSource, CapturedAudio } from './types'

function capture(source: AudioSource, stream: MediaStream): CapturedAudio {
  return {
    source,
    stream,
    stop: () => stream.getTracks().forEach((track) => track.stop())
  }
}

export class MicrophoneAdapter implements AudioAdapter {
  readonly source = 'microphone' as const

  async listDevices(): Promise<AudioDevice[]> {
    return (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({ id: device.deviceId, label: device.label || `Microphone ${index + 1}` }))
  }

  async start(deviceId?: string): Promise<CapturedAudio> {
    const audio: MediaTrackConstraints = {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
    return capture(this.source, await navigator.mediaDevices.getUserMedia({ audio, video: false }))
  }
}

export class WindowsSystemAudioAdapter implements AudioAdapter {
  readonly source = 'system' as const

  async listDevices(): Promise<AudioDevice[]> {
    return [{ id: 'windows-loopback', label: 'System output (WASAPI loopback)' }]
  }

  async start(): Promise<CapturedAudio> {
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop())
      throw new Error('Windows did not provide a system audio track.')
    }
    stream.getVideoTracks().forEach((track) => track.stop())
    return capture(this.source, stream)
  }
}

export class UnsupportedSystemAudioAdapter implements AudioAdapter {
  readonly source = 'system' as const

  async listDevices(): Promise<AudioDevice[]> {
    return []
  }

  async start(): Promise<CapturedAudio> {
    throw new Error('System audio capture is not implemented for this platform yet.')
  }
}

export function createSystemAudioAdapter(platform: string): AudioAdapter {
  return platform === 'win32' ? new WindowsSystemAudioAdapter() : new UnsupportedSystemAudioAdapter()
}
