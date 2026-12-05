import { useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { withDisplayedExp } from '@/lib/skills';
import { finishLabel, finishTone, sideColor, sideName } from '@/lib/individual';
import { ribbonColor } from '@/lib/squads';
import { ScorePanel } from './ScorePanel';
import { PinIcon } from './PinIcon';
import { HpDots } from './PlayerCard';
import { CardFx } from '@/components/effects/GuardFxLayer';

/**
 * 개인전 왼쪽 패널 — **내** 동물별 레벨·경험치(요구 G4: 왼쪽은 자신의 정보 유지).
 *
 * 팀전의 TeamPanel을 본떴지만 색 체계가 다르다 — 팀전은 "우리 연두 / 상대 붉은"이고, 개인전은 **사람마다
 * 고른 색**이다(INDIVIDUAL_MODE_ROADMAP.md 주의 8). 그래서 TeamPanel을 그대로 쓰지 않고 따로 둔다.
 *
 * 관전자(mySide === null)에게는 지금 차례인 사람의 패널이 대신 보인다(읽기 전용).
 */
export function SelfPanel({
  side,
  mySide,
  gameState,
  animState,
  opponent = false,
  card = false,
  pinned,
  onPinClick,
  hpBar = false,
  anchors = true,
  cry = false,
  onAnimalTap,
  rowTips,
}: {
  /** 동물 줄의 설명 툴팁(마우스) — 기본은 남의 카드만(내 카드는 아래 기술 카드에 같은 설명이 있다). 상대 정보 카드의 초점 창은 오른쪽 상자가 대신해 끈다 */
  rowTips?: boolean;
  /** 대상 고르기에서 노려지는 사람 — 동물 얼굴이 우는 얼굴 */
  cry?: boolean;
  /** 동물 줄을 누르면(모바일 정보 카드 — 그 기술의 자세한 수치) */
  onAnimalTap?: (animal: Animal) => void;
  /** 이름 줄과 동물 표 사이의 체력 막대(♥ · 막대 · 출혈/지속 회복) — 상대 카드 펼치기의 카드(2026-11-29 요청) */
  hpBar?: boolean;
  /** 연출 표식(data-rabbit-target · data-player-anchor · data-team-score-row)을 단다 — 같은 사람의 사본(펼치기)에는 달지 않는다 */
  anchors?: boolean;
  /** 정보 카드 모양(docs/OPPONENT_CARDS_ROADMAP.md R1 · R9 — 강화 판 PC): 카드 테두리 · 이름 상자 */
  card?: boolean;
  /** 오른쪽 상대 칸 — 고정 핀(R5). 주면 오른쪽 위에 그린다(빈 핀 = 해제 · 채운 핀 = 고정) */
  pinned?: boolean;
  /** 핀을 누르면(고정된 상태에서 해제) */
  onPinClick?: () => void;
  /** 이 패널이 보여주는 편 — 보통 mySide, 관전자는 지금 차례인 편 */
  side: SideId;
  /** 강화 방 PC의 오른쪽 상대 칸(1:1과 같은 판 — 지금 차례인 상대)으로 쓸 때 — "보는 중" 표시를 달지 않는다 */
  opponent?: boolean;
  mySide: SideId | null;
  gameState: ClientGameState;
  animState: AnimationState;
}) {
  const color = sideColor(gameState, side);
  const isMine = mySide === side;
  const isActive = animState.displayedActiveTeam === side && gameState.phase === 'playing';
  const finished = finishLabel(gameState, side);
  const ribbon = card ? ribbonColor(gameState, side) : undefined;
  // 강화전 팀전 — 쉬는 사람의 카드는 뒷면. 같은 사람을 보는 동안 바뀔 때만 뒤집힌다(새로 그린 카드는 곧바로 그 상태)
  const { rest = 0, restKind } = gameState.teams[side] ?? {};
  const resting = ribbon !== undefined && !finished && rest > 0 && animState.displayedActiveTeam !== side;
  const [was, setWas] = useState({ resting, rest });
  const [turn, setTurn] = useState<'back' | 'front' | undefined>();
  const [ticked, setTicked] = useState(false);
  if (was.resting !== resting || was.rest !== rest) {
    if (was.resting !== resting) setTurn(resting ? 'back' : 'front');
    setTicked(was.resting && resting);
    setWas({ resting, rest });
  }

  // 타이거·토끼 연출 — 공격한 쪽은 반동, 맞는 쪽은 충격. (왼쪽 패널이라 반동 방향은 팀전 A와 같다)
  const recoilClass = animState.tigerRecoil?.attackerTeam === side ? 'panel-recoil-a' : '';
  const hitShakeClass = animState.tigerSlash?.onTeam === side ? 'panel-hit-shake' : '';
  const rabbitPressureClass = animState.rabbitPressure?.targetTeam === side ? 'panel-rabbit-pressure' : '';

  return (
    <div
      data-rabbit-target={anchors ? side : undefined}
      data-pcard-panel={card || undefined}
      data-squad={ribbon && ''}
      data-rest={resting ? restKind : undefined}
      data-rest-turn={turn}
      className={`play-panel-body min-h-0 ${isActive ? 'play-panel-turn' : ''} ${recoilClass} ${hitShakeClass} ${rabbitPressureClass} transition-shadow ${
        finished ? 'ind-finished' : ''
      }`}
      style={{
        // 지금 차례 표시(.play-panel-turn)가 읽는 색 — 사람마다 다르다
        ['--turn-ring' as string]: color,
        ['--pc' as string]: color,
        ...(ribbon ? { ['--sq' as string]: ribbon } : {}),
        ['--turn-glow' as string]: `color-mix(in srgb, ${color} 38%, transparent)`,
        ['--panel-tint' as string]: `color-mix(in srgb, ${color} 16%, transparent)`,
      }}
    >
      {/* 할퀴기 · 보호막 · 회복 — 판 위의 진짜 카드에만(펼치기 · 대상 고르기의 사본은 anchors=false) */}
      {anchors && <CardFx animState={animState} side={side} mine={isMine} />}
      {/* 핀이 있는 칸(상대 칸 · 펼친 카드)은 오른쪽 위 잎을 빼서 핀을 가리지 않게 */}
      {/* 흔들리던 잎 장식은 걷었다(2026-11-29 요청) */}
      {resting && (
        <div className="rest-back">
          <span className="rest-back-name">{sideName(gameState, side)}</span>
          <b key={rest} className="rest-back-count tabular-nums" data-tick={ticked || undefined}>{rest}</b>
          <span className="rest-back-note">{restKind === 'reach' ? '목표 달성 · 쉬는 중' : '쓰러져 쉬는 중'}</span>
        </div>
      )}

      <div className="play-team-scroll relative z-[1] h-full min-h-0 flex flex-col gap-1.5 overflow-y-auto p-2">
        {/* 정보 카드 모양이면 한 줄로 — 칸이 좁아지면(세로로 긴 화면) "⭐ 나"가 다음 줄로 내려갔다(2026-11-29). 이름 상자가 줄어들며 말줄임 */}
        <div className={`flex items-center gap-1.5 ${card ? 'flex-nowrap min-w-0' : 'flex-wrap'} text-base font-bold text-jungle-900`}>
          {/* 사람을 구분하는 단서는 색만이 아니다 — 색 칩 옆에 언제나 닉네임이 있다. */}
          {card ? (
            // R9 — 색 · 닉네임을 상자 하나에(도토리 카드 영역과 같은 고동색 · radius 15px · padding 2px)
            <span className="pcard-namebox" style={{ ['--pc' as string]: color }}>
              <span className="pcard-chip" aria-hidden />
              <span data-player-anchor={anchors ? `${side}:0` : undefined} className="pcard-name">
                {isActive && !ribbon && <span aria-hidden>▶ </span>}
                {sideName(gameState, side)}
              </span>
            </span>
          ) : (
            <>
              <span
                aria-hidden
                className="inline-block w-4 h-4 rounded-sm border border-black/30 shrink-0"
                style={{ backgroundColor: color }}
              />
              <span data-player-anchor={anchors ? `${side}:0` : undefined} className="truncate min-w-0">
                {isActive && <span className="mr-1">▶</span>}
                {sideName(gameState, side)}
              </span>
            </>
          )}
          {card && finished ? (
            // 순위가 정해지면 오른쪽 위(핀 · "나" 자리)에 "n위 · 승리/탈락"(2026-12-06 요청 — 그 전에는 이름 줄 아래 흐린 줄이었다).
            // 줄바꿈하지 않는다 — 이름 상자가 줄어들며 말줄임. 내 카드도 "⭐ 나" 대신 이것만(별까지 두면 이름이 두 글자로 잘렸다)
            <span className="pcard-rank" data-tone={finishTone(gameState, side)}>{finished}</span>
          ) : isMine ? (
            <span className="inline-flex shrink-0 items-center gap-1 bg-white/80 text-amber-600 text-2xs font-bold px-2 py-0.5 rounded-full shadow-sm border border-amber-200">
              <span aria-hidden>⭐</span> {ribbon ? <span className="sr-only">나</span> : '나'}
            </span>
          ) : opponent ? (
            pinned !== undefined && (
              <button
                type="button"
                className="pcard-pin-btn"
                aria-label={pinned ? '고정 해제' : '상대 정보 카드 펼치기'}
                title={pinned ? '고정 해제' : '눌러서 펼치고 고정할 상대 고르기'}
                onClick={e => {
                  e.stopPropagation();
                  onPinClick?.();
                }}
              >
                <PinIcon filled={pinned} light />
              </button>
            )
          ) : (
            <span className="inline-flex items-center gap-1 bg-white/80 text-jungle-600 text-2xs font-bold px-2 py-0.5 rounded-full shadow-sm border border-jungle-200">
              <span aria-hidden>👀</span> 보는 중
            </span>
          )}
        </div>
        {finished && !card && <p className="text-xs font-bold text-board-muted">{finished}</p>}
        {hpBar && (
          <div className="pcard-hp self-hp">
            {/* 출혈 · 지속 회복은 왼쪽 고정 칸(2026-11-29 — 오른쪽에 두면 걸릴 때마다 막대 길이가 바뀌었다) */}
            <span className="pcard-dotslot"><HpDots gameState={gameState} side={side} /></span>
            <span className="tabular-nums">♥ {Math.max(0, gameState.teams[side]?.hp ?? 0)}</span>
            <span className="pcard-hpbar" aria-hidden>
              <span style={{ width: `${Math.max(0, Math.min(100, ((gameState.teams[side]?.hp ?? 0) / (gameState.settings.targetScore * 2)) * 100))}%` }} />
            </span>
          </div>
        )}

        <hr className="border-jungle-100" />

        <ScorePanel
          team={side}
          gameState={withDisplayedExp(gameState, side, animState.displayedExp[side])}
          scoreFlash={animState.scoreFlash}
          displayedExp={animState.displayedExp[side]}
          anchors={anchors}
          cry={cry}
          onAnimalTap={onAnimalTap}
          // 내 정보 카드의 동물 줄에는 설명 툴팁이 없다(2026-11-29 요청 — 아래 기술 카드에 같은 설명이 있다)
          rowTips={rowTips ?? !isMine}
        />
      </div>
    </div>
  );
}
