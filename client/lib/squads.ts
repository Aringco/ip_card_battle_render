import type { ClientGameState, SideId, SquadId } from 'shared';
import { SQUADS, acornCard, playerColorHex, squadChoiceOf, squadOf } from 'shared';
import type { DisplayedSquads } from '@/hooks/useAnimationQueue';
import { opponentOrder, sideColor, sideName } from './individual';

// 강화전 팀전(state.squads) 화면의 도우미 — 사람 색은 카드 테 · 체력 막대, **팀 색은 리본 · 팀 게이지**다.

export function squadName(id: SquadId): string {
  return SQUADS.find(s => s.id === id)!.name;
}
export function squadColor(id: SquadId): string {
  return playerColorHex(SQUADS.find(s => s.id === id)!.color);
}

/** 그 사람의 팀 색 — 팀전이 아니면 undefined(리본을 그리지 않는다) */
export function ribbonColor(state: ClientGameState, side: SideId): string | undefined {
  const id = squadOf(state, side);
  return id && squadColor(id);
}

/** 판의 왼쪽(나 · 우리 팀)과 오른쪽(상대)에 설 사람들. 관전자는 첫 팀을 왼쪽에 둔다. focus는 팀전이 아닌 판에서 왼쪽에 서는 사람 */
export function boardSides(state: ClientGameState, mySide: SideId | null, focus: SideId): { left: SideId[]; right: SideId[] } {
  if (!state.squads) return { left: [focus], right: opponentOrder(state, mySide, mySide) };
  const home = (mySide && squadOf(state, mySide)) ?? (Object.keys(state.squads).sort()[0] as SquadId);
  const order = opponentOrder(state, mySide, null);
  // 나는 언제나 우리 팀의 맨 앞
  const left = order.filter(s => squadOf(state, s) === home).sort((a, b) => Number(b === mySide) - Number(a === mySide));
  return { left, right: order.filter(s => squadOf(state, s) !== home) };
}

/** 이 사람들을 팀마다 묶는다(나온 순서 그대로). 팀전이 아니면 한 묶음 */
export function groupBySquad(state: ClientGameState, sides: readonly SideId[]): Array<{ squad: SquadId | null; sides: SideId[] }> {
  const groups = new Map<SquadId | null, SideId[]>();
  for (const s of sides) {
    const id = squadOf(state, s) ?? null;
    groups.set(id, [...(groups.get(id) ?? []), s]);
  }
  return [...groups].map(([squad, list]) => ({ squad, sides: list }));
}

/** 그 도토리 카드를 고르면서 정할 수 있는 대상(적 팀 하나 · 쉬는 팀원 하나). 첫 항목이 고르지 않았을 때 서버가 정하는 대상이다(server/engine/squadCards.ts) */
export function acornTargets(state: ClientGameState, side: SideId, id: string): Array<{ choice: { squad?: SquadId; ally?: SideId }; name: string; color: string }> {
  const fx = acornCard(id)?.fx ?? [];
  const kind = squadChoiceOf(fx);
  const mine = squadOf(state, side);
  if (!kind || !mine) return [];
  const squads = state.squads!;
  if (kind === 'ally') {
    const rest = (s: SideId) => state.teams[s].rest ?? 0;
    return squads[mine]!.sides.filter(s => rest(s) > 0).sort((a, b) => rest(b) - rest(a))
      .map(s => ({ choice: { ally: s }, name: `${sideName(state, s)} (${rest(s)})`, color: sideColor(state, s) }));
  }
  const least = fx.some(e => e.k === 'gaugeHit') ? 2 : 0;
  return (Object.keys(squads) as SquadId[])
    .filter(q => q !== mine && !squads[q]!.finish && squads[q]!.gauge >= least)
    .sort((a, b) => squads[b]!.gauge - squads[a]!.gauge)
    .map(q => ({ choice: { squad: q }, name: squadName(q), color: squadColor(q) }));
}

/** 아직 연출되지 않은 게이지 · 휴식을 이번 액션 전 값으로 되돌린 상태 */
export function withDisplayedSquads(state: ClientGameState, shown: DisplayedSquads | null): ClientGameState {
  if (!shown || !state.squads) return state;
  const squads = Object.fromEntries(Object.entries(state.squads).map(([id, s]) => [id, { ...s!, gauge: shown.gauges[id as SquadId] ?? s!.gauge }]));
  const teams = Object.fromEntries(Object.entries(state.teams).map(([s, t]) => [s, { ...t, ...shown.rests[s] }]));
  return { ...state, squads, teams };
}
