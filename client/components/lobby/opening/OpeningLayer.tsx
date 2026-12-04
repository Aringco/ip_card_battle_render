'use client';

import { animate, stagger, utils, type JSAnimation } from 'animejs';
import { playRandomSound } from '@/lib/sounds';
import { playBgm } from '@/lib/bgm';
import type { LobbyKind, Stage } from '../stages';

/** 로비 배경 음악 — 오프닝이 있으면 어둠이 다 걷히는 순간에 튼다(2026-11-30 요청, TitleMenu), 없으면 로비가 뜨자마자(page.tsx) */
export function startLobbyBgm(): void {
  playBgm('/sounds/bgm_main.mp3', 0.6);
}

// 도토리 카드(갤러리 북 /cards)로 떠난 자리 — 돌아오면 덱이 나타나며 그 자리의 카드를 다시 드로우한다(2026-11-30 요청). 모듈 변수라 앱 안에서만 산다
let cardsReturn: { stage: Stage; kind: LobbyKind } | null = null;
export function setCardsReturn(v: { stage: Stage; kind: LobbyKind }): void {
  cardsReturn = v;
}
/** 로비가 처음 그려질 때(page.tsx) — 어느 단계로 돌아갈지만 본다 */
export function peekCardsReturn(): { stage: Stage; kind: LobbyKind } | null {
  return cardsReturn;
}
/** 카드 흐름(TitleMenu)이 돌아온 연출을 시작할 때 — 읽고 지운다 */
export function takeCardsReturn(): { stage: Stage; kind: LobbyKind } | null {
  const v = cardsReturn;
  cardsReturn = null;
  return v;
}

// 카드 한 장이 덱에서 나올 때마다 카드 뒤집는 소리(card_flip — 2026-11-30 요청). 펼치기의 stagger와 같은 간격으로 건다
const DRAW_STAGGER_MS = 110;
let flipTimers: number[] = [];
/** 걸어 둔 카드 소리를 거둔다 — 펼치는 도중에 단계를 떠나면(TitleMenu의 정리) 남은 소리가 울리지 않게 */
export function cancelFlipSounds(): void {
  for (const t of flipTimers) window.clearTimeout(t);
  flipTimers = [];
}
function scheduleFlipSounds(count: number, startDelay = 0): void {
  cancelFlipSounds();
  for (let i = 0; i < count; i++) flipTimers.push(window.setTimeout(() => playRandomSound('card_flip'), startDelay + i * DRAW_STAGGER_MS));
}
/** 메뉴 카드를 눌러 다음 화면으로 넘어갈 때(게임 시작 · 도토리 카드) */
export function playCardFlip(): void {
  playRandomSound('card_flip');
}

/**
 * 로비 오프닝(docs/OPENING_ROADMAP.md — 2안: 덱을 눌러 카드 세 장 펼치기, 2026-11-30).
 * 여기에는 움직임(Anime.js)과 "이 페이지에서 이미 펼쳤는가" 기록만 둔다 — 화면(덱 · 세 장)은 TitleMenu가 그린다.
 *
 * ⚠️ Anime.js는 **로비 오프닝에만** 쓴다(로드맵 §4-1). 게임 판의 연출은 일시정지 시계(lib/gameClock.ts)와 묶여 있어
 *    CSS · WAAPI · gameTimeout으로만 움직인다 — 여기로 번지게 하지 말 것.
 * ⚠️ 끝나면 transform을 걷는다 — 애니메이션 값이 남아 있으면 창 크기가 바뀔 때 세 장이 CSS 자리(.title-slot)에서 어긋난다.
 */

export type DeckGlow = 'bronze' | 'silver' | 'gold' | 'diamond' | 'rainbow';
const GLOWS: DeckGlow[] = ['bronze', 'silver', 'gold', 'diamond', 'rainbow'];

// 이 페이지(문서)에서 이미 덱을 펼쳤는가 · 덱 색 — **모듈 변수**라 새로고침하면 사라지고(그래서 새로고침할 때마다 오프닝부터 — 2026-11-30 요청,
// 그 전에는 sessionStorage라 탭을 닫기 전까지 한 번뿐이었다), 게임을 마치고 앱 안에서 로비로 돌아오면 남아 있다(펼쳐진 메뉴부터 — 로드맵 Q6).
let seenThisLoad = false;
let glowThisLoad: DeckGlow | null = null;

