import type { GameSettings, SquadId } from './types';

/** 강화전 팀전의 팀 — 이름 · 색은 고정이다(색은 PLAYER_COLORS의 같은 이름) */
export const SQUADS: ReadonlyArray<{ id: SquadId; name: string; color: 'red' | 'blue' | 'green' | 'yellow' }> = [
  { id: 's1', name: '빨강 팀', color: 'red' },
  { id: 's2', name: '파랑 팀', color: 'blue' },
  { id: 's3', name: '초록 팀', color: 'green' },
  { id: 's4', name: '노랑 팀', color: 'yellow' },
];
export const SQUAD_MIN = 2;
export const SQUAD_MAX = SQUADS.length;
export const SQUAD_SIZE_MAX = 4;

/** 팀 게이지의 칸 수와 시작값 — 기본은 한 사람 2칸의 절반에서, 섬멸전은 한 사람 1칸의 가득에서(줄기만), 번영전은 0에서(차기만) */
export function squadGaugeOf(settings: Pick<GameSettings, 'winMode'>, size: number): { gauge: number; gaugeMax: number } {
  if (settings.winMode === 'annihilate') return { gauge: size, gaugeMax: size };
  if (settings.winMode === 'recovery') return { gauge: 0, gaugeMax: size };
  return { gauge: size, gaugeMax: size * 2 };
}

/** 팀 순서(같은 팀이 연달아)의 후공 보상 배율 — 앞 팀이 유리하다(시뮬레이션으로 맞춘다 — 설계서 §6) */
export const SQUAD_SECOND_COMP_SCALE = 1.5;
