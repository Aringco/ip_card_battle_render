import { useEffect, useMemo } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { ANIMALS, emoteById } from 'shared';
import type { AnimationState, PlayerEmoticon } from '@/hooks/useAnimationQueue';
import type { ReceivedEmote } from '@/hooks/useWebSocket';
import { isFinished, withDisplayedFinish } from '@/lib/individual';
import { canUseSkill, withDisplayedHp, withDisplayedTeams } from '@/lib/skills';
import { withDisplayedSquads } from '@/lib/squads';

/**
 * 개인전(강화전 팀전 포함) 화면의 차례 판단 — PC IndividualLayout · 폰 MobileIndividualLayout이 함께 쓴다.
 *
 * ⚠️ 모두 **렌더 중 계산**이다 — 이펙트로 옮기면 서버 값이 한 프레임 먼저 비친다.
 * ⚠️ `mySide === null`은 **처음부터 관전자**다. 순위가 정해진 사람은 mySide를 그대로 두고 observer로 조작만 잠근다.
 */
export function useIndividualTurn(serverState: ClientGameState, animState: AnimationState, mySide: SideId | null, playerId: string | null) {
  // 순위("n위 · 탈락")는 그 "n위 확정!" 연출이 재생된 뒤에야 보인다 — 화면은 모두 이 가린 상태를 읽는다
  const gameState = useMemo(
    () => withDisplayedSquads(withDisplayedFinish(serverState, animState.hiddenFinish), animState.displayedSquads),
    [serverState, animState.hiddenFinish, animState.displayedSquads],
  );
  const observer = mySide === null || isFinished(gameState, mySide);
  // ⚠️ 화면상 차례(displayedActiveTeam)는 훅이 gameState 없이 마운트되면 초기값이 'A'다(팀전의 첫 편). 개인전에는 그런 편이 없으므로
  //    재접속으로 들어온 첫 렌더에는 서버가 알려준 차례로 대신한다 — 안 그러면 없는 편의 경험치를 읽다가 터진다.
  const activeSide = gameState.teams[animState.displayedActiveTeam] ? animState.displayedActiveTeam : gameState.activeTeam;

  // 정산 연출이 끝난 뒤에만 내 조작을 연다
  const isMyChoiceTurn = !animState.isSettling && !observer && gameState.pendingChoice === mySide;
  const isMyDrawTurn = !animState.isSettling && !observer && gameState.pendingChoice === null && activeSide === mySide;
  const isMyPlayerTurn =
    !observer && playerId !== null && gameState.memberIds[activeSide]?.[animState.displayedActivePlayerIndex] === playerId;

  // 화면에 행동 선택 단계가 실제로 떠 있는 순간(서버는 뽑기 직후 pendingChoice를 세우지만 화면은 정산이 끝나야 뜬다)
  const choiceStageVisible = gameState.pendingChoice !== null && !animState.isSettling;

  // 배율 · 추가 뽑기 · 체력은 연출 전 값으로
  const viewState = withDisplayedTeams(gameState, animState.displayedTeamPatch, animState.displayedStatus);
  return {
    gameState,
    observer,
    activeSide,
    isMyChoiceTurn,
    isMyDrawTurn,
    /** 왼쪽 패널과 체력 칸이 보여주는 편 — 나. 관전자는 지금 차례인 사람을 대신 본다 */
    focusSide: mySide ?? activeSide,
    /** 기술 카드는 내 것을, 관전자는 지금 고르고 있는(없으면 지금 차례인) 사람의 것을 보여준다 */
    skillPreviewTeam: mySide ?? gameState.pendingChoice ?? activeSide,
    viewState,
    hpState: withDisplayedHp(viewState, animState.displayedHp),
    boardTurnGlow: isMyPlayerTurn && !choiceStageVisible,
    myTeamChoosing: !observer && choiceStageVisible && gameState.pendingChoice === mySide,
    /** 지금 순위가 정해지거나 공격받는 사람 — 그 순간 화면에 세워야 한다(useTopCard) */
    forcedSide: animState.finisher?.side ?? animState.rankBanner?.team ?? animState.attackFocus,
  };
}

/**
 * 고를 수 있는 기술이 하나도 없으면 방의 noActionTimeSec 뒤에 턴을 마친다(멈춰 있는 동안에는 세지 않는다). 돌려주는 값 = 고를 것이 없는가.
 * preview는 화면상 경험치를 얹은 상태 — canUseSkill이 레벨 · 쿨타임을 함께 본다(서버 eligibleAnimals와 같은 규칙).
 */
export function useAutoPass(myChoice: boolean, preview: ClientGameState, team: SideId, paused: boolean, onPassSkill: () => void): boolean {
  const noEligible = myChoice && !ANIMALS.some(a => canUseSkill(preview, team, a));
  const ms = preview.settings.noActionTimeSec * 1000;
  useEffect(() => {
    if (!noEligible || paused) return;
    const t = setTimeout(() => onPassSkill(), ms);
    return () => clearTimeout(t);
  }, [noEligible, paused, ms, onPassSkill]);
  return noEligible;
}

/** 감정표현을 연출 표정과 같은 풍선 줄에 세운다 — id는 음수로 둬 연출 쪽 순번(양수)과 겹치지 않게 한다(React key) */
export function useBubbles(emotes: ReceivedEmote[], emoticons: PlayerEmoticon[]): PlayerEmoticon[] {
  return useMemo(() => {
    const fromPlayers = emotes.flatMap(e => {
      const item = emoteById(e.emoteId);
      return item ? [{ id: -e.id, team: e.side, playerIndex: 0, src: item.src, emote: true }] : [];
    });
    return fromPlayers.length ? [...emoticons, ...fromPlayers] : emoticons;
  }, [emotes, emoticons]);
}
