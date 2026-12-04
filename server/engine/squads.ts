import { LOSE_HP, activeSides, cloneEnhanceStatus, losesAtZero, squadGaugeOf, squadOf, startHpOf, winsByReach } from 'shared';
import type { FinishReason, GameEvent, GameState, SideId, SquadId, SquadState } from 'shared';
import type { RNG } from './places';
import { avenge, newOrderForRound, restLengthOf, takeGaugeCharge, wakeUp } from './squadCards';

// 강화전 팀전의 승패(docs/TEAM_ENHANCE_ROADMAP.md §3) — 개인전 엔진(한 사람 = 한 편) 위에 팀을 묶는다.
// 팀원이 목표 체력에 닿으면 팀 게이지 +1, 체력이 0이면 −1이고 그 사람은 체력을 되돌려 판에 남는다(몇 차례 쉰다).
// 게이지가 가득 찬 팀은 위에서부터, 0이 된 팀은 아래에서부터 순위가 정해지고, 남은 팀이 하나면 판이 끝난다.
// 개인전의 순위 판정(ranking.ts)이 state.squads를 보고 여기로 넘긴다 — 부르는 쪽은 둘을 가르지 않는다.

const squadIds = (state: GameState) => Object.keys(state.squads!) as SquadId[];
const squadsLeft = (state: GameState) => squadIds(state).filter(id => !state.squads![id]!.finish);

