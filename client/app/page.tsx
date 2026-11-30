'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { GameSettings, Seat } from 'shared';
import { DEFAULT_SETTINGS, ENHANCE_SETTINGS, isPlayingSeat, randomNickname } from 'shared';
import { useWebSocket } from '@/hooks/useWebSocket';
import { HowToPlayModal } from '@/components/ui/HowToPlayModal';
import { LoadingScreen } from '@/components/ui/LoadingScreen';
import { LOBBY_ASSETS, TABLE_IS_STANDIN } from '@/lib/lobbyAssets';
import { useEnhanceSkin } from '@/lib/skin';
import { LobbyHero } from '@/components/lobby/LobbyHero';
import { LobbyStage, backOf, type Stage } from '@/components/lobby/LobbyStage';
import { peekCardsReturn, startLobbyBgm } from '@/components/lobby/opening/OpeningLayer';
import type { IndividualKind } from '@/components/lobby/IndividualRoomForm';
import { BackButton } from '@/components/lobby/BackButton';
import { WaitingRoom } from '@/components/lobby/WaitingRoom';
import { PHONE_LANDSCAPE_QUERY, PHONE_PORTRAIT_QUERY } from '@/lib/mobileLayout';

/**
 * 로비 화면.
 *
 *   home ──멀티──▶ multi ──방 만들기──▶ create ──▶ waiting ──▶ /room/[id]
 *    │               │                             ▲
 *    │               └──방 참가하기──▶ join ────────┘
 *    └───싱글────▶ solo ──────────────────────────────▶ /room/[id]
 *
 * 스테이지 전환 연출은 전부 LobbyStage의 CSS가 맡는다. 여기서는 어느 단계인지와
 * 서버로 보낼 값만 관리한다. waiting은 스테이지 밖의 별도 화면이다.
 */
