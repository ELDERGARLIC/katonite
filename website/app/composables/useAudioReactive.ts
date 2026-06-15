import { ref, onBeforeUnmount } from 'vue'

/** Normalized (0–1) energy in three frequency bands, fed to the gem each frame. */
export interface AudioBands {
  bass:   number
  mid:    number
  treble: number
}

/** Mean magnitude (0–1) of the FFT bins in [lo, hi). */
function average(data: Uint8Array, lo: number, hi: number): number {
  let sum = 0
  for (let i = lo; i < hi; i++) sum += data[i]
  return (sum / Math.max(1, hi - lo)) / 255
}

/**
 * Split a `getByteFrequencyData` buffer into bass/mid/treble. Lows are crammed
 * into the bottom few percent of bins, so the bass window is narrow while
 * treble spans the long tail. Shared by the mic input and the crystal synth.
 */
export function bandsFromFrequencies(freq: Uint8Array): AudioBands {
  const n = freq.length
  return {
    bass:   average(freq, 0,                    Math.floor(n * 0.08)),
    mid:    average(freq, Math.floor(n * 0.08), Math.floor(n * 0.40)),
    treble: average(freq, Math.floor(n * 0.40), n),
  }
}

/**
 * Live audio analysis for the Katonite visualizer.
 *
 * Requests microphone access, runs the Web Audio graph
 * (MediaStreamSource → AnalyserNode), and drives a `requestAnimationFrame`
 * loop that reads `getByteFrequencyData`, splits it into bass/mid/treble and
 * hands the normalized bands to `onBands` every frame. The analyser is *not*
 * wired to the context destination, so the mic never feeds back to the speakers.
 *
 * `enable`/`disable`/`toggle` manage the lifecycle; everything (rAF, audio
 * nodes, media tracks, context) is torn down on `disable()` and on unmount.
 */
export function useAudioReactive(onBands: (bands: AudioBands) => void) {
  const enabled = ref(false)
  const pending = ref(false)   // mic permission prompt in flight
  const error   = ref<string | null>(null)

  let ctx:      AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let source:   MediaStreamAudioSourceNode | null = null
  let stream:   MediaStream | null = null
  let freq:     Uint8Array | null = null
  let raf:      number | null = null

  function loop() {
    if (!analyser || !freq) return
    raf = requestAnimationFrame(loop)
    analyser.getByteFrequencyData(freq)
    onBands(bandsFromFrequencies(freq))
  }

  async function enable() {
    if (enabled.value || pending.value) return
    pending.value = true
    try {
      // Disable the browser's voice DSP — we want the raw room sound, not a
      // cleaned-up voice signal, so music in the room reacts faithfully.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })

      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx = new Ctx()
      if (ctx.state === 'suspended') await ctx.resume()

      source   = ctx.createMediaStreamSource(stream)
      analyser = ctx.createAnalyser()
      analyser.fftSize               = 1024
      analyser.smoothingTimeConstant = 0.6
      source.connect(analyser)   // intentionally NOT connected to destination

      freq = new Uint8Array(analyser.frequencyBinCount)
      error.value   = null
      enabled.value = true
      loop()
    } catch (e) {
      const name = (e as { name?: string })?.name
      error.value = name === 'NotAllowedError'
        ? 'Microphone access denied — allow it to go audio-reactive.'
        : ((e as { message?: string })?.message ?? 'Could not access audio.')
      await disable()
    } finally {
      pending.value = false
    }
  }

  async function disable() {
    if (raf !== null) { cancelAnimationFrame(raf); raf = null }
    source?.disconnect()
    analyser?.disconnect()
    stream?.getTracks().forEach((t) => t.stop())
    if (ctx && ctx.state !== 'closed') await ctx.close()
    ctx = analyser = source = stream = null
    freq = null
    enabled.value = false
  }

  function toggle() {
    if (enabled.value) void disable()
    else               void enable()
  }

  onBeforeUnmount(() => { void disable() })

  return { enabled, pending, error, enable, disable, toggle }
}
