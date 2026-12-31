import { alliesOf, opponentsOf, squadOf, targetSpec } from 'shared';
import type { Animal, GameEvent, GameState, Place, SideId, TreeCardId } from 'shared';
import { drawCard } from './drawCard';
import { advanceTurn, checkKnockout, finishTurn, initGame, judgeHp } from './turnManager';
import { forfeitRank, resolveRanks } from './ranking';
import { applyEnhanceSkill, applySkillChoice, applyPass, eligibleAnimals, levelOf, randomEligibleSkill } from './skills';
import { randomPlace } from './places';
import { acornOfferOpen, autoPickAcorns, dropFromAcornOffer, pickAcorn, rerollAcorn } from './acorn';
import { pickGrowth, spendToken, syncGrowth } from './growth';
import type { RNG } from './places';
import type { SquadChoice } from './squadCards';

export { initGame, initIndividualGame, initEnhanceGame } from './turnManager';

/**
 * 장소 클릭 처리 — 엔진의 진입점 ①.
 * 뽑기+정산까지 끝난 뒤에는 고를 수 있는 스킬이 있든 없든 항상 그 팀의 스킬 선택 대기
 * 상태로 들어간다 — 쓸 수 있는 스킬이 없더라도 반드시 "아무것도 하지 않음"을 직접 눌러야
 * 턴이 넘어간다(자동 패스 없음). 30초 타이머가 끝나면 processTimeout이 대신 패스한다.
 *
 * 직전에(어느 팀이든) 실제로 클릭했던 장소는 이번엔 고를 수 없다(state.lastPlace) — 한
 * 장소만 계속 노리는 게 너무 유리해서 넣은 제약이다. 정상적인 클라이언트라면 그 장소를
 * 아예 클릭 못 하게 막혀 있지만(금지 표시), 방어적으로 서버에서도 무시한다.
 */
export function processPlayerAction(
  state: GameState,
  place: Place,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  if (state.phase !== 'playing' || state.pendingChoice !== null) return { state, events: [] };
  if (place === state.lastPlace) return { state, events: [] };
  // 도토리 카드를 고르는 동안은 판이 멈춰 있다
  if (acornOfferOpen(state)) return { state, events: [] };

  const events: GameEvent[] = [];
  events.push(...drawCard(state, place, rng));
  state.lastPlace = place;
  // 카드 강화 — 짝 효과(체력 변화)가 뽑기 안에서 일어나므로 여기서 승패를 본다. 끝났으면 기술 단계로 가지 않는다.
  // 개인전 강화 방은 순위 판정(judgeHp → resolveRanks)이고, 짝 효과로 내 순위가 정해졌으면(상표토끼로 승리선) 기술 없이 차례를 넘긴다.
  if (state.enhance) events.push(...judgeHp(state));
  // 짝 · 싹쓸이로 오른 레벨 — 쓸 수 있는 기술을 정하기 전에(이번에 열린 카드를 곧바로 쓸 수 있다)
  events.push(...syncGrowth(state, rng));

  if (state.phase === 'playing') {
    if (state.teams[state.activeTeam].finish) events.push(...advanceTurn(state, rng));
    else state.pendingChoice = state.activeTeam;
  }

  return { state, events };
}

/**
 * 스킬 선택 처리 — 엔진의 진입점 ②.
 * 선택이 끝나야 비로소 턴이 다음 팀으로 넘어간다. 레벨이 0인 동물을 고르는 요청은 무시한다
 * (정상적인 클라이언트라면 UI에서 이미 막혀 있다).
 */
