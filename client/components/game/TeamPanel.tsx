import type { ClientGameState, SideId } from 'shared';
import { playerColorHex } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { withDisplayedExp } from '@/lib/skills';
import { PlayerList } from './PlayerList';
import { CardFx } from '@/components/effects/GuardFxLayer';
import { ScorePanel } from './ScorePanel';
import { SPECTATOR_TEAM_PALETTE } from '@/lib/teamColors';

/** 팀전의 카드 색 — 우리 팀 연두 · 상대 팀 붉은색(가운데 줄의 체력 막대와 같은 뜻) */
const MY_TEAM_COLOR = '#7cc242';
const FOE_TEAM_COLOR = '#e5484d';

/**
 * 1:1 · 팀전 판의 양옆 정보 칸 — 개인전(SelfPanel)과 **같은 정보 카드**다(2026-12-04 요청, 그 전에는 칸을 채운 옛 팀 패널이었다).
 *  - 1:1: 그 사람이 고른 색의 테 · 이름 상자에 닉네임(SelfPanel과 같은 모양)
 *  - 팀전: 팀 색의 테 · 이름 상자에 팀 이름, 그 아래 팀원 목록(지금 차례인 사람이 빛난다)
 * 관전자(myTeam === null)에게 팀전은 중립 두 색(teamColors.ts)이다.
 */
export function TeamPanel({
  team,
  myTeam,
  gameState,
  animState,
}: {
  team: SideId;
  myTeam: SideId | null;
  gameState: ClientGameState;
  animState: AnimationState;
}) {
  const teamState = gameState.teams[team];
  // 정산 연출이 끝날 때까지는 "화면상" 활성 팀(displayedActiveTeam)을 기준으로 삼는다 —
  // 실제 gameState.activeTeam은 액션 처리 즉시 다음 팀으로 넘어가 있기 때문.
  const isActiveTeam = animState.displayedActiveTeam === team;
  const isMine = myTeam === team;
  // 사람마다 고른 색이 있으면 개인전 1:1이다(lib/duel.ts) — 팀전의 편에는 색이 없다
  const duel = teamState.color !== undefined;
  const color = duel
    ? playerColorHex(teamState.color)
    : myTeam === null
      ? SPECTATOR_TEAM_PALETTE[team].base
      : isMine ? MY_TEAM_COLOR : FOE_TEAM_COLOR;

  // 타이거 스킬 연출 — 발동한 쪽은 반동(recoil), 맞는 쪽은 충격(hit shake). 틀째 흔들린다(22-player-cards.css)
  const recoilClass = animState.tigerRecoil?.attackerTeam === team ? (team === 'A' ? 'panel-recoil-a' : 'panel-recoil-b') : '';
  const hitShakeClass = animState.tigerSlash?.onTeam === team ? 'panel-hit-shake' : '';
  // 상표토끼 스킬 연출 — 날아온 토끼가 부딪히는 압박 효과
  const rabbitPressureClass = animState.rabbitPressure?.targetTeam === team ? 'panel-rabbit-pressure' : '';

  return (
    <div className="pcard-frame pcard-frame-board" style={{ ['--pc' as string]: color }}>
      <div
        data-rabbit-target={team}
        data-pcard-panel
        className={`play-panel-body min-h-0 ${isActiveTeam ? 'play-panel-turn' : ''} ${recoilClass} ${hitShakeClass} ${rabbitPressureClass} transition-shadow`}
        style={{
          ['--turn-ring' as string]: color,
          ['--turn-glow' as string]: `color-mix(in srgb, ${color} 38%, transparent)`,
          ['--panel-tint' as string]: `color-mix(in srgb, ${color} 16%, transparent)`,
        }}
      >
        <CardFx animState={animState} side={team} mine={isMine} />
        <div className="play-team-scroll relative z-[1] h-full min-h-0 flex flex-col gap-1.5 overflow-y-auto p-2">
          <div className="flex flex-nowrap items-center gap-1.5 min-w-0 text-base font-bold text-jungle-900">
            <span className="pcard-namebox">
              <span className="pcard-chip" aria-hidden />
              {/* 팀전의 연출 표식은 아래 팀원 목록(PlayerList)이 단다 */}
              <span data-player-anchor={duel ? `${team}:0` : undefined} className="pcard-name">
                {duel && isActiveTeam && <span aria-hidden>▶ </span>}
                {gameState.teamNames[team]}
              </span>
            </span>
            {isMine && (
              <span className="inline-flex shrink-0 items-center gap-1 bg-white/80 text-amber-600 text-2xs font-bold px-2 py-0.5 rounded-full shadow-sm border border-amber-200">
                <span aria-hidden>⭐</span> {duel ? '나' : '내 팀'}
              </span>
            )}
          </div>

          {!duel && (
            <PlayerList
              team={team}
              members={teamState.members}
              activePlayerIndex={animState.displayedActivePlayerIndex}
              isActiveTeam={isActiveTeam}
            />
          )}

          <hr className="border-jungle-100" />

          <ScorePanel
            team={team}
            gameState={withDisplayedExp(gameState, team, animState.displayedExp[team])}
            scoreFlash={animState.scoreFlash}
            displayedExp={animState.displayedExp[team]}
            // 내 카드의 동물 줄에는 설명 툴팁이 없다(SelfPanel과 같다 — 아래 기술 카드에 같은 설명이 있다)
            rowTips={!isMine}
          />
        </div>
      </div>
    </div>
  );
}
