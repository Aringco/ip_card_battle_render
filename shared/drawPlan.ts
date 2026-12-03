import { ROLL_DRAW_STEP_MIN_MS, drawTiming, rollDrawStep } from './constants';
import type { DrawTiming } from './constants';
import { ENHANCE_SLAM_FROM, enhanceSlamLandMs, enhanceSlamMs } from './enhance';
import type { GameEvent } from './types';

/**
 * 한 번의 행동에서 나온 카드들이 **언제 나오고 다음 장은 언제인가** — 화면(useAnimationQueue)과 서버의 연출 유예(settleTiming)가 같은 계획을 쓴다.
 * 서버가 짧게 세면 컴퓨터의 다음 수가 연출 도중에 와서 화면이 뽑던 판을 걷어낸다.
 *
 * 카드 강화 판은 많이 뽑을수록 빨라진다(2026-12-03 요청): 10장까지는 기본 속도(ENHANCE_DRAW_PACE)이고, 그 위로는 전체 시간이
 * DRAW_TARGETS에 들 때까지 빠르기를 올린다. 만 장부터는 동물마다 **가장 큰 카드 한 장만** "쿵" 떨어지고 나머지는 한꺼번에 깔린다.
 */
export interface DrawPlanItem {
  timing: DrawTiming;
  /** 큰 카드의 쿵 — 길이 · 제자리에 닿는 시각(떠오른 순간부터). null이면 그냥 줄에 나타난다 */
  slam: { dur: number; land: number } | null;
  /** 이 장이 시작한 순간부터 다 끝날 때까지 */
  done: number;
  /** 이 장이 시작한 순간부터 다음 장이 시작할 때까지 */
  next: number;
  /** 예약 뽑기 롤의 장 간격(소리를 솎는 데 쓴다). 롤이 아니면 0 */
  rollStep: number;
}

/** 마지막 장이 끝나고 다음 연출까지의 틈 */
export const DRAW_END_GAP_MS = 80;
// 뽑은 장수 → 뽑기 전체 시간(ms). 사이는 장수의 자릿수(log)로 잇는다
const DRAW_TARGETS: ReadonlyArray<readonly [number, number]> = [[10, 2800], [100, 3500], [1000, 3000], [10_000, 2000], [100_000, 1200]];
const DRAW_BASE_PIECES = 10;
/** 이만큼부터 가장 큰 카드만 쿵 떨어진다 */
export const DRAW_TOP_SLAM_FROM = 10_000;
// 빨라져도 이보다 짧아지지 않는 것 — 슬롯은 기본의 30%, 큰 카드의 비행은 320ms(더 짧으면 번쩍이기만 한다. 대신 앞 카드와 겹쳐 떠오른다)
const SLOT_PACE_MIN = 0.3;
const SLAM_MIN_MS = 320;

function targetMs(pieces: number): number {
  const last = DRAW_TARGETS[DRAW_TARGETS.length - 1];
  if (pieces >= last[0]) return last[1];
  const i = DRAW_TARGETS.findIndex(([n]) => pieces < n);
  const [[n0, t0], [n1, t1]] = [DRAW_TARGETS[i - 1], DRAW_TARGETS[i]];
  return t0 + ((t1 - t0) * Math.log(pieces / n0)) / Math.log(n1 / n0);
}

function scaled(t: DrawTiming, pace: number): DrawTiming {
  if (pace >= 1) return t;
  const k = Math.max(SLOT_PACE_MIN, pace);
  const [spin, hold, fly] = [t.spin, t.hold, t.fly].map(v => Math.round(v * k));
  return {
    spin, hold, fly, slot: spin + hold + fly,
    ball: Math.round(t.ball * k), appearLead: Math.round(t.appearLead * k), soundAt: Math.round(t.soundAt * k),
    placeStep: Math.max(ROLL_DRAW_STEP_MIN_MS, Math.round(t.placeStep * pace)),
  };
}

type DrawEvent = Extract<GameEvent, { type: 'draw' }>;

/** draw 이벤트 순서대로의 계획 */
export function planDraws(events: readonly GameEvent[], enhance: boolean): DrawPlanItem[] {
  const draws: Array<{ ev: DrawEvent; rollCards: number; morePlace: boolean }> = [];
  let roll = 0;
  let rollCards = 0;
  let place = 0;
  let pieces = 0;
  for (const ev of events) {
    if (ev.type === 'bonusDraws' || ev.type === 'festivalDraws') roll = rollCards = ev.count;
    else if (ev.type === 'placeDraws') place = ev.count;
    else if (ev.type === 'draw') {
      const inRoll = roll > 0;
      if (inRoll) roll--;
      else if (place > 0) place--;
      draws.push({ ev, rollCards: inRoll ? rollCards : 0, morePlace: !inRoll && place > 0 });
      pieces += ev.card.num;
    }
  }

  // 쿵 떨어지는 카드 — ×5부터 모두, 만 장부터는 동물마다 가장 큰 카드 하나(같으면 나중 것)
  const slams = new Set<DrawEvent>();
  if (enhance) {
    const top = new Map<string, DrawEvent>();
    for (const { ev } of draws) {
      if (ev.card.num < ENHANCE_SLAM_FROM) continue;
      if (pieces < DRAW_TOP_SLAM_FROM) slams.add(ev);
      else if (ev.card.num >= (top.get(ev.card.animal)?.card.num ?? 0)) top.set(ev.card.animal, ev);
    }
    top.forEach(ev => slams.add(ev));
  }

  const build = (pace: number): DrawPlanItem[] => {
    const timing = scaled(drawTiming(enhance), pace);
    return draws.map(({ ev, rollCards: cards, morePlace }) => {
      const rollStep = cards > 0 ? Math.max(ROLL_DRAW_STEP_MIN_MS, Math.round(rollDrawStep(cards, enhance) * pace)) : 0;
      const slotEnd = (cards > 0 ? timing.ball : 0) + timing.slot;
      let slam: DrawPlanItem['slam'] = null;
      let slamNext = 0;
      if (slams.has(ev)) {
        const base = enhanceSlamMs(ev.card.num);
        const dur = Math.max(Math.min(base, SLAM_MIN_MS), Math.round(base * pace));
        slam = { dur, land: Math.round(dur * 0.8) };
        // 기본 속도에서는 앞 카드가 닿은 뒤에 떠오르고, 빨라지면 그만큼 겹친다
        slamNext = Math.round(enhanceSlamLandMs(ev.card.num) * pace);
      }
      const done = slam ? slotEnd - timing.appearLead + slam.dur : slotEnd;
      const step = cards > 0 ? rollStep : morePlace ? timing.placeStep : null;
      return { timing, slam, done, next: step === null ? done + DRAW_END_GAP_MS : Math.max(step, slamNext), rollStep };
    });
  };

  const base = build(1);
  if (!enhance || pieces <= DRAW_BASE_PIECES) return base;
  const limit = targetMs(pieces);
  if (drawPlanMs(base) <= limit) return base;
  // 목표 시간에 들어오는 가장 느린 빠르기
  let lo = 0.01;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (drawPlanMs(build(mid)) <= limit) lo = mid;
    else hi = mid;
  }
  return build(lo);
}

/** 계획대로 다 나오기까지 걸리는 시간 */
export function drawPlanMs(plan: readonly DrawPlanItem[]): number {
  let cursor = 0;
  let end = 0;
  for (const d of plan) {
    end = Math.max(end, cursor + d.done);
    cursor += d.next;
  }
  return plan.length === 0 ? 0 : Math.max(cursor, end + DRAW_END_GAP_MS);
}
