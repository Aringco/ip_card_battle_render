'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { Seat } from 'shared';
import { ENHANCE_SETTINGS, isPlayingSeat, randomNickname } from 'shared';
import { useWebSocket } from '@/hooks/useWebSocket';
import { HowToPlayModal } from '@/components/ui/HowToPlayModal';
import { LoadingScreen } from '@/components/ui/LoadingScreen';
import { LOBBY_ASSETS, TABLE_IS_STANDIN } from '@/lib/lobbyAssets';
import { useEnhanceSkin } from '@/lib/skin';
import { LobbyHero } from '@/components/lobby/LobbyHero';
import { TitleMenu } from '@/components/lobby/TitleMenu';
import { sceneOf, type LobbyKind, type Scene, type Stage } from '@/components/lobby/stages';
import { peekCardsReturn } from '@/components/lobby/opening/OpeningLayer';
import { BackButton } from '@/components/lobby/BackButton';
import { JoinRoomForm } from '@/components/lobby/JoinRoomForm';
import { WaitingRoom } from '@/components/lobby/WaitingRoom';
import { PHONE_LANDSCAPE_QUERY, PHONE_PORTRAIT_QUERY } from '@/lib/mobileLayout';
import { getPreloadProgress } from '@/lib/preload';
import { releaseBook } from '@/components/cards/cardsTransition';

// 방을 만들거나 저장된 방으로 돌아가기를 기다리는 한계 — 넘으면 카드 고르기로 돌아간다
const ROOM_WAIT_MS = 8000;
// 방 안에서 정한 내 이름 — 다음 방에서도 쓴다(탭마다 따로: 한 브라우저 두 탭으로 놀 때 이름이 겹치지 않게)
const STORAGE_NICKNAME = 'cardBattle_nickname';

/** 이 탭이 들고 있던 방 — 새로고침하면 오프닝 없이 그 방의 설정창으로 돌아간다(useWebSocket의 자동 재접속) */
function hasSavedRoom(): boolean {
  return typeof window !== 'undefined' && !!sessionStorage.getItem('cardBattle_roomId') && !!sessionStorage.getItem('cardBattle_playerId');
}

/**
 * 로비 화면(2026-12-04 — 혼자 놀기 / 다같이 놀기를 가르지 않는 설정창 하나).
 *
 *   title ─▶ kind ─ 일반전 · 강화전 ─▶ room(방이 곧바로 만들어지고 설정창이 열린다) ─▶ /room/[id]
 *                └─ 방 참가 ─────────▶ join ─▶ room
 *
 * 카드 흐름(TitleMenu)은 **언제나 마운트**되어 있다 — 방이 만들어져도 왼쪽 카드가 그대로 서 있어야 하고, 움직이는 도중에 방이 도착한다.
 * 오른쪽 창(참가 폼 · 설정창)만 장면이 'chosen'일 때 그린다.
 */
