import {
  ACORN_CAPS,
  ANIMALS,
  ENHANCE_USE_EXP,
  THRESHOLDS,
  acornSideOf,
  acornStatsOf,
  ampLeft,
  canUseSkill,
  capHeal,
  cloneEnhanceStatus,
  enhanceCooldownOf,
  levelOf,
  mermaidPlan,
  opponentsOf,
  weakTakenOf,
} from 'shared';
import type { Animal, GameEvent, GameState, SideId } from 'shared';
import { consumeAcornBoost } from './acorn';
import type { Cast, CastResult } from './enhance/cast';
import { castMermaid } from './enhance/mermaid';
import { castRabbit } from './enhance/rabbit';
import { castSheep } from './enhance/sheep';
import { hpSnapshot } from './enhance/status';
import { castTiger } from './enhance/tiger';
import { syncGrowth } from './growth';

export { levelOf };

/**
 * 레벨이 1 이상이라 지금 고를 수 있는 동물 목록.
 *
 * ⚠️ "지금 쓸 수 있는 기술"의 **단일 관문**이다 — 기술 선택 검증(processSkillChoice)·시간초과 대체 선택
 *    (randomEligibleSkill)·방의 "고를 행동이 없을 때" 짧은 타이머가 모두 여기를 본다. 카드 강화 판의 쿨타임도
 *    그래서 여기서 건다(다른 곳에 걸면 그 경로 중 하나가 잠금을 모른다).
 */
export function eligibleAnimals(state: GameState, team: SideId): Animal[] {
  return ANIMALS.filter(a => canUseSkill(state, team, a));
}

/**
 * 턴을 마친 팀이 4가지 행동 중 하나를 고르면 호출된다. 각 동물의 "레벨"(차감 직전 값)을
 * 배율로 사용하며, 고른 동물의 경험치는 사용한 레벨만큼(레벨×임계값)만 차감된다 — 임계값을
 * 초과해 쌓아둔 경험치는 다음 레벨을 위해 그대로 남는다. 효과로 얻은 값은 절대 그 동물의
 * 경험치로 되돌아가지 않는다 — 경험치와 체력(=점수)은 완전히 분리된 자원이다.
 *
 * - 🐑 실용신양: 다음 내 턴에 `레벨 × 배율`회 추가로 뽑는다.
 * - 🐰 상표토끼: 내 체력이 `레벨 × 배율`만큼 오른다.
 * - 🐯 특허랑이: 상대 체력에서 `레벨 × 배율`만큼(상대가 가진 만큼만) 강탈한다 — 상대 −n, 나 +n.
 * - 🧜‍♀️ 디자인어: 대기 배율에 그 발동의 레벨을 더한다(`배율 += 레벨`) — "다음 행동이 레벨만큼
 *   더 발동한다"는 뜻이다. 스스로는 배율을 소모하지 않고, 연달아 쓰면 레벨이 그대로 누적된다
 *   (기본 배율 1에 레벨 2를 두 번 쌓으면 1+2+2=5, 곱연산이 아니라 합연산이다).
 *
 * 배율은 토끼·호랑이·양을 쓰는 순간 1로 초기화된다("다음을 노리기"로는 소모되지 않는다).
 * 레벨이 0인 동물을 골랐다면(정상적인 클라이언트라면 UI에서 막힘) 아무 일도 일어나지 않는다.
 */