function shuffle<T>(list: T[], rng: RNG): T[] {
  for (let i = list.length - 1; i > 0; i--) { // Fisher–Yates
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** 차례 순서 뽑기 — 'team'은 팀끼리 연달아, 'individual'은 모두 섞는다 */
export function rollTurnOrder(state: GameState, rng: RNG): SideId[] {
  const squads = state.squads!;
  return state.settings.squadOrder === 'team'
    ? shuffle(squadIds(state), rng).flatMap(id => shuffle([...squads[id]!.sides], rng))
    : shuffle(squadIds(state).flatMap(id => squads[id]!.sides), rng);
}

/** 시작할 때 — 팀을 묶고 차례 순서를 정한다 */
export function attachSquads(state: GameState, members: ReadonlyArray<{ side: SideId; squad: SquadId }>, rng: RNG): void {
  const squads: Partial<Record<SquadId, SquadState>> = {};
  for (const m of members) (squads[m.squad] ??= { sides: [], gauge: 0, gaugeMax: 0 }).sides.push(m.side);
  for (const s of Object.values(squads)) Object.assign(s, squadGaugeOf(state.settings, s.sides.length));
  state.squads = squads;
  state.turnOrder = rollTurnOrder(state, rng);
  state.startingTeam = state.turnOrder[0];
  state.activeTeam = state.startingTeam;
}

/** 쓰러지거나 채운 사람 — 체력은 시작값으로, 걸려 있던 지속 효과는 모두 지운다. 경험치 · 레벨 · 쿨타임 · 대기 배율은 그대로다. */
function revive(state: GameState, side: SideId): void {
  state.teams[side].hp = startHpOf(state.settings);
  const enh = state.enhance;
  if (!enh) return;
  enh.bleed[side] = { turns: 0, amount: 0 };
  enh.regen[side] = { turns: 0, amount: 0 };
  enh.healCut[side] = { turns: 0, pct: 0 };
  enh.divisors[side] = 1;
  enh.divisorTurns[side] = 0;
  if (enh.shieldCut) enh.shieldCut[side] = { turns: 0, pct: 0 };
  if (enh.evade) enh.evade[side] = 0;
  if (enh.shield) enh.shield[side] = 0;
}

const MEMBER_REASON: Record<NonNullable<SquadState['finish']>['reason'], FinishReason> = { full: 'win', wiped: 'out', forfeit: 'forfeit', last: 'last' };

function finishSquad(state: GameState, id: SquadId, rank: number, reason: NonNullable<SquadState['finish']>['reason']): GameEvent {
  const squad = state.squads![id]!;
  squad.finish = { rank, reason };
  for (const side of squad.sides) {
    const t = state.teams[side];
    t.finish = { rank, reason: MEMBER_REASON[reason] };
    t.rest = 0;
    state.ranks[side] = rank;
  }
  return { type: 'squadFinished', squad: id, rank, reason };
}

/** 이번에 함께 빠지는 팀들의 순위를 정하고, 남은 팀이 하나면 판을 끝낸다. 한 판정에서 함께 빠지면 같은 등수다(다음 등수는 건너뛴다). */
function settleSquads(state: GameState, full: SquadId[], out: SquadId[], reason: 'wiped' | 'forfeit'): GameEvent[] {
  const events: GameEvent[] = [];
  const count = (top: boolean) => Object.values(state.squads!).filter(s => s.finish && (s.finish.reason === 'full') === top).length;
  const topRank = 1 + count(true);
  for (const id of full) events.push(finishSquad(state, id, topRank, 'full'));
  const bottomRank = squadIds(state).length - count(false) - out.length + 1;
  for (const id of out) events.push(finishSquad(state, id, bottomRank, reason));

  const left = squadsLeft(state);
  if (left.length > 1) return events;
  if (left.length === 1) events.push(finishSquad(state, left[0], 1 + count(true), 'last'));
  const firsts = Object.values(state.squads!).filter(s => s.finish?.rank === 1);
  state.phase = 'ended';
  state.winner = firsts.length === 1 ? firsts[0].sides[0] : 'draw';
  state.pendingChoice = null;
  events.push({ type: 'gameEnd', winner: state.winner, reason: 'ranked' });
  return events;
}

/**
 * 체력이 움직인 뒤의 판정 — 차례 순서대로 한 사람씩 게이지를 움직인다.
 * killerOf — 쓰러진 사람을 누가 쓰러뜨렸나(기술은 쓴 사람 · 출혈은 건 사람 · 반사는 되돌린 사람). 통계에만 쓴다.
 */
export function resolveSquads(state: GameState, killerOf?: (victim: SideId) => SideId | undefined): GameEvent[] {
  if (state.phase !== 'playing') return [];
  const events: GameEvent[] = [];
  const full = new Set<SquadId>();
  const out = new Set<SquadId>();
  const winHp = state.settings.targetScore * 2;

  for (const side of activeSides(state)) {
    const t = state.teams[side];
    const reach = winsByReach(state) && t.hp >= winHp;
    if (!reach && !(losesAtZero(state) && t.hp <= LOSE_HP)) continue;
    const id = squadOf(state, side)!;
    const squad = state.squads![id]!;
    const stats = (t.stats ??= { downs: 0, kills: 0, reaches: 0 });
    let by: SideId | undefined;
    let guarded = false;
    if (reach) {
      stats.reaches += 1;
      squad.gauge = Math.min(squad.gaugeMax, squad.gauge + (takeGaugeCharge(state, id, 'bonus') ? 2 : 1));
      if (squad.gauge === squad.gaugeMax) full.add(id);
    } else {
      stats.downs += 1;
      guarded = takeGaugeCharge(state, id, 'guard');
      if (!guarded) squad.gauge = Math.max(0, squad.gauge - 1);
      if (squad.gauge === 0) out.add(id);
      by = killerOf?.(side);
      if (by !== undefined && squadOf(state, by) !== id) (state.teams[by].stats ??= { downs: 0, kills: 0, reaches: 0 }).kills += 1;
      else by = undefined;
    }
    revive(state, side);
    // 쓰러질 때마다 · 채울 때마다 쉬는 차례가 하나씩 는다
    t.restKind = reach ? 'reach' : 'down';
    t.rest = (t.rest ?? 0) + restLengthOf(state, id, t.restKind, reach ? stats.reaches : stats.downs);
    if (!reach) avenge(state, id, side, by);
    events.push({
      type: 'squadGauge', squad: id, side, reason: t.restKind, gauge: squad.gauge, rest: t.rest,
      ...(by !== undefined ? { by } : {}),
      ...(guarded ? { guarded: true as const } : {}),
      hpAfter: Object.fromEntries(Object.keys(state.teams).map(s => [s, state.teams[s].hp])),
      ...(state.enhance ? { status: cloneEnhanceStatus(state.enhance) } : {}),
    });
    if (reach) {
      // 채운 덤 — 쉬던 팀원들의 남은 휴식을 채운 횟수만큼 줄인다(자신은 빼고)
      const changes = squad.sides
        .filter(s => s !== side && (state.teams[s].rest ?? 0) > 0)
        .map(s => ({ side: s, rest: (state.teams[s].rest = Math.max(0, state.teams[s].rest! - stats.reaches)) }));
      for (const c of changes) if (c.rest === 0) wakeUp(state, c.side);
      if (changes.length > 0) events.push({ type: 'restReduced', by: side, changes });
    }
  }
  if (full.size === 0 && out.size === 0) return events;
  return [...events, ...settleSquads(state, [...full], [...out].filter(id => !full.has(id)), 'wiped')];
}

/** 항복 — 그 사람의 팀 전원이 진다 */
export function forfeitSquad(state: GameState, side: SideId): GameEvent[] {
  const id = squadOf(state, side);
  if (id === undefined || state.phase !== 'playing' || state.squads![id]!.finish) return [];
  state.squads![id]!.gauge = 0;
  return settleSquads(state, [], [id], 'forfeit');
}

/** 차례를 다음 사람에게 — 쉬는 사람은 건너뛰며 휴식이 하나 준다. rounds는 그 사이 지나간 바퀴 수(모두 쉬면 여러 바퀴가 돈다) */
export function passSquadTurn(state: GameState, from: SideId, rng: RNG): { next: SideId; rounds: number; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const n = state.turnOrder.length;
  let rounds = 0;
  for (let i = state.turnOrder.indexOf(from) + 1; ; i++) {
    if (i % n === 0) {
      rounds += 1;
      // 바퀴가 시작될 때 — 팀전 전용 카드가 바꾼 순서를 들인다
      if (newOrderForRound(state, rng)) events.push({ type: 'orderChanged', turnOrder: [...state.turnOrder] });
    }
    const side = state.turnOrder[i % n];
    const t = state.teams[side];
    if (t.finish) continue;
    if ((t.rest ?? 0) <= 0) return { next: side, rounds, events };
    t.rest! -= 1;
    if (t.rest === 0) wakeUp(state, side);
    events.push({ type: 'restSkipped', side, rest: t.rest! });
  }
}
