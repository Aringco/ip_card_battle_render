import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Animal, ClientGameState, Place, SideId } from 'shared';
import { ANIMALS, emoteById, needsTarget } from 'shared';
import type { AnimationState, PlayerEmoticon } from '@/hooks/useAnimationQueue';
import type { ReceivedEmote } from '@/hooks/useWebSocket';
import { canUseSkill, finishingMove, levelOf, withDisplayedExp, withDisplayedHp, withDisplayedTeams } from '@/lib/skills';
import { finishTone, isFinished, opponentOrder, sideColor, sideName, withDisplayedFinish } from '@/lib/individual';
import { useRightOpponent } from '@/lib/useRightOpponent';
import { OpponentFan, fanOrder } from './OpponentFan';
import { OpponentStack } from './OpponentStack';
import { useGameHotkeys } from '@/lib/useGameHotkeys';
import { LeafDecoration } from '@/components/ui/LeafDecoration';
import { EffectLayer } from '@/components/effects/EffectLayer';
import { SheepComboLayer } from '@/components/effects/SheepComboLayer';
import { MainComboBanner } from '@/components/effects/MainComboBanner';
import { FestivalStartBanner } from '@/components/effects/FestivalStartBanner';
import { SweepBanner } from '@/components/effects/SweepBanner';
import { PlayerEmoticonLayer } from '@/components/effects/PlayerEmoticonLayer';
import { RabbitFlightLayer } from '@/components/effects/RabbitFlightLayer';
import { TigerClawLayer } from '@/components/effects/TigerClawLayer';
import { IndividualTurnBanner } from '@/components/effects/IndividualTurnBanner';
import { RankedBanner } from '@/components/effects/RankedBanner';
import { FinisherLayer } from '@/components/effects/FinisherLayer';
import { SettingsHintPopup } from '@/components/ui/SettingsHintPopup';
import { IndividualHeader } from './IndividualHeader';
import { EnhanceHeader } from './EnhanceHeader';
import { BoardFrame } from './BoardFrame';
import { MobileDotHub, MobileHpBar } from './mobile/MobileHpBar';
import { AcornDeck } from './acorn/AcornDeck';
import { IndividualPrompt } from './IndividualPrompt';
import { SelfPanel } from './SelfPanel';
import { OpponentList } from './OpponentList';
import { TargetPicker } from './TargetPicker';
import type { TargetSkill } from './TargetPicker';
import { EmotePicker } from './EmotePicker';
import { GameBoard } from './GameBoard';
import { SheepProgressBar } from './SheepProgressBar';
import { FestivalProgressBar } from './FestivalProgressBar';
import { SkillChoiceBar } from './SkillChoiceBar';
import { TeamTotalPanel } from './TeamTotalPanel';


// 화면 흔들림 레벨 → 진폭(GameLayout.shakeScale과 같은 식).

function shakeScale(level: number): number {
  return Math.min(0.6 + (level - 1) * 0.35, 3.2);
}

/**
 * 개인전(순위전) 게임 화면.
 *
 *   ┌──────────┬─────────────────────┬────────────┐
 *   │ 나       │      카드 필드       │ 상대 1      │
 *   │ 동물 4줄 │                     │ 상대 2 …    │
 *   ├──────────┼─────────────────────┤ 상대 7      │
 *   │ 내 체력  │ 기술 카드 4 + 턴 마치기 │            │
 *   └──────────┴─────────────────────┴────────────┘
 *
 * 팀전 GameLayout은 건드리지 않고 **새 컴포넌트로** 만들었다 — 프레임을 CSS로 다시 그리는 시범(요구 G1)이
 * 팀전 화면을 한 픽셀도 움직이지 않게 하기 위해서다(INDIVIDUAL_MODE_ROADMAP.md §3-2). 안쪽 칸의 내용은
 * 기존 컴포넌트(GameBoard·SkillChoiceBar·ScorePanel·TeamTotalPanel)를 그대로 재사용한다.
 *
 * ⚠️ `mySide === null`은 **처음부터 관전자**라는 뜻이다. 순위가 정해진 플레이어는 mySide를 그대로 두고(내
 *    패널·색이 사라지면 안 된다) `finished`로 관전처럼 보이게 한다 — 조작만 전부 잠긴다(INDIVIDUAL_MODE_ROADMAP 주의 9).
 */