export default function LobbyPage() {
  const router = useRouter();
  const ws = useWebSocket();

  // 효과음·이미지 프리로드가 끝나기 전에는 로딩 화면을 덮어둔다.
  // (게임 도중 그때그때 받으면 첫 효과음이 안 들리거나 카드 이미지가 늦게 뜬다)
  const [assetsReady, setAssetsReady] = useState(false);
  const handleAssetsReady = useCallback(() => setAssetsReady(true), []);

  // 지금 실제로 보이는 높이(--vvh) — 폰에서 키보드가 올라오면 레이아웃 높이는 그대로인 채 보이는 영역만 줄어든다. 폰 배치의 폼 ·
  // 대기실은 이 높이에 맞춰 줄어들어 초점 받은 입력칸이 키보드 위에 남는다(globals.css "게임 밖 화면 — 폰"). 데스크톱은 이 값을 읽지 않는다.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    sync();
    vv.addEventListener('resize', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      document.documentElement.style.removeProperty('--vvh');
    };
  }, []);
  // 입력칸에 초점이 가면 키보드가 다 올라온 뒤 그 칸을 보이는 자리로 끌어온다(폼 안쪽 스크롤만 — 페이지는 움직이지 않는다)
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
      if (!window.matchMedia(`${PHONE_LANDSCAPE_QUERY}, ${PHONE_PORTRAIT_QUERY}`).matches) return;
      window.setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 350);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  // 로비/대기실 BGM — 게임 시작 전까지 계속 재생. 로비의 카드 흐름(TitleMenu)이 튼다: 오프닝이 있으면 어둠이 다 걷히는 순간,
  // 없으면 곧바로(2026-11-30 요청). 대기실로 곧장 들어오면(재접속) 카드 흐름이 그려지지 않으므로 아래 대기실 이펙트가 튼다.

  const [nickname, setNickname] = useState('');
  // 닉네임을 비워두고 시작하는 사람에게 그대로 쓰이는 무작위 이름(placeholder에도 보인다).
  // 마운트 뒤에 만드는 이유는 이 값이 서버 프리렌더와 클라이언트에서 서로 달라 hydration
  // 경고를 내기 때문 — 첫 렌더에는 빈 문자열이라 placeholder가 고정 문구로 폴백된다.
  const [nicknameHint, setNicknameHint] = useState('');
  useEffect(() => setNicknameHint(randomNickname()), []);

  // 내가 앉을 자리 — 두 팀 중 하나이거나 관전석. 관전석을 고르면 게임 화면에서
  // 아무것도 조작할 수 없고 양 팀의 진행만 지켜본다.
  const [team, setTeam] = useState<Seat>('A');
  const spectatorSeat = !isPlayingSeat(team);
  // 개인전 방의 규칙 — 일반 / 강화(방 종류 팀전·개인전은 방 만들기의 두 패널이 정한다 — LobbyStage)
  const [individualKind, setIndividualKind] = useState<IndividualKind>(() => peekCardsReturn()?.kind ?? 'normal');
  const [teamName, setTeamName] = useState('');
  // 방을 만드는 쪽만 입력할 수 있다 — 아직 아무도 들어오지 않은 반대편 팀의 이름까지
  // 미리 정해둔다(비워두면 기존처럼 실제 참가자가 자기 팀 이름을 직접 고른다).
  const [otherTeamName, setOtherTeamName] = useState('');
  const [joinRoomId, setJoinRoomId] = useState('');
  // 초대 링크로 들어왔는지 — 참가 화면에 "방 코드는 이미 채워뒀다"는 안내를 띄우는 용도
  const [arrivedByInvite, setArrivedByInvite] = useState(false);
  // 첫 단계는 카드 세 장 메뉴('title' — 2026-11-30, docs/OPENING_ROADMAP.md). 측정 · 자동화는 ?opening=skip으로 첫 갈림길('kind')부터
  // 도토리 카드(갤러리 북)에서 돌아오면 떠난 단계로(그 장면의 카드가 다시 드로우된다 — TitleMenu)
  const [stage, setStage] = useState<Stage>(() => peekCardsReturn()?.stage ?? 'title');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('opening') === 'skip') setStage(s => (s === 'title' ? 'kind' : s));
  }, []);
  const [showHowTo, setShowHowTo] = useState(false);
  // 방장(방을 만드는 쪽)만 정하는 게임 규칙 — 방 생성/싱글 모드 시작 화면에서 함께 입력받는다.
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  // 혼자 놀기 → 강화 모드의 규칙 — 기본값이 일반 모드와 달라(shared/enhance.ts의 ENHANCE_SETTINGS) 따로 기억한다
  const [enhanceSettings, setEnhanceSettings] = useState<GameSettings>(ENHANCE_SETTINGS);

  // 초대 링크(`/?room=ABCD`)로 들어온 경우 — 참가 폼을 열고 방 코드를 미리 채운다.
  // useSearchParams 대신 window.location을 읽는 이유: 이 페이지는 전부 클라이언트
  // 컴포넌트라 Suspense 경계를 추가로 두지 않아도 되고, 값이 필요한 시점도 마운트
  // 직후 한 번뿐이다.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('room');
    if (!code) return;
    setJoinRoomId(code.trim().toUpperCase().slice(0, 4));
    setArrivedByInvite(true);
    // 오프닝 · 카드 세 장 메뉴도 건너뛴다(로드맵 §1)
    setStage(s => (s === 'title' || s === 'kind' || s === 'home' ? 'join' : s));
    // 주소창에서 쿼리를 지워, 나중에 새로고침하거나 방을 나갔을 때 다시 끌려가지 않게 한다.
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // 방을 나오면(스스로 나가기·추방·방 사라짐) 로비 첫 화면으로 되돌린다.
  // 방에 들어가 있는 동안 stage는 그대로 두지만, 나왔을 때 직전에 쓰던 폼이 다시 열려
  // 있으면 방금 무슨 일이 일어난 건지 헷갈리므로 home에서 다시 시작하게 한다.
  const wasInRoom = useRef(false);
  useEffect(() => {
    if (ws.roomId) {
      wasInRoom.current = true;
    } else if (wasInRoom.current) {
      wasInRoom.current = false;
      setStage('home');
    }
  }, [ws.roomId]);

  // 게임 시작 감지 → 게임 화면으로 이동
  useEffect(() => {
    if (ws.gameState && ws.roomId) {
      router.push(`/room/${ws.roomId}`);
    }
  }, [ws.gameState, ws.roomId, router]);

  // 게임 화면은 내 팀을 sessionStorage에서 읽어온다(`cardBattle_team`). 방장이 나를 다른
  // 팀으로 옮겼거나 내가 대기실에서 팀을 바꿨다면 그 값도 함께 따라가야, 게임에 들어갔을 때
  // 엉뚱한 팀 시점으로 보이지 않는다.
  useEffect(() => {
    const meInLobby = ws.lobbyPlayers.find(p => p.memberId === ws.memberId);
    if (meInLobby) sessionStorage.setItem('cardBattle_team', meInLobby.team);
  }, [ws.lobbyPlayers, ws.memberId]);

  /** 뒤로가기 — 한 단계씩(폼 → 고르기 → home → 첫 갈림길 → 카드 세 장 메뉴). */
  const goBack = useCallback(() => {
    setStage(s => (s === 'title' ? s : backOf(s, individualKind)));
  }, [individualKind]);

  const inWaitingRoom = ws.roomId !== null;
  useEffect(() => {
    if (inWaitingRoom) startLobbyBgm();
  }, [inWaitingRoom]);
  // 강화전 겉모양(CSS로 그린 버튼 · 입력칸 · 자리 버튼 — lib/skin.ts) — 강화전을 고른 뒤의 로비 · 강화 방의 대기실
  useEnhanceSkin(inWaitingRoom ? ws.lobbyEnhance : individualKind === 'enhance' && stage !== 'kind' && stage !== 'title');

  useEffect(() => {
    if (stage === 'title' || inWaitingRoom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showHowTo) goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, inWaitingRoom, showHowTo, goBack]);

  // 닉네임을 비워두면 placeholder로 보여주던 무작위 이름을 그대로 쓴다 — 아무것도
  // 입력하지 않고 바로 시작하려는 사람이 가장 많은 흐름이라, 보이는 것과 실제로 들어가는
  // 이름이 어긋나지 않게 한다.
  const effectiveNickname = nickname.trim() || nicknameHint;
  const canSubmitName = effectiveNickname.length > 0;

  // 두 팀 이름이 같으면 게임 화면에서 어느 쪽이 우리 팀인지 구분할 방법이 사라진다
  // (서버도 startBlockReason에서 같은 조건을 막는다).
  const teamNamesClash =
    teamName.trim().length > 0 && teamName.trim() === otherTeamName.trim();

  // 개인전의 방장은 플레이어석에 앉는다(관전은 대기실에서 옮기면 된다). 팀 이름은 보내지 않는다.
  // 강화 방은 혼자 놀기 → 강화 모드와 같은 규칙 묶음(enhanceSettings)을 보낸다 — 서버가 강화 범위로 다시 자른다.
  const handleCreateIndividualRoom = () => {
    if (!canSubmitName) return;
    sessionStorage.setItem('cardBattle_team', 'player');
    const enhance = individualKind === 'enhance';
    ws.createRoom(effectiveNickname, 'player', undefined, enhance ? enhanceSettings : settings, undefined, 'individual', enhance);
  };

  const handleCreateTeamRoom = () => {
    if (!canSubmitName || teamNamesClash) return;
    sessionStorage.setItem('cardBattle_team', team);
    ws.createRoom(
      effectiveNickname,
      team,
      teamName.trim() || undefined,
      settings,
      otherTeamName.trim() || undefined,
    );
  };

  const handleJoinRoom = () => {
    if (!canSubmitName || !joinRoomId.trim()) return;
    sessionStorage.setItem('cardBattle_team', team);
    ws.joinRoom(joinRoomId.trim().toUpperCase(), effectiveNickname, team);
  };

  const handleStartSolo = () => {
    if (!canSubmitName) return;
    sessionStorage.setItem('cardBattle_team', 'A');
    ws.createSoloRoom(effectiveNickname, teamName.trim() || undefined, settings);
  };

  // 혼자 놀기 → 강화 모드 — 자리·화면은 일반 모드 그대로(나 = A팀)이고 규칙만 강화 판이다. 팀 이름 칸은 없다(서버가 무작위로 붙인다).
  const handleStartEnhance = () => {
    if (!canSubmitName) return;
    sessionStorage.setItem('cardBattle_team', 'A');
    ws.createSoloRoom(effectiveNickname, undefined, enhanceSettings, true);
  };

  // 준비 상태는 서버가 로비 목록(LobbyPlayer.ready)으로 알려주므로 화면이 따로
  // 기억하지 않는다 — 방장이 나를 다른 팀으로 옮기거나 방장 자리를 넘겨줘도 표시가
  // 어긋나지 않는다.
  const handleReady = (ready: boolean) => ws.sendReady(ready);

  if (!assetsReady) return <LoadingScreen onDone={handleAssetsReady} />;

  const blocked = !ws.connected;

  return (
    <div className="lobby-root">
      {/* 카드테이블 일러스트 — cover와 같은 기하로 배치되어, 안쪽 퍼센트 좌표가 곧 이미지 좌표가 된다 */}
      <div
        className="lobby-table"
        style={{ ['--lobby-table-bg' as string]: `url(${LOBBY_ASSETS.table})` }}
      >
        {/* 캐릭터·카드더미를 피한 테이블 중앙 — 콘텐츠는 전부 이 안에만 놓인다 */}
        <div className="lobby-safe" data-stage={inWaitingRoom ? 'waiting' : stage}>
          <div className="lobby-hero-slot">
            <LobbyHero onHowTo={() => setShowHowTo(true)} />
          </div>

          {/* 연결/에러/알림 배너 — 어느 단계에서든 로고 바로 아래 같은 자리에 뜬다 */}
          {blocked && (
            <p className="shrink-0 bg-yellow-100/95 border border-yellow-300 text-yellow-800 px-4 py-1.5 rounded-lg text-xs text-center">
              서버에 연결 중...
            </p>
          )}
          {ws.error && (
            <p className="shrink-0 bg-red-100/95 border border-red-300 text-red-700 px-4 py-1.5 rounded-lg text-xs text-center">
              {ws.error}
            </p>
          )}
          {/* 방에서 일어난 일(추방·방장 위임·방 사라짐 등) 안내 — 직접 닫을 수 있다 */}
          {ws.roomNotice && (
            <div className="shrink-0 bg-orange-50/95 border border-orange-200 text-orange-700 px-4 py-1.5 rounded-lg text-xs flex items-center justify-center gap-3">
              <span>{ws.roomNotice}</span>
              <button
                onClick={ws.clearRoomNotice}
                aria-label="알림 닫기"
                className="text-orange-400 hover:text-orange-600 font-bold shrink-0"
              >
                ✕
              </button>
            </div>
          )}

          {inWaitingRoom && ws.roomId ? (
            // 스크롤은 여기가 아니라 **액자 안쪽**에서 난다(WaitingRoom 참고) — 여기서
            // 스크롤하면 나무 액자까지 통째로 밀려 올라가 판이 화면 밖으로 나간다.
            <div className="flex-1 min-h-0 flex justify-center">
              <WaitingRoom
                roomId={ws.roomId}
                mode={ws.lobbyMode}
                enhance={ws.lobbyEnhance}
                solo={ws.lobbySolo}
                onAddBot={ws.addBot}
                onSetBotLevel={ws.setBotLevel}
                players={ws.lobbyPlayers}
                teamNames={ws.lobbyTeamNames}
                settings={ws.lobbySettings}
                myMemberId={ws.memberId}
                hostMemberId={ws.hostMemberId}
                isHost={ws.isHost}
                chatLog={ws.chatLog}
                connected={ws.connected}
                onSendChat={ws.sendChat}
                onReady={handleReady}
                onStart={ws.startGame}
                onLeave={ws.leaveRoom}
                onMove={ws.movePlayer}
                onKick={ws.kickPlayer}
                onTransferHost={ws.transferHost}
                onRenameTeam={ws.setTeamName}
                onSelectColor={ws.selectColor}
                onUpdateSettings={ws.updateSettings}
              />
            </div>
          ) : (
            <>
              <LobbyStage
                stage={stage}
                blocked={blocked}
                onGo={setStage}
                kind={individualKind}
                onKind={setIndividualKind}
                nickname={nickname}
                onNickname={setNickname}
                nicknameHint={nicknameHint}
                canSubmitName={canSubmitName}
                team={team}
                onTeam={setTeam}
                spectatorSeat={spectatorSeat}
                teamName={teamName}
                onTeamName={setTeamName}
                otherTeamName={otherTeamName}
                onOtherTeamName={setOtherTeamName}
                teamNamesClash={teamNamesClash}
                roomCode={joinRoomId}
                onRoomCode={setJoinRoomId}
                arrivedByInvite={arrivedByInvite}
                settings={settings}
                onSettings={setSettings}
                enhanceSettings={enhanceSettings}
                onEnhanceSettings={setEnhanceSettings}
                onStartSolo={handleStartSolo}
                onStartEnhance={handleStartEnhance}
                onCreateTeamRoom={handleCreateTeamRoom}
                onCreateIndividualRoom={handleCreateIndividualRoom}
                onJoinRoom={handleJoinRoom}
                onOpenCards={() => router.push('/cards')}
              />
              <BackButton hidden={stage === 'title'} onClick={goBack} />
            </>
          )}
        </div>
      </div>

      {showHowTo && <HowToPlayModal onClose={() => setShowHowTo(false)} />}

      {/* 설정 안내 — 배경이 어두운 펠트라 흰 글씨로 띄운다 */}
      <p className="lobby-settings-hint fixed bottom-2 left-1/2 -translate-x-1/2 text-xs text-white/70 text-center
                    drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] pointer-events-none select-none">
        게임 중 글씨 크기/소리를 조절하려면 오른쪽 하단(⚙️)을 확인해 주세요.
      </p>

      {TABLE_IS_STANDIN && (
        <p
          className="fixed bottom-2 left-2 text-[0.6rem] text-white/45 select-none pointer-events-none"
          title="배경은 임시 스탠드인입니다 — client/public/lobby/README.md 참조"
        >
          BG STANDIN
        </p>
      )}
    </div>
  );
}
