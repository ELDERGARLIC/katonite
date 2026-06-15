import { ref, watch, onBeforeUnmount } from 'vue'
import { bandsFromFrequencies, type AudioBands } from '~/composables/useAudioReactive'

/**
 * The crystal as an instrument.
 *
 * Derives a deterministic ambient piece — a sustained detuned pad under a
 * looping arpeggio — from the same seed string that shapes the gem, so every
 * input produces both a unique stone *and* a unique song. The synth is wired
 * through an `AnalyserNode` before the speakers, and a `requestAnimationFrame`
 * loop feeds those frequency bands back out via `onBands`, letting the gem
 * react to the music it is playing.
 *
 * Audio nodes are only created inside `play()` (a user gesture), and everything
 * — scheduler, rAF, oscillators, context — is torn down on `stop()`/unmount.
 */
export function useCrystalMusic(getSeed: () => string, onBands: (b: AudioBands) => void) {
  const playing = ref(false)

  let ctx:      AudioContext | null = null
  let master:   GainNode | null = null
  let filter:   BiquadFilterNode | null = null
  let analyser: AnalyserNode | null = null
  let freq:     Uint8Array | null = null

  let pad:    { osc: OscillatorNode; gain: GainNode }[] = []
  let timer:  ReturnType<typeof setInterval> | null = null
  let raf:    number | null = null

  // ── Deterministic seed → musical parameters ────────────────────────────────

  /** xmur3 string hash → 32-bit seed for the PRNG. */
  function xmur3(str: string): () => number {
    let h = 1779033703 ^ str.length
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
      h = (h << 13) | (h >>> 19)
    }
    return () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507)
      h = Math.imul(h ^ (h >>> 13), 3266489909)
      h ^= h >>> 16
      return h >>> 0
    }
  }

  /** mulberry32 PRNG seeded from the string — deterministic floats in [0, 1). */
  function rng(seed: string): () => number {
    let a = xmur3(seed)()
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // Pentatonic/diatonic scales — all consonant, so a random walk never sounds
  // "wrong". `chord` are the sustained pad offsets; `arp` the arpeggio pool.
  const SCALES = [
    { arp: [0, 2, 4, 7, 9],      chord: [0, 4, 7, 12] },   // major pentatonic
    { arp: [0, 3, 5, 7, 10],     chord: [0, 3, 7, 12] },   // minor pentatonic
    { arp: [0, 2, 5, 7, 10],     chord: [0, 3, 7, 10] },   // dorian, 7th colour
    { arp: [0, 2, 4, 7, 9, 11],  chord: [0, 4, 7, 11] },   // lydian-ish
  ]

  const midiToFreq = (m: number) => 440 * 2 ** ((m - 69) / 12)

  interface Tune {
    root:     number
    chord:    number[]
    arpPool:  number[]
    pattern:  (number | null)[]   // indices into arpPool, or null for a rest
    stepDur:  number              // seconds per arpeggio step
  }

  function deriveTune(seed: string): Tune {
    const r = rng(seed || 'katonite')
    const scale = SCALES[Math.floor(r() * SCALES.length)]
    const root  = 48 + Math.floor(r() * 8)        // C3–G3
    const bpm   = 64 + Math.floor(r() * 40)        // 64–104
    const stepDur = 60 / bpm / 2                    // eighth notes

    // Two octaves of scale tones for the arpeggio to roam over.
    const arpPool: number[] = []
    for (let oct = 0; oct < 2; oct++)
      for (const off of scale.arp) arpPool.push(root + 12 + off + oct * 12)

    // 16-step pattern: a bounded random walk with occasional rests.
    const pattern: (number | null)[] = []
    let idx = Math.floor(r() * arpPool.length)
    for (let i = 0; i < 16; i++) {
      if (r() < 0.18) { pattern.push(null); continue }     // breathe
      idx = Math.max(0, Math.min(arpPool.length - 1, idx + Math.floor(r() * 5) - 2))
      pattern.push(idx)
    }

    return { root, chord: scale.chord, arpPool, pattern, stepDur }
  }

  // ── Synthesis ──────────────────────────────────────────────────────────────

  let tune: Tune
  let step = 0
  let nextNoteTime = 0

  function buildPad() {
    if (!ctx || !filter) return
    for (const off of tune.chord) {
      const f = midiToFreq(tune.root + off)
      for (const detune of [-6, 6]) {                       // two voices, detuned
        const osc = ctx.createOscillator()
        osc.type = 'sawtooth'
        osc.frequency.value = f
        osc.detune.value = detune
        const gain = ctx.createGain()
        gain.gain.value = 0
        gain.gain.setTargetAtTime(0.045, ctx.currentTime, 1.6)  // slow swell
        osc.connect(gain).connect(filter)
        osc.start()
        pad.push({ osc, gain })
      }
    }
  }

  function scheduleArpNote(i: number, time: number) {
    if (!ctx || !filter) return
    const poolIdx = tune.pattern[i]
    if (poolIdx === null) return
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.value = midiToFreq(tune.arpPool[poolIdx])
    const gain = ctx.createGain()
    const dur = tune.stepDur
    gain.gain.setValueAtTime(0.0001, time)
    gain.gain.linearRampToValueAtTime(0.16, time + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.92)
    osc.connect(gain).connect(filter)
    osc.start(time)
    osc.stop(time + dur)
  }

  /** Lookahead scheduler — queues notes a little ahead of the audio clock. */
  function scheduler() {
    if (!ctx) return
    while (nextNoteTime < ctx.currentTime + 0.12) {
      scheduleArpNote(step, nextNoteTime)
      nextNoteTime += tune.stepDur
      step = (step + 1) % tune.pattern.length
    }
  }

  function loop() {
    if (!analyser || !freq) return
    raf = requestAnimationFrame(loop)
    analyser.getByteFrequencyData(freq)
    onBands(bandsFromFrequencies(freq))
  }

  async function play() {
    if (playing.value) return
    tune = deriveTune(getSeed())

    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new Ctx()
    if (ctx.state === 'suspended') await ctx.resume()

    filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 1900
    filter.Q.value = 0.7

    master = ctx.createGain()
    master.gain.value = 0.9

    analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.6
    freq = new Uint8Array(analyser.frequencyBinCount)

    // voices → filter → master → analyser → speakers
    filter.connect(master).connect(analyser).connect(ctx.destination)

    step = 0
    nextNoteTime = ctx.currentTime + 0.08
    buildPad()
    timer = setInterval(scheduler, 25)
    playing.value = true
    loop()
  }

  function stop() {
    if (timer !== null) { clearInterval(timer); timer = null }
    if (raf !== null)   { cancelAnimationFrame(raf); raf = null }

    const now = ctx?.currentTime ?? 0
    for (const { osc, gain } of pad) {
      try {
        gain.gain.cancelScheduledValues(now)
        gain.gain.setTargetAtTime(0, now, 0.2)   // gentle fade so it doesn't click
        osc.stop(now + 1.2)
      } catch { /* already stopped */ }
    }
    pad = []

    const dying = ctx
    ctx = master = filter = analyser = null
    freq = null
    playing.value = false
    // Close after the fade so the tail isn't cut off abruptly.
    if (dying && dying.state !== 'closed') setTimeout(() => { void dying.close() }, 1400)
  }

  function toggle() {
    if (playing.value) stop()
    else               void play()
  }

  // Retune live: if the seed changes mid-song, restart with the new piece.
  watch(getSeed, () => { if (playing.value) { stop(); void play() } })

  onBeforeUnmount(stop)

  return { playing, play, stop, toggle }
}
