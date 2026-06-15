<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { SeedstoneConfig } from 'seedstone'
import { useAudioReactive, type AudioBands } from '~/composables/useAudioReactive'
import { useCrystalMusic } from '~/composables/useCrystalMusic'

const route  = useRoute()
const router = useRouter()

// Both audio sources push frequency bands into the gem each frame.
const gemViewer = ref<{
  applyAudioBands: (b: AudioBands) => void
  resetConfig: () => void
} | null>(null)

const driveGem = (bands: AudioBands) => gemViewer.value?.applyAudioBands(bands)

// Mic: the crystal reacts to sound in the room.
const audio = useAudioReactive(driveGem)

const inputValue      = ref(typeof route.query.seed === 'string' ? route.query.seed : '')
const gemConfig       = ref<SeedstoneConfig | null>(null)
const inputFocused    = ref(false)
const caseInsensitive = ref(true)
const copied          = ref(false)

function share() {
  navigator.clipboard.writeText(window.location.href)
  copied.value = true
  setTimeout(() => { copied.value = false }, 2000)
}

const QUICK_PICKS = ['@satoshi', '0x71C7…976F', 'Orion-7', 'Stripe Inc', 'DOC-99812']

const activeSeed = computed(() => {
  const raw = inputValue.value.trim() || 'doadkjwfo'
  return caseInsensitive.value ? raw.toLowerCase() : raw
})

// Crystal song: a deterministic ambient piece derived from the same seed,
// routed back through an analyser so the gem dances to its own music.
const music = useCrystalMusic(() => activeSeed.value, driveGem)

// Mic and song are mutually exclusive — one driver at a time.
function toggleMic() {
  if (music.playing.value) music.stop()
  audio.toggle()
}
function toggleSong() {
  if (audio.enabled.value) void audio.disable()
  music.toggle()
}

// When nothing is driving the gem, restore its plain seed-resolved look.
watch(
  [() => audio.enabled.value, () => music.playing.value],
  ([mic, song]) => { if (!mic && !song) gemViewer.value?.resetConfig() },
)

watch(inputValue, (val) => {
  router.replace({ query: val.trim() ? { seed: val.trim() } : {} })
})

function onInput() {}
function onQuickPick(val: string) { inputValue.value = val }

defineExpose({
  focusInput() {
    document.getElementById('forge-input')?.focus()
    document.getElementById('hero')?.scrollIntoView({ behavior: 'smooth' })
  },
})
</script>

<template>
  <header id="hero" class="hero">
    <div class="wrap">
      <div class="hero-grid">

        <!-- Left: copy + forge field -->
        <div class="hero-copy">
          <span class="eyebrow">Generative crystal — it plays &amp; reacts to music</span>

          <h1 class="h1">
            Give any string<br>
            a singing <em>crystal</em>.
          </h1>

          <p class="lede">
            Katonite forges a unique 3D gem from any string — then gives it a voice. Hit play and the crystal
            performs a <strong>one-of-a-kind generative song</strong>, pulsing, refracting, and flashing iridescent to
            its own music. Or switch on your mic and let it dance to whatever's playing in the room.
          </p>

          <div class="forge">
            <div class="field" :class="{ focused: inputFocused }">
              <svg class="field-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="4" y1="7" x2="20" y2="7"/>
                <line x1="4" y1="12" x2="20" y2="12"/>
                <line x1="4" y1="17" x2="11" y2="17"/>
              </svg>
              <input
                id="forge-input"
                v-model="inputValue"
                type="text"
                placeholder="Enter a name, wallet, company, or agent…"
                autocomplete="off"
                spellcheck="false"
                @input="onInput"
                @keydown.enter="onInput"
                @focus="inputFocused = true"
                @blur="inputFocused = false"
              />
              <button
                class="case-toggle"
                :class="{ active: caseInsensitive }"
                :title="caseInsensitive ? 'Case-insensitive (click to make case-sensitive)' : 'Case-sensitive (click to make case-insensitive)'"
                @click="caseInsensitive = !caseInsensitive"
                @mousedown.prevent
              >Aa</button>
              <button
                class="share-btn"
                :class="{ copied }"
                title="Copy link to this gem"
                @click="share"
                @mousedown.prevent
              >
                <svg v-if="!copied" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
                </svg>
                <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              </button>
            </div>

            <div class="examples">
              <span class="ex-lbl">Try</span>
              <button
                v-for="val in QUICK_PICKS"
                :key="val"
                class="chip"
                @click="onQuickPick(val)"
              >{{ val }}</button>
            </div>

            <div class="audio">
              <div class="audio-row">
                <button
                  class="audio-btn song"
                  :class="{ live: music.playing.value }"
                  type="button"
                  :aria-pressed="music.playing.value"
                  @click="toggleSong()"
                >
                  <span class="audio-dot song" :class="{ live: music.playing.value }" aria-hidden="true" />
                  {{ music.playing.value ? 'Crystal Song — Playing' : 'Play Crystal Song' }}
                </button>
                <button
                  class="audio-btn"
                  :class="{ live: audio.enabled.value }"
                  type="button"
                  :aria-pressed="audio.enabled.value"
                  :aria-busy="audio.pending.value"
                  :disabled="audio.pending.value"
                  @click="toggleMic()"
                >
                  <span class="audio-dot" :class="{ live: audio.enabled.value }" aria-hidden="true" />
                  {{ audio.pending.value ? 'Requesting mic…' : audio.enabled.value ? 'Mic — Live' : 'Enable Mic Reactive' }}
                </button>
              </div>
              <p class="audio-status" role="status" aria-live="polite">
                <span v-if="audio.error.value" class="audio-error">{{ audio.error.value }}</span>
                <span v-else-if="music.playing.value" class="audio-hint">
                  A unique song forged from “{{ activeSeed }}” — the crystal dances to itself.
                </span>
                <span v-else-if="audio.enabled.value" class="audio-hint">
                  Play some music — the crystal reacts to your microphone.
                </span>
              </p>
            </div>
          </div>
        </div>

        <!-- Right: gem stage + genome panel -->
        <div class="hero-right">
          <div class="stage">
            <ClientOnly>
              <GemViewer ref="gemViewer" :seed="activeSeed" @config="(c) => (gemConfig = c)" />
            </ClientOnly>
          </div>
          <GemGenome :config="gemConfig" :seed="activeSeed" />
        </div>

      </div>
    </div>
  </header>
