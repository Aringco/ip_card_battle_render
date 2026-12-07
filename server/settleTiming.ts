import {
  ACORN_FLY_AT, ACORN_FLY_MS, ATTACK_FOCUS_LINGER_MS, COLLECT_FLING_DUR, COLLECT_GROUP_GAP, EFFECT_DUR, EMPTY_GAP, FESTIVAL_DUR, FESTIVAL_START_INFO_DUR,
  ORDER_ROULETTE_MS, RANK_BANNER_DUR, SHAKE_CHECK_DUR, SQUAD_GAUGE_DUR, SQUAD_REST_DUR, SWEEP_BANNER_DUR, SWEEP_CARD_STEP, SWEEP_REFILL_COUNT, SWEEP_TAIL, TICK_DUR, TIGER_HIT_DUR, TIGER_RECOIL_DUR,
  drawPlanMs, finisherLeadMs, finisherTargets, planDraws,
} from 'shared';
import type { Animal, GameEvent } from 'shared';

// ─── 연출 유예(settle grace) ──────────────────────────────────────────────
// 서버는 액션을 처리하는 즉시 다음 턴 타이머를 시작하지만, 클라이언트는 그 액션의
// 연출(슬롯 → 카드 등장 → 페어 정산 → 행동 효과)이 다 끝나야 비로소 조작을 받는다.
// 그 연출 시간이 제한시간에서 그대로 깎이면 "방에서 설정한 시간보다 적은 숫자에서
// 카운트다운이 시작"되고, 연출이 길면 화면에 타이머가 뜨기도 전에 시간이 다 가버린다.
// 그래서 이번 액션의 연출 길이를 추정해 그만큼을 제한시간 위에 얹는다.
//
// 아래 값들은 shared의 drawPlan과 client/hooks/useAnimationQueue.ts의 실제
// 연출 타이밍에서 가져온 근사치다. 정확히 일치할 필요는 없고(연출이 조금 바뀌어도
// 게임 규칙은 그대로다), 모자라기보다 조금 넉넉한 쪽이 안전하다.
const SETTLE_DRAW_MS = 1430;        // SLOT_TOTAL_DUR(1350) + EMPTY_GAP(80) — 마지막 한 장
const SETTLE_ROLL_STEP_MS = 300;    // SHEEP_DRAW_STEP — 연쇄 뽑기는 0.3초 간격으로 겹쳐 재생된다
const SETTLE_ROLL_ENTER_MS = 500;   // WOOL_BALL_DUR — 예약 뽑기 롤에 진입하는 울 볼/도토리
const SETTLE_COLLECT_MS = 1080;     // SHAKE_CHECK_DUR(550) + COLLECT_FLING_DUR(450) + 80
const SETTLE_SKILL_MS = 1500;       // 행동 효과 연출(가장 긴 특허랑이 기준)
const SETTLE_FESTIVAL_MS = 700;     // 축제 시작 연출
// 아래 근사식의 상한(대규모 연쇄 뽑기 대비) — 근사식은 연쇄 뽑기를 장당 0.3초로 세어 크게 부풀기 때문이다.
const SETTLE_ESTIMATE_MAX_MS = 15000;
// 연출 유예 전체의 상한 — 화면 타임라인을 그대로 따라 센 값(settleTimelineMs)에 거는 안전선. 카드 강화 판의 최악(예약 뽑기 두 롤 ·
// 짝 넷 · 짝 효과 넷)도 40초 남짓이다(롤 하나는 rollDrawStep이 5초 안으로 묶는다).
const SETTLE_GRACE_MAX_MS = 60000;

/**
 * 방금 브로드캐스트한 이벤트들의 클라이언트 연출이 끝나기까지 걸리는 시간(ms) 추정치.
 * 예전 근사식(settleEstimateMs, 15초 상한)과 화면 타임라인 그대로의 계산(settleTimelineMs) 중 **긴 쪽**이다 — 일반 판은 거의 언제나
 * 근사식이 더 넉넉해 예전과 같고, 카드 강화의 큰 연쇄 뽑기에서만 타임라인이 이긴다.
 * ⚠️ 이 값이 연출보다 짧으면 컴퓨터의 다음 수가 연출 도중에 도착해 화면이 진행 중이던 연출을 걷어낸다 — 뽑기 도중에 판이
 *    "초기화"되는 것처럼 보인다(2026-10-29, 예약 100장에서 예전의 15초 상한에 걸렸다).
 */
export function settleGraceMs(events: GameEvent[], enhance = false): number {
  return Math.min(SETTLE_GRACE_MAX_MS, Math.max(settleEstimateMs(events, enhance), settleTimelineMs(events, enhance)));
}

// 화면(useAnimationQueue)의 연출 길이 — 숫자는 shared/timeline.ts 한 곳. 뽑기 구간은 화면과 같은 계획(shared planDraws)을 그대로 쓴다.
const TL_COLLECT_MS = SHAKE_CHECK_DUR + COLLECT_FLING_DUR + EMPTY_GAP;
const TL_COLLECT_ORDER: Animal[] = ['sheep', 'rabbit', 'tiger', 'mermaid'];
const TL_TIGER_MS = TIGER_RECOIL_DUR + TIGER_HIT_DUR + EMPTY_GAP;
/** 도토리 카드 — 고르기가 닫힌 뒤 마지막으로 고른 사람의 얻기 연출 + 여운 */
const TL_ACORN_GET_MS = ACORN_FLY_AT + ACORN_FLY_MS + 100;
/** 싹쓸이 — "싹쓸이!" 알림 뒤 새 카드가 차례로 깔린다 */
const TL_SWEEP_MS = SWEEP_BANNER_DUR + SWEEP_REFILL_COUNT * SWEEP_CARD_STEP + SWEEP_TAIL;