export function processSkillChoice(
  state: GameState,
  animal: Animal,
  // 특허랑이의 대상 — 개인전에서만 쓴다(팀전은 상대가 한 팀뿐이라 무시한다).
  target?: SideId,
  // 강화전 팀전 — 이로운 효과를 받을 아군(생략하면 나 자신)
  ally?: SideId,
  rng: RNG = Math.random,
  // 디자인어의 봉인 — 쿨타임을 늘릴 상대 카드(생략하면 엔진이 고른다)
  seal?: Animal,
): { state: GameState; events: GameEvent[] } {
  if (state.phase !== 'playing' || state.pendingChoice === null) return { state, events: [] };
  if (acornOfferOpen(state)) return { state, events: [] };
  // 레벨이 0이거나 쿨타임 중인 카드면 무시한다 — 둘 다 eligibleAnimals 한 곳이 판정한다.
  if (!eligibleAnimals(state, state.pendingChoice).includes(animal)) return { state, events: [] };
  if (state.mode === 'individual') return processIndividualSkill(state, animal, target, ally, rng, seal);

  if (state.enhance) return processEnhanceSkill(state, animal, rng);

  const team = state.pendingChoice;
  const events: GameEvent[] = [];
  events.push(applySkillChoice(state, team, animal));
  state.pendingChoice = null;
  events.push(...finishTurn(state, rng));

  return { state, events };
}

/**
 * 카드 강화 판의 기술 선택 — 한 차례에 기술을 skillsPerTurn장까지(방 규칙의 턴마다 하나씩 늘어 최대 4장 — shared/enhance.ts).
 * 개인전(processIndividualSkill)과 같은 모양이다: 기술마다 승패를 보고, 남은 장수가 있고 쓸 카드가 남았으면
 * **pendingChoice를 세워 둔 채** 기다린다. 쓴 카드는 쿨타임이 서므로 같은 카드를 한 차례에 두 번 쓸 수 없다.
 */
function processEnhanceSkill(state: GameState, animal: Animal, rng: RNG): { state: GameState; events: GameEvent[] } {
  const team = state.pendingChoice!;
  // 효과보다 먼저 한 번 — 이미 올라 있던 레벨이 실용신양으로 오른 것에 섞이지 않게
  const events: GameEvent[] = [...syncGrowth(state, rng), ...applyEnhanceSkill(state, team, animal, undefined, rng)];
  events.push(...checkKnockout(state));
  if (state.phase !== 'playing') return { state, events };
  events.push(...syncGrowth(state, rng));

  state.skillsUsedThisTurn += 1;
  if (state.skillsUsedThisTurn >= state.skillsPerTurn || eligibleAnimals(state, team).length === 0) {
    state.pendingChoice = null;
    events.push(...advanceTurn(state, rng));
  }
  return { state, events };
}

/**
 * 개인전의 기술 선택 — 한 차례에 기술을 skillsPerTurn장까지 쓸 수 있고, 기술 하나마다 순위를 판정한다.
 * (INDIVIDUAL_MODE_ROADMAP.md §2-2~2-4, 주의 3~5)
 *
 * ⚠️ 판정은 차례가 끝날 때가 아니라 **기술마다** 한다 — 2장 규칙에서 첫 특허랑이로 체력이 0이 된
 *    사람이 두 번째 기술의 대상 목록에 남아 있으면 안 된다.
 * ⚠️ 두 번째 기술을 기다릴 때는 pendingChoice를 **그대로 세워 둔다**(비우면 화면의 행동 선택 칸이
 *    살아나지 않는다). 차례가 끝날 때는 finishTurn(= 팀전의 즉시 승패 판정)이 아니라 advanceTurn만 부른다.
 */