export default function LobbyPage() {
  const router = useRouter();
  const ws = useWebSocket();

  // 효과음·이미지 프리로드가 끝나기 전에는 로딩 화면을 덮어둔다.
  // (게임 도중 그때그때 받으면 첫 효과음이 안 들리거나 카드 이미지가 늦게 뜬다)
  // 이미 다 받았으면(갤러리 북 · 게임에서 돌아옴) 로딩 화면이 한순간도 스치지 않게 처음부터 건너뛴다
  const [assetsReady, setAssetsReady] = useState(() => getPreloadProgress().done);
  const handleAssetsReady = useCallback(() => setAssetsReady(true), []);
  // 갤러리 북에서 돌아왔으면 닫힌 책을 오른쪽으로 내보낸다(덱이 왼쪽에서 들어오는 것과 같은 순간 — cardsTransition.ts)
  useLayoutEffect(releaseBook, []);
  // 덱이 나간 뒤 빈 화면에서 기다리지 않게 갤러리 북을 미리 받아 둔다(개발 모드에서는 동작하지 않는다)
  useEffect(() => { router.prefetch('/cards'); }, [router]);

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

  const [nickname, setNickname] = useState('');
  // 닉네임을 비워두고 시작하는 사람에게 그대로 쓰이는 무작위 이름(placeholder에도 보인다).
  // 마운트 뒤에 만드는 이유는 이 값이 서버 프리렌더와 클라이언트에서 서로 달라 hydration
  // 경고를 내기 때문 — 첫 렌더에는 빈 문자열이라 placeholder가 고정 문구로 폴백된다.
  const [nicknameHint, setNicknameHint] = useState('');
  useEffect(() => {
    setNicknameHint(randomNickname());
    setNickname(sessionStorage.getItem(STORAGE_NICKNAME) ?? '');
  }, []);

  // 내가 앉을 자리 — 두 팀 중 하나이거나 관전석. 관전석을 고르면 게임 화면에서
  // 아무것도 조작할 수 없고 양 팀의 진행만 지켜본다.
  const [team, setTeam] = useState<Seat>('player'); // 고르지 않으면 서버가 사람이 적은 팀에 앉힌다
  const spectatorSeat = !isPlayingSeat(team);
  // 일반전 / 강화전 — 누른 카드. 방에 들어가면 그 방의 것을 따른다(초대로 들어온 사람의 왼쪽 카드)
  const [pickedKind, setPickedKind] = useState<LobbyKind>(() => peekCardsReturn()?.kind ?? 'normal');
  const [joinRoomId, setJoinRoomId] = useState('');
  // 초대 링크로 들어왔는지 — 참가 화면에 "방 코드는 이미 채워뒀다"는 안내를 띄우는 용도
  const [arrivedByInvite, setArrivedByInvite] = useState(false);
  // 첫 단계는 카드 세 장 메뉴('title' — docs/OPENING_ROADMAP.md). 측정 · 자동화는 ?opening=skip으로 'kind'부터.
  // 도토리 카드(갤러리 북)에서 돌아오면 떠난 단계로, 방에 있던 채 새로고침하면 그 방으로
  const [picked, setStage] = useState<Stage>(() => peekCardsReturn()?.stage ?? (hasSavedRoom() ? 'room' : 'title'));
  const stage: Stage = ws.roomId ? 'room' : picked;
  const [scene, setScene] = useState<Scene>(() => sceneOf(picked));
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('opening') === 'skip') setStage(s => (s === 'title' ? 'kind' : s));
  }, []);
  const [showHowTo, setShowHowTo] = useState(false);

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
    setStage('join');
    // 주소창에서 쿼리를 지워, 나중에 새로고침하거나 방을 나갔을 때 다시 끌려가지 않게 한다.
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // 방을 나오면(스스로 나가기 · 추방 · 방 사라짐) 카드 고르기로 — 왼쪽 카드가 덱으로 들어가고 세 장이 다시 나온다
  const wasInRoom = useRef(false);
  useEffect(() => {
    if (ws.roomId) {
      wasInRoom.current = true;
      setStage('room');
    } else if (wasInRoom.current) {
      wasInRoom.current = false;
      setStage('kind');
    }
  }, [ws.roomId]);

  // 방이 오기를 기다리는 중('room'인데 방이 없다) — 만들 수 없거나 저장된 방이 사라졌으면 카드 고르기로.
  // 저장된 방이 이미 게임 중이면(게임 화면에서 뒤로가기) 첫 메뉴로 둔다 — 예전과 같다.
  const waiting = stage === 'room' && !ws.roomId;
  const inGame = ws.gameState !== null;
  useEffect(() => {
    if (!waiting) return;
    if (inGame) { setStage('title'); return; }
    if (ws.error) { setStage('kind'); return; }
    const t = setTimeout(() => setStage('kind'), ROOM_WAIT_MS);
    return () => clearTimeout(t);
  }, [waiting, inGame, ws.error]);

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
    if (!meInLobby) return;
    sessionStorage.setItem('cardBattle_team', meInLobby.team);
    sessionStorage.setItem(STORAGE_NICKNAME, meInLobby.nickname);
    setNickname(meInLobby.nickname);
    setPickedKind(ws.lobbyEnhance ? 'enhance' : 'normal');
  }, [ws.lobbyPlayers, ws.memberId, ws.lobbyEnhance]);

  /** 뒤로가기 — 설정창 · 참가 폼 → 카드 고르기 → 카드 세 장 메뉴. 방이 만들어지는 중이면 기다린다(빈 방이 남지 않게). */
  const { roomId: wsRoomId, leaveRoom } = ws;
  const goBack = useCallback(() => {
    if (wsRoomId) leaveRoom();
    else setStage(s => (s === 'join' ? 'kind' : s === 'kind' ? 'title' : s));
  }, [wsRoomId, leaveRoom]);

  // 나무 버튼 · 입력칸 겉모양(lib/skin.ts) — 일반전도 강화전과 같은 디자인이다(2026-12-04 요청)
  useEnhanceSkin(true);

  // Esc = 뒤로가기. 방 안에서는 받지 않는다 — 대화를 치다 누른 Esc로 방을 나가면 안 된다
  useEffect(() => {
    if (stage !== 'kind' && stage !== 'join') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showHowTo) goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, showHowTo, goBack]);

  // 닉네임을 비워두면 placeholder로 보여주던 무작위 이름을 그대로 쓴다
  const effectiveNickname = nickname.trim() || nicknameHint;
  const canSubmitName = effectiveNickname.length > 0;

  // 일반전 / 강화전 카드 — 그 자리에서 개인전 방을 만든다(나 + 봇 하나). 방식 · 이름 · 규칙은 모두 설정창에서 바꾼다
  const handlePick = (kind: LobbyKind): boolean => {
    if (!ws.connected) return false;
    sessionStorage.setItem('cardBattle_team', 'player');
    setPickedKind(kind);
    setStage('room');
    const enhance = kind === 'enhance';
    ws.createRoom(effectiveNickname, 'player', undefined, enhance ? ENHANCE_SETTINGS : undefined, undefined, 'individual', enhance, true);
    return true;
  };

  const handleJoinRoom = () => {
    if (!canSubmitName || !joinRoomId.trim()) return;
    sessionStorage.setItem('cardBattle_team', team);
    ws.joinRoom(joinRoomId.trim().toUpperCase(), effectiveNickname, team);
  };

  // 준비 상태는 서버가 로비 목록(LobbyPlayer.ready)으로 알려주므로 화면이 따로
  // 기억하지 않는다 — 방장이 나를 다른 팀으로 옮기거나 방장 자리를 넘겨줘도 표시가
  // 어긋나지 않는다.
  const handleReady = (ready: boolean) => ws.sendReady(ready);

  if (!assetsReady) return <LoadingScreen onDone={handleAssetsReady} />;

  const blocked = !ws.connected;
  // ⚠️ 화면 배치는 단계가 아니라 **장면**을 따른다 — 카드가 덱으로 들어가는 동안(장면은 아직 kind) 배치가 먼저 바뀌면 카드가 튄다
  const safeStage = scene !== 'chosen' ? scene : stage === 'join' ? 'join' : 'waiting';

  return (
    <div className="lobby-root">
      {/* 카드테이블 일러스트 — cover와 같은 기하로 배치되어, 안쪽 퍼센트 좌표가 곧 이미지 좌표가 된다 */}
      <div
        className="lobby-table"
        style={{ ['--lobby-table-bg' as string]: `url(${LOBBY_ASSETS.table})` }}
      >
        {/* 캐릭터·카드더미를 피한 테이블 중앙 — 콘텐츠는 전부 이 안에만 놓인다 */}
        <div className="lobby-safe" data-stage={safeStage} data-cards={pickedKind === 'enhance' && stage !== 'join' ? 2 : undefined}>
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

          <div className="flow-stage">
            <TitleMenu
              stage={stage}
              kind={pickedKind}
              scene={scene}
              onScene={setScene}
              onGo={setStage}
              onPick={handlePick}
              onOpenCards={() => router.push('/cards')}
            />
            {scene === 'chosen' && stage === 'join' && (
              <div className="flow-window stage-form">
                <JoinRoomForm
                  nickname={nickname}
                  onNickname={setNickname}
                  nicknameHint={nicknameHint}
                  roomCode={joinRoomId}
                  onRoomCode={setJoinRoomId}
                  arrivedByInvite={arrivedByInvite}
                  team={team}
                  onTeam={setTeam}
                  spectatorSeat={!isPlayingSeat(team)}
                  canSubmit={canSubmitName && joinRoomId.trim().length > 0 && !blocked}
                  onSubmit={handleJoinRoom}
                />
              </div>
            )}
            {scene === 'chosen' && stage === 'room' && (
              <div className="flow-window">
                {ws.roomId && ws.lobbyPlayers.length > 0 ? (
                  // 스크롤은 여기가 아니라 **액자 안쪽**에서 난다(WaitingRoom 참고)
                  <WaitingRoom
                    roomId={ws.roomId}
                    mode={ws.lobbyMode}
                    enhance={ws.lobbyEnhance}
                    squads={ws.lobbySquads}
                    onAddSquad={ws.addSquad}
                    onRemoveSquad={ws.removeSquad}
                    onAddBot={ws.addBot}
                    onSetBotLevel={ws.setBotLevel}
                    onSetMode={ws.setRoomMode}
                    onRename={ws.setNickname}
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
                    onMove={ws.movePlayer}
                    onKick={ws.kickPlayer}
                    onTransferHost={ws.transferHost}
                    onRenameTeam={ws.setTeamName}
                    onSelectColor={ws.selectColor}
                    onUpdateSettings={ws.updateSettings}
                  />
                ) : (
                  <p className="flow-window-wait">방을 여는 중이에요…</p>
                )}
              </div>
            )}
          </div>
          <BackButton hidden={stage === 'title'} onClick={goBack} />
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
