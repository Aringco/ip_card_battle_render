'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Animal, Place, SideId } from 'shared';
import { ORDER_ROULETTE_MS, squadOf } from 'shared';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAnimationQueue } from '@/hooks/useAnimationQueue';
import { AcornLayer } from '@/components/game/acorn/AcornLayer';
import { GrowthLayer } from '@/components/game/growth/GrowthLayer';
import { GrowthNotice } from '@/components/game/growth/GrowthNotice';
import { SealPicker, needsSeal } from '@/components/game/growth/SealPicker';
import { GameLayout } from '@/components/game/GameLayout';
import { IndividualLayout } from '@/components/game/IndividualLayout';
import { GameEndScreen } from '@/components/game/GameEndScreen';
import { IndividualEndScreen } from '@/components/game/IndividualEndScreen';
import { OrderRoulette } from '@/components/effects/OrderRoulette';
import { PauseMenu } from '@/components/game/PauseMenu';
import { RotateHint } from '@/components/game/RotateHint';
import { playBgm } from '@/lib/bgm';
import { isFinished, mySideOf } from '@/lib/individual';
import { duelMapOf, duelViewEvents, duelViewState } from '@/lib/duel';
import { startPreload } from '@/lib/preload';
import { MobileLayout } from '@/components/game/mobile/MobileLayout';
import { MobileIndividualLayout } from '@/components/game/mobile/MobileIndividualLayout';
import { useMobileLayout } from '@/lib/mobileLayout';
import { useEnhanceSkin } from '@/lib/skin';
import { setGamePaused } from '@/lib/gameClock';
import { useDocumentHidden } from '@/lib/documentHidden';

const STORAGE_TEAM = 'cardBattle_team';
const GAME_BGM_VOLUME = 0.5; // 게임 효과음이 함께 들려야 하므로 BGM은 절반 볼륨으로