function processIndividualSkill(
  state: GameState,
  animal: Animal,
  target: SideId | undefined,
  ally: SideId | undefined,
  rng: RNG,
  seal?: Animal,
): { state: GameState; events: GameEvent[] } {
  const team = state.pendingChoice!;
  const spec = targetSpec(state, animal, team);

  // 특허랑이(강화 방은 상대에게 드는 효과를 고른 디자인어도 — needsTarget)는 대상이 필요하다 — 순위가 정해지지 않은 다른 사람이어야 한다. 아니면 무시(이벤트 없음).
  let victim: SideId | undefined;
  // 강화전 팀전에서 적이 모두 쉬고 있으면 디자인어는 상대 없이 아군 몫만 든다(특허랑이는 canUseSkill이 막는다).
  const foes = opponentsOf(state, team);
  if (spec.enemy && !(state.squads && foes.length === 0)) {
    if (target === undefined || !foes.includes(target)) return { state, events: [] };
    victim = target;
  }
  const friend = spec.ally ? (ally ?? team) : team;
  if (friend !== team && !alliesOf(state, team).includes(friend)) return { state, events: [] };

  const events: GameEvent[] = state.enhance
    ? [...syncGrowth(state, rng), ...applyEnhanceSkill(state, team, animal, victim, rng, { ally: friend, seal })]
    : [applySkillChoice(state, team, animal, victim)];
  events.push(...resolveRanks(state, down => (down === team ? victim : team)));
  if (state.phase !== 'playing') return { state, events };
  events.push(...syncGrowth(state, rng));

  state.skillsUsedThisTurn += 1;
  const turnOver =
    state.skillsUsedThisTurn >= state.skillsPerTurn ||
    eligibleAnimals(state, team).length === 0 ||
    state.teams[team].finish !== undefined;
  if (turnOver) {
    state.pendingChoice = null;
    events.push(...advanceTurn(state, rng));
  }
  return { state, events };
}

/**
 * 개인전 항복·나가기 — 그 사람은 패배(꼴찌 쪽부터 순위)가 되고 판은 계속된다.
 * 지금 차례가 그 사람이었다면 다음 사람에게 넘긴다(방(Room)이 부른다 — 엔진 안에서는 쓰이지 않는다).
 */
export function processForfeit(
  state: GameState,
  side: SideId,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  if (state.phase !== 'playing' || state.mode !== 'individual') return { state, events: [] };
  if (state.teams[side]?.finish) return { state, events: [] };

  const events = forfeitRank(state, side);
  // 도토리 카드를 고르던 중이면 그 사람을 빼고 센다(남은 사람이 모두 골랐으면 고르기가 닫힌다)
  // (강화전 팀전의 항복은 팀 전원이 빠진다)
  const gone = state.squads?.[squadOf(state, side)!]?.sides ?? [side];
  for (const s of gone) dropFromAcornOffer(state, s);
  if (state.phase === 'playing' && gone.includes(state.activeTeam)) {
    state.pendingChoice = null;
    events.push(...advanceTurn(state, rng));
  }
  events.push(...syncGrowth(state, rng));
  return { state, events };
}

/**
 * "아무것도 하지 않음" 처리 — 엔진의 진입점 ③.
 * auto=true는 시간 초과로 서버가 대신 패스했을 때만 쓴다 — 그 경우 timeoutChoice 이벤트가
 * 이미 "시간 초과로..." 해설을 내보내므로, 여기서 또 "다음 기회를 노리기로 했습니다"를
 * 중복으로 보여주지 않기 위해서다(클라이언트는 auto인 skillPassed를 해설판에 표시하지 않는다).
 */
export function processPass(
  state: GameState,
  auto = false,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  if (state.phase !== 'playing' || state.pendingChoice === null) return { state, events: [] };
  if (acornOfferOpen(state)) return { state, events: [] };

  const team = state.pendingChoice;
  const events: GameEvent[] = [applyPass(team, auto)];
  state.pendingChoice = null;
  // 개인전은 체력이 변하지 않았으므로 승패 판정 없이 곧바로 차례를 넘긴다(판정은 기술마다 이미 했다).
  events.push(...(state.mode === 'individual' ? advanceTurn(state, rng) : finishTurn(state, rng)));

  return { state, events };
}

