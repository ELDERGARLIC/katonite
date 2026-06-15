<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, useTemplateRef } from 'vue'
import type { SeedstoneRenderer, SeedstoneConfig, SeedstoneConfigOverrides } from 'seedstone'

const props = defineProps<{ seed: string; cut?: string }>()
const emit  = defineEmits<{ config: [config: SeedstoneConfig] }>()

const containerRef = useTemplateRef<HTMLDivElement>('container')
const loading      = ref(true)

let gem:      SeedstoneRenderer | null = null
let Renderer: typeof SeedstoneRenderer | null = null
let ro:       ResizeObserver | null = null
// Counter to cancel superseded async mount calls
let mountId = 0
// Last applied cut — lets us skip setConfig() when only the seed changed
let lastCut: string | undefined

function overrides(): SeedstoneConfigOverrides {
  return props.cut ? { gem: { cut: props.cut } } : {}
}

// ── Audio-reactive driving ───────────────────────────────────────────────────
// Envelope-smoothed band levels (fast attack, slow release) so the crystal
// punches on transients but settles gently. `setConfig()` is not meant for
// per-frame use, so the only genuinely expensive knob — distortion.perfection,
// which rebuilds geometry — is smoothed and quantized to coarse steps; the rest
// are uniform-only material patches that are cheap to push every frame.
let sBass = 0, sMid = 0, sTreble = 0
let perfection = 1

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
// Rise quickly toward a louder level, fall back slowly.
const follow = (cur: number, next: number, attack: number, release: number) =>
  lerp(cur, next, next > cur ? attack : release)

function applyAudioBands(bands: { bass: number; mid: number; treble: number }) {
  if (!gem) return

  sBass   = follow(sBass,   bands.bass,   0.60, 0.12)
  sMid    = follow(sMid,    bands.mid,    0.50, 0.12)
  sTreble = follow(sTreble, bands.treble, 0.70, 0.18)

  // Treble transients pull perfection down (jagged spikes), easing back to
  // flawless. Quantize to 0.1 so geometry only rebuilds on real steps.
  perfection = lerp(perfection, 1 - sTreble * 0.8, 0.35)
  const perfStep = Math.round(perfection * 10) / 10

  const base = overrides().gem ?? {}
  gem.setConfig({
    gem: {
      ...base,                                    // preserve cut / other pins
      bodyLightness: 0.30 + sBass * 0.60,         // bass → bright pulse  (0.30–0.90)
      speed:         0.6  + sBass * 1.90,         // bass → faster spin   (0.6–2.5)
      material: {
        ior:         1.8  + sMid    * 1.0,        // mids → refraction    (1.8–2.8)
        iridescence: 0.3  + sTreble * 0.7,        // treble → rainbow     (0.3–1.0)
      },
      distortion: { perfection: perfStep },       // treble → jagged spike
    },
  })
}

/** Drop the audio overrides and return to the plain seed-resolved gem. */
function resetConfig() {
  sBass = sMid = sTreble = 0
  perfection = 1
  gem?.setConfig(overrides())
}

defineExpose({ applyAudioBands, resetConfig })

async function mount(seed: string) {
  const id = ++mountId
  if (!containerRef.value) return

  // Lazy-load the library once
  if (!Renderer) {
    const mod = await import('seedstone')
    if (id !== mountId) return   // a newer call already took over
    Renderer = mod.SeedstoneRenderer
  }

  // Reuse the existing WebGL context — config resolves immediately and the
  // scene reconciles in place off the render path. Only re-apply overrides when
  // the cut actually changed; otherwise a seed change is just update().
  if (gem) {
    if (props.cut !== lastCut) gem.setConfig(overrides())
    gem.update(seed)
  } else {
    loading.value = true
    const size = containerRef.value.clientWidth || 420
    gem = new Renderer(seed, {
      container:  containerRef.value,
      width:      size,
      height:     size,
      background: null,
      config:     overrides(),
      // Keep the spinner up until shaders are compiled and the first frame is
      // painted, so the gem fades in smoothly instead of stuttering.
      onReady:    () => { loading.value = false },
    })
  }
  lastCut = props.cut
  emit('config', gem.config)
}

onMounted(() => {
  mount(props.seed)

  ro = new ResizeObserver(() => {
    if (gem && containerRef.value) {
      const s = containerRef.value.clientWidth
      gem.resize(s, s)
    }
  })
  ro.observe(containerRef.value!)
})

// Single combined watch — seed and cut often change together (gallery picks),
// so one watcher avoids calling mount() twice per pick.
watch([() => props.seed, () => props.cut], () => mount(props.seed))

onBeforeUnmount(() => {
  gem?.destroy()
  ro?.disconnect()
})
</script>

<template>
  <div class="gem-wrap">
    <div ref="container" class="gem-container">
      <div v-if="loading" class="spinner" />
    </div>
  </div>
</template>

<style scoped>
.gem-wrap {
  position: relative;
  width: min(420px, 90vw);
  height: min(420px, 90vw);
}

.gem-wrap::before {
  content: '';
  position: absolute;
  inset: -30px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(167,139,250,0.18) 0%, transparent 70%);
  animation: pulse 3s ease-in-out infinite;
  pointer-events: none;
}

@keyframes pulse {
  0%, 100% { opacity: 0.7; transform: scale(1); }
  50%       { opacity: 1.0; transform: scale(1.06); }
}

.gem-container {
  width: 100%;
  height: 100%;
  border-radius: 18px;
  overflow: hidden;
  position: relative;
}

.spinner {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 5;
}
.spinner::after {
  content: '';
  width: 36px;
  height: 36px;
  border: 3px solid rgba(167,139,250,0.25);
  border-top-color: #ce93d8;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