export function openingSeen(): boolean {
  return seenThisLoad;
}
export function markOpeningSeen(): void {
  seenThisLoad = true;
}

/** 덱의 도토리 색 — 페이지를 열 때마다 무작위 하나(도토리 · 은빛 · 금빛 · 다이아 · 무지개빛, CardBack의 glow) */
export function deckGlow(): DeckGlow {
  glowThisLoad ??= GLOWS[Math.floor(Math.random() * GLOWS.length)];
  return glowThisLoad;
}

/**
 * 덱을 옮긴다(FLIP) — 레이아웃이 바뀐 **뒤에** 부른다: 바뀌기 전에 잰 자리(from)에서 지금 자리로 미끄러진다.
 * 오프닝의 처음은 덱이 판 가운데이고, 누르면 왼쪽(세 장 메뉴의 덱 자리)으로, [나가기]로 세 장을 거둬들이면 다시 가운데로 간다.
 */
export function moveDeck(el: HTMLElement, from: DOMRect, onDone: () => void): JSAnimation | null {
  const to = el.getBoundingClientRect();
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  if (prefersReducedMotion() || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) {
    el.style.transform = '';
    onDone();
    return null;
  }
  utils.set(el, { x: dx, y: dy });
  return animate(el, {
    x: 0,
    y: 0,
    duration: 520,
    ease: 'inOutCubic',
    onComplete: () => {
      el.style.transform = '';
      onDone();
    },
  });
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 덱 맨 위 카드 → 각 카드의 자리까지의 이동 · 크기(카드마다 — 함수형 값이 이것을 읽는다) */
function offsetsFromDeck(cards: HTMLElement[], deck: HTMLElement) {
  const d = deck.getBoundingClientRect();
  return cards.map(card => {
    const r = card.getBoundingClientRect();
    return {
      dx: d.left + d.width / 2 - (r.left + r.width / 2),
      dy: d.top + d.height / 2 - (r.top + r.height / 2),
      scale: r.width > 0 ? d.width / r.width : 1,
    };
  });
}

/** transform을 걷어 CSS 배치로 넘긴다 */
function settle(cards: HTMLElement[]) {
  for (const c of cards) c.style.transform = '';
}

/**
 * 펼치기 — 맨 위 세 장이 덱에서 빠져나와 오른쪽 자리로 미끄러지며 앞면으로 뒤집힌다(로드맵 §3 · §4-2).
 * 카드는 이미 제자리(CSS)에 그려져 있고, 그 자리에서 **덱까지의 거리만큼 되돌려 놓은 뒤** 0으로 움직인다 — 도착 자리를 CSS가 정하므로
 * PC · 폰 배치가 따로 계산할 것이 없다. 부르는 쪽은 페인트 전(레이아웃 이펙트)에 불러야 첫 프레임에 카드가 제자리에 번쩍이지 않는다.
 */
export function drawFromDeck(cards: HTMLElement[], deck: HTMLElement, onDone: () => void, startDelay = 0): JSAnimation | null {
  // 덱 자리에서 출발하는 순간부터 한 장마다 한 번
  scheduleFlipSounds(cards.length, startDelay);
  if (prefersReducedMotion()) {
    for (const c of cards) c.style.visibility = 'visible';
    settle(cards);
    onDone();
    return null;
  }
  const off = offsetsFromDeck(cards, deck);
  utils.set(cards, {
    x: (_t?: unknown, i?: number) => off[i ?? 0].dx,
    y: (_t?: unknown, i?: number) => off[i ?? 0].dy,
    scale: (_t?: unknown, i?: number) => off[i ?? 0].scale,
    rotate: () => utils.random(-10, 10),
    rotateY: 180,
  });
  // 덱 자리에 놓았으니 이제 보인다(덱이 옮겨 가는 동안 감춰 두었다 — 23-opening.css의 opening)
  for (const c of cards) c.style.visibility = 'visible';
  return animate(cards, {
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    rotateY: 0,
    delay: stagger(DRAW_STAGGER_MS, { start: startDelay }),
    duration: 760,
    ease: 'outBack(1.2)',
    onComplete: () => {
      settle(cards);
      onDone();
    },
  });
}

/** 나가기 — 펼치기를 거꾸로: 세 장이 덱 위로 되돌아가며 뒷면으로 뒤집힌다(로드맵 §3 [나가기] · Q3). 끝나면 덱만 남는다 */
export function returnToDeck(cards: HTMLElement[], deck: HTMLElement, onDone: () => void, startDelay = 0): JSAnimation | null {
  if (prefersReducedMotion()) {
    for (const c of cards) c.style.visibility = 'hidden';
    settle(cards);
    onDone();
    return null;
  }
  const off = offsetsFromDeck(cards, deck);
  return animate(cards, {
    x: (_t?: unknown, i?: number) => off[i ?? 0].dx,
    y: (_t?: unknown, i?: number) => off[i ?? 0].dy,
    scale: (_t?: unknown, i?: number) => off[i ?? 0].scale,
    rotate: () => utils.random(-10, 10),
    rotateY: 180,
    // 마지막 장부터 되돌아간다(펼칠 때와 반대 순서)
    delay: stagger(90, { from: 'last', start: startDelay }),
    duration: 560,
    ease: 'inOutCubic',
    onComplete: () => {
      // ⚠️ 먼저 감추고 transform을 걷는다 — 걷기만 하면 React가 'closed'로 다시 그리기 전 한 프레임 동안 세 장이 펼친 자리에 번쩍 보였다(2026-11-30 제보)
      for (const c of cards) c.style.visibility = 'hidden';
      settle(cards);
      onDone();
    },
  });
}

/**
 * 한 장을 다른 자리에서 지금 자리로(FLIP — 위치와 크기). 일반전 / 강화전을 고르면 고른 카드가 덱에 들어가지 않고 화면 왼쪽(설정창 옆)으로
 * 옮겨 간다(2026-11-30 요청) — 그 카드는 새 자리의 요소로 그려 두고, 옛 카드의 자리(from)에서 출발시킨다.
 */
export function flipFrom(el: HTMLElement, from: DOMRect, onDone: () => void): JSAnimation | null {
  el.style.visibility = 'visible';
  const to = el.getBoundingClientRect();
  if (prefersReducedMotion() || to.width === 0) {
    el.style.transform = '';
    onDone();
    return null;
  }
  utils.set(el, {
    x: from.left + from.width / 2 - (to.left + to.width / 2),
    y: from.top + from.height / 2 - (to.top + to.height / 2),
    scale: from.width / to.width,
  });
  return animate(el, {
    x: 0,
    y: 0,
    scale: 1,
    duration: 620,
    ease: 'inOutCubic',
    onComplete: () => {
      el.style.transform = '';
      onDone();
    },
  });
}

/** 덱이 화면 왼쪽 밖에 있을 때의 가로 이동량 */
const offLeft = (el: HTMLElement) => -(el.getBoundingClientRect().right + 40);

/**
 * 도토리 카드(갤러리 북)로 떠날 때 — 카드를 모은 덱이 왼쪽으로 밀려 나가며 옅어진다(2026-12-04 요청).
 * 끝나도 되돌리지 않는다: 곧바로 주소가 바뀌므로, 걷으면 덱이 제자리에 한 번 번쩍인다.
 */
export function slideDeckOut(el: HTMLElement, onDone: () => void): void {
  if (prefersReducedMotion()) {
    onDone();
    return;
  }
  el.style.transition = 'none'; // 덱의 opacity에는 CSS transition이 있어 프레임마다 뒤처진다
  animate(el, { x: offLeft(el), opacity: 0, duration: 420, ease: 'inQuad', onComplete: onDone });
}

/** 갤러리 북에서 돌아올 때 — 책이 오른쪽으로 나가는 동안 덱이 왼쪽에서 제자리로 들어온다. 다 오면 카드를 드로우한다 */
export function slideDeckIn(el: HTMLElement, onDone: () => void): JSAnimation | null {
  const clear = () => {
    el.style.transform = '';
    el.style.opacity = '';
    el.style.transition = '';
  };
  if (prefersReducedMotion()) {
    onDone();
    return null;
  }
  el.style.transition = 'none';
  utils.set(el, { x: offLeft(el), opacity: 0 });
  return animate(el, {
    x: 0,
    opacity: 1,
    duration: 760,
    ease: 'outCubic',
    onComplete: () => {
      clear();
      onDone();
    },
  });
}