/** 제한시간 초과 — 카드 선택 대기 중이면 무작위 장소를, 스킬 선택 대기 중이면 무작위 스킬(없으면 패스)을 대신 골라준다. */
export function processTimeout(
  state: GameState,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  if (state.phase !== 'playing') return { state, events: [] };

  // 도토리 카드 고르기의 15초가 지났다 — 아직 고르지 않은 사람은 후보 중 무작위 하나(고른 뒤 들어오는 연출은 화면이 그대로 한다)
  if (acornOfferOpen(state)) {
    const events = autoPickAcorns(state, rng);
    events.push(...syncGrowth(state, rng));
    return { state, events };
  }

  if (state.pendingChoice !== null) {
    // 개인전은 서버가 기술을 대신 고르지 않는다 — 첫 번째든 두 번째든, 대상을 고르던 중이든
    // 시간이 다 되면 그대로 차례 종료다(자동으로 기술을 쓰면 사람이 일부러 안 쓴 것과 구분이 안 된다).
    if (state.mode === 'individual') {
      const result = processPass(state, true, rng);
      return { state: result.state, events: [{ type: 'timeoutChoice', animal: null }, ...result.events] };
    }
    const team = state.pendingChoice;
    // 카드 강화 판에서 이미 기술을 쓴 뒤라면(한 차례 2·3장) 대신 더 고르지 않고 차례만 끝낸다 — 첫 장은 지금처럼
    // 서버가 대신 고르지만, 나머지까지 고르면 자리를 비운 사람의 차례가 시간초과 몇 번에 걸쳐 기술 셋을 다 쓴다.
    const animal = state.enhance && state.skillsUsedThisTurn > 0 ? null : randomEligibleSkill(state, team, rng);
    const result = animal === null ? processPass(state, true, rng) : processSkillChoice(state, animal, undefined, undefined, rng);
    return { state: result.state, events: [{ type: 'timeoutChoice', animal }, ...result.events] };
  }

  return processPlayerAction(state, randomPlace(rng, state.lastPlace), rng);
}

/**
 * 도토리 카드 고르기 — 엔진의 진입점 ④. 그 편의 후보에 있는 카드만 받는다(아니면 이벤트 없음).
 * 모두 고르면 고르기가 닫히고(acornPicked.closed) 판이 그 자리에서 다시 흐른다 — 장소를 고를 차례인 편이 그대로 이어서 둔다.
 */
export function processAcornPick(
  state: GameState,
  side: SideId,
  id: string,
  rng: RNG = Math.random,
  // 팀전 전용 카드가 고르게 하는 적 팀 · 팀원(생략하면 서버가 고른다)
  choice: SquadChoice = {},
): { state: GameState; events: GameEvent[] } {
  const events = pickAcorn(state, side, id, rng, false, choice);
  // 카드로 받은 경험치로 오른 레벨(받지 않은 요청이면 아무것도 하지 않는다)
  if (events.length > 0) events.push(...syncGrowth(state, rng));
  return { state, events };
}

/** 도토리 카드 리롤 — 엔진의 진입점 ⑤. 그 편의 slot번째 후보를 다시 뽑는다(칸마다 축제에 한 번, 아니면 이벤트 없음). */
export function processAcornReroll(
  state: GameState,
  side: SideId,
  slot: number,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  return { state, events: rerollAcorn(state, side, slot, rng) };
}

/** 스킬 트리의 후보 하나를 고른다 — 엔진의 진입점 ⑥. 차례와 무관하게 언제든, 도토리 카드를 고르는 중에도 받는다(후보에 없으면 이벤트 없음) */
export function processGrowthPick(
  state: GameState,
  side: SideId,
  animal: Animal,
  id: TreeCardId,
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  return { state, events: pickGrowth(state, side, animal, id, rng) };
}

/** 스킬 트리의 토큰 하나를 쓴다 — 엔진의 진입점 ⑦. 받는 때는 고르기와 같다(쓸 수 없으면 이벤트 없음) */
export function processGrowthToken(
  state: GameState,
  side: SideId,
  animal: Animal,
  use: 'reroll' | 'boost',
  rng: RNG = Math.random,
): { state: GameState; events: GameEvent[] } {
  return { state, events: spendToken(state, side, animal, use, rng) };
}
