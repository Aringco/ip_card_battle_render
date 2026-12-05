'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { BotLevel, GameMode, GameSettings, LobbyChatMessage, LobbyPlayer, PlayerColorId, Seat, SquadId, Team } from 'shared';
import {
  BOT_LEVELS,
  BOT_LEVEL_LABEL,
  ENHANCE_SETTINGS_LIMITS,
  INDIVIDUAL_MAX_PLAYERS,
  INDIVIDUAL_MIN_PLAYERS,
  INDIVIDUAL_SEATS,
  INDIVIDUAL_TWO_SKILLS_FROM,
  NICKNAME_MAX_LEN,
  PLAYER_SEAT,
  SEATS,
  SPECTATOR,
  SQUADS,
  SQUAD_MAX,
  SQUAD_MIN,
  SQUAD_SIZE_MAX,
  TEAM_NAME_MAX_LEN,
  isPlayingSeat,
  playerColorHex,
  randomTeamName,
} from 'shared';
import { SEAT_IMAGE, SEAT_META, seatLabel } from '@/lib/seatInfo';
import { LOBBY_ASSETS } from '@/lib/lobbyAssets';
import { BoardFrame } from '@/components/ui/BoardFrame';
import { GameRulesInputs, RuleSummary } from './GameRulesFields';
import { ChatPanel } from './ChatPanel';
import { UiIcon } from '@/components/ui/UiIcon';
import { PlankButton } from '@/components/ui/PlankButton';
import { SeatFace } from './SeatFace';
import { ColorPicker } from './ColorPicker';