/** 일반 판의 기술 하나. 카드 강화 판은 이벤트가 둘일 수 있어 applyEnhanceSkill을 쓴다 */
export function applySkillChoice(
  state: GameState,
  team: SideId,
  animal: Animal,
  // 특허랑이의 대상. 팀전은 상대가 한 팀뿐이라 생략하고, 개인전은 호출하는 쪽(gameEngine)이
  // "순위가 정해지지 않은 다른 편"인지 먼저 검증한 값을 넘긴다.
  target?: SideId,
): GameEvent {
  const opponent = target ?? opponentsOf(state, team)[0];
  const me = state.teams[team];
  const foe = opponent === undefined ? undefined : state.teams[opponent];
  const level = levelOf(state, team, animal);

  if (level <= 0) {
    return {
      type: 'skillApplied',
      team,
      animal,
      level: 0,
      expSpent: 0,
      multiplierUsed: 1,
      multiplierAfter: me.pendingMultiplier,
      myHpDelta: 0,
      oppHpDelta: 0,
      extraDrawsQueued: 0,
      hpAfter: hpSnapshot(state),
    };
  }

  // ① 경험치 소모 — 효과보다 먼저, 그리고 무조건. 초과분은 그대로 남긴다.
  const expSpent = level * THRESHOLDS[animal];
  me.exp[animal] -= expSpent;

  let multiplierUsed = 1;
  let myHpDelta = 0;
  let oppHpDelta = 0;
  let extraDrawsQueued = 0;

  if (animal === 'mermaid') {
    // ② 인어는 배율만 키운다 — 자기 자신은 배율을 소모하지 않는다. 곱연산이 아니라
    // "다음 행동이 이 레벨만큼 더 발동한다"는 합연산으로 누적된다(효과 × (1 + 누적 레벨)).
    me.pendingMultiplier += level;
  } else {
    // ③ 나머지 셋은 지금까지 쌓인 배율을 곱해 쓰고, 쓴 뒤 1로 되돌린다.
    multiplierUsed = me.pendingMultiplier;
    const amount = level * multiplierUsed;

    if (animal === 'sheep') {
      extraDrawsQueued = amount;
      me.pendingExtraDraws = extraDrawsQueued; // 기존 예약분은 덮어쓴다(누적 아님)
    } else if (animal === 'rabbit') {
      myHpDelta = amount;
    } else {
      // tiger — 강탈은 보존형: 상대가 가진 만큼만 뺏는다(오버킬 없음).
      const steal = Math.min(amount, Math.max(0, foe?.hp ?? 0));
      oppHpDelta = -steal;
      myHpDelta = steal;
    }

    me.pendingMultiplier = 1;
  }

  // ④ 체력 반영 — 하한 0으로 클램프. 상한은 섬멸전만 목표 체력(capHeal — 기본 · 번영전은 없다, 승리 판정은 별도로 처리).
  myHpDelta = capHeal(state, me.hp, myHpDelta);
  if (foe) foe.hp = Math.max(0, foe.hp + oppHpDelta);
  me.hp = me.hp + myHpDelta;

  // ⑤ 통계
  const stat = me.skillStats[animal];
  stat.count += 1;
  stat.totalLevel += level;
  stat.totalHpGained += myHpDelta;
  stat.totalExtraDraws += extraDrawsQueued;

  return {
    type: 'skillApplied',
    team,
    animal,
    level,
    expSpent,
    multiplierUsed,
    multiplierAfter: me.pendingMultiplier,
    myHpDelta,
    oppHpDelta,
    extraDrawsQueued,
    hpAfter: hpSnapshot(state),
    // 대상은 개인전의 특허랑이에만 싣는다 — 팀전 이벤트의 모양은 예전과 똑같이 둔다.
    ...(state.mode === 'individual' && animal === 'tiger' && opponent !== undefined ? { target: opponent } : {}),
  };
}

const CASTS: Record<Animal, (c: Cast) => CastResult> = { sheep: castSheep, rabbit: castRabbit, mermaid: castMermaid, tiger: castTiger };

/** 카드 강화 판의 고른 기술 — 강화전 팀전의 아군 · 봉인할 상대 카드(안 고르면 엔진이 고른다) */
export interface EnhanceChoice {
  ally?: SideId;
  seal?: Animal;
}

/**
 * 카드 강화 판의 **고른** 기술 하나. 숫자는 shared/skillPower.ts, 동물마다의 효과는 enhance/{tiger,rabbit,mermaid,sheep}.ts가 정하고 여기서는 순서만 잡는다.
 * 효과 → 증폭 쓰기(여운 · 겹무늬만큼 남는다) → 효과 반감 · 기술 강화 지우기 → 쿨타임 → 사용 경험치 → (디자인어면) 복제.
 * - 경험치를 깎지 않는다(레벨은 쌓아 올린 강화 단계다).
 * - 쿨타임은 `쿨타임 + 1`로 세운다 — 이 차례가 끝나며(advanceTurn) 하나 줄어 쿨타임 그대로 남는다.
 * - 복제로 나온 기술은 **이벤트를 따로 하나 더** 낸다(copy). 쿨타임 · 사용 경험치 · 증폭을 쓰지 않고, 다시 복제하지 않는다.
 */
