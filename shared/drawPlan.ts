import { DRAW_TIMING, ROLL_DRAW_STEP_MIN_MS, rollDrawStep } from './constants';
import type { DrawTiming } from './constants';
import { ENHANCE_SLAM_FROM, enhanceSlamMs } from './enhance';
import type { GameEvent } from './types';

/**
 * 한 번의 행동에서 나온 카드들이 **언제 나오고 다음 장은 언제인가** — 화면(useAnimationQueue)과 서버의 연출 유예(settleTiming)가 같은 계획을 쓴다.
 * 서버가 짧게 세면 컴퓨터의 다음 수가 연출 도중에 와서 화면이 뽑던 판을 걷어낸다.
 *
 * 카드 강화 판은 많이 뽑을수록 빨라진다(drawPace). 큰 카드는 **앞 카드가 닿은 뒤에** 떠오른다 — 겹쳐 떠오르게 하면 화면이 버벅인다(2026-12-05).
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
/** 이만큼부터 동물마다 가장 큰 카드 한 장만 쿵 떨어진다 — 모두 떨어뜨리면 수백 장에 10초 가까이 걸린다 */
export const DRAW_TOP_SLAM_FROM = 100;

/** 한 장에 걸리는 시간의 배수 — 10장까지 1, 십만 장부터 0.5(두 배 빠르게), 사이는 자릿수(log)로 잇는다 */
export function drawPace(pieces: number): number {
  return Math.min(1, Math.max(0.5, 1 - (Math.log10(Math.max(1, pieces)) - 1) / 8));
}

function scaled(pace: number): DrawTiming {
  const ms = (v: number) => Math.round(v * pace);
  const [spin, hold, fly] = [ms(DRAW_TIMING.spin), ms(DRAW_TIMING.hold), ms(DRAW_TIMING.fly)];
  return {
    spin, hold, fly, slot: spin + hold + fly,
    ball: ms(DRAW_TIMING.ball), appearLead: ms(DRAW_TIMING.appearLead), soundAt: ms(DRAW_TIMING.soundAt), placeStep: ms(DRAW_TIMING.placeStep),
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

  // 쿵 떨어지는 카드 — ×5부터 모두, 백 장부터는 동물마다 가장 큰 카드 하나(같으면 나중 것)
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

  const pace = enhance ? drawPace(pieces) : 1;
  const timing = scaled(pace);
  return draws.map(({ ev, rollCards: cards, morePlace }) => {
    const rollStep = cards > 0 ? Math.max(ROLL_DRAW_STEP_MIN_MS, Math.round(rollDrawStep(cards) * pace)) : 0;
    const slotEnd = (cards > 0 ? timing.ball : 0) + timing.slot;
    const dur = slams.has(ev) ? Math.round(enhanceSlamMs(ev.card.num) * pace) : 0;
    const slam = dur > 0 ? { dur, land: Math.round(dur * 0.8) } : null;
    const done = slam ? slotEnd - timing.appearLead + slam.dur : slotEnd;
    const step = cards > 0 ? rollStep : morePlace ? timing.placeStep : null;
    return { timing, slam, done, next: step === null ? done + DRAW_END_GAP_MS : Math.max(step, slam?.land ?? 0), rollStep };
  });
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
