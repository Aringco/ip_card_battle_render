import type { ClientGameState, FinishReason, SideId } from 'shared';
import { playerColorHex } from 'shared';

// 개인전(순위전) 화면이 공유하는 작은 도우미들 — INDIVIDUAL_MODE_ROADMAP.md.
//
// ⚠️ 개인전의 색은 **사람마다 고정**이다(대기실에서 고른 PLAYER_COLORS). 팀전의 색 체계
//    (client/lib/teamColors.ts — "우리 연두 / 상대 붉은", 관전은 민트·핑크)와 섞지 말 것. 개인전 화면에서
//    팀 색 함수를 부르면 모두 같은 색으로 보인다(주의 8).

/**
 * 한 사람의 색을 관전 시점 색 변수(--spec-*)로 풀어 놓는다 — 그 변수를 읽는 칠하기(체력 구슬 .hp-orb-spectator 등)를
 * **그 사람이 고른 색**으로 쓰게 한다(2026-11-25 요청: PC 개인전 3명+ 상대 체력 구슬을 그 사람 색으로).
 * 팀 팔레트(teamColors.ts)의 값과 같은 결 — 진한 쪽은 검정을, 옅은 쪽은 흰색을 섞어 만든다.
 */
export function playerColorVars(hex: string): React.CSSProperties {
  return {
    '--spec-base': hex,
    '--spec-strong': `color-mix(in srgb, ${hex} 78%, black)`,
    '--spec-deep': `color-mix(in srgb, ${hex} 45%, black)`,
    '--spec-soft': `color-mix(in srgb, ${hex} 22%, white)`,
    '--spec-soft-edge': `color-mix(in srgb, ${hex} 38%, white)`,
    '--spec-border': hex,
    '--spec-glow': `color-mix(in srgb, ${hex} 65%, transparent)`,
  } as React.CSSProperties;
}

/** 그 사람의 색(16진). 색이 없으면(옛 상태) 중립 회색. */
export function sideColor(state: ClientGameState, side: SideId): string {
  return playerColorHex(state.teams[side]?.color);
}

/** 그 사람의 닉네임 — 개인전은 teamNames[side]가 곧 닉네임이다. */
export function sideName(state: ClientGameState, side: SideId): string {
  return state.teamNames[side] ?? state.teams[side]?.members[0] ?? side;
}

/** 내 playerId가 속한 편. 관전자(어느 편에도 없음)면 null. */
export function mySideOf(state: ClientGameState, playerId: string | null): SideId | null {
  if (playerId === null) return null;
  for (const side of Object.keys(state.memberIds)) {
    if (state.memberIds[side].includes(playerId)) return side;
  }
  return null;
}

/** 순위가 정해졌는가(승리·탈락·기권 …) — 정해진 사람은 판에서 빠진 관전자와 같다. */
export function isFinished(state: ClientGameState, side: SideId | null): boolean {
  return side !== null && state.teams[side]?.finish !== undefined;
}

/**
 * 순위가 정해진 사람의 정보 카드 색(2026-11-30 요청 — 모든 정보 카드의 data-finish): 체력 0(탈락) · 기권은 회색('out'),
 * 그 밖에 순위를 받은 사람(목표 달성 · 마지막 생존 · 턴 제한)은 순위에 따라 1위 금 · 2위 은 · 3위부터 구리. 아직이면 undefined.
 * gameState는 withDisplayedFinish를 거친 것이어야 한다 — 그 "n위 확정!"이 뜨기 전에 색이 먼저 바뀌면 안 된다.
 */
export function finishTone(state: ClientGameState, side: SideId | null): 'out' | 'gold' | 'silver' | 'bronze' | undefined {
  const f = side === null ? undefined : state.teams[side]?.finish;
  if (!f) return undefined;
  if (f.reason === 'out' || f.reason === 'forfeit') return 'out';
  return f.rank === 1 ? 'gold' : f.rank === 2 ? 'silver' : 'bronze';
}

/**
 * 오른쪽 목록에 그릴 편들의 순서 — 기준 편(focus) **다음 차례부터** 한 바퀴 돈다. 그러면 맨 위 칸이
 * 곧 "내 다음에 두는 사람"이라 차례가 오는 순서가 눈으로 읽힌다. focus가 목록에 없으면(관전자)
 * turnOrder 그대로. omit이 주어지면 그 편은 뺀다(내 편은 왼쪽 패널에 있으므로).
 */
export function opponentOrder(state: ClientGameState, focus: SideId | null, omit: SideId | null): SideId[] {
  const order = state.turnOrder;
  const start = focus === null ? -1 : order.indexOf(focus);
  const rotated = start < 0 ? [...order] : [...order.slice(start + 1), ...order.slice(0, start + 1)];
  return rotated.filter(s => s !== omit);
}

const FINISH_WORD: Record<FinishReason, string> = {
  win: '승리',
  out: '탈락',
  forfeit: '기권',
  turnLimit: '턴 제한',
  last: '생존',
};

/** "2위 · 승리" 같은 한 줄. 순위가 아직 없으면 null. */
export function finishLabel(state: ClientGameState, side: SideId): string | null {
  const f = state.teams[side]?.finish;
  return f ? `${f.rank}위 · ${FINISH_WORD[f.reason]}` : null;
}

export { FINISH_WORD };

/**
 * 순위가 정해졌지만 아직 그 "n위 확정!" 연출이 재생되지 않은 편의 finish를 가린 상태(2026-10-31 — "승/패가 선반영된다").
 * 서버는 체력이 0이 되는 그 갱신에 finish를 함께 싣는데, 그대로 그리면 체력이 내려가는 연출보다 먼저 상대 칸에 "n위 · 탈락"이 붙었다.
 * hidden은 useAnimationQueue의 hiddenFinish. 가릴 것이 없으면 원래 객체를 그대로 돌려준다(받는 쪽이 매 렌더 새 객체로 보지 않게).
 */
export function withDisplayedFinish(state: ClientGameState, hidden: readonly SideId[]): ClientGameState {
  const sides = hidden.filter(s => state.teams[s]?.finish);
  if (sides.length === 0) return state;
  const teams = { ...state.teams };
  const ranks = { ...state.ranks };
  for (const s of sides) {
    const { finish: _finish, ...rest } = teams[s];
    teams[s] = rest;
    delete ranks[s];
  }
  return { ...state, teams, ranks };
}
