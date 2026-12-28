import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSystemAudioAdapter, MicrophoneAdapter, UnsupportedSystemAudioAdapter, WindowsSystemAudioAdapter } from './adapters'
import { resampleMonoPcm16 } from './pcm'

afterEach(() => vi.unstubAllGlobals())

describe('MicrophoneAdapter', () => {
  it('lists only audio input devices and supplies a fallback name', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: vi.fn().mockResolvedValue([
      { kind: 'audioinput', deviceId: 'mic-1', label: 'USB mic' },
      { kind: 'audioinput', deviceId: 'mic-2', label: '' },
      { kind: 'audiooutput', deviceId: 'speaker', label: 'Speaker' }
    ]) } })
    await expect(new MicrophoneAdapter().listDevices()).resolves.toEqual([
      { id: 'mic-1', label: 'USB mic' }, { id: 'mic-2', label: 'Microphone 2' }
    ])
  })

  it('starts a selected microphone and stops all its tracks', async () => {
    const audioTrack = { stop: vi.fn() }
    const stream = { getTracks: () => [audioTrack] } as unknown as MediaStream
    const getUserMedia = vi.fn().mockResolvedValue(stream)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    const captured = await new MicrophoneAdapter().start('mic-2')
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'mic-2' }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
    captured.stop()
    expect(audioTrack.stop).toHaveBeenCalledOnce()
  })
})

describe('system audio adapters', () => {
  it('keeps only the audio track from Windows desktop loopback', async () => {
    const audioTrack = { stop: vi.fn() }
    const videoTrack = { stop: vi.fn() }
    const stream = {
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [videoTrack],
      getTracks: () => [audioTrack, videoTrack]
    } as unknown as MediaStream
    const getDisplayMedia = vi.fn().mockResolvedValue(stream)
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
    const captured = await new WindowsSystemAudioAdapter().start()
    expect(getDisplayMedia).toHaveBeenCalledWith({ audio: true, video: true })
    expect(videoTrack.stop).toHaveBeenCalledOnce()
    captured.stop()
    expect(audioTrack.stop).toHaveBeenCalledOnce()
  })

  it('stops a display stream and rejects when loopback gives no audio', async () => {
    const videoTrack = { stop: vi.fn() }
    const stream = {
      getAudioTracks: () => [], getVideoTracks: () => [videoTrack], getTracks: () => [videoTrack]
    } as unknown as MediaStream
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn().mockResolvedValue(stream) } })
    await expect(new WindowsSystemAudioAdapter().start()).rejects.toThrow('Windows did not provide a system audio track.')
    expect(videoTrack.stop).toHaveBeenCalledOnce()
  })

  it('selects Windows loopback and reports unsupported system capture elsewhere', async () => {
    expect(createSystemAudioAdapter('win32')).toBeInstanceOf(WindowsSystemAudioAdapter)
    const adapter = createSystemAudioAdapter('darwin')
    expect(adapter).toBeInstanceOf(UnsupportedSystemAudioAdapter)
    await expect(adapter.start()).rejects.toThrow('System audio capture is not implemented')
  })
})

describe('PCM conversion', () => {
  it('resamples 48 kHz mono audio to 24 kHz signed PCM16', () => {
    const input = new Float32Array([0, 0.5, -0.5, 1, -1, 0])
    const output = resampleMonoPcm16(input, 48_000, 24_000)
    expect(output).toHaveLength(3)
    expect([...output]).toEqual([0, -16384, -32768])
  })

  it('handles empty input and rejects invalid sample rates', () => {
    expect(resampleMonoPcm16(new Float32Array(), 48_000)).toHaveLength(0)
    expect(() => resampleMonoPcm16(new Float32Array([0]), 0)).toThrow(RangeError)
  })
})