/** 초대 링크 — 로비 첫 화면(`/`)을 방 코드가 채워진 "방 참가하기" 상태로 열어준다. */
function inviteUrl(roomId: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/?room=${roomId}`;
}

/**
 * 클립보드 복사. navigator.clipboard는 보안 컨텍스트(https 또는 localhost)에서만 쓸 수
 * 있어서, 사내망 http 주소로 접속한 경우엔 실패한다 — 그럴 때를 대비해 임시 textarea +
 * execCommand로 한 번 더 시도한다.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 아래 폴백으로 넘어간다 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface WaitingRoomProps {
  roomId: string;
  /** 방의 종류 — 개인전이면 두 팀 열 대신 한 블록에 플레이어 전원이 나온다 */
  mode: GameMode;
  /** 개인전 '강화' 방 — 규칙 요약에 알리고, 방장의 규칙 입력은 강화 범위(목표 상한 2500)를 쓴다 */
  enhance?: boolean;
  /** 강화전 팀전이면 열려 있는 팀 — 이때도 mode는 'individual'이다 */
  squads: SquadId[] | null;
  onAddSquad: () => void;
  onRemoveSquad: (squad: SquadId) => void;
  onAddBot: (level?: BotLevel, squad?: SquadId) => void;
  onSetBotLevel: (targetMemberId: string, level: BotLevel) => void;
  /** 개인전 ↔ 팀전(방장) */
  onSetMode: (mode: GameMode) => void;
  onRename: (nickname: string) => void;
  players: LobbyPlayer[];
  teamNames: Record<Team, string | null>;
  settings: GameSettings;
  myMemberId: string | null;
  hostMemberId: string | null;
  isHost: boolean;
  chatLog: LobbyChatMessage[];
  connected: boolean;
  onSendChat: (text: string) => void;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onMove: (targetMemberId: string, team: Seat, squad?: SquadId) => void;
  onKick: (targetMemberId: string) => void;
  onTransferHost: (targetMemberId: string) => void;
  onRenameTeam: (team: Team, name: string) => void;
  onSelectColor: (color: PlayerColorId) => void;
  onUpdateSettings: (settings: GameSettings) => void;
}

const ONLY_PLAYER_SEAT: Seat[] = [PLAYER_SEAT];

/** 시작·준비 팻말의 최대 가로폭. 대기실 카드는 700px 남짓이라 그대로 두면
 *  팻말이 지나치게 길어져 글자만 가운데 조그맣게 남는다. */
const PLANK_MAX = 'calc(420px * var(--ui))';

/**
 * 방 설정창(2026-12-04) — 일반전 / 강화전 카드를 누르면 방이 만들어지고 곧바로 이 창이 열린다. 혼자 놀기 · 다같이 놀기를 가르지 않는다:
 * 개인전은 봇을 섞고, 팀전은 사람끼리. 사람이 나 하나뿐이면(alone) 채팅 · 관전석 · 일시정지 규칙처럼 상대가 있어야 뜻이 있는 것을 감춘다
 * (서버도 시작할 때 사람이 하나뿐이면 혼자 놀기 규칙을 쓴다 — 일시정지 무제한).
 */
export function WaitingRoom({
  roomId, mode, enhance = false, squads, onAddSquad, onRemoveSquad, onAddBot, onSetBotLevel, onSetMode, onRename, players, teamNames, settings,
  myMemberId, hostMemberId, isHost, chatLog, connected, onSendChat,
  onReady, onStart, onMove, onKick, onTransferHost, onRenameTeam, onSelectColor, onUpdateSettings,
}: WaitingRoomProps) {
  const individual = mode === 'individual';
  const me = players.find(p => p.memberId === myMemberId) ?? null;
  const teamA = players.filter(p => p.team === 'A');
  const teamB = players.filter(p => p.team === 'B');
  // 개인전 — 팀이 없고 플레이어석 하나뿐이다(서버가 A·B로 온 참가도 'player'로 받는다).
  const seated = players.filter(p => p.team === PLAYER_SEAT);
  const spectators = players.filter(p => !isPlayingSeat(p.team));
  const iAmSpectator = me !== null && !isPlayingSeat(me.team);
  const alone = players.filter(p => p.bot === undefined).length <= 1;

  // 방장이 시작 버튼을 누를 수 있는지 — 서버(Room.startBlockReason)와 같은 조건을
  // 화면에도 그대로 보여줘서, 왜 아직 시작할 수 없는지 방장이 바로 알 수 있게 한다.
  // 관전자는 인원수에도, 준비 여부에도 영향을 주지 않는다(서버가 항상 준비 완료로 둔다).
  const squadSizes = squads?.map(id => seated.filter(p => p.squad === id).length) ?? [];
  const squadBlock = !squads
    ? null
    : squadSizes.filter(n => n > 0).length < SQUAD_MIN
      ? '두 팀 이상이 있어야 시작할 수 있어요.'
      : squadSizes.includes(0)
        ? '빈 팀을 지우거나 채워 주세요.'
        : new Set(squadSizes).size > 1
          ? '팀 균형이 맞지 않아요 — 팀 인원을 같게 맞춰 주세요.'
          : null;
  const blockReason = squadBlock !== null
    ? squadBlock
    : individual
    ? seated.length < INDIVIDUAL_MIN_PLAYERS
      ? `플레이어가 ${INDIVIDUAL_MIN_PLAYERS}명 이상 있어야 해요. (관전자는 인원에 들어가지 않아요)`
      : players.some(p => !p.ready)
        ? '아직 준비하지 않은 참가자가 있어요.'
        : null
    : teamA.length === 0 || teamB.length === 0
      ? '양 팀에 각각 한 명 이상 있어야 해요. (관전자는 인원에 들어가지 않아요)'
      : players.some(p => !p.ready)
        ? '아직 준비하지 않은 참가자가 있어요.'
        : teamNames.A !== null && teamNames.A === teamNames.B
          ? '양 팀 이름이 같아요. 한쪽 이름을 바꿔주세요.'
          : null;

  return (
    // 로비 폼과 같은 나무 액자를 두른다 — 예전에는 흰 카드 한 장이라, 카드테이블
    // 일러스트 위에 인쇄물을 얹어 놓은 것처럼 세계관이 끊겼다. 안쪽 칸들도 회색이
    // 아니라 .board-panel(반투명 따뜻한 흰색)이라야 양피지와 같은 재질로 읽힌다.
    // split — 액자와 양피지를 가른 두 장으로 그린다(로비 폼·결과 창과 같은 에셋).
    // 양피지는 불투명하게 둔다: 참가자 목록·채팅이 계속 바뀌는 자리라 배경이 비치면
    // 읽는 데 방해가 된다(--plate-opacity).
    <BoardFrame split className="waiting-board w-full max-h-full self-center flex flex-col">
      {/* 스크롤은 액자가 아니라 **양피지 안쪽**에서 난다. 액자를 스크롤 컨테이너 안에
          넣으면 나무테까지 함께 밀려 올라가 판이 화면 밖으로 나가버린다. 여기서는
          액자가 제자리에 서 있고 내용만 그 안에서 오르내린다.
          pr-1은 스크롤바가 글자에 바짝 붙지 않게 하는 여유다.

          ⚠️ `[&>*]:shrink-0`이 없으면 안 된다. 높이가 정해진 flex 열 안에서는 자식이
          기본값(flex-shrink: 1)대로 **내용보다 작게 찌그러진다** — 스크롤이 생기는 대신
          채팅창(h-48)이 선 하나로 눌려 사라졌다. 자식이 제 높이를 지켜야 넘치고,
          넘쳐야 이 컨테이너가 스크롤한다. */}
      {/* waiting-* 클래스는 폰 배치의 표식이다(globals.css "게임 밖 화면 — 폰" — 방 코드 한 줄로 줄이기 · 시작/준비 버튼 바닥 고정).
          데스크톱에는 규칙이 없다. */}
      <div className="waiting-scroll flex-1 min-h-0 overflow-y-auto flex flex-col gap-6 pr-1 [&>*]:shrink-0">
      <div className="room-head">
        <div className="room-head-mode">
          <p className="text-2xl font-bold text-green-700">{enhance ? '강화전' : '일반전'}</p>
          {isHost ? (
            <RoomModeToggle mode={squads ? 'team' : mode} enhance={enhance} onSetMode={onSetMode} />
          ) : (
            <span className="text-lg text-board-ink">{individual && !squads ? '개인전' : '팀전'}</span>
          )}
        </div>
        <RoomCodeHeader roomId={roomId} />
      </div>

      {squads ? (
        <SquadRoster
          squads={squads}
          players={seated}
          me={me}
          hostMemberId={hostMemberId}
          isHost={isHost}
          alone={alone}
          onMove={onMove}
          onKick={onKick}
          onTransferHost={onTransferHost}
          onSelectColor={onSelectColor}
          onRename={onRename}
          onAddBot={onAddBot}
          onSetBotLevel={onSetBotLevel}
          onAddSquad={onAddSquad}
          onRemoveSquad={onRemoveSquad}
        />
      ) : individual ? (
        // 개인전 — 플레이어 전원을 **한 블록** 안에 둔다. 색 고르기도 이 안에 있다.
        <IndividualRoster
          players={seated}
          me={me}
          myMemberId={myMemberId}
          hostMemberId={hostMemberId}
          isHost={isHost}
          onMove={onMove}
          onKick={onKick}
          onTransferHost={onTransferHost}
          onSelectColor={onSelectColor}
          alone={alone}
          onRename={onRename}
          onAddBot={onAddBot}
          onSetBotLevel={onSetBotLevel}
        />
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {(['A', 'B'] as Team[]).map(team => (
          <TeamColumn
            key={team}
            team={team}
            name={teamNames[team]}
            otherName={teamNames[team === 'A' ? 'B' : 'A']}
            players={team === 'A' ? teamA : teamB}
            myMemberId={myMemberId}
            hostMemberId={hostMemberId}
            isHost={isHost}
            onMove={onMove}
            onKick={onKick}
            onTransferHost={onTransferHost}
            onRenameTeam={onRenameTeam}
            onRename={onRename}
          />
        ))}
      </div>
      )}

      {(!alone || spectators.length > 0) && <SpectatorRow
        onRename={onRename}
        individual={individual}
        players={spectators}
        myMemberId={myMemberId}
        hostMemberId={hostMemberId}
        isHost={isHost}
        onMove={onMove}
        onKick={onKick}
        onTransferHost={onTransferHost}
      />}

      {/* 혼자면 말할 상대가 없다 */}
      {!alone && (
        <ChatPanel
          messages={chatLog}
          myMemberId={myMemberId}
          connected={connected}
          onSend={onSendChat}
          colorOf={individual ? (id => players.find(p => p.memberId === id)?.color) : undefined}
        />
      )}

      {/* 준비/시작 버튼이 규칙 패널보다 먼저 온다 — 대화창이 생기면서 화면이 길어진 뒤로,
          규칙을 아래에 두지 않으면 정작 가장 자주 누르는 버튼이 스크롤 밖으로 밀려난다. */}
      {isHost ? (
        <div className="waiting-action flex flex-col gap-2">
          {/* 빈 나무판 위에 글씨를 얹은 팻말 버튼. 시작을 막는 사유가 있으면 바로 아래
              줄이 그것을 글로 알려주고, 팻말 쪽은 .plank-button의 disabled 처리로 드러낸다. */}
          <PlankButton
            onClick={onStart}
            // 팀전에 혼자면 누를 수는 있게 둔다 — 서버가 이유를 돌려준다(시연은 이 길로 켜진다, docs/DEMO_MODE.md)
            disabled={blockReason !== null && (individual || !alone)}
            block
            className="self-center text-xl"
            style={{ maxWidth: PLANK_MAX }}
          >
            게임 시작
          </PlankButton>
          {blockReason && <p className="text-center text-base text-board-muted">{blockReason}</p>}
        </div>
      ) : iAmSpectator ? (
        // 관전자는 준비할 것이 없다(서버도 항상 준비 완료로 둔다) — 준비 버튼 대신
        // 지금 어떤 상태인지만 알려준다.
        <p className="waiting-action text-center text-lg text-purple-500 bg-purple-50 border border-purple-200 rounded-xl py-4">
          👀 관전자로 참가했어요. 방장이 시작하면 {individual ? '플레이어들의' : '양 팀의'} 대결을 지켜볼 수 있어요.
        </p>
      ) : (
        <div className="waiting-action flex flex-col gap-2">
          {/* 문구가 상태에 따라 바뀌므로(준비 ↔ 준비 완료) 글씨가 박힌 그림은 못 쓴다 —
              빈 나무판 위에 HTML로 글씨를 얹는 PlankButton이 이 자리에 맞는 이유다.
              준비를 마치면 판을 옅게 눌러 "이미 한 일"로 보이게 한다. */}
          <PlankButton
            onClick={() => onReady(!me?.ready)}
            block
            className={`self-center text-xl ${me?.ready ? 'opacity-70' : ''}`}
            style={{ maxWidth: PLANK_MAX }}
          >
            {me?.ready ? '준비 완료 ✓ (누르면 취소)' : '준비'}
          </PlankButton>
          <p className="text-center text-base text-board-muted">
            방장이 시작 버튼을 누르면 게임이 시작돼요.
          </p>
        </div>
      )}

      {isHost ? (
        <HostRulesPanel mode={mode} enhance={enhance} squad={squads !== null} alone={alone} settings={settings} teamNames={teamNames} onApply={onUpdateSettings} />
      ) : (
        <RuleSummary mode={mode} enhance={enhance} squad={squads !== null} pauseUnlimited={alone} settings={settings} teamNames={teamNames} />
      )}
      </div>
    </BoardFrame>
  );
}

/** 개인전 / 팀전 */
function RoomModeToggle({ mode, enhance, onSetMode }: { mode: GameMode; enhance: boolean; onSetMode: (mode: GameMode) => void }) {
  return (
    <div className="mode-toggle" role="group" aria-label="게임 방식">
      {(['individual', 'team'] as const).map(m => (
        <button
          key={m}
          type="button"
          onClick={() => onSetMode(m)}
          aria-pressed={mode === m}
          title={m === 'individual' ? '각자 겨뤄 순위를 매겨요 — 봇을 섞을 수 있어요' : enhance ? '팀끼리 겨뤄요 — 봇도 팀에 넣을 수 있어요' : '사람끼리 두 팀으로 — 봇은 빠져요'}
          className="mode-toggle-button"
        >
          {m === 'individual' ? '개인전' : '팀전'}
        </button>
      ))}
    </div>
  );
}

// ─── 방 코드 / 초대 링크 ──────────────────────────────────────────────────────

function RoomCodeHeader({ roomId }: { roomId: string }) {
  const [copied, setCopied] = useState<'code' | 'link' | 'shared' | 'fail' | null>(null);
  // 폰 — OS 공유 창(카카오톡 · 문자 · 메신저 …)으로 초대 링크를 보낸다(2026-11-02). navigator.share는 HTTPS(보안 컨텍스트)와
  // 공유 창이 있는 기기에서만 있다 — 없으면(PC · http 접속) 지금처럼 복사한다. 서버 렌더와 어긋나지 않게 마운트 뒤에 판단한다.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches);
  }, []);

  useEffect(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const shareLink = async () => {
    try {
      await navigator.share({ title: 'TUPD 초대', text: `TUPD 방에 초대합니다! 방 코드 ${roomId}`, url: inviteUrl(roomId) });
      setCopied('shared');
    } catch (e) {
      // 공유 창을 닫은 것(AbortError)은 실패가 아니다. 그 밖의 실패는 복사로 대신한다.
      if ((e as Error)?.name !== 'AbortError') void copy('link');
    }
  };

  const copy = async (what: 'code' | 'link') => {
    const ok = await copyText(what === 'code' ? roomId : inviteUrl(roomId));
    setCopied(ok ? what : 'fail');
  };

  return (
    <div className="waiting-code">
      <p className="waiting-code-label text-base text-board-muted">방 코드</p>
      <p className="waiting-code-id font-bold text-green-700 tracking-widest">{roomId}</p>
      <div className="waiting-code-buttons flex flex-wrap gap-2">
        <button
          onClick={() => (canShare ? void shareLink() : void copy('link'))}
          className="wood-button text-base px-4 py-2"
        >
          {copied === 'link' || copied === 'shared' ? '✓ 완료' : canShare ? '🔗 링크 보내기' : '🔗 링크 복사'}
        </button>
        <button
          onClick={() => copy('code')}
          className="wood-button text-base px-4 py-2"
        >
          {copied === 'code' ? '✓ 완료' : copied === 'fail' ? '복사 실패' : '📋 코드 복사'}
        </button>
      </div>
    </div>
  );
}

// ─── 팀 목록 ─────────────────────────────────────────────────────────────────

function TeamColumn({
  team, name, otherName, players, myMemberId, hostMemberId, isHost,
  onMove, onKick, onTransferHost, onRenameTeam, onRename,
}: {
  onRename: (nickname: string) => void;
  team: Team;
  name: string | null;
  otherName: string | null;
  players: LobbyPlayer[];
  myMemberId: string | null;
  hostMemberId: string | null;
  isHost: boolean;
  onMove: (targetMemberId: string, team: Seat) => void;
  onKick: (targetMemberId: string) => void;
  onTransferHost: (targetMemberId: string) => void;
  onRenameTeam: (team: Team, name: string) => void;
}) {
  const meta = SEAT_META[team];

  return (
    <div className={`board-panel p-4 min-h-[calc(140px*var(--ui))] border ${meta.border}`}>
      <TeamNameRow
        team={team}
        name={name}
        otherName={otherName}
        canEdit={isHost}
        onRename={onRenameTeam}
      />

      {players.length === 0 ? (
        <p className="text-base text-board-muted mt-2 text-center">아직 아무도 없어요</p>
      ) : (
        <div className="flex flex-col gap-1 mt-2">
          {players.map(p => (
            <PlayerRow
              key={p.memberId}
              player={p}
              isMe={p.memberId === myMemberId}
              isTheHost={p.memberId === hostMemberId}
              viewerIsHost={isHost}
              onRename={onRename}
              onMove={onMove}
              onKick={onKick}
              onTransferHost={onTransferHost}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 관전석 — 두 팀 칸 아래에 가로로 길게 붙는 제3의 자리. 여기 앉은 사람은 게임에
 * 참여하지 않고 구경만 하므로 준비 표시도, 인원수 계산도 따로 하지 않는다.
 */
function SpectatorRow({
  individual = false, players, myMemberId, hostMemberId, isHost, onMove, onKick, onTransferHost, onRename,
}: {
  onRename: (nickname: string) => void;
  /** 개인전 방 — 옮겨갈 수 있는 자리가 [플레이어석]뿐이라 PlayerRow가 다른 버튼을 그린다 */
  individual?: boolean;
  players: LobbyPlayer[];
  myMemberId: string | null;
  hostMemberId: string | null;
  isHost: boolean;
  onMove: (targetMemberId: string, team: Seat) => void;
  onKick: (targetMemberId: string) => void;
  onTransferHost: (targetMemberId: string) => void;
}) {
  return (
    <div className={`board-panel px-4 py-3 border ${SEAT_META[SPECTATOR].border}`}>
      {/* 아무도 없을 때는 한 줄로만 남긴다 — 대기실은 이미 길어서(팀·채팅·규칙) 빈 칸이
          자리를 크게 차지하면 정작 자주 누르는 버튼이 스크롤 밖으로 밀린다. */}
      <div className="flex items-baseline justify-center gap-2 flex-wrap text-center">
        <p className="font-semibold text-board-ink text-lg">
          {seatLabel(SPECTATOR)}
          {players.length > 0 && ` (${players.length}명)`}
        </p>
        <p className="text-base text-board-muted">
          {players.length === 0
            ? '아직 관전자가 없어요 — 구경만 하려면 이름 옆 "👀 관전자"를 누르세요'
            : '게임에 참여하지 않고 구경만 해요'}
        </p>
      </div>

      {players.length > 0 && (
        <div className="flex flex-col gap-1 mt-2">
          {players.map(p => (
            <PlayerRow
              key={p.memberId}
              player={p}
              isMe={p.memberId === myMemberId}
              isTheHost={p.memberId === hostMemberId}
              viewerIsHost={isHost}
              seats={individual ? INDIVIDUAL_SEATS : SEATS}
              onRename={onRename}
              onMove={onMove}
              onKick={onKick}
              onTransferHost={onTransferHost}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 개인전 플레이어 목록 — 팀 열 두 개 대신 **한 블록**. 줄마다 색 칩 · 닉네임 · 준비 상태 · 방장 표시.
 * 내 색을 고르는 ColorPicker도 이 블록 안에 있다(플레이어석에 앉은 사람에게만).
 *
 * ⚠️ 색만으로 사람을 구분하게 두지 않는다 — 색 칩 옆에는 언제나 닉네임이 있다.
 */
function IndividualRoster({
  players, me, myMemberId, hostMemberId, isHost, onMove, onKick, onTransferHost, onSelectColor,
  alone, onRename, onAddBot, onSetBotLevel,
}: {
  /** 사람이 나 하나뿐 — 관전석으로 옮기는 버튼을 감춘다 */
  alone: boolean;
  onRename: (nickname: string) => void;
  onAddBot: (level?: BotLevel) => void;
  onSetBotLevel: (targetMemberId: string, level: BotLevel) => void;
  players: LobbyPlayer[];
  me: LobbyPlayer | null;
  myMemberId: string | null;
  hostMemberId: string | null;
  isHost: boolean;
  onMove: (targetMemberId: string, team: Seat) => void;
  onKick: (targetMemberId: string) => void;
  onTransferHost: (targetMemberId: string) => void;
  onSelectColor: (color: PlayerColorId) => void;
}) {
  const iAmPlayer = me !== null && me.team === PLAYER_SEAT;
  return (
    <div className={`board-panel p-4 min-h-[calc(140px*var(--ui))] border ${SEAT_META[PLAYER_SEAT].border}`}>
      <div className="flex items-baseline justify-center gap-2 flex-wrap text-center">
        <p className="font-semibold text-board-ink text-lg">
          {SEAT_META[PLAYER_SEAT].badge} 플레이어 ({players.length}/{INDIVIDUAL_MAX_PLAYERS}명)
        </p>
        <p className="text-base text-board-muted">
          각자 겨뤄 1위부터 순위를 매겨요 · {INDIVIDUAL_TWO_SKILLS_FROM}명 이상이면 한 차례에 기술 2장
        </p>
      </div>

      {players.length === 0 ? (
        <p className="text-base text-board-muted mt-2 text-center">아직 아무도 없어요</p>
      ) : (
        <div className="flex flex-col gap-1 mt-2">
          {players.map(p => (
            <PlayerRow
              key={p.memberId}
              player={p}
              isMe={p.memberId === myMemberId}
              isTheHost={p.memberId === hostMemberId}
              viewerIsHost={isHost}
              onRename={onRename}
              seats={alone ? ONLY_PLAYER_SEAT : INDIVIDUAL_SEATS}
              onMove={onMove}
              onKick={onKick}
              onTransferHost={onTransferHost}
              onSetBotLevel={onSetBotLevel}
            />
          ))}
        </div>
      )}

      {/* 봇 넣기(방장 — 기본 보통, 넣은 뒤 줄의 드롭다운으로 난이도를 바꾼다) */}
      {isHost && (
        players.length < INDIVIDUAL_MAX_PLAYERS ? (
          <button
            type="button"
            onClick={() => onAddBot()}
            className="wood-button text-base px-4 py-2 mt-3 block mx-auto"
          >
            🤖 + 봇 추가
          </button>
        ) : (
          <p className="text-base text-board-muted mt-2 text-center">자리가 가득 찼어요(최대 {INDIVIDUAL_MAX_PLAYERS}명).</p>
        )
      )}

      {iAmPlayer && (
        <ColorPicker
          players={players}
          myMemberId={myMemberId}
          myColor={me?.color}
          onSelect={onSelectColor}
        />
      )}
    </div>
  );
}

/**
 * 강화전 팀전 — 팀마다 상자 하나(팀 색 띠 · 고정 이름 · 자리 4칸). 나는 상자의 [이 팀으로]로, 방장은 줄 끝의 팀 색 버튼으로 누구든(봇도) 옮긴다.
 */
function SquadRoster({
  squads, players, me, hostMemberId, isHost, alone,
  onMove, onKick, onTransferHost, onSelectColor, onRename, onAddBot, onSetBotLevel, onAddSquad, onRemoveSquad,
}: Pick<WaitingRoomProps, 'players' | 'hostMemberId' | 'isHost' | 'onMove' | 'onKick' | 'onTransferHost' | 'onSelectColor' | 'onRename' | 'onAddBot' | 'onSetBotLevel' | 'onAddSquad' | 'onRemoveSquad'> & {
  squads: SquadId[];
  me: LobbyPlayer | null;
  alone: boolean;
}) {
  const open = SQUADS.filter(s => squads.includes(s.id));
  const roomFull = players.length >= INDIVIDUAL_MAX_PLAYERS;
  return (
    <div className="flex flex-col gap-3">
      <div className="squad-boxes">
        {open.map(s => {
          const members = players.filter(p => p.squad === s.id);
          const full = members.length >= SQUAD_SIZE_MAX;
          const iCanJoin = me !== null && me.squad !== s.id && !full && (me.team === PLAYER_SEAT || !roomFull);
          return (
            <section key={s.id} className="squad-box board-panel" aria-label={s.name} style={{ '--squad': playerColorHex(s.color) } as CSSProperties}>
              <div className="squad-box-head">
                <span className="squad-box-name">{s.name}</span>
                <span>{members.length}/{SQUAD_SIZE_MAX}</span>
                {isHost && members.length === 0 && squads.length > SQUAD_MIN && (
                  <button type="button" onClick={() => onRemoveSquad(s.id)} title="빈 팀 지우기" aria-label={s.name + ' 지우기'} className="wood-button wood-button-sm text-sm px-2 py-1 !text-red-700">✕</button>
                )}
              </div>
              <div className="squad-box-rows">
                {members.map(p => (
                  <PlayerRow
                    key={p.memberId}
                    player={p}
                    isMe={p.memberId === me?.memberId}
                    isTheHost={p.memberId === hostMemberId}
                    viewerIsHost={isHost}
                    onRename={onRename}
                    seats={alone ? ONLY_PLAYER_SEAT : INDIVIDUAL_SEATS}
                    squadTargets={isHost && p.memberId !== me?.memberId ? open.filter(t => t.id !== s.id) : undefined}
                    onMove={onMove}
                    onKick={onKick}
                    onTransferHost={onTransferHost}
                    onSetBotLevel={onSetBotLevel}
                  />
                ))}
              </div>
              <div className="squad-box-foot">
                {iCanJoin && (
                  <button type="button" onClick={() => onMove(me.memberId, PLAYER_SEAT, s.id)} className="wood-button text-base px-3 py-1.5">이 팀으로</button>
                )}
                {isHost && !full && !roomFull && (
                  <button type="button" onClick={() => onAddBot(undefined, s.id)} className="wood-button text-base px-3 py-1.5">🤖 + 봇 추가</button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {isHost && squads.length < SQUAD_MAX && (
        <button type="button" onClick={onAddSquad} className="wood-button text-base px-4 py-2 mx-auto">＋ 팀 추가</button>
      )}
      {me?.team === PLAYER_SEAT && (
        <ColorPicker players={players} myMemberId={me.memberId} myColor={me.color} onSelect={onSelectColor} />
      )}
    </div>
  );
}

function TeamNameRow({
  team, name, otherName, canEdit, onRename,
}: {
  team: Team;
  name: string | null;
  otherName: string | null;
  canEdit: boolean;
  onRename: (team: Team, name: string) => void;
}) {
  const meta = SEAT_META[team];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name ?? '');

  // 편집 중이 아닐 때만 서버 값을 따라간다 — 입력 도중에 다른 사람의 lobbyState가
  // 도착해도 타이핑하던 글자가 날아가지 않게.
  useEffect(() => {
    if (!editing) setDraft(name ?? '');
  }, [name, editing]);

  const submit = () => {
    onRename(team, draft);
    setEditing(false);
  };

  // 상대 팀 이름과 겹치는 이름은 서버가 거절하므로, 주사위도 그 이름은 피해서 뽑는다.
  const clash = draft.trim().length > 0 && draft.trim() === otherName;

  if (editing) {
    return (
      <div className="flex items-center gap-1.5">
        <span className="text-lg">{meta.badge}</span>
        <input
          autoFocus
          type="text"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !clash) submit();
            if (e.key === 'Escape') setEditing(false);
          }}
          maxLength={TEAM_NAME_MAX_LEN}
          placeholder="비우면 무작위"
          className={`input-base flex-1 min-w-0 !py-1.5 ${clash ? '!border-red-300' : ''}`}
        />
        <button
          onClick={() => setDraft(randomTeamName(otherName))}
          title="팀 이름 무작위로 뽑기"
          aria-label="팀 이름 무작위로 뽑기"
          className="dice-button"
        >
          <img src={LOBBY_ASSETS.btnDice} alt="" draggable={false} />
        </button>
        <button
          onClick={submit}
          disabled={clash}
          title={clash ? '상대 팀과 같은 이름은 쓸 수 없어요' : undefined}
          className="wood-button text-base px-2.5 py-1.5 shrink-0"
        >
          저장
        </button>
        <button
          onClick={() => setEditing(false)}
          className="text-base text-board-muted hover:text-board-ink px-1 shrink-0"
        >
          취소
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center gap-2">
      <p className="font-semibold text-board-ink text-lg truncate">
        {meta.badge} {name ?? `${meta.label} (미정)`}
      </p>
      {canEdit && (
        <button
          onClick={() => setEditing(true)}
          title="팀 이름 바꾸기"
          className="text-base text-board-muted hover:text-board-ink shrink-0"
        >
          ✏️
        </button>
      )}
    </div>
  );
}

function PlayerRow({
  player, isMe, isTheHost, viewerIsHost, seats = SEATS, squadTargets,
  onMove, onKick, onTransferHost, onSetBotLevel, onRename,
}: {
  onRename: (nickname: string) => void;
  /** 봇 줄의 난이도 드롭다운 — 개인전 방의 방장만 */
  onSetBotLevel?: (targetMemberId: string, level: BotLevel) => void;
  player: LobbyPlayer;
  isMe: boolean;
  isTheHost: boolean;
  viewerIsHost: boolean;
  /** 옮겨갈 수 있는 자리의 목록 — 팀전은 A·B·관전석, 개인전은 플레이어석·관전석 */
  seats?: Seat[];
  /** 강화전 팀전 — 방장이 이 사람(봇)을 옮길 수 있는 다른 팀 */
  squadTargets?: ReadonlyArray<(typeof SQUADS)[number]>;
  onMove: (targetMemberId: string, team: Seat, squad?: SquadId) => void;
  onKick: (targetMemberId: string) => void;
  onTransferHost: (targetMemberId: string) => void;
}) {
  // 내 이름 고치기 — 방이 먼저 만들어지므로 이름은 여기서 정한다(비우면 무작위)
  const [draft, setDraft] = useState<string | null>(null);
  const saveName = () => {
    if (draft !== null && draft.trim() !== player.nickname) onRename(draft);
    setDraft(null);
  };

  // 추방·방장 위임은 되돌릴 수 없으니 한 번 더 묻는다(같은 버튼이 "정말?"로 바뀐다).
  const [confirming, setConfirming] = useState<'kick' | 'host' | null>(null);

  useEffect(() => {
    if (confirming === null) return;
    const t = setTimeout(() => setConfirming(null), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  // 자리 이동은 방장이 아무나, 그 외에는 자기 자신만 할 수 있다(서버도 같은 규칙).
  // 지금 앉아 있는 자리를 뺀 나머지(다른 팀 + 관전석)가 옮겨갈 수 있는 곳이다.
  const isBot = player.bot !== undefined;
  // 봇은 자리를 옮기거나 방장을 넘겨받지 않는다 — 빼기와 난이도만
  const canMove = !isBot && (viewerIsHost || isMe);
  const canManage = viewerIsHost && !isMe;
  const moveTargets = seats.filter(s => s !== player.team);
  const isSpectator = !isPlayingSeat(player.team);

  return (
    <div className="flex items-center gap-2 py-1">
      <span
        title={
          !player.connected
            ? '연결이 끊겼어요'
            : isSpectator
              ? '관전자 (준비 없이 바로 지켜봐요)'
              : player.ready
                ? '준비 완료'
                : '준비 중'
        }
        className={`w-2 h-2 rounded-full shrink-0 ${
          !player.connected ? 'bg-red-300' : isSpectator ? 'bg-purple-400' : player.ready ? 'bg-green-500' : 'bg-gray-300'
        }`}
      />
      {/* 개인전 — 그 사람의 색 칩. 닉네임이 바로 옆에 있으므로 색이 유일한 단서가 되지 않는다. */}
      {player.color && (
        <span
          title="이 사람의 색"
          aria-hidden
          className="w-4 h-4 rounded-sm border border-black/30 shrink-0"
          style={{ backgroundColor: playerColorHex(player.color) }}
        />
      )}
      {draft !== null ? (
        <span className="flex items-center gap-1.5 min-w-0">
          <input
            autoFocus
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveName();
              if (e.key === 'Escape') setDraft(null);
            }}
            maxLength={NICKNAME_MAX_LEN}
            placeholder="비우면 무작위"
            aria-label="내 이름"
            className="input-base min-w-0 w-44 !py-1"
          />
          <button onClick={saveName} className="wood-button wood-button-sm text-sm px-2 py-1 shrink-0">저장</button>
        </span>
      ) : (
        <>
          <span className={`text-lg truncate ${isMe ? 'text-green-700 font-semibold' : 'text-board-ink'}`}>
            {isTheHost && '👑 '}
            {player.nickname}
            {isMe && ' (나)'}
          </span>
          {isMe && (
            <button
              onClick={() => setDraft(player.nickname)}
              title="이름 바꾸기"
              aria-label="이름 바꾸기"
              className="text-base text-board-muted hover:text-board-ink shrink-0"
            >
              ✏️
            </button>
          )}
        </>
      )}

      <span className="flex-1" />

      {squadTargets?.map(s => (
        <button
          key={s.id}
          type="button"
          onClick={() => onMove(player.memberId, PLAYER_SEAT, s.id)}
          title={s.name + '으로 옮기기'}
          aria-label={player.nickname + ' — ' + s.name + '으로 옮기기'}
          className="squad-move"
          style={{ '--squad': playerColorHex(s.color) } as CSSProperties}
        >
          ➜
        </button>
      ))}

      {isBot ? (
        <div className="flex items-center gap-1 shrink-0">
          {viewerIsHost && onSetBotLevel ? (
            <select
              value={player.bot}
              onChange={e => onSetBotLevel(player.memberId, e.target.value as BotLevel)}
              aria-label={player.nickname + " 난이도"}
              title="봇 난이도"
              className="input-base !py-1 !px-2 text-base"
            >
              {BOT_LEVELS.map(l => <option key={l} value={l}>{BOT_LEVEL_LABEL[l]}</option>)}
            </select>
          ) : (
            <span className="text-base text-board-muted">{BOT_LEVEL_LABEL[player.bot!]}</span>
          )}
          {viewerIsHost && (
            // 봇 빼기는 되돌릴 수 있으니(다시 넣으면 된다) 한 번 더 묻지 않는다
            <button
              onClick={() => onKick(player.memberId)}
              title="봇 빼기"
              aria-label={player.nickname + " 빼기"}
              className="wood-button wood-button-sm text-sm px-2 py-1 !text-red-700"
            >
              ✕
            </button>
          )}
        </div>
      ) : confirming !== null ? (
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              if (confirming === 'kick') onKick(player.memberId);
              else onTransferHost(player.memberId);
              setConfirming(null);
            }}
            className="wood-button wood-button-sm text-sm px-2 py-1"
          >
            {confirming === 'kick' ? '정말 내보내기' : '정말 넘기기'}
          </button>
          <button
            onClick={() => setConfirming(null)}
            className="text-sm text-board-muted hover:text-board-ink px-1"
          >
            취소
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1 shrink-0">
          {canMove &&
            moveTargets.map(seat => seat === PLAYER_SEAT ? (
              // 개인전의 플레이어석에는 전용 그림이 없다 — 글자 버튼으로 둔다.
              <button
                key={seat}
                onClick={() => onMove(player.memberId, seat)}
                title="플레이어석으로 옮기기"
                aria-label="플레이어석으로 옮기기"
                className="wood-button wood-button-sm text-sm px-2 py-1"
              >
                🎮 참가
              </button>
            ) : (
              // 자리 선택·선 플레이어와 같은 그림 버튼. 다만 이쪽은 **고르는 것이 아니라
              // 누르면 곧바로 옮겨지는** 버튼이라 고른 상태가 없다 — 그래서 흑백으로
              // 눌러 두지 않는 -action 변형을 쓰고, 참가자 줄이 좁아 -sm으로 작게 둔다.
              <button
                key={seat}
                onClick={() => onMove(player.memberId, seat)}
                title={`${SEAT_META[seat].label}(으)로 옮기기`}
                aria-label={`${SEAT_META[seat].label}(으)로 옮기기`}
                className="pick-image-button pick-image-button-sm pick-image-button-action"
              >
                <SeatFace kind={seat === 'A' || seat === 'B' ? seat : 'spectator'} img={SEAT_IMAGE[seat]} />
              </button>
            ))}
          {canManage && (
            <>
              <button
                onClick={() => setConfirming('host')}
                title="방장 넘기기"
                className="wood-button wood-button-sm text-sm px-2 py-1"
              >
                👑
              </button>
              <button
                onClick={() => setConfirming('kick')}
                title="내보내기"
                className="wood-button wood-button-sm text-sm px-2 py-1 !text-red-700"
              >
                ✕
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ─── 방장용 규칙 편집 ────────────────────────────────────────────────────────

function HostRulesPanel({
  mode, enhance, squad, alone, settings, teamNames, onApply,
}: {
  mode: GameMode;
  enhance: boolean;
  /** 강화전 팀전 */
  squad: boolean;
  /** 사람이 나 하나뿐 — 일시정지 두 항목을 감춘다(무제한) */
  alone: boolean;
  settings: GameSettings;
  teamNames: Record<Team, string | null>;
  onApply: (next: GameSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<GameSettings>(settings);

  // 패널을 닫아둔 동안에는 서버 값을 그대로 따라가고, 열려 있는 동안에는 방장이 고치던
  // 값을 유지한다(숫자를 입력하는 중에 다른 사람의 lobbyState가 덮어쓰지 않도록).
  useEffect(() => {
    if (!open) setDraft(settings);
  }, [settings, open]);

  // 펼치면 규칙이 창 맨 위로 온다 — 위의 명단에 밀려 한두 줄만 보이지 않게. scrollIntoView는 잠근 바깥 상자까지 밀어 올린다
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = panel.current?.closest('.waiting-scroll');
    if (!open || !box) return;
    const dy = panel.current!.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollBy({ top: dy / (box.currentCSSZoom ?? 1), behavior: 'smooth' });
  }, [open]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  return (
    <div ref={panel} className="board-panel">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-center gap-4 px-4 py-3 text-lg font-semibold text-board-ink"
      >
        <span><UiIcon name="iconCog" /> 게임 규칙 바꾸기</span>
        <span className="text-board-muted">{open ? '접기 ▲' : '펼치기 ▼'}</span>
      </button>

      {open ? (
        <div className="px-4 pb-4 border-t border-board-line/60 pt-3 flex flex-col gap-3">
          <GameRulesInputs settings={draft} onChange={setDraft} mode={mode} limits={enhance ? ENHANCE_SETTINGS_LIMITS : undefined} showSkillGrowth={enhance} hidePause={alone} squad={squad} />
          <div className="rules-foot">
            <PlankButton
              onClick={() => onApply(draft)}
              disabled={!dirty}
              className="flex-1 text-lg"
            >
              {dirty ? '규칙 적용' : '적용됨 ✓'}
            </PlankButton>
            <button
              onClick={() => setDraft(settings)}
              disabled={!dirty}
              className="text-lg text-board-muted hover:text-board-ink disabled:text-gray-300 px-4"
            >
              되돌리기
            </button>
          </div>
          <p className="rules-note">
            적용하면 대기실의 모든 참가자에게 바뀐 규칙이 바로 보여요.
          </p>
        </div>
      ) : (
        <div className="px-2 pb-3">
          <RuleSummary mode={mode} enhance={enhance} squad={squad} pauseUnlimited={alone} settings={settings} teamNames={teamNames} />
        </div>
      )}
    </div>
  );
}