export function applyEnhanceSkill(state: GameState, side: SideId, animal: Animal, target: SideId | undefined, rng: () => number, choice: EnhanceChoice = {}): GameEvent[] {
  const me = state.teams[side];
  const enh = state.enhance!;
  const tree = enh.tree[side];
  const to = choice.ally ?? side;
  // 강화전 팀전은 고른 상대에게만 든다(적이 모두 쉬면 디자인어가 상대 없이 온다)
  const foe = target ?? (state.squads ? undefined : opponentsOf(state, side)[0]);
  const plain = animal === 'mermaid';
  const level = levelOf(state, side, animal);
  const multiplierUsed = plain ? 1 : me.pendingMultiplier;
  const weakUsed = plain ? 0 : weakTakenOf(state, side);
  const halved = !plain && enh.halved[side];
  const copy = plain ? mermaidCopyOf(state, side) : null; // 디자인어가 직전 기술을 바꾸지 않으므로 먼저 정해도 같다

  const after: GameEvent[] = [];
  const effect = CASTS[animal]({ after, state, side, to, target: foe, rng, opts: { ally: to }, copy: false, seal: choice.seal });
  // 디자인어 · 실용신양은 제 파일이 계획을 읽자마자 지운다(실용신양은 방금 자기에게 새로 적은 것을 남겨야 한다)
  if (animal === 'tiger' || animal === 'rabbit') delete tree.honed[animal];
  if (!plain) {
    me.pendingMultiplier = ampLeft(state, side);
    if (multiplierUsed > 1) tree.echo = false;
    if (me.pendingMultiplier > 1) effect.procs.push({ kind: 'linger', side, amount: Math.round((me.pendingMultiplier - 1) * 100) });
    enh.halved[side] = false;
    consumeAcornBoost(state, side);
    tree.last = animal;
  }

  // 쿨타임은 효과 뒤의 상태로 정한다. 실용신양이 자기를 다시 열지는 못한다(효과가 먼저 끝났다)
  const cds = enh.cooldowns[side];
  cds[animal] = enhanceCooldownOf(state, side, animal) + 1;
  // 도토리 — 쓴 카드의 쿨타임 −1(1 아래로는 안 내린다 — 같은 차례에 다시 쓰면 안 된다) · 그 카드 경험치(턴당 1회)
  const ac = acornSideOf(state, side);
  const acStats = acornStatsOf(ac);
  let cdProc = false;
  if (acStats.cdProc > 0 && cds[animal] > 1 && rng() * 100 < acStats.cdProc) {
    cds[animal] -= 1;
    cdProc = true;
  }
  // 쓴 카드에 경험치(실용신양 · 상표토끼 +1, 디자인어 · 특허랑이 +2). 화면은 효과 연출 순간에 드러낸다(useExp)
  const useExp = ENHANCE_USE_EXP[animal];
  me.exp[animal] += useExp;
  let expProc = 0;
  if (ac && acStats.expProcPct > 0 && ac.expProcTurn !== state.turn && rng() * 100 < Math.min(ACORN_CAPS.proc, acStats.expProcPct)) {
    ac.expProcTurn = state.turn;
    expProc = acStats.expProcAmt;
    me.exp[animal] += expProc;
  }
  (enh.usedThisTurn ??= []).push(animal);
  me.skillStats[animal].count += 1;
  me.skillStats[animal].totalLevel += level;

  const event = (a: Animal, r: CastResult, extra: Partial<Applied>): GameEvent => ({
    type: 'skillApplied', team: side, animal: a, level: levelOf(state, side, a), expSpent: 0, multiplierUsed: 1,
    multiplierAfter: (a === 'mermaid' ? state.teams[to] : me).pendingMultiplier,
    ...r,
    hpAfter: hpSnapshot(state),
    // 대상 — 특허랑이, 그리고 상대를 고른 디자인어(화면이 상대에게 드는 효과를 그릴 자리를 이 값으로 찾는다)
    ...((a === 'tiger' || (a === 'mermaid' && target !== undefined)) && foe !== undefined ? { target: foe } : {}),
    // 특허랑이(복제 포함)는 아군에게 드는 것이 없다 — 흡혈은 쓴 사람의 것이라 ally를 실으면 화면이 아군의 회복으로 읽는다
    ...(to !== side && a !== 'tiger' ? { ally: to } : {}),
    status: cloneEnhanceStatus(enh),
    ...extra,
  });
  const events = [event(animal, effect, {
    level, multiplierUsed,
    ...(weakUsed > 0 ? { weakUsed } : {}),
    ...(halved ? { halvedUsed: true as const } : {}),
    ...(cdProc ? { cdProc: true as const } : {}),
    ...(expProc > 0 ? { expProc } : {}),
    ...(useExp > 0 ? { useExp } : {}),
  }), ...after];

  // 복제 — 상대 없이는 특허랑이를 따라 할 수 없다
  if (copy && !(copy.animal === 'tiger' && foe === undefined)) {
    // 디자인어의 사용 경험치로 오른 레벨이 복제된 실용신양의 몫으로 잡히지 않게 먼저 처리한다
    events.push(...syncGrowth(state, rng));
    const later: GameEvent[] = [];
    const again = CASTS[copy.animal]({ after: later, state, side, to, target: foe, rng, opts: { ally: to, copy: copy.pct }, copy: true });
    events.push(event(copy.animal, again, { copy: copy.pct }), ...later);
  }
  return events;
}
type Applied = Extract<GameEvent, { type: 'skillApplied' }>;
const mermaidCopyOf = (state: GameState, side: SideId) => mermaidPlan(state, side).copy;

/**
 * 아무 행동도 쓰지 않고 턴을 넘긴다.
 * auto=true면 고를 수 있는 행동이 아예 없어 서버가 즉시 대신 처리한 것 — 화면에
 * 알릴 필요 없는 침묵 처리이므로 클라이언트는 이 값을 보고 캡션/해설을 생략한다.
 */
export function applyPass(team: SideId, auto: boolean): GameEvent {
  return { type: 'skillPassed', team, auto };
}

/** 제한시간 내에 고르지 않으면 서버가 대신 무작위로 하나를 골라준다(고를 수 있는 게 없으면 null=패스). */
export function randomEligibleSkill(state: GameState, team: SideId, rng: () => number = Math.random): Animal | null {
  const options = eligibleAnimals(state, team);
  if (options.length === 0) return null;
  return options[Math.floor(rng() * options.length)];
}
