import type { WebSocket } from 'ws';
import type { BotLevel, PlayerColorId, Seat } from 'shared';
import { NICKNAME_MAX_LEN, randomNickname } from 'shared';

// 싱글 모드 컴퓨터 플레이어는 실제 WebSocket 연결이 없으므로 고정 ID로 취급한다.
export const CPU_PLAYER_ID = 'CPU';
export const CPU_NICKNAME = 'CPU 병사';
export const CPU_TEAM_NAME = 'AI 군단';
// 클라이언트의 스킬 발동 연출(디자인어 팝업 2000ms 등)이 끝나기 전에 컴퓨터가 다음 수를
// 두면, 그 사이 상대 턴 배경색이 거의 안 보이고 곧바로 내 턴으로 돌아온 것처럼 보인다.
// 가장 긴 연출보다 여유 있게 최소 대기 시간을 잡아 그런 일이 최대한 드물게 한다.
export const CPU_THINK_MIN_MS = 2200;
export const CPU_THINK_MAX_MS = 3200;
// 행동(스킬) 선택은 위 값을 그대로 쓰면 안 된다 — 서버는 뽑기를 처리하는 즉시 pendingChoice를
// 세우지만, 화면에는 슬롯 → 카드 등장 → 페어 정산 연출이 다 끝나야 [행동 선택] 단계가 뜬다.
// 처리 시각부터 세면 그 연출이 끝나기도 전에 컴퓨터가 골라버려서, 사람 눈에는 행동 선택
// 단계를 통째로 건너뛴 것처럼 보인다. 그래서 아래 대기 시간은 "연출이 끝난 시각"(settleGraceMs)
// 부터 다시 세고, 그 위에 짧게 생각하는 척하는 시간만 얹는다.
export const CPU_SKILL_THINK_MIN_MS = 1000;
export const CPU_SKILL_THINK_MAX_MS = 1500;

/**
 * 닉네임 정리 — 클라이언트가 이미 12자로 자르고 빈 이름을 막지만, 서버도 같은 기준을
 * 다시 세운다(직접 만든 WS 클라이언트나 옛 버전 화면이 보낸 값이 그대로 팀 패널·채팅에
 * 박히면 레이아웃이 깨지거나 이름 없는 참가자가 생긴다). 비어 있으면 클라이언트가
 * 입력창에 보여주던 것과 같은 방식으로 무작위 이름을 지어준다.
 */
export function normalizeNickname(nickname: string): string {
  return nickname.trim().slice(0, NICKNAME_MAX_LEN) || randomNickname();
}

export interface PlayerConnection {
  ws: WebSocket;
  playerId: string;
  // 방 안에서만 통하는 공개 식별자 — 방장 명령(이동/추방/위임)의 대상 지정에 쓴다.
  // playerId를 그대로 노출하면 그 값만으로 reconnect가 통과해(handleReconnect 참고)
  // 남의 세션을 가로챌 수 있으므로, 로비 목록에는 이 값만 싣는다.
  memberId: string;
  nickname: string;
  // 이 사람이 앉은 자리 — 두 팀 중 하나이거나 관전석('spectator')이다.
  team: Seat;
  // 관전자는 준비할 것이 없으므로 언제나 true로 유지한다(관전자 한 명 때문에
  // 방장이 시작 버튼을 못 누르는 일이 없도록).
  ready: boolean;
  connected: boolean;
  // 마지막으로 채팅을 보낸 시각 — 과속 전송을 걸러내는 데만 쓴다.
  lastChatAt: number;
  // 마지막으로 감정표현을 보낸 시각(개인전 게임 중) — 채팅과 같은 과속 방어. 처음 만들 때는 비워 둔다(0으로 본다).
  lastEmoteAt?: number;
  // 개인전 플레이어석에 앉은 사람이 고른 색 — 방 안에서 겹치지 않는다. 팀전·관전석은 없다.
  color?: PlayerColorId;
}

/**
 * 혼자 놀기 대기실의 봇(2026-11-24, docs/AI_ROADMAP.md §3-2). ⚠️ 연결 목록(players)에 섞지 않는다 — 그 목록을 도는 코드
 * (브로드캐스트 · 재접속 · 끊김 · 준비 · 방장 승계 · 일시정지 투표 · 빈 방 정리)가 연결 없는 항목을 모른다. 봇은 자리 목록
 * (teamPlayerIds · sidePlayerIds)과 대기실 목록(buildLobbyPlayers)에만 실린다 — 그래서 언제나 준비 완료, 투표에서 빠지고,
 * 사람이 모두 나가면 방이 그대로 정리된다.
 */
export interface BotMember {
  botId: string;     // 자리 목록에 들어가는 id — 'bot:1' …(사람의 playerId(UUID)와 겹치지 않는다)
  memberId: string;
  nickname: string;
  color: PlayerColorId;
  level: BotLevel;
}

/** 혼자 놀기 봇 방에서 유일한 사람이 멈춘 채 떠났을 때 방을 붙들어 두는 시간 — 지나면 방을 정리한다 */
export const SOLO_ABANDON_MS = 30 * 60_000;

/** 대기실에서 연결이 끊긴 사람의 자리를 붙들어 두는 시간 — 다른 앱(카카오톡 등)에 다녀올 만큼 */
export const LOBBY_RECONNECT_GRACE_MS = 90_000;
