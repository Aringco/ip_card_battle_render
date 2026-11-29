'use client';

/**
 * 게임 화면의 **멈출 수 있는 시계**(2026-11-29 요청 — 일시정지하면 진행 중이던 연출(카드 뽑기 · 문구 · 날아가는 카드 …)도 그 자리에서 멈춘다).
 *
 * 연출은 두 가지로 움직인다 — ① 연출 큐(useAnimationQueue)와 연출 층들이 거는 **타이머**, ② CSS 애니메이션 · transition · WAAPI(element.animate).
 * - ①은 setTimeout 대신 여기의 `gameTimeout`/`gameInterval`을 쓴다 — 멈추면 남은 시간을 챙겨 두었다가 풀릴 때 이어서 건다.
 * - ②는 멈추는 순간 `document.getAnimations()`로 돌고 있는 것을 모두 pause()하고, 풀릴 때 그것들만 play()한다.
 *   ⚠️ 멈춤 메뉴 · 요청 창(`.pause-dim`)과 설정 창(`[data-clock-free]`) 안의 애니메이션은 건드리지 않는다 — 멈추면 메뉴가 나타나다 만 채 얼어붙는다.
 * 방 화면이 서버의 `paused`를 받아 `setGamePaused`를 부른다(턴 타이머는 서버가 이미 멈춘다 — 이 시계는 화면의 연출만 다룬다).
 * ⚠️ 연출과 무관한 타이머(연결 · 재접속 · 멈춤 요청의 남은 초 · 감정표현 풍선)는 여기로 옮기지 말 것 — 멈춘 동안에도 흘러야 한다.
 */
type Entry = { fn: () => void; due: number; remaining: number; handle: ReturnType<typeof setTimeout> | null; every: number | null };

let paused = false;
let nextId = 1;
const entries = new Map<number, Entry>();
let frozen: Animation[] = [];

const EXEMPT = '.pause-dim, [data-clock-free]';

function arm(id: number, e: Entry, delay: number): void {
  e.due = Date.now() + delay;
  e.handle = setTimeout(() => {
    if (e.every !== null) {
      arm(id, e, e.every);
      e.fn();
    } else {
      entries.delete(id);
      e.fn();
    }
  }, delay);
}

/** 멈추면 함께 멈추는 setTimeout — 돌려준 번호를 clearGameTimeout에 넘긴다 */
export function gameTimeout(fn: () => void, ms: number): number {
  const id = nextId++;
  const e: Entry = { fn, due: 0, remaining: Math.max(0, ms), handle: null, every: null };
  entries.set(id, e);
  if (!paused) arm(id, e, e.remaining);
  return id;
}

/** 멈추면 함께 멈추는 setInterval */
export function gameInterval(fn: () => void, ms: number): number {
  const id = nextId++;
  const e: Entry = { fn, due: 0, remaining: Math.max(1, ms), handle: null, every: Math.max(1, ms) };
  entries.set(id, e);
  if (!paused) arm(id, e, e.remaining);
  return id;
}

export function clearGameTimeout(id: number | null | undefined): void {
  if (id == null) return;
  const e = entries.get(id);
  if (!e) return;
  if (e.handle !== null) clearTimeout(e.handle);
  entries.delete(id);
}
export const clearGameInterval = clearGameTimeout;

function exempt(a: Animation): boolean {
  const target = a.effect instanceof KeyframeEffect ? a.effect.target : null;
  return !!target && !!target.closest(EXEMPT);
}

export function isGamePaused(): boolean {
  return paused;
}

export function setGamePaused(next: boolean): void {
  if (typeof window === 'undefined' || next === paused) return;
  paused = next;
  if (next) {
    const now = Date.now();
    for (const e of entries.values()) {
      if (e.handle !== null) clearTimeout(e.handle);
      e.handle = null;
      e.remaining = Math.max(0, e.due - now);
    }
    frozen = [];
    if (typeof document.getAnimations === 'function') {
      for (const a of document.getAnimations()) {
        if (a.playState !== 'running' || exempt(a)) continue;
        try {
          a.pause();
          frozen.push(a);
        } catch {
          // 이미 지워진 애니메이션 — 넘어간다
        }
      }
    }
    document.documentElement.setAttribute('data-game-paused', '');
  } else {
    document.documentElement.removeAttribute('data-game-paused');
    for (const a of frozen) {
      try {
        if (a.playState === 'paused') a.play();
      } catch {
        // 요소가 사라진 애니메이션 — 넘어간다
      }
    }
    frozen = [];
    for (const [id, e] of entries) arm(id, e, e.remaining);
  }
}
