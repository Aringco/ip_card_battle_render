import type { GameState } from 'shared';
import { ACORN_PICK_SEC, SHEEP_EXTRA_TIME_PER_DRAW_SEC, SHEEP_TIMER_EXTRA_DRAW_CAP } from 'shared';
import { acornOfferOpen } from '../engine/acorn';
import { eligibleAnimals } from '../engine/skills';

/** 턴 제한시간의 시계 하나. 시간이 얼마인지는 turnTimeMs, 연출 유예는 방(resetTimer)이 얹는다. */
export class TurnTimer {
  /** 만료 시각 — 걸려 있지 않으면 0 */
  deadline = 0;
  /**
   * 타이머 게이지 100%에 해당하는 시간 — deadline까지 남은 시간에서 연출 유예를
   * 뺀 "이번 턴에 실제로 주어진 생각할 시간"이다(ClientGameState.turnTotalMs 참고).
   */
  totalMs = 0;
  private handle: ReturnType<typeof setTimeout> | null = null;

  constructor(private onTimeout: () => void) {}

  start(totalMs: number, durationMs: number): void {
    this.totalMs = totalMs;
    this.deadline = Date.now() + durationMs;
    this.handle = setTimeout(() => this.onTimeout(), durationMs);
  }

  clear(): void {
    if (this.handle !== null) {
      clearTimeout(this.handle);
      this.handle = null;
    }
    // 종료된 게임의 스냅샷·재접속에 유령 카운트다운이 실리지 않도록 초기화한다.
    this.deadline = 0;
    this.totalMs = 0;
  }
}

/**
 * 지금 결정해야 하는 사람이 실제로 쓸 수 있는 생각할 시간(ms).
 *
 * 카드 선택(장소 클릭) 대기 중이면 settings.drawTimeSec을, 행동 선택 대기 중이면
 * settings.actionTimeSec을 기본으로 쓴다. 지금 막 시작된 턴에 실용신양 스킬 또는
 * 도토리 축제로 예약해둔 추가 뽑기가 있다면 그 합계만큼(뽑기 1회당 10초) 시간을
 * 더 준다 — "이번에 결정해야 할 팀"의 예약된 추가 뽑기 수를 기준으로 계산하며,
 * 행동 선택 대기 중에는 그 팀이 이미 이번 액션에서 소모했으므로 자연히 0이 되어
 * 순수 actionTimeSec으로 돌아간다. 고를 수 있는 행동이 하나도 없으면 게임 템포가
 * 늘어지지 않도록 훨씬 짧은 settings.noActionTimeSec을 쓴다.
 */
export function turnTimeMs(state: GameState): number {
  const settings = state.settings;
  const waitingTeam = state.pendingChoice ?? state.activeTeam;
  const pendingDraws = state.teams[waitingTeam].pendingExtraDraws + state.teams[waitingTeam].pendingFestivalDraws;
  // 배율이 실린 예약 뽑기가 턴 제한시간을 무한정 늘리지 않도록, 시간 연장 계산에는
  // 상한을 둔다(실제 뽑기 횟수 자체는 이 상한과 무관하게 그대로 진행된다).
  const timerDraws = Math.min(pendingDraws, SHEEP_TIMER_EXTRA_DRAW_CAP);
  const noEligibleChoice = state.pendingChoice != null && eligibleAnimals(state, state.pendingChoice).length === 0;
  const baseSec = state.pendingChoice != null ? settings.actionTimeSec : settings.drawTimeSec;
  // 도토리 카드 고르기 — 15초(ACORN_PICK_SEC). 지나면 handleTimeout → processTimeout이 남은 사람 몫을 대신 고른다
  if (acornOfferOpen(state)) return ACORN_PICK_SEC * 1000;
  if (noEligibleChoice) return settings.noActionTimeSec * 1000;
  return (baseSec + SHEEP_EXTRA_TIME_PER_DRAW_SEC * timerDraws) * 1000;
}