export default function GamePage() {
  const router = useRouter();
  const {
    gameState, turnDeadline, lastEvents, drawCard, chooseSkill, passSkill, pickAcorn, rerollAcorn, pickGrowth, spendToken, demoContinue, demoScene,
    error, connected, playerId,
    pauseRequest, pauseWaitingUntil, resumeVoteUntil, pauseUntil, pauseNotice, clearPauseNotice,
    requestPause, respondPause, resumeGame, surrender, surrenderVote, respondSurrender, leaveGame,
    emotes, sendEmote, reportSettled,
  } = useWebSocket();
  const [myTeam, setMyTeam] = useState<SideId | null>(null);
  // 개인전에서 [나가기]로 판을 나온 사람의 편 — 그 뒤로는 서버가 이 화면에 아무것도 보내지 않으므로(방에서 빠졌다)
  // 나간 순간의 상태로 점수판을 보여 준다. 나가면 playerId도 지워지므로 내 편은 여기 따로 붙들어 둔다.
  const [leftSide, setLeftSide] = useState<SideId | null>(null);

  // 개인전 1:1(두 명)은 일반(팀전) 화면으로 그린다 — 편 id만 'A'(나)·'B'(상대)로 바꿔 화면·연출에 넘긴다(lib/duel.ts).
  // ⚠️ 이벤트는 **lastEvents가 바뀔 때만** 다시 만든다 — 상태만 바뀐 갱신(일시정지 등)에 새 배열을 만들면 연출 큐가
  //    그것을 새 액션으로 읽어 지난 연출을 다시 재생한다.
  const duel = gameState ? duelMapOf(gameState, playerId) : null;
  const duelKey = duel ? `${duel.left}|${duel.right}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const viewState = useMemo(() => (gameState && duel ? duelViewState(gameState, duel) : gameState), [gameState, duelKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const viewEvents = useMemo(() => (duel ? duelViewEvents(lastEvents, duel) : lastEvents), [lastEvents, duelKey]);
  // 감정표현의 편 id도 같은 규칙으로 바꾼다(카드 강화 1:1 — GameLayout · MobileLayout이 'A'·'B' 칸에 풍선을 띄운다)
  const viewEmotes = useMemo(
    () => (duel ? emotes.map(e => ({ ...e, side: e.side === duel.left ? 'A' : e.side === duel.right ? 'B' : e.side })) : emotes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [emotes, duelKey],
  );
  const animState = useAnimationQueue(viewEvents, viewState);
  // 연출을 다 보였다고 서버에 알린다(2026-12-06) — 서버는 다음 수(봇 · 다른 사람 · 시간초과)를 짐작한 연출 길이와 이 알림 중
  // 늦은 쪽까지 붙든다(server/room/settleGate.ts). 예전에는 짐작만 해서, 화면이 그보다 느리면 짝 연출이 도중에 잘렸다.
  // 숨긴 탭은 곧바로 알린다 — 브라우저가 타이머를 늦춰 연출이 한참 뒤에 끝나므로, 기다리면 판 전체가 매번 상한까지 선다.
  const docHidden = useDocumentHidden();
  const settleSeq = gameState?.settleSeq;
  const settledNow = !animState.isSettling || docHidden;
  useEffect(() => {
    if (settleSeq !== undefined && settledNow) reportSettled(settleSeq);
    // gameState — 재접속하면 같은 번호라도 새 연결로 다시 보낸다(reportSettled가 연결마다 한 번으로 거른다)
  }, [settleSeq, settledNow, gameState, reportSettled]);
  // 강화전 팀전의 시작 룰렛 — 걸릴 시간(ms). null = 아직 모름 · 0 = 끝났거나 없음
  const [startSpin, setStartSpin] = useState<number | null>(null);
  if (startSpin === null && gameState) setStartSpin(gameState.orderRouletteMs ?? 0);
  // 가로로 눕힌 폰 — 모바일 배치로 그린다(시연만 PC 화면)
  const mobileScreen = useMobileLayout();
  // 강화전 겉모양(일시정지 버튼 · 메뉴 버튼을 CSS로 — lib/skin.ts) — 일반전도 같은 디자인이다(2026-12-04)
  useEnhanceSkin(true);

  // 일시정지 — 진행 중이던 연출(타이머 · 애니메이션)도 그 자리에서 멈췄다가 풀리면 이어진다(2026-11-29 요청, lib/gameClock).
  // 묻는 동안(pauseWaitingUntil)도 판은 이미 멈춰 있다(서버) — 서버가 보내는 paused 하나만 따른다. 화면을 떠나면 반드시 푼다.
  const pausedNow = !!gameState?.paused && gameState.phase === 'playing';
  useEffect(() => {
    setGamePaused(pausedNow);
  }, [pausedNow]);
  useEffect(() => () => setGamePaused(false), []);

  // 보통은 로비에서 이미 끝나 있지만, 새로고침·재접속으로 이 페이지에 바로
  // 들어온 경우를 대비해 여기서도 프리로드를 시작한다(이미 시작했으면 무시됨).
  useEffect(() => {
    startPreload();
  }, []);

  // 대기실에서 앉았던 자리. 관전석('spectator')이면 어느 팀도 내 팀이 아니므로 myTeam은
  // null로 남고, 그 null이 곧 게임 화면 전체의 "관전 시점" 스위치가 된다(GameLayout 참고).
  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_TEAM) as SideId | null;
    if (saved === 'A' || saved === 'B') setMyTeam(saved);
  }, []);

  // 게임 진행 상황에 따른 BGM 전환: 진행 중(game1) → 축제(game2) → 종료(opening)
  // 종료 음악은 판을 끝낸 수의 연출(체력이 0·승리선에 닿고 "결정타!"·"n위 확정!")이 다 재생된 뒤에 바꾼다 — 서버의 phase는
  // 그 갱신이 도착하는 즉시 'ended'라, 그대로 따르면 결과가 연출보다 먼저 음악으로 새어 나왔다(2026-10-31 "승/패 선반영").
  // 결과 화면이 뜨는 조건(아래 phase === 'ended' && !isSettling)과 같다.
  // ⚠️ 개인전에서 [나가기]로 판을 나와 점수판(leftSide)을 보는 동안에도 종료 음악이다(2026-11-26 요청) — 판은 남은 사람들에게 계속되므로
  //    phase만 보면 게임 음악이 점수판 위로 계속 흘렀다.
  const endedShown = (gameState?.phase === 'ended' && !animState.isSettling) || leftSide !== null;
  // 카드 강화 — 도토리 축제(카드 고르기)가 처음 열린 순간부터 축제 음악(2026-11-07)
  const festivalOn = !!gameState?.festival || (gameState?.enhance?.acorn?.festivals ?? 0) > 0;
  useEffect(() => {
    if (!gameState) return;
    if (endedShown) {
      playBgm('/sounds/bgm_opening.mp3', 0.6);
    } else if (festivalOn) {
      playBgm('/sounds/bgm_game2.mp3', GAME_BGM_VOLUME);
    } else {
      playBgm('/sounds/bgm_game1.mp3', GAME_BGM_VOLUME);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // !!gameState — 방 화면이 상태보다 먼저 뜨므로, 상태가 처음 도착한 순간에도 다시 돌아야 game1이 시작된다
  }, [!!gameState, endedShown, festivalOn]);

  const handlePlaceClick = useCallback(
    (place: Place) => {
      drawCard(place);
    },
    [drawCard],
  );

  // 디자인어의 봉인 — 상대의 어느 카드를 묶을지 고르는 중(보내기 직전). 내 행동 선택이 끝나면(시간초과 · 턴 마치기) 사라진다
  const casterSide = gameState?.enhance ? mySideOf(gameState, playerId) : null;
  const [sealing, setSealing] = useState<{ target: SideId; ally?: SideId } | null>(null);
  if (sealing && (gameState?.phase !== 'playing' || gameState.pendingChoice !== casterSide)) setSealing(null);
  const handleChooseSkill = useCallback(
    // target은 개인전의 특허랑이가 노릴 상대(편 id) — 팀전·다른 기술은 비워 보낸다.
    (animal: Animal, target?: SideId, ally?: SideId) => {
      if (gameState && needsSeal(gameState, casterSide, animal, target)) {
        setSealing({ target: target!, ally });
        return;
      }
      setSealing(null);
      chooseSkill(animal, target, ally);
    },
    [chooseSkill, gameState, casterSide],
  );

  // 개인전 1:1 — 팀전 화면은 특허랑이의 대상을 고르지 않는다(상대가 하나다). 서버(개인전)는 대상이 필요하므로 상대 편을 실어 보낸다
  // (대상이 필요 없는 기술이면 서버가 무시한다).
  const duelOpponent = duel?.right ?? null;
  const handleDuelChooseSkill = useCallback(
    (animal: Animal) => {
      handleChooseSkill(animal, duelOpponent ?? undefined);
    },
    [handleChooseSkill, duelOpponent],
  );

  const handlePassSkill = useCallback(() => {
    passSkill();
  }, [passSkill]);

  // 시연 모드의 [계속 ▶] — 멈춰 선 정산·턴 넘김·상대의 수를 한 걸음씩 진행시킨다.
  // 4장의 결과 화면에 뜨는 [다른 결말 보기]도 같은 메시지를 쓴다(서버 Room 주석 참고).
  const handleDemoContinue = useCallback(() => {
    demoContinue();
  }, [demoContinue]);

  // 시연 4장 — 볼 결말을 골랐다
  const handleDemoScene = useCallback(
    (key: string) => {
      demoScene(key);
    },
    [demoScene],
  );

  /**
   * 방을 버리고 로비로 — 나가기 버튼과 결과 화면의 "로비로 돌아가기"가 함께 쓴다.
   *
   * 화면만 옮기고 끝내면 안 된다. 서버에는 이 사람이 아직 그 방의 일원으로 남아 있고,
   * 저장된 세션도 그대로라 로비에 도착하자마자 그 방으로 자동 재접속해버린다 —
   * 그 상태로 방을 새로 만들면 옛 게임 상태와 새 방 코드가 섞여 "방 XXXX를 찾을 수
   * 없습니다"가 된다. leaveGame이 방에서 빠지는 일과 세션을 지우는 일을 함께 한다
   * (진행 중이던 게임이면 상대 팀 승리로 끝난다).
   */
  const handleLeave = useCallback(() => {
    leaveGame();
    router.push('/');
  }, [leaveGame, router]);

  // 게임 중 메뉴의 [나가기] — 개인전에서 판에 앉아 있던 사람은 로비가 아니라 **점수판**으로 간다(2026-10-30 요청).
  // 남은 사람들에게는 하위 순위로 확정되고(서버 forfeitIndividual), 나는 그 결과까지 실린 마지막 상태로 순위표를 본다.
  // 강화전 팀전은 봇이 내 자리를 이어 두므로 순위가 없다 — 로비로 간다.
  const handleMenuLeave = useCallback(() => {
    const side = gameState && gameState.mode === 'individual' && !gameState.squads && gameState.phase === 'playing' ? mySideOf(gameState, playerId) : null;
    if (side === null) {
      handleLeave();
      return;
    }
    leaveGame();
    setLeftSide(side);
  }, [gameState, playerId, leaveGame, handleLeave]);

  if (!gameState) {
    return (
      <div className="min-h-screen bg-jungle-50 flex flex-col items-center justify-center gap-3">
        <p className="text-jungle-700">
          {connected ? '게임 상태 로딩 중...' : '서버에 연결 중...'}
        </p>
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <button
          onClick={() => router.push('/')}
          className="text-sm text-jungle-400 underline mt-4 hover:text-jungle-600"
        >
          로비로 돌아가기
        </button>
      </div>
    );
  }

  // 개인전 — 내 편은 대기실에서 저장한 자리가 아니라 **서버가 알려준 편→사람 대응**(memberIds)에서 찾는다.
  // 개인전의 편 id는 시작할 때 'p1'…로 붙으므로 저장해 둔 값(A/B)으로는 알 수 없다. null은 처음부터 관전자.
  const individual = gameState.mode === 'individual';
  const mySide = individual ? mySideOf(gameState, playerId) : null;
  // 순위가 정해진 사람은 판에서 빠진 관전자와 같다 — 일시정지 메뉴에서는 [나가기]만 쓴다.
  // ⚠️ 순위 확정은 그 "n위 확정!" 알림이 뜰 때 드러난다(animState.hiddenFinish) — 서버 값으로 바로 바꾸면 마무리 연출이 터지기도 전에
  //    "관전 모드로 바뀌었어요"가 떴다(2026-11-29).
  const canActInGame = individual
    ? mySide !== null && (!isFinished(gameState, mySide) || animState.hiddenFinish.includes(mySide))
    : myTeam !== null;
  // 개인전 1:1을 팀전 화면으로 그릴 때의 내 편 — 나는 언제나 왼쪽('A'), 관전자는 null
  const duelMyTeam: SideId | null = duel && mySide !== null ? 'A' : null;

  // 강화전 팀전 — 같은 팀이 멈춘 판은 내가 멈춘 것과 같다(누구든 다시 시작한다)
  const asMine = <T extends { team: SideId }>(who: T | null): T | null =>
    who && mySide !== null && gameState.squads && squadOf(gameState, who.team) === squadOf(gameState, mySide) ? { ...who, team: mySide } : who;

  // 룰렛이 멈출 때까지 판을 그리지 않는다 — 첫 차례가 미리 비치고, 차례 알림이 막 뒤에서 지나간다
  if (startSpin) {
    return (
      <div className="play-bg h-dvh">
        <OrderRoulette state={gameState} me={mySide} ms={startSpin} onDone={() => setStartSpin(0)} />
        <RotateHint />
      </div>
    );
  }

  // 개인전에서 나간 사람 — 판이 아직 이어지고 있어도 나간 순간까지의 순위표를 본다. 로비로는 이 화면의 버튼으로 간다
  // (방에서는 이미 빠졌으니 다시 나가기를 보낼 필요가 없다).
  if (leftSide !== null) {
    return (
      <IndividualEndScreen
        gameState={gameState}
        mySide={leftSide}
        inProgress={gameState.phase === 'playing'}
        onBack={() => router.push('/')}
      />
    );
  }

  // 체력이 즉시 10/0에 닿아 게임이 끝난 경우, 그 결정타 연출(체력 구슬 반응 +
  // "결정타!" 강조)이 끝까지 재생된 뒤에야 종료 화면으로 넘어간다 — 승리를 만든
  // 그 행동의 손맛을 화면 전환이 잘라먹지 않도록.
  if (gameState.phase === 'ended' && !animState.isSettling) {
    if (duel && viewState) {
      return <GameEndScreen gameState={viewState} myTeam={duelMyTeam} onBack={handleLeave} />;
    }
    if (individual) {
      return <IndividualEndScreen gameState={gameState} mySide={mySide} onBack={handleLeave} />;
    }
    return (
      <GameEndScreen
        gameState={gameState}
        myTeam={myTeam}
        onBack={handleLeave}
        // 시연 4장에서만 쓰인다 — 서버가 demo.replay로 "되돌아갈 곳이 있다"고
        // 알려줄 때만 버튼이 뜬다(GameEndScreen 주석 참고).
        onReplay={handleDemoContinue}
      />
    );
  }

  // 모바일 배치 — 팀전(2026-12-04 — 그 전에는 혼자 놀기만). 시연은 대본 자막 · 장면 고르기가 PC 화면에만 있어 뺀다.
  const teamMobile = mobileScreen && !individual && !duel && !gameState.demo;
  // 개인전도 모바일 배치(2026-10-31) — 1:1은 팀전 화면으로 그리므로(lib/duel.ts) 팀전 모바일 배치를, 3명 이상은 개인전 모바일 배치를 쓴다.
  const duelMobile = mobileScreen && !!duel && !!viewState;
  const individualMobile = mobileScreen && individual && !duel;

  return (
    <>
      {duelMobile && viewState ? (
        <MobileLayout
          gameState={viewState}
          turnDeadline={turnDeadline}
          myTeam={duelMyTeam}
          playerId={playerId}
          onPlaceClick={handlePlaceClick}
          onChooseSkill={handleDuelChooseSkill}
          onPassSkill={handlePassSkill}
          error={error}
          animState={animState}
          paused={gameState.paused}
          emotes={viewEmotes}
          onEmote={sendEmote}
        />
      ) : individualMobile ? (
        <MobileIndividualLayout
          gameState={gameState}
          turnDeadline={turnDeadline}
          mySide={mySide}
          playerId={playerId}
          onPlaceClick={handlePlaceClick}
          onChooseSkill={handleChooseSkill}
          onPassSkill={handlePassSkill}
          error={error}
          animState={animState}
          paused={gameState.paused}
          emotes={emotes}
          onEmote={sendEmote}
        />
      ) : teamMobile ? (
        <MobileLayout
          gameState={gameState}
          turnDeadline={turnDeadline}
          myTeam={myTeam}
          playerId={playerId}
          onPlaceClick={handlePlaceClick}
          onChooseSkill={handleChooseSkill}
          onPassSkill={handlePassSkill}
          error={error}
          animState={animState}
          paused={gameState.paused}
          emotes={viewEmotes}
          onEmote={sendEmote}
        />
      ) : duel && viewState ? (
        <GameLayout
          gameState={viewState}
          turnDeadline={turnDeadline}
          myTeam={duelMyTeam}
          playerId={playerId}
          onPlaceClick={handlePlaceClick}
          onChooseSkill={handleDuelChooseSkill}
          onPassSkill={handlePassSkill}
          onDemoContinue={handleDemoContinue}
          onDemoScene={handleDemoScene}
          error={error}
          animState={animState}
          paused={gameState.paused}
          emotes={viewEmotes}
          onEmote={sendEmote}
        />
      ) : individual ? (
        <IndividualLayout
          gameState={gameState}
          turnDeadline={turnDeadline}
          mySide={mySide}
          playerId={playerId}
          onPlaceClick={handlePlaceClick}
          onChooseSkill={handleChooseSkill}
          onPassSkill={handlePassSkill}
          error={error}
          animState={animState}
          paused={gameState.paused}
          emotes={emotes}
          onEmote={sendEmote}
        />
      ) : (
      <GameLayout
        gameState={gameState}
        turnDeadline={turnDeadline}
        myTeam={myTeam}
        playerId={playerId}
        onPlaceClick={handlePlaceClick}
        onChooseSkill={handleChooseSkill}
        onPassSkill={handlePassSkill}
        onDemoContinue={handleDemoContinue}
        onDemoScene={handleDemoScene}
        error={error}
        animState={animState}
        paused={gameState.paused}
        emotes={viewEmotes}
        onEmote={sendEmote}
      />
      )}
      {/* 게임 중 메뉴(⏸) — 판 바깥에 둔다. GameLayout 안에 넣으면 결정타 연출의
          화면 흔들기(transform)가 쌓임 맥락을 만들어 이 창까지 함께 흔들린다. */}
      {animState.orderSpin && <OrderRoulette state={gameState} me={mySide} ms={ORDER_ROULETTE_MS} />}
      <PauseMenu
        paused={gameState.paused}
        pausedBy={asMine(gameState.pausedBy)}
        pausePending={gameState.pausePendingAnswer}
        resumeVote={asMine(gameState.resumeVote ?? null)}
        resumeVoteUntil={resumeVoteUntil}
        // 관전자(myTeam === null)는 애초에 멈출 수 없어 이 숫자를 쓰지 않는다.
        pauseLeft={
          individual
            ? canActInGame && mySide
              ? Math.max(0, gameState.settings.pauseMaxCount - (gameState.pauseUsed[mySide] ?? 0))
              : 0
            : myTeam ? Math.max(0, gameState.settings.pauseMaxCount - gameState.pauseUsed[myTeam]) : 0
        }
        pauseUnlimited={gameState.pauseUnlimited}
        pauseUntil={pauseUntil}
        myTeam={individual ? (canActInGame ? mySide : null) : myTeam}
        individual={individual}
        squad={!!gameState.squads}
        surrenderVote={gameState.phase === 'playing' ? surrenderVote : null}
        onSurrenderRespond={respondSurrender}
        ended={gameState.phase === 'ended'}
        pauseRequest={pauseRequest}
        pauseWaitingUntil={pauseWaitingUntil}
        pauseNotice={pauseNotice}
        onClearNotice={clearPauseNotice}
        onRequestPause={() => requestPause(individual)}
        onResume={resumeGame}
        onRespond={respondPause}
        onSurrender={surrender}
        onLeave={handleMenuLeave}
      />
      {/* 세로로 든 폰에 "가로로 돌려 주세요"를 덮는다. **항상 마운트하고** 보이는 조건은
          CSS가 정한다(RotateHint 주석 — hydration과 회전 리렌더를 피하기 위해서다).
          결과 화면에는 뜨지 않는다 — 이 return 위에서 GameEndScreen이 먼저 돌아간다. */}
      {/* 도토리 축제 — 카드 고르기 · 얻는 연출 · 카드 보기(PC · 모바일 · 팀전 · 개인전 공용). 1:1 개인전은 화면 편(A/B)으로 본다 */}
      {gameState.enhance?.acorn && (
        <AcornLayer
          state={duel && viewState ? viewState : gameState}
          me={duel ? (canActInGame ? duelMyTeam : null) : individual ? (canActInGame ? mySide : null) : myTeam}
          events={viewEvents}
          turnDeadline={turnDeadline}
          settling={animState.isSettling}
          paused={gameState.paused}
          onPick={pickAcorn}
          onReroll={rerollAcorn}
        />
      )}
      {/* 스킬 트리의 고르기 — 서버의 진짜 편 id로 본다(1:1도 이름을 바꾸지 않은 상태) */}
      {gameState.enhance && (
        <GrowthLayer
          state={gameState}
          me={individual ? (canActInGame ? mySide : null) : myTeam}
          settling={animState.isSettling}
          onPick={pickGrowth}
          onToken={spendToken}
        />
      )}
      {sealing && !gameState.paused && (
        <SealPicker
          state={gameState}
          target={sealing.target}
          onPick={seal => { setSealing(null); chooseSkill('mermaid', sealing.target, sealing.ally, seal); }}
          onCancel={() => setSealing(null)}
        />
      )}
      {gameState.enhance && <GrowthNotice state={gameState} me={individual ? mySide : myTeam} />}
      <RotateHint />
    </>
  );
}
