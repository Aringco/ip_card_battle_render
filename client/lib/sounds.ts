'use client';

import { SFX_MANIFEST, type SfxName } from './assetManifest';
import { getPreloadedObjectUrl } from './preload';
import { getSfxVolume } from './audioSettings';

type SoundAnimal = SfxName;

// 재생용 Audio 캐시 — 프리로드로 받아둔 blob URL(있으면)로 만들어두고,
// 재생할 때마다 cloneNode로 복제해 겹쳐 울릴 수 있게 한다.
const audioCache = new Map<string, HTMLAudioElement>();

function getBaseAudio(src: string): HTMLAudioElement {
  const cached = audioCache.get(src);
  if (cached) return cached;

  // 프리로드가 끝났다면 네트워크를 타지 않는 blob URL을 쓴다.
  const audio = new Audio(getPreloadedObjectUrl(src) ?? src);
  audio.preload = 'auto';
  audioCache.set(src, audio);
  return audio;
}

function playSrc(src: string, rate = 1, volume = 1, fadeOutMs = 0, startSec = 0, endSec = 0) {
  const effectiveVolume = Math.min(1, Math.max(0, volume)) * getSfxVolume();
  if (effectiveVolume <= 0) return;
  const audio = getBaseAudio(src).cloneNode(true) as HTMLAudioElement;
  audio.playbackRate = rate;
  audio.volume = effectiveVolume;
  // 끝 fadeOutMs 동안 소리를 줄인다 — 앞만 잘라 낸 파일(scripts/trimSound.mjs)이 뚝 끊기며 딸깍거리지 않게
  if (fadeOutMs > 0) {
    audio.addEventListener(
      'playing',
      () => {
        const totalMs = (audio.duration * 1000) / rate;
        if (!Number.isFinite(totalMs)) return;
        window.setTimeout(() => {
          const start = performance.now();
          const tick = window.setInterval(() => {
            const k = 1 - (performance.now() - start) / fadeOutMs;
            audio.volume = effectiveVolume * Math.max(0, k);
            if (k <= 0) window.clearInterval(tick);
          }, 16);
        }, Math.max(0, totalMs - fadeOutMs));
      },
      { once: true },
    );
  }
  // 중간부터 — 복제한 요소는 아직 길이를 모르므로 그것을 안 뒤에 자리를 옮기고 튼다(먼저 틀면 처음 몇 ms가 새어 나온다).
  // endSec가 있으면 그 지점에서 잘라 낸다(끝 40ms를 줄여 뚝 끊기며 딸깍거리지 않게).
  if (startSec > 0 || endSec > 0) {
    const go = () => {
      audio.currentTime = startSec;
      audio.play().catch(() => {});
      if (endSec > startSec) {
        const CUT_FADE_MS = 40;
        const playMs = ((endSec - startSec) * 1000) / rate;
        window.setTimeout(() => {
          const t0 = performance.now();
          const tick = window.setInterval(() => {
            const k = 1 - (performance.now() - t0) / CUT_FADE_MS;
            audio.volume = effectiveVolume * Math.max(0, k);
            if (k <= 0) {
              window.clearInterval(tick);
              audio.pause();
            }
          }, 10);
        }, Math.max(0, playMs - CUT_FADE_MS));
      }
    };
    if (audio.readyState >= 1) go();
    else audio.addEventListener('loadedmetadata', go, { once: true });
    return;
  }
  audio.play().catch(() => {});
}

/**
 * 효과음이 가장 커지는 지점(초, 20ms 단위로 잰 값) — 연출의 한 순간에 소리의 꼭대기를 맞출 때 쓴다(마무리 연출: 터지는 순간에
 * whoosh · healfull · 특허랑이 발톱 소리가 함께 가장 커진다). 파일을 바꾸거나 더하면 다시 잴 것 — 없는 파일은 0(곧바로 튼다).
 */
const SFX_PEAK_SEC: Record<string, number> = {
  '/sounds/whoosh.mp3': 0.48,
  '/sounds/healfull.mp3': 0.44,
  '/sounds/tiger_1.mp3': 0.6,
  '/sounds/tiger_2.mp3': 0.94,
  '/sounds/tiger_3.mp3': 1.14,
};

/** 한 묶음에서 무작위로 하나를 골라 그 파일과 꼭대기까지의 시간(ms)을 돌려준다 — 튼 것은 playSfxSrc로 */
export function pickSfx(animal: SoundAnimal): { src: string; peakMs: number } | null {
  const files = SFX_MANIFEST[animal];
  if (!files || files.length === 0) return null;
  const src = files[Math.floor(Math.random() * files.length)];
  return { src, peakMs: (SFX_PEAK_SEC[src] ?? 0) * 1000 };
}

export function playSfxSrc(src: string, rate = 1, volume = 1) {
  playSrc(src, rate, volume);
}

/** 한 효과음의 startSec ~ endSec 구간만 rate 배속으로(endSec 0이면 끝까지) — 마무리 연출의 차오르는 소리(rise.mp3의 1~4초) */
export function playSoundClip(animal: SoundAnimal, startSec: number, endSec = 0, rate = 1, volume = 1) {
  const files = SFX_MANIFEST[animal];
  if (!files || files.length === 0) return;
  playSrc(files[Math.floor(Math.random() * files.length)], rate, volume, 0, startSec, endSec);
}

export function playRandomSound(animal: SoundAnimal, rate = 1, volume = 1, fallback?: SoundAnimal, fadeOutMs = 0) {
  const files = SFX_MANIFEST[animal];
  if (!files || files.length === 0) {
    if (fallback) playRandomSound(fallback, rate, volume, undefined, fadeOutMs);
    return;
  }
  const src = files[Math.floor(Math.random() * files.length)];
  playSrc(src, rate, volume, fadeOutMs);
}

/**
 * 한 묶음의 파일을 **모두 한꺼번에** — 여러 소리를 겹쳐 하나의 효과음으로 쓴다(보호막이 깨지는 소리 'break' = break_hard + break_glass1 +
 * break_glass2, 2026-11-30 요청 "세 소리를 합성해"). 파일을 미리 섞지 않고 재생할 때 겹친다 — 섞을 도구 없이도 같은 소리가 나고, 한 파일만 바꾸기 쉽다.
 */
export function playSoundLayers(animal: SoundAnimal, volume = 1) {
  const files = SFX_MANIFEST[animal];
  if (!files) return;
  for (const src of files) playSrc(src, 1, volume);
}

export function playRandomSoundSequence(animal: SoundAnimal, count: number, intervalMs = 150, fallback?: SoundAnimal) {
  for (let i = 0; i < count; i++) {
    setTimeout(() => playRandomSound(animal, 1, 1, fallback), i * intervalMs);
  }
}