export function IndividualLayout({
  gameState: serverState,
  turnDeadline,
  mySide,
  playerId,
  onPlaceClick,
  onChooseSkill,
  onPassSkill,
  error,
  animState,
  paused,
  emotes,
  onEmote,
}: {
  gameState: ClientGameState;
  turnDeadline: number;
  mySide: SideId | null;
  playerId: string | null;
  onPlaceClick: (place: Place) => void;
  /** target은 특허랑이를 고른 뒤 상대 선택 화면에서 정한 편 id — 다른 기술은 비워 보낸다 */
  onChooseSkill: (animal: Animal, target?: SideId) => void;
  onPassSkill: () => void;
  error: string | null;
  animState: AnimationState;
  paused: boolean;
  /** 지금 떠 있어야 하는 감정표현(서버가 방 전체에 전한 것 — 내 것 포함) */
  emotes: ReceivedEmote[];
  onEmote: (emoteId: string) => void;
}) {
  // 순위("n위 · 탈락")는 그 "n위 확정!" 연출이 재생된 뒤에야 보인다 — 아래는 모두 이 가린 상태를 읽는다(lib/individual.ts withDisplayedFinish)
  const gameState = useMemo(() => withDisplayedFinish(serverState, animState.hiddenFinish), [serverState, animState.hiddenFinish]);
  const isShaking = animState.screenShakeLevel > 0;
  const finished = isFinished(gameState, mySide);
  // 조작할 수 없는 시점 — 처음부터 관전자이거나, 순위가 정해져 판에서 빠진 사람.
  const observer = mySide === null || finished;
  // ⚠️ 화면상 차례(displayedActiveTeam)는 훅이 gameState 없이 마운트되면 초기값이 'A'다(팀전의 첫 편).
  //    개인전에는 그런 편이 없으므로, 재접속·새로고침으로 들어온 첫 렌더에는 서버가 알려준 차례로 대신한다 —
  //    안 그러면 관전자 화면이 없는 편 'A'의 경험치를 읽다가 터진다(훅이 다음 이펙트에서 값을 맞추기 전 한 번).
  const activeSide = gameState.teams[animState.displayedActiveTeam] ? animState.displayedActiveTeam : gameState.activeTeam;

  // 정산 연출이 끝난 뒤에만 내 조작을 연다(팀전과 같은 기준).
  const isMyChoiceTurn = !animState.isSettling && !observer && gameState.pendingChoice === mySide;
  const isMyDrawTurn =
    !animState.isSettling && !observer && gameState.pendingChoice === null && activeSide === mySide;
  const isMyPlayerTurn =
    !observer && playerId !== null && gameState.memberIds[activeSide]?.[animState.displayedActivePlayerIndex] === playerId;

  // 왼쪽 패널과 체력 칸이 보여주는 편 — 나. 관전자는 지금 차례인 사람을 대신 본다(읽기 전용).
  const focusSide: SideId = mySide ?? activeSide;
  // 기술 카드는 내 것을, 관전자는 지금 고르고 있는(없으면 지금 차례인) 사람의 것을 보여준다.
  const skillPreviewTeam = mySide ?? gameState.pendingChoice ?? activeSide;
  // 배율·추가 뽑기는 연출 전 값으로(팀전 GameLayout과 같다 — useAnimationQueue의 displayedTeamPatch)
  const viewState = withDisplayedTeams(gameState, animState.displayedTeamPatch, animState.displayedStatus);
  const skillPreviewGameState = withDisplayedExp(
    viewState,
    skillPreviewTeam,
    animState.displayedExp[skillPreviewTeam],
  );
  // 강화 방은 쿨타임까지 본다 — canUseSkill이 레벨 · 쿨타임을 함께 본다(서버 eligibleAnimals와 같은 규칙, 팀전 GameLayout과 같다)
  const noEligible = isMyChoiceTurn && !ANIMALS.some(a => canUseSkill(skillPreviewGameState, skillPreviewTeam, a));
  // 체력도 연출 전 값으로 — 기술 효과 · 짝 효과 · 출혈/지속 회복이 재생되는 순간에 움직인다(useAnimationQueue의 displayedHp)
  const hpViewState = withDisplayedHp(viewState, animState.displayedHp);

  // 화면에 행동 선택 단계가 실제로 떠 있는 순간(서버는 뽑기 직후 pendingChoice를 세우지만 화면은 정산이 끝나야 뜬다).
  const choiceStageVisible = gameState.pendingChoice !== null && !animState.isSettling;
  const boardTurnGlow = isMyPlayerTurn && !choiceStageVisible;
  const myTeamChoosing = !observer && choiceStageVisible && gameState.pendingChoice === mySide;

  // ─ 강화 방 PC의 오른쪽 상대(2026-11-25 요청 — 1:1과 같은 판을 쓰고 오른쪽 정보만 차례에 따라 바뀐다).
  //   규칙은 모바일 개인전(MobileIndividualLayout)과 같다: 지금 차례인 상대, 내 차례에는 직전 상대 그대로,
  //   내가 다른 상대를 노리면 그 상대를 잠깐(useRightOpponent의 ATTACK_SHOW_MS) 세워 깎이는 체력 · 붙는 상태를 보여 준다.
  //   세워 둔 상대가 탈락하면 "탈락"을 잠깐 보인 뒤 다음 생존 상대로 바꾼다(lib/useRightOpponent.ts).
  //   정보 카드(docs/OPPONENT_CARDS_ROADMAP.md) — 오른쪽 상대 칸을 누르면 상대 카드가 왼쪽으로 펼쳐지고(fanOpen), 가리키면 미리보기 · 누르면 고정.
  const { rightSide, showAttacked, preview, setPreview, pinned, togglePin } = useRightOpponent(gameState, mySide, focusSide, activeSide, true, animState.isSettling, animState.finisher?.side ?? animState.rankBanner?.team ?? animState.attackFocus);
  const [fanOpen, setFanOpen] = useState(false);
  // 내 정보 카드 펼치기(2026-11-29 요청 — PC도 내 카드를 펼쳐 자세히 본다, 상대 펼치기와 같은 판 · 왼쪽에서 오른쪽으로). 둘은 함께 열리지 않는다
  const [selfOpen, setSelfOpen] = useState(false);
  // 펼친 상대 카드를 가리키는 동안은 아래 기술 카드 띠도 그 사람의 것(레벨 · 쿨타임 · 배율 — 2026-11-29 요청, 누를 수 없다).
  // 판단(자동 턴 마치기 등)은 그대로 skillPreviewTeam(나)으로 한다 — 이 둘은 그리기 전용이다.
  const barTeam = preview ?? skillPreviewTeam;
  const barState = preview ? withDisplayedExp(viewState, preview, animState.displayedExp[preview]) : skillPreviewGameState;

  // ─ 상대 선택 — 특허랑이, 그리고 강화 방의 Lv.6+ 디자인어(shared의 needsTarget) ─
  const [picking, setPicking] = useState<TargetSkill | null>(null);
  const targets = useMemo(
    () => opponentOrder(gameState, mySide, mySide).filter(s => !isFinished(gameState, s)),
    [gameState, mySide],
  );
  // 차례가 끝났거나(시간초과 등) 내 선택 차례가 아니게 되면 열어 둘 이유가 없다.
  useEffect(() => {
    if (!isMyChoiceTurn) setPicking(null);
  }, [isMyChoiceTurn]);
  // ─ 단축키 — 장소 1~4 · 기술 Q·W·E·R · 턴 마치기 스페이스/T(모든 판 공통 — lib/useGameHotkeys.ts). 감정표현 I·A·S·D·F는 EmotePicker.
  // 특허랑이 대상 고르기 중에는 받지 않는다(그 화면은 숫자 키를 따로 쓴다).
  useGameHotkeys(paused || picking !== null);

  // 대상을 고르는 기술 — 카드를 바닥에 찍는 연출(SkillChoiceBar의 slam)은 대상을 고른 직후로 미룬다(모바일과 같다, 취소하면 버린다)
  const pendingSlam = useRef<(() => void) | null>(null);
  // 고른 기술 카드의 칸 — 대상 고르기가 복제해 화면 아래 가운데로 들어 올린다(TargetPicker useSkillLift)
  const [pickCell, setPickCell] = useState<HTMLElement | null>(null);
  const handleChoose = useCallback(
    (animal: Animal, slam: () => void, cell: HTMLElement | null) => {
      const level = mySide ? levelOf(skillPreviewGameState, mySide, animal) : 0;
      if ((animal === 'tiger' || animal === 'mermaid') && needsTarget(gameState, animal, level)) {
        // 1:1 판(시작 인원 2명)은 상대가 하나뿐이라 고를 것이 없다 — 화면을 띄우지 않고 그 사람을 바로 지목한다.
        if (gameState.turnOrder.length === 2 && targets.length === 1) {
          showAttacked(targets[0]);
          onChooseSkill(animal, targets[0]);
          return;
        }
        if (targets.length > 0) {
          pendingSlam.current = slam;
          setPickCell(cell);
          setPicking(animal);
          return true;
        }
        return;
      }
      onChooseSkill(animal);
    },
    [targets, gameState, mySide, skillPreviewGameState, onChooseSkill, showAttacked],
  );
  const handlePick = useCallback(
    (target: SideId) => {
      if (picking) {
        pendingSlam.current?.();
        showAttacked(target);
        onChooseSkill(picking, target);
      }
      pendingSlam.current = null;
      setPicking(null);
    },
    [picking, onChooseSkill, showAttacked],
  );

  // 고를 수 있는 기술이 하나도 없으면 방의 noActionTimeSec 뒤에 "아무것도 하지 않음"이 자동으로 눌린 것처럼
  // 처리한다(팀전과 같은 안전장치 — 멈춰 있는 동안에는 세지 않는다).
  const noActionMs = gameState.settings.noActionTimeSec * 1000;
  useEffect(() => {
    if (!noEligible || paused) return;
    const t = setTimeout(() => onPassSkill(), noActionMs);
    return () => clearTimeout(t);
  }, [noEligible, paused, noActionMs, onPassSkill]);

  // 상대(또는 지금 차례인 사람)의 턴일 때 카드 필드에 그 사람 색으로 은은한 빛(요구 G3).
  // 기준은 화면상 차례(displayedActiveTeam) — 서버의 activeTeam은 연출보다 먼저 넘어간다.
  const glowOn = gameState.phase === 'playing' && !isFinished(gameState, activeSide) && activeSide !== mySide;
  const opponents = opponentOrder(gameState, mySide, mySide);

  // 감정표현은 연출 표정과 같은 풍선 줄에 세운다 — 같은 사람에게 둘이 겹치면 큐처럼 아래로 붙는다.
  // id는 음수로 둬 연출 쪽 순번(양수)과 겹치지 않게 한다(React key).
  const bubbleItems = useMemo<PlayerEmoticon[]>(() => {
    const fromPlayers = emotes.flatMap(e => {
      const item = emoteById(e.emoteId);
      return item ? [{ id: -e.id, team: e.side, playerIndex: 0, src: item.src, emote: true }] : [];
    });
    return fromPlayers.length ? [...animState.emoticons, ...fromPlayers] : animState.emoticons;
  }, [emotes, animState.emoticons]);
  // 감정표현은 판에 앉은 사람만(순위가 정해져 빠진 사람도 — 아직 판을 보고 있다). 처음부터 관전자는 못 쓴다.
  const canEmote = mySide !== null && gameState.phase === 'playing';

  // 강화 방은 개인전 1:1(팀전 화면 GameLayout의 카드 강화 판)과 **같은 판**으로 그린다(2026-11-25 요청).
  // 칸 이름도 그쪽과 같다(play-cell-exp-a · board · exp-b · hp-a · hp-b · play-cards · enh-mid) — 판 CSS(17-enhance-pc.css)를 그대로 받는다.
  // 오른쪽(상대 칸 · 상대 체력 · 가운데 줄 오른쪽 · 위 띠의 상대 이름)은 한 사람이다 — 위 rightSide(지금 차례인 상대)가 바뀌면 함께 바뀐다.
  // 체력 구슬은 줄 노트 구슬이다(2026-11-26부터 1:1도 같다).
  // 2026-11-29 요청 — 일반 개인전(다같이 놀기)도 같은 판(정보 카드 · 펼치기 · 체력 막대)을 쓴다. 강화 규칙에만 있는 것(도토리 카드 더미 ·
  // 출혈/지속 회복 아이콘 · 카드 숫자 감추기)은 아래에서 gameState.enhance로 따로 가른다.
  const enhPc = true;
  const hasAcorn = !!gameState.enhance?.acorn;
  const cls = enhPc
    ? { frame: 'play-frame-css enh-frame ind-enh has-board-frame', me: 'play-cell play-cell-exp-a', board: 'play-cell play-cell-board', opp: 'play-cell play-cell-exp-b', hp: 'play-cell play-cell-hp-a', cards: 'play-cards' }
    : { frame: 'play-frame-css has-board-frame', me: 'ind-cell ind-cell-me', board: 'ind-cell ind-cell-board', opp: 'ind-cell ind-cell-opp', hp: 'ind-cell ind-cell-hp', cards: 'ind-cards' };

  return (
    <div
      className={`h-[var(--app-h,100dvh)] play-bg flex flex-col relative overflow-hidden ${isShaking ? 'shake-combo' : ''}`}
      // 개인전 '강화' 방 — 카드·장소 라벨·짝 합계의 숫자를 감춘다(모든 카드가 1이다 — globals.css의 [data-enhance], 팀전 GameLayout과 같다)
      data-enhance={gameState.enhance ? '' : undefined}
      style={isShaking ? ({ '--shake-scale': shakeScale(animState.screenShakeLevel) } as React.CSSProperties) : undefined}
    >
      <LeafDecoration position="tl" size={64} offsetY={12} />
      <LeafDecoration position="tr" />
      <LeafDecoration position="bl" />
      <LeafDecoration position="br" />

      {enhPc ? (
        <EnhanceHeader
          gameState={gameState}
          myTeam={mySide}
          displayedActiveTeam={activeSide}
          displayedActivePlayerIndex={0}
          isSettling={animState.isSettling}
          left={focusSide}
          right={rightSide}
          nameOf={side => sideName(gameState, side)}
        />
      ) : (
        <IndividualHeader
          gameState={gameState}
          mySide={mySide}
          displayedActiveTeam={activeSide}
          isSettling={animState.isSettling}
        />
      )}

      {error && (
        <div className="absolute top-0 left-1/2 -translate-x-1/2 z-[60] bg-red-100 border border-red-200 rounded-b-xl text-red-700 text-sm text-center py-1.5 px-4">
          {error}
        </div>
      )}

      <main className="flex-1 min-h-0 relative flex items-center">
        {/* 프레임은 그림이 아니라 CSS다 — 갈색 나무와 크림 베이지(`.play-frame-css`, globals.css).
            칸의 자리는 CSS grid가 정한다. */}
        <div className={cls.frame} data-no-acorn={hasAcorn ? undefined : ''}>
          {/* 판 액자(SVG). 강화 판은 1:1과 같은 테 두께(판 폭 0.013), 일반 개인전 판은 판이 1.1배 넓어 그만큼 줄인다(0.012 — 안여백 0.0185 안에 든다) */}
          <BoardFrame rimRatio={enhPc ? 0.013 : 0.012} />
          <div
            className={cls.me}
            data-fan-trigger=""
            onClick={() => {
              setFanOpen(false);
              setSelfOpen(o => !o);
            }}
            title="눌러서 내 정보 카드 펼치기"
          >
            {enhPc ? (
              // 내 정보도 정보 카드의 틀(도토리 카드와 같은 5:7 테 — 2026-11-29 요청)
              <div className="pcard-frame pcard-frame-board" data-finish={finishTone(gameState, focusSide)} style={{ ['--pc' as string]: sideColor(gameState, focusSide) }}>
                <SelfPanel side={focusSide} mySide={mySide} gameState={viewState} animState={animState} card />
              </div>
            ) : (
              <SelfPanel side={focusSide} mySide={mySide} gameState={viewState} animState={animState} />
            )}
            {/* 강화 방은 1:1과 같이 화면 왼쪽 아래(.emote-fab — 아래) */}
            {canEmote && !enhPc && <EmotePicker onSend={onEmote} />}
          </div>

          <div className={cls.board}>
            <div
              className="ind-board-glow"
              data-on={glowOn || undefined}
              style={{ ['--glow-color' as string]: sideColor(gameState, activeSide) }}
            >
              <GameBoard
                gameState={gameState}
                myTeam={mySide}
                canAct={isMyDrawTurn}
                onPlaceClick={onPlaceClick}
                captions={animState.captions}
                placeFocusBursts={animState.placeFocusBursts}
                drawSlots={animState.drawSlots}
                bigSlams={animState.bigSlams}
                woolBalls={animState.woolBalls}
                acornBalls={animState.acornBalls}
                collectingCardIds={animState.collectingCardIds}
                shakingPile={animState.shakingPile}
                newCardId={animState.newCardId}
                stackCards={animState.stackCards}
                displayedActiveTeam={activeSide}
                festivalFlash={animState.festivalFlash}
                festivalBurst={animState.festivalBurst}
                mermaidPopup={animState.mermaidPopup}
                spectatorGuideTeam={null}
                turnGlow={boardTurnGlow}
                leftTeam={mySide ?? undefined}
              />
            </div>
          </div>

          <div
            className={cls.opp}
            data-fan-trigger={enhPc || undefined}
            onClick={enhPc ? () => { setSelfOpen(false); setFanOpen(o => !o); } : undefined}
            title={enhPc ? '눌러서 상대 정보 카드 펼치기' : undefined}
          >
            {!enhPc ? (
              <OpponentList gameState={hpViewState} animState={animState} sides={opponents} />
            ) : rightSide ? (
              // key — 오른쪽 사람이 바뀌면 새로 그린다(아래 체력 구슬과 같은 이유 — 직전 사람과의 레벨 차이를 레벨업으로 읽지 않게)
              // 상대 정보 카드 더미 — 상대가 셋 이상이면 나머지가 아래에 쌓이고, 상대 차례가 오면 맨 위가 더미 밑으로 들어간다(OpponentStack)
              <OpponentStack
                gameState={viewState}
                animState={animState}
                mySide={mySide}
                sides={fanOrder(gameState, mySide, activeSide)}
                top={rightSide}
                turnKey={activeSide}
                pinned={pinned === rightSide}
                onPinClick={() => (pinned === rightSide ? togglePin(rightSide) : setFanOpen(true))}
              />
            ) : null}
          </div>

          {/* 도토리 카드 더미(강화 방 — 1:1과 같다, 2026-11-28 요청). 일반 개인전은 칸 없이 기술 카드 띠가 그 줄을 다 쓴다(data-no-acorn) */}
          {hasAcorn && <div className={cls.hp}>
            {enhPc ? (
              <AcornDeck gameState={hpViewState} side={focusSide} label={mySide !== null ? '나' : sideName(gameState, focusSide)} />
            ) : (
              <TeamTotalPanel
                team={focusSide}
                gameState={hpViewState}
                myTeam={mySide ?? focusSide}
                pulse={animState.hpPulse.get(focusSide) ?? null}
                dotPulse={animState.dotPulse.get(focusSide) ?? null}
                acorns
              />
            )}
          </div>}

          {/* 강화 방 — 오른쪽 상대의 도토리 카드 더미(1:1의 오른쪽 자리). key — 오른쪽 사람이 바뀌면 새 더미로(직전 사람과의 장수 차이를 "+1"로 읽지 않게) */}
          {hasAcorn && rightSide && (
            <div className="play-cell play-cell-hp-b">
              <AcornDeck key={rightSide} gameState={hpViewState} side={rightSide} label={sideName(gameState, rightSide)} />
            </div>
          )}

          <div className={cls.cards}>
            <SkillChoiceBar
              gameState={barState}
              team={barTeam}
              interactive={isMyChoiceTurn && preview === null}
              spectatorGuideTeam={null}
              myTeamChoosing={myTeamChoosing && preview === null}
              demoAllowed={null}
              hideGuide={picking !== null}
              onChoose={handleChoose}
              onPass={onPassSkill}
            />
          </div>

          {/* 강화 방의 가운데 줄 — 내 도토리 카드 | 내 지속 효과 | (타이머 — 아래 .play-prompt-strip이 같은 칸에 얹힌다) | 상대 지속 효과 | 상대 도토리 카드 */}
          {enhPc && rightSide && (
            <div className="enh-mid">
              {/* 체력 — 모바일과 같은 막대(2026-11-28 요청). 내 막대는 초록, 상대는 그 사람이 고른 색(관전 시점이면 왼쪽도 그 사람 색) */}
              <div className="enh-hp" data-side="left">
                <MobileHpBar team={focusSide} side="left" gameState={hpViewState} animState={animState} mine={!observer} color={mySide === null ? sideColor(gameState, focusSide) : undefined} />
              </div>
              <div className="enh-hp" data-side="right">
                {/* key — 오른쪽 사람이 바뀌면 새 막대로(직전 사람과의 체력 차이를 깎임 · 오름으로 그리지 않게) */}
                <MobileHpBar key={rightSide} team={rightSide} side="right" gameState={hpViewState} animState={animState} mine={false} color={sideColor(gameState, rightSide)} />
              </div>
              {gameState.enhance && <div className="enh-dots"><MobileDotHub gameState={hpViewState} left={focusSide} right={rightSide} /></div>}
            </div>
          )}

          {/* 상대 정보 카드 펼치기 — 판 grid의 board ~ opp 칸을 덮고, 오른쪽에서 왼쪽으로 열린다(22-player-cards.css .ofan-pc) */}
          {enhPc && (
            <OpponentFan
              open={fanOpen && picking === null && !paused}
              gameState={hpViewState}
              sides={fanOrder(gameState, mySide, activeSide)}
              activeSide={activeSide}
              preview={preview}
              pinned={pinned}
              mode="hover"
              animState={animState}
              mySide={mySide}
              className="ofan-pc"
              onPreview={setPreview}
              onPin={togglePin}
              onClose={() => setFanOpen(false)}
            />
          )}
          {/* 내 정보 카드 펼치기 — 판 grid의 me ~ board 칸을 덮고, 왼쪽에서 오른쪽으로 열린다(22-player-cards.css .ofan-pc-self) */}
          <OpponentFan
            open={selfOpen && picking === null && !paused}
            gameState={hpViewState}
            sides={[focusSide]}
            activeSide={activeSide}
            preview={null}
            pinned={null}
            mode="hover"
            animState={animState}
            mySide={mySide}
            className="ofan-pc ofan-pc-self"
            self
            onPreview={() => {}}
            onPin={() => {}}
            onClose={() => setSelfOpen(false)}
          />

          <div className="play-prompt-strip">
            <IndividualPrompt
              gameState={gameState}
              mySide={mySide}
              displayedActiveTeam={activeSide}
              isMyDrawTurn={isMyDrawTurn}
              interactive={isMyChoiceTurn}
              noEligible={noEligible}
              turnDeadline={turnDeadline}
              paused={paused}
              settling={animState.isSettling}
            />
          </div>
        </div>
      </main>

      <EffectLayer
        leafParticleCount={animState.leafParticleCount}
        floatingTexts={animState.floatingTexts}
        leftSide={mySide ?? undefined}
      />
      <FestivalStartBanner info={animState.festivalStartInfo} />
      <SweepBanner info={animState.sweepBanner} />
      <SheepComboLayer combos={animState.sheepCombos} />
      <MainComboBanner combo={animState.mainCombo} />
      <PlayerEmoticonLayer items={bubbleItems} placement="left" />
      {canEmote && enhPc && <EmotePicker onSend={onEmote} opens="above" panelWidth={360} className="emote-fab" />}
      <SheepProgressBar
        progress={animState.sheepProgress}
        label={animState.sheepProgress ? sideName(gameState, animState.sheepProgress.team) : undefined}
      />
      <FestivalProgressBar
        progress={animState.festivalProgress}
        label={animState.festivalProgress ? sideName(gameState, animState.festivalProgress.team) : undefined}
      />
      <RabbitFlightLayer flights={animState.rabbitFlights} />
      {animState.tigerImpact && <div className="tiger-vignette" />}
      <TigerClawLayer active={animState.tigerImpact} />
      <IndividualTurnBanner gameState={gameState} activeTeam={activeSide} mySide={mySide} />
      <FinisherLayer finisher={animState.finisher} />
      <RankedBanner banner={animState.rankBanner} gameState={gameState} />
      <SettingsHintPopup turn={gameState.turn} />

      {picking && isMyChoiceTurn && (
        <TargetPicker
          gameState={hpViewState}
          previewState={skillPreviewGameState}
          team={mySide}
          sourceCell={pickCell}
          animState={enhPc ? animState : undefined}
          mySide={mySide}
          animal={picking}
          targets={targets}
          lethalTargets={mySide && picking === 'tiger' ? finishingMove(skillPreviewGameState, mySide, 'tiger').targets : []}
          turnDeadline={turnDeadline}
          paused={paused}
          onPick={handlePick}
          onCancel={() => setPicking(null)}
        />
      )}
    </div>
  );
}
