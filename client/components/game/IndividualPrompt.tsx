'use client';

import type { ClientGameState, SideId } from 'shared';
import { IdleTimer, TurnTimer } from './TurnTimer';
import { isFinished, sideName } from '@/lib/individual';

/**
 * 개인전의 안내 쪽지(모래시계·남은 시간·문구) — 팀전 ActionPrompt를 본떴다.
 * ActionPrompt는 "상대 턴이에요 / 내 차례가 아니에요"처럼 **팀**을 전제로 말하고, 관전 시점에는 팀 팔레트(A·B)를
 * 읽으므로 개인전에서는 그대로 쓰지 않는다.
 *
 * 기술을 두 번 쓸 수 있는 판(5명 이상)에서는 지금이 몇 장째인지를 이 문구가 말한다(요구 T6-3) —
 * 새 줄을 만들지 않고 기존 안내 자리의 문구에 얹는다(액자 칸이 한 줄 높이라 새 줄은 아래 칸을 민다).
 */
export function IndividualPrompt({
  gameState,
  mySide,
  displayedActiveTeam,
  isMyDrawTurn,
  interactive,
  noEligible,
  turnDeadline,
  paused,
  settling = false,
  part = 'both',
}: {
  /** PC는 시간 게이지('timer' — 두 체력 막대 사이)와 문구('text' — 위 띠의 차례 표시 아래)를 따로 그린다(2026-12-04). 모바일은 한 덩어리 */
  part?: 'timer' | 'text' | 'both';
  gameState: ClientGameState;
  mySide: SideId | null;
  displayedActiveTeam: SideId;
  isMyDrawTurn: boolean;
  interactive: boolean;
  noEligible: boolean;
  turnDeadline: number;
  paused: boolean;
  /** 연출 중(animState.isSettling) — 관전 시점의 남은 시간은 연출이 끝난 뒤에 보인다(다음 차례의 시계가 마무리 · 순위 알림 위로 먼저 돌았다) */
  settling?: boolean;
}) {
  const activeName = sideName(gameState, displayedActiveTeam);
  const finished = isFinished(gameState, mySide);
  const observer = mySide === null || finished;
  const twoSkills = gameState.skillsPerTurn > 1;
  // 지금 고르는 기술이 몇 장째인지 — 서버가 센 값(skillsUsedThisTurn)에 1을 더한다.
  const nth = Math.min(gameState.skillsUsedThisTurn + 1, gameState.skillsPerTurn);
  const nthNote = twoSkills ? ` (기술 ${nth}/${gameState.skillsPerTurn}장째)` : '';

  let text: string | null = null;
  let showTimer = false;
  let urgent = false;

  if (gameState.phase !== 'playing') return null;
  if (observer) {
    text = finished
      ? `순위가 정해졌어요 — ${activeName} 님 차례를 지켜봐요.`
      : `관전 중 — ${activeName} 님 차례예요.`;
    showTimer = !settling;
  } else if (displayedActiveTeam !== mySide) {
    text = `${activeName} 님 차례예요.`;
  } else if (interactive) {
    text = noEligible
      ? '아쉽게도 IP 에너지가 부족해요. 턴을 종료해주세요.'
      : `이번 턴의 행동을 선택하세요!${nthNote}`;
    showTimer = true;
    urgent = noEligible;
  } else if (isMyDrawTurn) {
    text = '장소를 클릭해 카드를 뽑으세요!';
    showTimer = true;
  }

  if (part === 'timer') {
    // 시간이 흐르지 않는 때(상대 차례 · 연출 중)에도 빈 게이지를 남긴다 — 자리와 길이가 늘 같다
    return (
      <div className="play-timer-window" data-part="timer" data-idle={showTimer ? undefined : ''}>
        {showTimer ? <TurnTimer deadline={turnDeadline} paused={paused} totalMs={gameState.turnTotalMs} /> : <IdleTimer />}
      </div>
    );
  }
  if (text === null) return null;

  // 첫 라운드에는 차례 순서가 어떻게 정해졌는지와 첫 차례가 누구인지를 알린다. 강화 방은 선 플레이어 [앞] · [뒤] · 무작위(2026-11-29 —
  // 서버 initIndividualGame), 일반 개인전은 언제나 무작위.
  const orderText = gameState.squads
    ? '차례 순서는 무작위예요'
    : gameState.enhance && gameState.settings.firstTeam === 'A'
      ? '차례 순서는 대기실 목록 위부터예요'
      : gameState.enhance && gameState.settings.firstTeam === 'B'
        ? '차례 순서는 대기실 목록 아래부터예요'
        : '차례 순서는 무작위예요';
  const firstNote =
    gameState.turn === 1 && gameState.turnOrder.length > 0
      ? `${orderText} — 첫 차례는 ${sideName(gameState, gameState.startingTeam)} 님!`
      : null;

  const box = (
    <div className="play-timer-window" data-part={part}>
      {showTimer && part === 'both' && <TurnTimer deadline={turnDeadline} paused={paused} totalMs={gameState.turnTotalMs} />}
      <span className="play-timer-text">
        {firstNote && <span className="play-timer-note">{firstNote}</span>}
        <span style={urgent ? { color: '#b45309' } : undefined}>{text}</span>
      </span>
    </div>
  );
  if (part === 'text') return box;
  return <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">{box}</div>;
}