/** useAnimationQueue의 Pass 1(뽑기) → 1.5(정산) → 싹쓸이 → 1.6(효과) → 순위 → 축제 스케줄을 그대로 따라 센 연출 길이 */
function settleTimelineMs(events: GameEvent[], enhance: boolean): number {
  let cursor = drawPlanMs(planDraws(events, enhance));

  let groups = 0;
  for (const animal of TL_COLLECT_ORDER) {
    const n = events.filter(e => e.type === 'collect' && e.animal === animal).length;
    if (n === 0) continue;
    if (groups++ > 0) cursor += COLLECT_GROUP_GAP;
    cursor += n * TL_COLLECT_MS;
  }
  // 싹쓸이는 정산 바로 뒤, 짝 효과보다 먼저 재생된다
  if (events.some(e => e.type === 'sweep')) cursor += TL_SWEEP_MS;
  for (const ev of events) {
    if (ev.type === 'skillApplied' && ev.level > 0) {
      cursor += ev.animal === 'tiger' ? TL_TIGER_MS : EFFECT_DUR;
      if (ev.animal === 'tiger' && Object.keys(ev.hpAfter).length > 2) cursor += ATTACK_FOCUS_LINGER_MS;
    }
    else if (ev.type === 'ranked' || ev.type === 'squadFinished') cursor += RANK_BANNER_DUR;
    else if (ev.type === 'squadGauge') cursor += SQUAD_GAUGE_DUR;
    else if (ev.type === 'restReduced' || ev.type === 'restSkipped') cursor += SQUAD_REST_DUR;
    else if (ev.type === 'orderChanged') cursor += ORDER_ROULETTE_MS;
  }
  cursor += events.filter(e => e.type === 'enhanceTick').length * TICK_DUR;
  // 마무리 연출(승패를 정한 체력 변화 앞 — shared finisherTargets) 동안은 판이 흐르지 않는다.
  for (const i of finisherTargets(events).keys()) cursor += finisherLeadMs(events[i], TIGER_RECOIL_DUR);
  if (events.some(e => e.type === 'acornOffer' && e.no === 1)) cursor += FESTIVAL_START_INFO_DUR;
  else if (events.some(e => e.type === 'festival')) cursor += FESTIVAL_DUR;
  if (events.some(e => e.type === 'acornPicked' && e.closed)) cursor += TL_ACORN_GET_MS;
  return cursor;
}

/**
 * 예전 근사식 — 일반 판의 연출 유예는 이 값으로 정해져 왔다(15초 상한). 카드 강화 판은 뽑기 몫을 화면의 계획
 * (planDraws)으로 센다 — 장마다 0.3초로 세면 많이 뽑을수록 화면보다 길어져, 카드가 다 나와도 컴퓨터가 멍하니 서 있다.
 */
function settleEstimateMs(events: GameEvent[], enhance: boolean): number {
  let draws = 0;
  let rolls = 0;
  let collects = 0;
  let skills = 0;
  let festivals = 0;

  for (const ev of events) {
    if (ev.type === 'draw') draws++;
    else if (ev.type === 'bonusDraws' || ev.type === 'festivalDraws') rolls++;
    else if (ev.type === 'collect') collects++;
    else if (ev.type === 'skillApplied' || ev.type === 'enhanceTick') skills++;
    else if (ev.type === 'festival') festivals++;
    else if (ev.type === 'sweep') skills += 2; // 알림 + 새 카드 세 장 — 기술 연출 두 번 남짓
  }

  const drawMs = enhance
    ? drawPlanMs(planDraws(events, true))
    : (draws > 0 ? SETTLE_DRAW_MS + (draws - 1) * SETTLE_ROLL_STEP_MS : 0) + rolls * SETTLE_ROLL_ENTER_MS;
  const ms =
    drawMs +
    collects * SETTLE_COLLECT_MS +
    skills * SETTLE_SKILL_MS +
    festivals * SETTLE_FESTIVAL_MS;

  return Math.min(ms, SETTLE_ESTIMATE_MAX_MS);
}

// 연출 길이 추정이 조금 모자라도 서버 타임아웃이 클라이언트보다 먼저 터지지 않도록 하는
// 여유분. 유예 구간은 화면에 드러나지 않으므로(게이지는 turnTotalMs 기준으로 가득 찬
// 상태를 유지한다) 이 값을 늘려도 표시되는 숫자는 변하지 않는다.
export const SETTLE_GRACE_MARGIN_MS = 600;

/**
 * 화면이 "연출 끝남"(settled)을 알려 오기를 짐작(settleGraceMs)보다 더 기다리는 상한(room/settleGate.ts, 2026-12-06).
 * 짐작은 최소 대기로 남고, 느린 화면은 이만큼까지 더 기다려 준다 — 화면이 멈추거나 사라져도 판이 서지 않게.
 */
export const SETTLE_WAIT_EXTRA_MS = 6000;