</template>

<style scoped>
.hero {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 108px 0 72px;
  position: relative;
  z-index: 1;
}

.hero-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 56px;
  align-items: center;
}
@media (min-width: 960px) {
  .hero-grid { grid-template-columns: 1.05fr 1.1fr; gap: 60px; }
}

.hero-copy {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.h1 {
  font-size: clamp(36px, 4.2vw, 54px);
  line-height: 1.13;
  letter-spacing: -0.03em;
  font-weight: 600;
  margin: 26px 0 0;
  color: var(--text);
}
.h1 em {
  font-family: 'Instrument Serif', Georgia, serif;
  font-style: italic;
  font-weight: 400;
  letter-spacing: -0.01em;
  background: var(--grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.lede {
  font-size: 17px;
  line-height: 1.65;
  color: var(--text-2);
  margin: 26px 0 0;
  max-width: 28em;
}
.lede strong { color: var(--text); font-weight: 500; }

.forge { margin-top: 38px; }

.field {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--panel);
  border: 1px solid var(--line-2);
  border-radius: 13px;
  padding: 6px 14px;
  transition: border-color .25s, box-shadow .25s;
}
.field.focused {
  border-color: oklch(0.7 0.15 290 / .55);
  box-shadow: 0 0 0 4px oklch(0.7 0.15 290 / .09);
}
.field-icon { flex-shrink: 0; color: #67647a; }

.field input {
  flex: 1;
  background: none;
  border: none;
  outline: none;
  color: var(--text);
  font-family: 'Geist Mono', ui-monospace, monospace;
  font-size: 14.5px;
  letter-spacing: -0.01em;
  min-width: 0;
  padding: 4px 0;
}
.field input::placeholder { color: #67647a; }

.case-toggle {
  flex-shrink: 0;
  font-family: 'Geist Mono', ui-monospace, monospace;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  padding: 3px 7px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: transparent;
  color: #67647a;
  cursor: pointer;
  transition: color .18s, border-color .18s, background .18s;
  user-select: none;
}
.case-toggle.active {
  color: oklch(0.75 0.14 290);
  border-color: oklch(0.7 0.15 290 / .45);
  background: oklch(0.7 0.15 290 / .08);
}
.case-toggle:hover {
  border-color: var(--line-2);
  color: var(--text-2);
}
.case-toggle.active:hover {
  color: oklch(0.82 0.14 290);
  border-color: oklch(0.7 0.15 290 / .65);
}

.share-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: transparent;
  color: #67647a;
  cursor: pointer;
  transition: color .18s, border-color .18s, background .18s;
}
.share-btn:hover {
  border-color: var(--line-2);
  color: var(--text-2);
}
.share-btn.copied {
  color: oklch(0.75 0.14 150);
  border-color: oklch(0.7 0.15 150 / .45);
  background: oklch(0.7 0.15 150 / .08);
}

.examples {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-top: 18px;
}
.ex-lbl {
  font-size: 12px;
  color: #67647a;
  margin-right: 2px;
}
.chip {
  font-family: 'Geist Mono', ui-monospace, monospace;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: oklch(0.10 0.01 280 / .5);
  transition: all .18s;
}
.chip:hover {
  border-color: var(--line-2);
  color: #fff;
  background: var(--panel-2);
  transform: translateY(-1px);
}

.audio { margin-top: 22px; }
.audio-row { display: flex; flex-wrap: wrap; gap: 10px; }
.audio-btn {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 44px;            /* ≥44px touch target */
  font-family: 'Geist Mono', ui-monospace, monospace;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: var(--text);
  cursor: pointer;
  padding: 10px 18px;
  border-radius: 11px;
  border: 1px solid var(--line-2);
  background: var(--panel);
  transition: border-color .2s, background .2s, box-shadow .2s, transform .2s;
}
.audio-btn:hover { border-color: oklch(0.7 0.15 290 / .5); transform: translateY(-1px); }
.audio-btn:focus-visible {
  outline: none;
  border-color: oklch(0.75 0.15 290 / .7);
  box-shadow: 0 0 0 3px oklch(0.7 0.15 290 / .35);
}
.audio-btn:disabled {
  cursor: progress;
  opacity: 0.6;
  transform: none;
}
.audio-btn.live {
  border-color: oklch(0.7 0.15 150 / .5);
  background: oklch(0.7 0.15 150 / .08);
  box-shadow: 0 0 0 4px oklch(0.7 0.15 150 / .08);
}
.audio-btn.song.live {
  border-color: oklch(0.72 0.16 290 / .55);
  background: oklch(0.72 0.16 290 / .10);
  box-shadow: 0 0 0 4px oklch(0.72 0.16 290 / .08);
}
.audio-dot.song.live {
  background: oklch(0.78 0.16 290);
  animation: audio-pulse-song 1.1s ease-in-out infinite;
}
@keyframes audio-pulse-song {
  0%, 100% { opacity: 1;   box-shadow: 0 0 0 0   oklch(0.78 0.16 290 / .55); }
  50%       { opacity: .7; box-shadow: 0 0 0 6px oklch(0.78 0.16 290 / 0); }
}
.audio-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #67647a;
  transition: background .2s;
}
.audio-dot.live {
  background: oklch(0.78 0.16 150);
  animation: audio-pulse 1.1s ease-in-out infinite;
}
@keyframes audio-pulse {
  0%, 100% { opacity: 1;   box-shadow: 0 0 0 0   oklch(0.78 0.16 150 / .55); }
  50%       { opacity: .7; box-shadow: 0 0 0 6px oklch(0.78 0.16 150 / 0); }
}
/* Reserve space so the layout doesn't jump as the status line appears. */
.audio-status { min-height: 1.2em; margin: 10px 0 0; }
.audio-hint  { font-size: 12px; color: var(--text-2); }
.audio-error { font-size: 12px; color: oklch(0.78 0.17 25); }

/* Honor reduced-motion: drop the looping pulses and hover lift. */
@media (prefers-reduced-motion: reduce) {
  .audio-dot.live,
  .audio-dot.song.live { animation: none; }
  .audio-btn:hover { transform: none; }
}

.hero-right {
  display: flex;
  align-items: center;
  gap: 28px;
}
@media (max-width: 640px) { .hero-right { flex-direction: column; } }

.stage {
  flex: 1;
  min-width: 220px;
  position: relative;
  aspect-ratio: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.stage::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 46%, oklch(0.6 0.16 290 / .38), oklch(0.5 0.14 265 / .12) 46%, transparent 70%);
  filter: blur(8px);
  z-index: 0;
  pointer-events: none;
}
.stage :deep(.gem-wrap) {
  width: 100%;
  height: 100%;
  position: relative;
  z-index: 1;
}
.stage :deep(.gem-wrap::before) { display: none; }
.stage :deep(.gem-container) {
  border-radius: 0;
  overflow: visible;
}
</style>
