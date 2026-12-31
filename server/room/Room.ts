import type { WebSocket } from 'ws';
import type { Animal, GameMode, Place, PlayerColorId, Seat, SideId, SquadId, Team } from 'shared';
import type { LobbyPlayer as LobbyRow, ServerMessage } from 'shared';
import {
  processPlayerAction,
  processSkillChoice,
  processPass,
  processTimeout,
  processAcornPick,
  processAcornReroll,
  processGrowthPick,
  processGrowthToken,
  processForfeit,
  initGame,
  initIndividualGame,
  initEnhanceGame,
} from '../engine/gameEngine';
import { acornOfferOpen } from '../engine/acorn';
import type { SquadChoice } from '../engine/squadCards';
import type { GameEvent, GameSettings, GameState, TreeCard, TreeCardId } from 'shared';
import {
  ANIMALS,
  randomTeamName,
  TEAM_NAME_MAX_LEN,
  CHAT_MAX_LEN,
  CHAT_MIN_INTERVAL_MS,
  EMOTE_MIN_INTERVAL_MS,
  emoteById,
  DEFAULT_SETTINGS,
  SPECTATOR,
  PLAYER_SEAT,
  PLAYER_COLORS,
  MAX_PLAYERS,
  INDIVIDUAL_MIN_PLAYERS,
  isPlayingSeat,
  isTeamSeat,
  clampSettings,
  clampEnhanceSettings,
  SQUAD_SIZE_MAX,
  squadOf,
} from 'shared';
import { BOT_LEVEL_LABEL, DEFAULT_BOT_LEVEL, ORDER_ROULETTE_MS, isBotLevel } from 'shared';
import type { BotLevel } from 'shared';
import { serializeEvents, serializeState } from '../serializer';
import { isDemoRequest } from '../demo/trigger';
import { DemoDirector } from '../demo/director';
import { DEMO_SETTINGS } from '../demo/script';
import { BotRoster } from './botRoster';
import { ComputerPlayer } from './computerPlayer';
import { LobbyChat } from './lobbyChat';
import { PauseController } from './pauseController';
import type { PauseContext } from './pauseController';
import { SettleGate } from './settleGate';
import { SquadSeats } from './squadSeats';
import { SurrenderVotes } from './surrenderVote';
import { TurnTimer, turnTimeMs } from './turnTimer';
import {
  CPU_NICKNAME, CPU_PLAYER_ID, CPU_TEAM_NAME,
  LOBBY_RECONNECT_GRACE_MS, SOLO_ABANDON_MS, normalizeNickname,
} from './types';
import type { BotMember, PlayerConnection } from './types';
import { SETTLE_GRACE_MARGIN_MS, settleGraceMs } from '../settleTiming';

export { LOBBY_RECONNECT_GRACE_MS, SOLO_ABANDON_MS };

/** 연출이 끝나기를 기다리며 붙든 시간초과의 자리(사람 id와 겹치지 않는다) */
const TIMEOUT_HOLD_KEY = '#timeout';

export class Room {
  private players = new Map<string, PlayerConnection>();  // playerId → PlayerConnection
  // 대기실에서 연결이 끊긴 사람을 바로 지우지 않고 기다리는 타이머(LOBBY_RECONNECT_GRACE_MS) — playerId → timer
  private lobbyDropTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // 자리별 playerId 목록. A/B는 그대로 게임의 팀 순번(activePlayerIndex)이 되고,
  // spectator 칸은 게임에 전혀 쓰이지 않는다(직렬화할 때도 A/B만 넘긴다).
  private teamPlayerIds: Record<Seat, string[]> = { A: [], B: [], [PLAYER_SEAT]: [], [SPECTATOR]: [] };
  // 방의 종류 — 만드는 사람이 정하고 방이 살아 있는 동안 바뀌지 않는다. 개인전이면 'player' 칸이
  // 팀전의 A/B에 해당하는 플레이어석이다(INDIVIDUAL_MODE_ROADMAP.md).
  private mode: GameMode = 'team';
  // 개인전 — 게임이 시작되면 편('p1'…) → 사람의 대응을 여기에 굳힌다. 팀전은 null이고 teamPlayerIds를 쓴다.
  // ⚠️ 팀전과 달리 **나가도 지우지 않는다** — 순위표와 통계에 그 사람의 자리가 남아야 한다.
  private sidePlayerIds: Record<SideId, string[]> | null = null;
  private playerSide = new Map<string, SideId>(); // 개인전 playerId → 편
  private teamNames: Record<Team, string | null> = { A: null, B: null };
  // 방장 = 방을 처음 만든 사람. 로비에서 이 사람이 나가면 남아 있는 다음 사람에게 넘어간다.
  private hostPlayerId: string | null = null;
  private memberIdSeq = 0;
  private chat = new LobbyChat(msg => this.broadcast(msg));
  // 방장(방을 만든 쪽)이 정한 게임 규칙 — 로비에서는 방장이 계속 바꿀 수 있고, 게임이
  // 시작되면(state !== null) 불변이다.
  private settings: GameSettings = DEFAULT_SETTINGS;
  private state: GameState | null = null;
  private turnTimer = new TurnTimer(() => this.handleTimeout());
  // 화면의 연출이 끝나기를 기다리는 문(2026-12-06) — 다음 수(봇 · 사람 · 시간초과)는 짐작한 연출 길이(settleGraceMs)와
  // 화면들이 "연출 끝남"을 알려 온 순간 중 늦은 쪽까지 붙든다. 예전에는 짐작만 했고, 화면이 그보다 느리면 짝 연출이 잘렸다.
  private settle = new SettleGate(late => this.onSettleOpen(late));
  // 연출이 끝나기를 기다리는 사람의 조작(장소 · 기술 · 턴 마치기)과 시간초과 — 사람마다 하나. 열리면 다시 검사해 처리한다
  private held = new Map<string, () => void>();
  private vsComputer = false;
  // 카드 강화(shared/enhance.ts) — 혼자 놀기는 팀전 1:1에 강화 규칙을 얹어(tryStartGame → initEnhanceGame), 개인전 '강화' 방은
  // 개인전에 얹어(startIndividualGame → initIndividualGame의 enhance) 시작한다.
  private enhance = false;
  /**
   * 시연회 분기 — 혼자 놀기에서 정해진 이름 짝으로 들어왔을 때만 세워진다.
   * null이면 평범한 게임이고, 아래 어느 분기에도 걸리지 않는다.
   * 시나리오 전문은 저장소 루트의 `DEMO_MODE.md`.
   */
  private demo: DemoDirector | null = null;
  private computer = new ComputerPlayer({
    state: () => this.state,
    // ⚠️ 시연 1·2장은 턴을 넘기지 않으므로 상대 차례가 오지 않는다. 그래도 방어적으로
    //    막아 둔다 — 여기서 CPU가 한 수라도 두면 대본이 어긋난다.
    enabled: () => !this.pause.paused && !this.demo && (this.vsComputer || this.bots.size > 0),
    individual: () => this.mode === 'individual',
    sideNow: () => this.botSideNow(),
    levelOf: side => this.botLevelOf(side),
    holdMs: () => this.rouletteMs(),
    afterSettle: fn => this.settle.wait(fn),
    apply: (state, events, keepTimer) => this.applyAction(state, events, keepTimer),
  });
  // 옛 혼자 놀기 대기실(createSoloRoom lobby — 옛 클라이언트) — 개인전 방에 사람은 방장 한 명뿐이고 다른 사람은 들어올 수 없다.
  // 지금 화면은 이것을 쓰지 않는다: 개인전 방이면 어디나 봇을 넣을 수 있다(2026-12-04 통합 설정창).
  private soloLobby = false;
  private bots = new BotRoster();
  // 강화전 팀전 — 차례 순서 룰렛이 끝나는 시각. 그때까지 판을 붙들어 둔다(시계 · 봇 · 조작 · 일시정지)
  private rouletteUntil = 0;
  // 강화전 팀전 — 있으면 팀전이다. ⚠️ mode는 'individual' 그대로 둔다('team'이면 팀이 체력을 함께 쓰는 옛 엔진으로 간다)
  private squads: SquadSeats | null = null;
  private surrender = new SurrenderVotes(
    (id, msg) => this.sendTo(id, msg),
    side => this.forfeitSide(side),
  );
  // 봇 방에서 유일한 사람이 멈춘 채 떠났을 때의 정리 타이머(SOLO_ABANDON_MS)
  private abandonTimer: ReturnType<typeof setTimeout> | null = null;

  private pause = new PauseController(this.pauseContext());

  private pauseContext(): PauseContext {
    const room = this;
    return {
      get state() { return room.state; },
      get players() { return room.players; },
      get turnTimer() { return room.turnTimer; },
      get computer() { return room.computer; },
      get settle() { return room.settle; },
      dropHeldActions: () => room.dropHeldActions(),
      get unlimited() { return room.vsComputer; },
      playingMember: id => room.playingMember(id),
      sideOf: p => room.sideOf(p),
      connectedHumansOf: side => room.connectedHumansOf(side),
      teamOf: side => room.teamOf(side),
      resetTimer: () => room.resetTimer(),
      clearTimer: () => room.clearTimer(),
      sendTo: (id, msg) => room.sendTo(id, msg),
      broadcast: msg => room.broadcast(msg),
      snapshot: () => room.snapshot(),
    };
  }

  constructor(
    readonly roomId: string,
    private onEmpty: () => void,
  ) {}

  // ─── 로비 ────────────────────────────────────────────────────────────────

  /** 이 방의 방장인지. */
  isHost(playerId: string): boolean {
    return this.hostPlayerId !== null && this.hostPlayerId === playerId;
  }

  /** 로비 목록에 실리는 공개 식별자 — 없는 플레이어면 null. */
  memberIdOf(playerId: string): string | null {
    return this.players.get(playerId)?.memberId ?? null;
  }

  /** 공개 식별자로 플레이어를 찾는다(방장 명령의 대상 조회). */
  private findByMemberId(memberId: string): PlayerConnection | undefined {
    for (const p of this.players.values()) {
      if (p.memberId === memberId) return p;
    }
    return undefined;
  }

  /** 게임이 이미 시작됐는지 — 로비 전용 명령은 모두 이걸로 먼저 막는다. */
  private get started(): boolean {
    return this.state !== null;
  }

  /**
   * 방장 전용 명령의 공통 관문. 통과하지 못하면 요청자에게 에러를 보내고 false를 준다.
   * 로비 상태가 아닐 때(게임 시작 후)도 함께 막는다.
   */
  private requireHost(playerId: string): boolean {
    if (this.started) {
      this.sendTo(playerId, { type: 'error', code: 'GAME_ALREADY_STARTED', message: '이미 게임이 시작되어 대기실 설정을 바꿀 수 없습니다.' });
      return false;
    }
    if (!this.isHost(playerId)) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_HOST', message: '방장만 할 수 있는 동작입니다.' });
      return false;
    }
    return true;
  }

  // ─── 대기실 채팅 ─────────────────────────────────────────────────────────

  /** 방에서 일어난 일(입장·퇴장·팀 변경 등)을 채팅창에 안내줄로 남긴다. */
  private pushSystem(text: string): void {
    this.chat.system(text);
  }

  /** 지금까지의 대화 기록을 한 사람에게만 보낸다(입장·재접속 직후). */
  private sendChatHistory(playerId: string): void {
    this.sendTo(playerId, { type: 'chatHistory', messages: this.chat.log });
  }

  /** 자리 이름을 화면 표기용으로 — 팀 이름이 아직 없으면 "팀 1"/"팀 2", 관전석은 "관전석". */
  private teamLabel(seat: Seat): string {
    if (seat === PLAYER_SEAT) return '플레이어석';
    if (!isTeamSeat(seat)) return '관전석';
    return this.teamNames[seat] ?? (seat === 'A' ? '팀 1' : '팀 2');
  }

  /**
   * 대기실 채팅 전송. 거절 사유는 모두 조용히 버린다 — 실사용자는 클라이언트 쪽 억제에
   * 먼저 걸려 여기까지 오지 않으므로, 빨간 에러 배너를 띄우면 소음만 된다.
   */
  handleChat(playerId: string, text: string): void {
    if (this.started) return;
    const p = this.players.get(playerId);
    if (!p) return;

    const trimmed = text.trim();
    if (!trimmed) return;

    const now = Date.now();
    if (now - p.lastChatAt < CHAT_MIN_INTERVAL_MS) return;
    p.lastChatAt = now;

    this.chat.push({
      kind: 'chat',
      memberId: p.memberId,
      nickname: p.nickname,
      team: p.team,
      // 보낸 그 순간의 방장 여부를 박아둔다 — 나중에 방장이 바뀌어도 지난 대화의
      // 왕관은 말했던 사람에게 그대로 남는다.
      wasHost: this.isHost(playerId),
      // 개인전 플레이어석이면 그 순간의 색 — 화면은 지금 색을 먼저 쓰고, 나간 사람이면 이 값으로 칠한다.
      ...(p.color !== undefined ? { color: p.color } : {}),
      text: trimmed.slice(0, CHAT_MAX_LEN),
    });
  }

  /**
   * 게임 중 감정표현 — 보낸 사람의 편과 함께 방 전체에 그대로 전한다(게임 상태는 바꾸지 않는다).
   * 개인전과 **카드 강화 판**(혼자 놀기 강화 · 팀전 1:1 — 2026-11-25)만 받는다. 일반 팀전은 화면에 버튼이 없다.
   * 목록에 없는 그림·관전자·일반 팀전·너무 잦은 전송은 **에러 없이 버린다**(채팅과 같은 이유 — 화면이 먼저 막는다).
   * 순위가 정해져 판에서 빠진 사람도 보낼 수 있다(아직 그 판을 보고 있다).
   */
  handleEmote(playerId: string, emoteId: string): void {
    if (!this.state || this.state.phase !== 'playing') return;
    if (this.mode !== 'individual' && !this.state.enhance) return;
    const p = this.players.get(playerId);
    if (!p || !emoteById(emoteId)) return;
    const side = this.sideOf(p);
    if (!side) return;
    const now = Date.now();
    if (now - (p.lastEmoteAt ?? 0) < EMOTE_MIN_INTERVAL_MS) return;
    p.lastEmoteAt = now;
    this.broadcast({ type: 'emote', side, emoteId });
  }

  /** 팀 이름을 확정한다. 이미 정해져 있으면 무시하고, 요청한 이름이 상대 팀과 겹치면 무작위로 대체한다. */
  private assignTeamName(team: Team, requested?: string): void {
    if (this.teamNames[team]) return;
    const other = this.teamNames[team === 'A' ? 'B' : 'A'];
    const trimmed = requested?.trim().slice(0, TEAM_NAME_MAX_LEN);
    if (trimmed && trimmed !== other) {
      this.teamNames[team] = trimmed;
      return;
    }
    this.teamNames[team] = randomTeamName(other);
  }

  addPlayer(
    ws: WebSocket,
    playerId: string,
    nickname: string,
    team: Seat,
    teamName?: string,
    settings?: Partial<GameSettings>,
    // 방을 처음 만드는 사람만 넘겨준다 — 아직 아무도 들어오지 않은 반대편 팀의 이름.
    otherTeamName?: string,
    // 방을 처음 만드는 사람만 넘겨준다 — 생략하면 팀전(옛 클라이언트 호환).
    mode?: GameMode,
    // 방을 처음 만드는 사람만 — 개인전 '강화' 방(팀전 방에서는 무시한다)
    enhance = false,
  ): 'ok' | 'game_started' | 'nickname_taken' | 'solo_room' {
    if (this.state !== null) return 'game_started';
    // 혼자 놀기 대기실에는 다른 사람이 들어올 수 없다(방 코드도 화면에 없다)
    if (this.soloLobby) return 'solo_room';

    nickname = normalizeNickname(nickname);
    for (const p of this.players.values()) {
      if (p.nickname === nickname) return 'nickname_taken';
    }

    // 방을 처음 만드는 쪽(=이 방에 아직 아무도 없을 때)만 규칙을 정할 수 있다.
    const isRoomCreator = this.players.size === 0;
    if (isRoomCreator) {
      this.mode = mode === 'individual' ? 'individual' : 'team';
      // 개인전 '강화' 방 — 규칙은 혼자 놀기 카드 강화의 것(기본값 ENHANCE_SETTINGS · 체력은 정해진 값)이다
      this.enhance = this.mode === 'individual' && enhance;
      if (this.enhance) this.settings = clampEnhanceSettings(settings);
      else if (settings) this.settings = clampSettings(settings);
    }

    // 자리를 방의 종류에 맞춘다. ⚠️ 참가 화면(JoinRoomForm)은 방이 어떤 종류인지 모른 채 'A'/'B'/
    // 'spectator'를 보내므로, 개인전 방에서는 'A'·'B'·'player'를 모두 플레이어석으로 받는다.
    // 플레이어석이 가득 찼으면 튕겨 내지 않고 관전석으로 받는다(ROOM_FULL을 쓰지 않는다).
    let seat: Seat = team;
    let seatFull = false;
    if (this.mode === 'individual') {
      if (seat !== SPECTATOR) seat = PLAYER_SEAT;
    } else if (seat === PLAYER_SEAT) {
      // 자리를 고르지 않고 들어왔다 — 사람이 적은 팀으로(2026-12-04, 모두 팀 1에 몰려 시작할 수 없었다)
      seat = this.teamPlayerIds.B.length < this.teamPlayerIds.A.length ? 'B' : 'A';
    }
    if (isPlayingSeat(seat) && !this.openSeat()) {
      seat = SPECTATOR;
      seatFull = true;
    }

    // 방장은 따로 "준비"를 누르지 않는다 — 준비 버튼 대신 "게임 시작" 버튼을 쥔다.
    // 관전자도 준비할 것이 없으므로 처음부터 준비 완료로 둔다.
    this.players.set(playerId, {
      ws, playerId, memberId: this.nextMemberId(), nickname, team: seat,
      ready: isRoomCreator || !isPlayingSeat(seat), connected: true, lastChatAt: 0,
      color: seat === PLAYER_SEAT ? this.firstFreeColor() : undefined,
    });
    if (isRoomCreator) this.hostPlayerId = playerId;
    // 이전 대화를 먼저 넘겨준 뒤에 입장 안내를 방송한다 — 순서가 뒤바뀌면 새로 들어온
    // 사람이 자기 입장 메시지를 chatMessage로 한 번, chatHistory로 또 한 번 받게 된다.
    this.sendChatHistory(playerId);
    this.pushSystem(
      seatFull
        ? `플레이어석이 가득 차서(최대 ${MAX_PLAYERS}명) ${nickname} 님이 관전자로 들어왔어요`
        : isPlayingSeat(seat) ? `${nickname} 님이 들어왔어요` : `${nickname} 님이 관전자로 들어왔어요`,
    );
    this.teamPlayerIds[seat].push(playerId);
    if (seat === PLAYER_SEAT) this.squads?.sit(playerId);
    // 방을 만드는 순간 양 팀 이름을 모두 확정한다 — 방장이 상대 팀 이름을 비워뒀더라도
    // 무작위로 채운다. 예전에는 "그 팀에 실제로 참가하는 사람이 직접 고를 기회"를 남기려고
    // 비워뒀지만, 참가 화면에는 팀 이름 입력칸이 아예 없어서 그 기회는 쓰이지 못하고
    // 대기실에 "팀 2 (미정)"만 덩그러니 남았다.
    // 개인전에는 팀이 없으므로 팀 이름도 없다.
    if (this.mode === 'team') {
      if (isRoomCreator) {
        // 방장이 관전석을 골랐다면 자기 팀이 없으므로 teamName/otherTeamName이 곧
        // 팀 1(A)·팀 2(B)의 이름이다. 먼저 부른 쪽이 이름 우선권을 가지므로(겹치면
        // 나중 쪽이 무작위로 대체된다) 방장 자신의 팀부터 확정한다.
        const own: Team = isTeamSeat(seat) ? seat : 'A';
        this.assignTeamName(own, teamName);
        this.assignTeamName(own === 'A' ? 'B' : 'A', otherTeamName);
      } else if (isTeamSeat(seat)) {
        this.assignTeamName(seat, teamName);
      }
    }
    this.broadcastLobbyState();
    return 'ok';
  }

  /** 개인전 — 아직 아무도 쓰지 않는 첫 색(PLAYER_COLORS 순서, 봇 포함). 12색 > MAX_PLAYERS라 항상 하나는 남는다. */
  private firstFreeColor(): PlayerColorId {
    const used = new Set<PlayerColorId | undefined>([...this.players.values()].map(p => p.color));
    for (const b of this.bots.values()) used.add(b.color);
    return (PLAYER_COLORS.find(c => !used.has(c.id)) ?? PLAYER_COLORS[0]).id;
  }

  // ─── 혼자 놀기 대기실 · 봇 ───────────────────────────────────────────────

  /**
   * 혼자 놀기 — 대기실을 연다(2026-11-24). 개인전 방에 나 혼자(방장)와 봇 하나(보통)를 앉히고, 내가 봇을 넣고 빼며 시작한다.
   * 시연 이름 짝이면(일반 판만) 예전 혼자 놀기(팀전 컴퓨터 · 곧바로 시작)로 간다 — 시연 대본은 그 판 위에 짜여 있다.
   * true를 돌려주면 곧바로 시작하는 판이라 부르는 쪽이 roomCreated를 보낸 뒤 startSoloGame()을 부른다.
   */
  addSoloLobbyPlayer(
    ws: WebSocket,
    playerId: string,
    nickname: string,
    teamName?: string,
    settings?: Partial<GameSettings>,
    enhance = false,
  ): boolean {
    if (!enhance && isDemoRequest(nickname, teamName)) {
      this.addSoloPlayer(ws, playerId, nickname, teamName, settings, false);
      return true;
    }
    this.vsComputer = true;   // 일시정지 무제한 · 자동 재개 시계 없음 — 기다리게 할 사람이 없다
    this.soloLobby = true;
    this.mode = 'individual';
    this.enhance = enhance;
    this.settings = enhance ? clampEnhanceSettings(settings) : clampSettings(settings ?? {});
    this.players.set(playerId, {
      ws, playerId, memberId: this.nextMemberId(), nickname: normalizeNickname(nickname), team: PLAYER_SEAT,
      ready: true, connected: true, lastChatAt: 0, color: this.firstFreeColor(),
    });
    this.hostPlayerId = playerId;
    this.teamPlayerIds[PLAYER_SEAT].push(playerId);
    this.createBot(DEFAULT_BOT_LEVEL);
    this.broadcastLobbyState();
    return false;
  }

  /** 플레이어석(개인전 · 팀 1 · 팀 2, 봇 포함)이 가득 찼는가 — 관전석은 세지 않는다 */
  private seatsFull(): boolean {
    return this.teamPlayerIds[PLAYER_SEAT].length + this.teamPlayerIds.A.length + this.teamPlayerIds.B.length >= MAX_PLAYERS;
  }

  /**
   * 사람이 앉을 플레이어석을 하나 마련한다 — 가득 찼으면 봇 하나가 자리를 비운다(2026-12-31 요청: 방마다 봇이 하나 들어 있어, 친구 넷이 모이면
   * 넷째가 관전석으로 밀렸다). 팀전이면 가려는 팀(없으면 사람이 많은 팀)의 봇부터, 그중 나중에 넣은 봇부터. 비울 봇도 없으면 false.
   */
  private openSeat(squad?: SquadId): boolean {
    if (!this.seatsFull()) return true;
    const weight = (b: BotMember) => {
      const of = this.squads?.squadOf(b.botId);
      return of === undefined ? 0 : of === squad ? Infinity : this.squads!.size(of);
    };
    const bot = [...this.bots.values()].reverse().reduce<BotMember | null>((best, b) => (best && weight(best) >= weight(b) ? best : b), null);
    if (!bot) return false;
    this.dropBot(bot);
    this.pushSystem(`사람이 들어와 ${bot.nickname} 자리를 비웠어요`);
    return true;
  }

  private createBot(level: BotLevel, squad?: SquadId): BotMember {
    const bot = this.bots.create(level, this.nextMemberId(), this.firstFreeColor(), [...this.players.values()].map(p => p.nickname));
    this.teamPlayerIds[PLAYER_SEAT].push(bot.botId);
    this.squads?.sit(bot.botId, squad);
    return bot;
  }

  /** 봇 넣기 — 개인전 대기실의 방장만, 플레이어석이 남아 있을 때만(팀전 봇은 아직 없다) */
  addBot(playerId: string, level?: BotLevel, squad?: SquadId): void {
    if (this.mode !== 'individual' || !this.requireHost(playerId)) return;
    if (this.seatsFull()) {
      this.sendTo(playerId, { type: 'error', code: 'ROOM_FULL', message: `플레이어석이 가득 찼어요(최대 ${MAX_PLAYERS}명).` });
      return;
    }
    if (this.squads && squad !== undefined && (!this.squads.open.includes(squad) || this.squads.size(squad) >= SQUAD_SIZE_MAX)) {
      this.sendTo(playerId, { type: 'error', code: 'ROOM_FULL', message: `한 팀은 최대 ${SQUAD_SIZE_MAX}명까지예요.` });
      return;
    }
    const bot = this.createBot(isBotLevel(level) ? level : DEFAULT_BOT_LEVEL, squad);
    this.pushSystem(`${bot.nickname}(${BOT_LEVEL_LABEL[bot.level]})을 넣었어요`);
    this.broadcastLobbyState();
  }

  /** 봇 난이도 바꾸기 */
  setBotLevel(playerId: string, targetMemberId: string, level: BotLevel): void {
    if (!this.requireHost(playerId) || !isBotLevel(level)) return;
    const bot = this.bots.byMemberId(targetMemberId);
    if (!bot || bot.level === level) return;
    bot.level = level;
    this.broadcastLobbyState();
  }

  /**
   * 방의 종류 바꾸기 — 개인전 ↔ 팀전(2026-12-04 통합 설정창, 방장만 · 시작 전만). 방을 새로 만들지 않으므로 이미 보낸 코드 · 링크가 그대로 통한다.
   * 일반전 팀전은 사람끼리라 봇이 빠지고, 사람은 앉은 순서대로 두 팀에 번갈아 앉는다. 강화전은 setSquadPlay로 간다(봇도 그대로).
   */
  setRoomMode(playerId: string, mode: GameMode): void {
    if (!this.requireHost(playerId) || this.soloLobby) return;
    if (mode !== 'individual' && mode !== 'team') return;
    if (this.enhance) { this.setSquadPlay(mode === 'team'); return; }
    if (mode === this.mode) return;
    const seated = [...Object.entries(this.teamPlayerIds)]
      .filter(([seat]) => seat !== SPECTATOR)
      .flatMap(([, ids]) => ids)
      .map(id => this.players.get(id))
      .filter((p): p is PlayerConnection => p !== undefined);
    this.bots.clear();
    this.teamPlayerIds.A = [];
    this.teamPlayerIds.B = [];
    this.teamPlayerIds[PLAYER_SEAT] = [];
    this.mode = mode;
    for (const p of seated) p.color = undefined;
    seated.forEach((p, i) => {
      const seat: Seat = mode === 'team' ? (i % 2 === 0 ? 'A' : 'B') : PLAYER_SEAT;
      p.team = seat;
      if (seat === PLAYER_SEAT) p.color = this.firstFreeColor();
      this.teamPlayerIds[seat].push(p.playerId);
    });
    if (mode === 'team') {
      this.assignTeamName('A');
      this.assignTeamName('B');
    } else if (this.players.size === 1 && seated.length === 1) {
      this.createBot(DEFAULT_BOT_LEVEL); // 혼자면 곧바로 시작할 수 있게
    }
    this.pushSystem(mode === 'team' ? '팀전 방으로 바꿨어요(봇은 빠져요)' : '개인전 방으로 바꿨어요');
    this.broadcastLobbyState();
  }

  /** 강화전의 개인전 ↔ 팀전 — 자리 · 봇 · 색은 그대로이고 팀만 얹거나 걷는다. 앉은 순서대로 두 팀에 번갈아 앉는다(docs/TEAM_ENHANCE_ROADMAP.md §7) */
  private setSquadPlay(on: boolean): void {
    if (on === (this.squads !== null)) return;
    this.squads = on ? new SquadSeats() : null;
    this.settings = clampEnhanceSettings(this.settings, on); // 체력이 팀전과 개인전이 다르다(SQUAD_TARGET_SCORE)
    for (const id of this.teamPlayerIds[PLAYER_SEAT]) this.squads?.sit(id);
    this.pushSystem(on ? '팀전 방으로 바꿨어요' : '개인전 방으로 바꿨어요');
    this.broadcastLobbyState();
  }

  /** 대기실에서 자기 이름 바꾸기 — 방이 먼저 만들어지고 이름을 그 안에서 정한다(2026-12-04). 비우면 무작위 */
  setNickname(playerId: string, nickname: string): void {
    const p = this.players.get(playerId);
    if (!p || this.started) return;
    const next = normalizeNickname(nickname);
    if (next === p.nickname) return;
    const taken = [...this.players.values()].some(q => q !== p && q.nickname === next) || [...this.bots.values()].some(b => b.nickname === next);
    if (taken) {
      this.sendTo(playerId, { type: 'error', code: 'NICKNAME_TAKEN', message: '이미 사용 중인 닉네임입니다.' });
      return;
    }
    this.pushSystem(`${p.nickname} 님이 이름을 ${next}(으)로 바꿨어요`);
    p.nickname = next;
    this.broadcastLobbyState();
  }

  /**
   * 시연 — 통합 설정창에는 혼자 놀기 폼이 없으므로(2026-12-04), **일반전 팀전 방에 방장 혼자** 이름 짝을 맞춰 두고 시작을 누르면 켜진다
   * (docs/DEMO_MODE.md). 판은 예전 혼자 놀기(팀전 컴퓨터)와 같다 — 시연 대본이 그 판 위에 짜여 있다. 켜졌으면 true.
   */
  private startDemoIfRequested(playerId: string): boolean {
    const p = this.players.get(playerId);
    if (!p || this.mode !== 'team' || this.enhance || this.players.size !== 1 || !isTeamSeat(p.team)) return false;
    const teamName = this.teamNames[p.team];
    if (!isDemoRequest(p.nickname, teamName ?? undefined)) return false;
    this.vsComputer = true;
    this.demo = new DemoDirector();
    this.settings = clampSettings({ ...this.settings, ...DEMO_SETTINGS });
    p.team = 'A';
    this.teamPlayerIds.A = [playerId];
    this.teamPlayerIds.B = [CPU_PLAYER_ID];
    this.teamNames = { A: teamName, B: CPU_TEAM_NAME };
    this.broadcastLobbyState(); // 게임 화면이 내 팀을 대기실 목록에서 읽는다
    this.tryStartGame();
    return true;
  }

  /** 봇 빼기 — kickPlayer가 봇의 memberId를 받으면 여기로 온다 */
  private removeBot(bot: BotMember): void {
    this.dropBot(bot);
    this.pushSystem(`${bot.nickname}을 뺐어요`);
    this.broadcastLobbyState();
  }

  /** 봇을 명단 · 자리 · 팀에서 지운다(알림은 부르는 쪽) */
  private dropBot(bot: BotMember): void {
    this.bots.delete(bot.botId);
    const seat = this.teamPlayerIds[PLAYER_SEAT];
    const idx = seat.indexOf(bot.botId);
    if (idx !== -1) seat.splice(idx, 1);
    this.squads?.leave(bot.botId);
  }

  /** 그 편을 봇이 두는가 — 옛 혼자 놀기(팀전 컴퓨터)는 B, 개인전은 그 편의 자리 주인이 봇인지 */
  private isBotSide(side: SideId): boolean {
    if (this.mode === 'individual') {
      const id = this.sidePlayerIds?.[side]?.[0];
      return id !== undefined && this.bots.has(id);
    }
    return this.vsComputer && side === 'B';
  }

  /** 그 편을 두는 봇의 난이도 — 옛 혼자 놀기 컴퓨터는 보통 */
  private botLevelOf(side: SideId): BotLevel {
    const id = this.sidePlayerIds?.[side]?.[0];
    return (id !== undefined ? this.bots.get(id)?.level : undefined) ?? 'normal';
  }

  /** 지금 봇이 두어야 하는 편 — 도토리 카드 고르기(모두 동시)면 아직 안 고른 봇 하나, 아니면 차례인 편이 봇일 때 */
  private botSideNow(): SideId | null {
    const state = this.state;
    if (!state || state.phase !== 'playing') return null;
    const offer = state.enhance?.acorn?.offer;
    if (offer) {
      for (const side of Object.keys(offer.picked)) {
        if (offer.picked[side] === null && this.isBotSide(side)) return side;
      }
      return null;
    }
    const waiting = state.pendingChoice ?? state.activeTeam;
    return this.isBotSide(waiting) ? waiting : null;
  }

  /** 개인전 대기실에서 색을 고른다. 남이 쓰는 색이면 COLOR_TAKEN, 게임이 시작된 뒤에는 무시. */
  selectColor(playerId: string, color: PlayerColorId): void {
    if (this.started || this.mode !== 'individual') return;
    const p = this.players.get(playerId);
    if (!p || p.team !== PLAYER_SEAT) return;
    if (!PLAYER_COLORS.some(c => c.id === color)) return;
    if (p.color === color) return;
    const owner = [...this.players.values()].find(q => q.color === color && q.playerId !== playerId)
      ?? [...this.bots.values()].find(b => b.color === color);
    if (owner) {
      this.sendTo(playerId, { type: 'error', code: 'COLOR_TAKEN', message: `${owner.nickname} 님이 쓰고 있는 색이에요.` });
      return;
    }
    p.color = color;
    this.broadcastLobbyState();
  }

  private nextMemberId(): string {
    this.memberIdSeq += 1;
    return `m${this.memberIdSeq}`;
  }

  /**
   * 싱글 모드 — 사람은 A팀에 앉히고 B팀은 컴퓨터(랜덤 클릭)로 채운다.
   *
   * ⚠️ **여기서 게임을 시작하지 않는다.** 시작은 부르는 쪽이 startSoloGame()으로
   * 따로 한다 — 그래야 그 사이에 roomCreated(내 방 코드와 playerId)를 먼저 보낼 수
   * 있다. 예전에는 이 함수가 곧바로 시작해 gameStart가 roomCreated보다 **먼저**
   * 도착했는데, 그러면 "방에 새로 들어왔으니 옛 게임 상태를 비운다"는 클라이언트
   * 규칙이 방금 받은 새 게임을 지워버려 혼자 놀기가 로비에서 한 발짝도 못 나간다.
   */
  addSoloPlayer(
    ws: WebSocket,
    playerId: string,
    nickname: string,
    teamName?: string,
    settings?: Partial<GameSettings>,
    // 혼자 놀기 '카드 강화'(shared/enhance.ts) — 자리·화면은 혼자 놀기 그대로, 규칙만 강화 판
    enhance = false,
  ): void {
    this.vsComputer = true;
    // ⚠️ 시연 판정은 **여기 안에서** 한다 — 부르는 쪽(gameServer)이 시연을 알 필요가 없다.
    //    이름은 그대로 쓴다(둘 다 12자 제한 안이라 정규화를 그냥 통과한다).
    // 카드 강화 판은 시연 이름 짝이 들어와도 시연이 아니다(시연 대본은 일반 규칙 위에 짜여 있다) — 그래서 먼저 가른다.
    if (enhance) {
      this.enhance = true;
      this.settings = clampEnhanceSettings(settings);
    } else if (isDemoRequest(nickname, teamName)) {
      this.demo = new DemoDirector();
      // 시연 규칙은 진행자가 로비에 무엇을 넣었든 프리셋으로 덮어쓴다 — 이유 셋(선공·
      // 체력·축제 턴)은 demo/script.ts의 DEMO_SETTINGS 주석에 있다. clampSettings를
      // 그대로 통과시키는 것이 중요하다(우회로를 뚫으면 일반 방에도 같은 구멍이 남는다).
      this.settings = clampSettings({ ...settings, ...DEMO_SETTINGS });
    } else if (settings) {
      this.settings = clampSettings(settings);
    }
    this.players.set(playerId, {
      ws, playerId, memberId: this.nextMemberId(), nickname: normalizeNickname(nickname), team: 'A',
      ready: true, connected: true, lastChatAt: 0,
    });
    this.hostPlayerId = playerId;
    this.teamPlayerIds.A.push(playerId);
    this.teamPlayerIds.B.push(CPU_PLAYER_ID);
    this.assignTeamName('A', teamName);
    this.teamNames.B = CPU_TEAM_NAME;
  }

  /** 싱글 모드 시작 — addSoloPlayer로 자리를 만들고 roomCreated를 보낸 뒤에 부른다. */
  startSoloGame(): void {
    this.tryStartGame();
  }

  setReady(playerId: string, ready = true): void {
    const p = this.players.get(playerId);
    if (!p || this.started) return;
    // 방장은 준비 상태를 내릴 수 없다(시작 버튼을 쥔 쪽이라 준비 개념 자체가 없다).
    if (this.isHost(playerId)) return;
    // 관전자도 마찬가지 — 준비를 내릴 수 있으면 게임에 나서지도 않는 사람이 시작을 막는다.
    if (!isPlayingSeat(p.team)) return;
    p.ready = ready;
    this.broadcastLobbyState();
  }

  // ─── 방장 명령 ───────────────────────────────────────────────────────────

  /**
   * 참가자를 다른 자리(팀 1/팀 2/관전석)로 옮긴다. 방장은 누구든, 그 외에는 자기
   * 자신만 옮길 수 있다.
   */
  movePlayer(playerId: string, targetMemberId: string, team: Seat, squad?: SquadId): void {
    if (this.started) {
      this.sendTo(playerId, { type: 'error', code: 'GAME_ALREADY_STARTED', message: '이미 게임이 시작되어 자리를 바꿀 수 없습니다.' });
      return;
    }
    if (this.squads && squad !== undefined && this.moveSquad(playerId, targetMemberId, squad)) return;
    const target = this.findByMemberId(targetMemberId);
    if (!target) {
      this.sendTo(playerId, { type: 'error', code: 'PLAYER_NOT_FOUND', message: '대상 참가자를 찾을 수 없습니다.' });
      return;
    }
    if (target.playerId !== playerId && !this.isHost(playerId)) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_HOST', message: '다른 참가자의 자리는 방장만 바꿀 수 있습니다.' });
      return;
    }
    // 방의 종류에 맞는 자리로 바로잡는다(개인전은 플레이어석·관전석, 팀전은 A·B·관전석).
    if (this.mode === 'individual') {
      if (team !== SPECTATOR) team = PLAYER_SEAT;
    } else if (team === PLAYER_SEAT) {
      return;
    }
    if (target.team === team) return;
    if (isPlayingSeat(team) && !isPlayingSeat(target.team) && !this.openSeat(squad)) {
      this.sendTo(playerId, { type: 'error', code: 'ROOM_FULL', message: `플레이어석이 가득 찼어요(최대 ${MAX_PLAYERS}명).` });
      return;
    }

    const prevSeat = target.team;
    const from = this.teamPlayerIds[prevSeat];
    const idx = from.indexOf(target.playerId);
    if (idx !== -1) from.splice(idx, 1);
    target.team = team;
    this.teamPlayerIds[team].push(target.playerId);
    if (team !== PLAYER_SEAT) this.squads?.leave(target.playerId);
    else if (this.squads && !this.squads.sit(target.playerId, squad)) this.squads.sit(target.playerId); // 없는 팀이면 가장 적은 팀
    // 개인전 — 플레이어석에 앉으면 비어 있는 첫 색을 받고, 관전석으로 가면 색을 돌려놓는다.
    if (team === PLAYER_SEAT) target.color = target.color ?? this.firstFreeColor();
    else target.color = undefined;
    // 관전석에 앉으면 준비할 것이 없으므로 준비 완료, 관전석에서 팀으로 나오면 이제부터
    // 실제로 뛰는 사람이므로 다시 준비를 눌러야 한다. 팀↔팀 이동은 예전 그대로 준비
    // 상태를 건드리지 않고, 방장은 애초에 준비 개념이 없어 어느 경우든 제외한다.
    if (!this.isHost(target.playerId) && isPlayingSeat(prevSeat) !== isPlayingSeat(team)) {
      target.ready = !isPlayingSeat(team);
    }
    // 팀 이름은 방을 만드는 순간 양쪽 다 정해지므로(addPlayer) 여기서 손댈 것이 없다.
    const where = team === PLAYER_SEAT
      ? '플레이어석으로'
      : isPlayingSeat(team) ? `${this.teamLabel(team)} 팀으로` : '관전석으로';
    this.pushSystem(
      target.playerId === playerId
        ? `${target.nickname} 님이 ${where} 옮겼어요`
        : `방장이 ${target.nickname} 님을 ${where} 옮겼어요`,
    );
    this.broadcastLobbyState();
  }

  /** 강화전 팀전 — 이미 플레이어석에 앉은 사람 · 봇의 팀을 옮긴다(방장은 누구든, 그 밖에는 자기만). 관전석에서 들어오는 길이면 false */
  private moveSquad(playerId: string, targetMemberId: string, squad: SquadId): boolean {
    const target = this.findByMemberId(targetMemberId);
    const bot = this.bots.byMemberId(targetMemberId);
    const id = bot?.botId ?? (target?.team === PLAYER_SEAT ? target.playerId : undefined);
    if (id === undefined) return false;
    if (id !== playerId && !this.isHost(playerId)) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_HOST', message: '다른 참가자의 자리는 방장만 바꿀 수 있습니다.' });
    } else if (this.squads!.sit(id, squad)) {
      this.broadcastLobbyState();
    }
    return true;
  }

  /** 참가자를 방에서 내보낸다. 대상에게는 kicked를 보내 클라이언트가 홈으로 돌아가게 한다. */
  kickPlayer(playerId: string, targetMemberId: string): void {
    if (!this.requireHost(playerId)) return;
    const bot = this.bots.byMemberId(targetMemberId);
    if (bot) { this.removeBot(bot); return; }
    const target = this.findByMemberId(targetMemberId);
    if (!target) {
      this.sendTo(playerId, { type: 'error', code: 'PLAYER_NOT_FOUND', message: '대상 참가자를 찾을 수 없습니다.' });
      return;
    }
    if (target.playerId === playerId) return; // 방장은 자기 자신을 추방할 수 없다

    this.sendTo(target.playerId, { type: 'kicked', message: '방장이 당신을 방에서 내보냈습니다.' });
    this.removePlayer(target.playerId, 'kicked');
  }

  /** 방장 자리를 다른 참가자에게 넘긴다. 넘긴 사람은 일반 참가자(준비 완료 상태)가 된다. */
  transferHost(playerId: string, targetMemberId: string): void {
    if (!this.requireHost(playerId)) return;
    const target = this.findByMemberId(targetMemberId);
    if (!target) {
      this.sendTo(playerId, { type: 'error', code: 'PLAYER_NOT_FOUND', message: '대상 참가자를 찾을 수 없습니다.' });
      return;
    }
    if (target.playerId === playerId) return;

    const prev = this.players.get(playerId);
    if (prev) prev.ready = true; // 방장에서 내려온 사람은 이미 참가 의사를 밝힌 상태로 둔다
    this.hostPlayerId = target.playerId;
    target.ready = true;
    this.pushSystem(`이제 ${target.nickname} 님이 방장이에요`);
    this.broadcastLobbyState();
  }

  /** 팀 이름 변경 — 무작위로 배정됐던 이름도 게임 시작 전이면 방장이 다시 지을 수 있다. */
  setTeamName(playerId: string, team: Team, name: string): void {
    if (!this.requireHost(playerId)) return;
    if (this.mode === 'individual') return; // 개인전에는 팀이 없다
    const other = this.teamNames[team === 'A' ? 'B' : 'A'];
    const trimmed = name.trim().slice(0, TEAM_NAME_MAX_LEN);
    if (!trimmed) {
      // 빈 이름은 "다시 무작위로"로 취급한다 — 이름 없는 팀을 남기지 않는다.
      const next = randomTeamName(other);
      this.pushSystem(`${this.teamLabel(team)} 팀 이름이 "${next}"(으)로 다시 정해졌어요`);
      this.teamNames[team] = next;
      this.broadcastLobbyState();
      return;
    }
    if (trimmed === other) {
      this.sendTo(playerId, { type: 'error', code: 'TEAM_NAME_TAKEN', message: '상대 팀과 같은 이름은 쓸 수 없습니다.' });
      return;
    }
    // 안내문에는 바뀌기 "전" 이름을 써야 어느 팀 얘기인지 알아볼 수 있다.
    this.pushSystem(`${this.teamLabel(team)} 팀 이름이 "${trimmed}"(으)로 바뀌었어요`);
    this.teamNames[team] = trimmed;
    this.broadcastLobbyState();
  }

  /** 게임 규칙 변경 — 로비에서만 가능하고, 게임이 시작되면 state.settings로 굳는다. */
  updateSettings(playerId: string, settings: Partial<GameSettings>): void {
    if (!this.requireHost(playerId)) return;
    const next = { ...this.settings, ...settings };
    // 강화 방의 체력은 고르지 않는다 — 무엇을 보내도 정해진 값으로 덮어쓴다
    this.settings = this.enhance ? clampEnhanceSettings(next, this.squads !== null) : clampSettings(next);
    this.pushSystem('방장이 게임 규칙을 바꿨어요');
    this.broadcastLobbyState();
  }

  /** 방장이 누르는 시작 버튼. 조건을 못 채우면 이유를 방장에게만 알려준다. */
  startGame(playerId: string): void {
    if (!this.requireHost(playerId)) return;
    if (this.startDemoIfRequested(playerId)) return;
    const blocked = this.startBlockReason();
    if (blocked) {
      this.sendTo(playerId, { type: 'error', code: 'CANNOT_START', message: blocked });
      return;
    }
    this.tryStartGame();
  }

  /** 지금 게임을 시작할 수 없는 이유(없으면 null). */
  private startBlockReason(): string | null {
    const all = [...this.players.values()];
    if (this.mode === 'individual') {
      const count = this.teamPlayerIds[PLAYER_SEAT].length;
      if (count < INDIVIDUAL_MIN_PLAYERS) {
        return `개인전은 플레이어가 ${INDIVIDUAL_MIN_PLAYERS}명 이상 있어야 합니다(관전자는 인원에 들어가지 않아요).`;
      }
      const squadBlock = this.squadBlockReason();
      if (squadBlock) return squadBlock;
      if (!all.every(p => p.ready)) return '아직 준비하지 않은 참가자가 있습니다.';
      return null;
    }
    // 인원수는 관전자를 빼고 센다 — 양 팀에 한 명씩만 있으면 그것으로 충분하고,
    // 관전자만 잔뜩 있어도 게임은 시작될 수 없다(아래 조건이 그대로 걸러낸다).
    if (this.teamPlayerIds.A.length === 0 || this.teamPlayerIds.B.length === 0) {
      return '양 팀에 각각 한 명 이상 있어야 합니다(관전자는 인원에 들어가지 않아요).';
    }
    if (!all.every(p => p.ready)) return '아직 준비하지 않은 참가자가 있습니다.';
    // setTeamName이 겹치는 이름을 이미 막지만, 게임에 들어가고 나면 두 팀을 구분할 방법이
    // 이름밖에 없으므로 시작 직전에 한 번 더 확인한다.
    if (this.teamNames.A !== null && this.teamNames.A === this.teamNames.B) {
      return '양 팀의 이름이 같아 시작할 수 없습니다. 한쪽 이름을 바꿔주세요.';
    }
    return null;
  }

  /** 강화전 팀전 — 팀 인원이 모두 같아야 시작한다(한 명짜리 팀도 된다) */
  private squadBlockReason(): string | null {
    if (!this.squads) return null;
    const sizes = this.squads.open.map(id => this.squads!.size(id));
    if (sizes.includes(0)) return '두 팀에 각각 한 명 이상 있어야 해요.';
    if (new Set(sizes).size > 1) return '팀 인원을 같게 맞춰 주세요.';
    return null;
  }

  /**
   * 로비에서 플레이어를 완전히 제거하고(팀 목록 포함) 필요하면 방장을 넘긴다.
   * reason은 채팅창 안내 문구만 가른다 — 'left'는 자진 퇴장·연결 끊김, 'kicked'는 추방.
   */
  private removePlayer(playerId: string, reason: 'left' | 'kicked'): void {
    clearTimeout(this.lobbyDropTimers.get(playerId));
    this.lobbyDropTimers.delete(playerId);
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    const idx = this.teamPlayerIds[p.team].indexOf(playerId);
    if (idx !== -1) this.teamPlayerIds[p.team].splice(idx, 1);
    this.squads?.leave(playerId);

    this.pushSystem(
      reason === 'kicked'
        ? `방장이 ${p.nickname} 님을 내보냈어요`
        : `${p.nickname} 님이 나갔어요`,
    );

    if (this.hostPlayerId === playerId) {
      // 방장이 빠지면 남아 있는 사람 중 가장 먼저 들어온 사람이 이어받는다 — 안 그러면
      // 아무도 시작 버튼을 누를 수 없어 방이 통째로 멈춘다.
      const next = this.players.values().next().value as PlayerConnection | undefined;
      this.hostPlayerId = next?.playerId ?? null;
      if (next) {
        next.ready = true;
        this.pushSystem(`방장이 나가서 ${next.nickname} 님이 방장이 되었어요`);
      }
    }

    if (this.players.size === 0) {
      this.onEmpty();
      return;
    }
    this.broadcastLobbyState();
  }

  /**
   * 대기실에서 스스로 나가기 — 연결은 유지한 채 방에서만 빠진다.
   * 실제로 나갔을 때만 true. 게임이 이미 시작됐다면 나가지 않는다(false) — 호출한 쪽이
   * 이 값을 보고 연결의 방 정보를 지우므로, 여기서 거짓말을 하면 게임 중인 플레이어의
   * 조작이 통째로 먹통이 된다.
   */
  leaveRoom(playerId: string): boolean {
    if (this.started) return false;
    if (!this.players.has(playerId)) return false;
    this.sendTo(playerId, { type: 'leftRoom' });
    this.removePlayer(playerId, 'left');
    return true;
  }

  private tryStartGame(): void {
    const all = [...this.players.values()];
    if (!all.every(p => p.ready)) return;
    if (this.mode === 'individual') {
      this.startIndividualGame();
      return;
    }
    // 양 팀이 한 명씩만 차 있으면 시작할 수 있다 — 관전자 수는 여기에 영향을 주지 않는다.
    if (this.teamPlayerIds.A.length === 0 || this.teamPlayerIds.B.length === 0) return;

    const nickA = this.teamPlayerIds.A.map(id => this.players.get(id)?.nickname ?? CPU_NICKNAME);
    const nickB = this.teamPlayerIds.B.map(id => this.players.get(id)?.nickname ?? CPU_NICKNAME);
    this.state = this.enhance
      ? initEnhanceGame(nickA, nickB, Math.random, this.settings)
      : initGame(nickA, nickB, Math.random, this.settings);
    // ⚠️ 시연은 **빈 보드에서** 시작한다 — initGame이 깔아 둔 시작 공유 카드 2장을
    //    그대로 두면 대본의 짝수 계산이 통째로 어긋난다(director.start의 주석 참고).
    this.demo?.start(this.state);
    this.assignTeamName('A');
    this.assignTeamName('B');

    this.resetTimer();
    const clientState = this.snapshot();
    this.broadcast({ type: 'gameStart', state: clientState });
    this.computer.schedule();
  }

  /**
   * 개인전 시작 — 플레이어석에 앉은 순서대로 'p1'…'pN'을 붙여 한 사람이 한 편이 되게 한다.
   * 차례 순서는 엔진이 시작할 때 한 번 섞는다(initIndividualGame).
   */
  private startIndividualGame(): void {
    // 봇도 자리 주인이다(봇 방) — 사람과 같은 모양으로 맞춘다
    type Seated = { playerId: string; nickname: string; color?: PlayerColorId };
    const seated = this.teamPlayerIds[PLAYER_SEAT]
      .map((id): Seated | undefined => {
        const b = this.bots.get(id);
        return b ? { playerId: b.botId, nickname: b.nickname, color: b.color } : this.players.get(id);
      })
      .filter((p): p is Seated => p !== undefined);
    if (seated.length < INDIVIDUAL_MIN_PLAYERS || seated.length > MAX_PLAYERS) return;

    const sides = seated.map((p, i) => ({
      side: `p${i + 1}`,
      nickname: p.nickname,
      color: p.color ?? this.firstFreeColor(),
      ...(this.squads ? { squad: this.squads.squadOf(p.playerId) } : {}),
    }));
    // 사람이 나 하나뿐이면 혼자 놀기다 — 일시정지 무제한 · 끊겨도 멈춘 채로(기다리게 할 사람이 없다). 둘부터는 여느 개인전처럼 묻는다.
    this.vsComputer = this.players.size === 1;
    this.state = initIndividualGame(sides, Math.random, this.settings, this.enhance);
    this.pause.start(sides.map(s => s.side));
    this.sidePlayerIds = {};
    this.playerSide.clear();
    sides.forEach((s, i) => {
      this.sidePlayerIds![s.side] = [seated[i].playerId];
      this.playerSide.set(seated[i].playerId, s.side);
    });

    if (this.squads) this.rouletteUntil = Date.now() + ORDER_ROULETTE_MS;
    this.resetTimer();
    this.broadcast({ type: 'gameStart', state: this.snapshot() });
    // 봇 방 — 첫 차례(또는 첫 도토리 카드 고르기)가 봇이면 곧바로 생각을 시작한다
    this.computer.schedule();
  }

  /** 이 연결이 게임에서 맡은 편 — 팀전은 앉은 팀, 개인전은 시작할 때 붙은 'p1'… 관전자는 null. */
  private sideOf(p: PlayerConnection): SideId | null {
    if (this.mode === 'individual') return this.playerSide.get(p.playerId) ?? null;
    return isTeamSeat(p.team) ? p.team : null;
  }

  /** 그 편에 속한 사람들의 playerId. 팀전은 팀 목록이고, 개인전은 한 사람이다. */
  private playerIdsOfSide(side: SideId): string[] {
    if (this.sidePlayerIds) return this.sidePlayerIds[side] ?? [];
    return (this.teamPlayerIds as Record<string, string[]>)[side] ?? [];
  }

  /**
   * 지금 방 상태를 클라이언트용으로 직렬화한다. 이 방의 **모든** 상태 전송(gameStart ·
   * gameSnapshot · actionResult · pauseState)이 이 한 곳을 지나므로, 일시정지처럼
   * 엔진 밖에 있는 상태를 새로 실어야 할 때 빠뜨릴 자리가 없다.
   *
   * ⚠️ 멈춰 있을 때는 turnDeadline이 아니라 **보관해둔 남은 시간**으로 데드라인을 다시
   * 만든다 — 멈추는 순간 turnDeadline은 이미 쓸모없는 과거 시각이고, 그대로 보내면
   * 화면의 게이지가 0에 붙은 채 얼어붙는다(재개하면 제 시간이 돌아오는데도).
   */
  private snapshot() {
    if (!this.state) throw new Error('게임이 시작되지 않은 방에서 snapshot을 만들 수 없습니다.');
    const { deadline, totalMs } = this.pause.paused ? this.pause.clock() : this.turnTimer;
    const snap = serializeState(this.state, deadline, totalMs, this.finalTeamNames(), this.sidePlayerIds ?? this.teamPlayerIds, this.pause.view());
    // ⚠️ 재접속(gameSnapshot)도 이 경로를 쓴다 — 여기서 빠뜨리면 시연 중 F5를 눌렀을 때
    //    화면만 평범한 게임으로 돌아가 장소가 전부 열린다.
    if (this.demo) snap.demo = this.demo.view();
    // 마지막 actionResult의 번호 — 화면이 그 연출을 다 보이면 이 번호로 settled를 보낸다(재접속 · 시작은 곧바로)
    snap.settleSeq = this.settle.seq;
    const spin = this.rouletteMs();
    if (spin > 0) snap.orderRouletteMs = spin;
    return snap;
  }

  private rouletteMs(): number {
    return Math.max(0, this.rouletteUntil - Date.now());
  }

  private finalTeamNames(): Record<SideId, string> {
    // 개인전에는 팀 이름이 없다 — 편마다 그 사람의 닉네임이 이름 자리에 들어간다.
    if (this.state?.mode === 'individual') {
      const names: Record<SideId, string> = {};
      for (const side of this.state.turnOrder) names[side] = this.state.teams[side].members[0] ?? side;
      return names;
    }
    return {
      A: this.teamNames.A ?? 'A팀',
      B: this.teamNames.B ?? 'B팀',
    };
  }

  // ─── 게임 진행 ───────────────────────────────────────────────────────────

  /** 지금 결정을 내려야 하는 팀의 "대표 플레이어"(현재 activePlayerIndex)의 id. */
  private expectedPlayerId(team: SideId): string | undefined {
    if (!this.state) return undefined;
    return this.playerIdsOfSide(team)[this.state.activePlayerIndex];
  }

  /**
   * 관전자의 게임 조작은 애초에 성립하지 않는다. 아래 expectedPlayerId 비교만으로도
   * (관전자의 playerId는 A/B 어느 목록에도 없으므로) 걸러지지만, 그러면 "지금은 당신의
   * 차례가 아닙니다"라는 엉뚱한 안내가 나가므로 이유를 정확히 알려준다.
   */
  private rejectIfSpectator(playerId: string): boolean {
    const p = this.players.get(playerId);
    if (!p || isPlayingSeat(p.team)) return false;
    this.sendTo(playerId, { type: 'error', code: 'NOT_YOUR_TURN', message: '관전자는 게임에 참여할 수 없습니다.' });
    return true;
  }

  /**
   * 멈춰 있는 동안의 조작은 전부 거부한다. 화면이 이미 덮여 있어 실제로는 누를 수
   * 없지만, 멈추기 직전에 떠난 클릭이 늦게 도착하거나 직접 만든 클라이언트가 보내는
   * 경우가 있다 — 그걸 받아주면 멈춘 채로 판이 흘러가 버린다.
   */
  private rejectIfPaused(playerId: string): boolean {
    if (this.rouletteMs() > 0) {
      this.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '차례 순서를 정하는 중입니다.' });
      return true;
    }
    if (!this.pause.paused) return false;
    this.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '게임이 일시정지 중입니다.' });
    return true;
  }

  /** 도토리 카드를 고르는 동안은 장소 · 기술 · 턴 마치기를 받지 않는다(판이 멈춰 있다) */
  private rejectIfAcorn(playerId: string): boolean {
    if (!this.state || !acornOfferOpen(this.state)) return false;
    this.sendTo(playerId, { type: 'error', code: 'NO_PENDING_CHOICE', message: '도토리 카드를 고르는 중입니다.' });
    return true;
  }

  /**
   * 도토리 축제 — 후보 셋 중 하나를 고른다. 판에 남은 사람이 저마다 고르고, 모두 고르면 판이 다시 흐른다.
   * 고르기가 아직 열려 있으면 타이머(15초 — resetTimer)는 그대로 둔다. 닫히면 다음 차례의 타이머를 새로 건다.
   */
  handlePickAcorn(playerId: string, id: string, choice?: SquadChoice): void {
    if (this.rejectIfSpectator(playerId)) return;
    if (this.rejectIfPaused(playerId)) return;
    const p = this.players.get(playerId);
    if (!this.state || !p || !acornOfferOpen(this.state)) return;
    const side = this.state.mode === 'individual' ? this.playerSide.get(playerId) : (p.team === 'A' || p.team === 'B' ? p.team : undefined);
    if (side === undefined) return;
    const { state, events } = processAcornPick(this.state, side, id, Math.random, choice);
    if (events.length === 0) {
      this.sendTo(playerId, { type: 'error', code: 'CARD_NOT_AVAILABLE', message: '고를 수 없는 도토리 카드입니다.' });
      return;
    }
    this.applyAction(state, events, acornOfferOpen(state));
  }

  /** 도토리 카드 리롤 — 그 칸의 후보를 다시 뽑는다. 타이머는 건드리지 않는다(고르는 15초 안에서 쓴다). */
  handleRerollAcorn(playerId: string, slot: number): void {
    if (this.rejectIfSpectator(playerId)) return;
    if (this.rejectIfPaused(playerId)) return;
    const p = this.players.get(playerId);
    if (!this.state || !p || !acornOfferOpen(this.state)) return;
    const side = this.state.mode === 'individual' ? this.playerSide.get(playerId) : (p.team === 'A' || p.team === 'B' ? p.team : undefined);
    if (side === undefined) return;
    const { events } = processAcornReroll(this.state, side, slot);
    if (events.length === 0) {
      this.sendTo(playerId, { type: 'error', code: 'CARD_NOT_AVAILABLE', message: '이 카드는 더 리롤할 수 없습니다.' });
      return;
    }
    this.broadcastResult(events);
  }

  /**
   * 스킬 트리 — 후보 하나를 고른다. 남의 차례에도, 도토리 카드를 고르는 중에도, 연출이 도는 중에도 받는다.
   * level · left가 지금 펼쳐진 것과 다르면 조용히 버린다(두 번 누름 — 고른 즉시 다음 후보가 펼쳐진다).
   */
  handlePickGrowth(playerId: string, animal: Animal, id: TreeCardId, level: number, left: number): void {
    const found = this.growthCardOf(playerId, animal);
    if (!found || found.card.offer?.left !== left || found.card.queue[0]?.level !== level) return;
    this.sendGrowth(processGrowthPick(this.state!, found.side, animal, id).events);
  }

  /** 스킬 트리의 토큰 하나를 쓴다 — tokens가 지금 가진 수와 다르면 버린다(두 번 누름) */
  handleSpendToken(playerId: string, animal: Animal, use: 'reroll' | 'boost', tokens: number): void {
    const found = this.growthCardOf(playerId, animal);
    if (!found || found.card.tokens !== tokens) return;
    this.sendGrowth(processGrowthToken(this.state!, found.side, animal, use).events);
  }

  /** 이 사람이 지금 손댈 수 있는 카드 — 관전자 · 멈춘 판 · 강화 판이 아니면 없다 */
  private growthCardOf(playerId: string, animal: Animal): { side: SideId; card: TreeCard } | null {
    if (this.rejectIfSpectator(playerId) || this.rejectIfPaused(playerId)) return null;
    const p = this.players.get(playerId);
    const side = p ? this.sideOf(p) : null;
    const cards = side === null ? undefined : this.state?.enhance?.tree[side]?.cards;
    // 화면이 보낸 값이라 동물 이름이 아닐 수 있다
    return cards && ANIMALS.includes(animal) ? { side: side!, card: cards[animal] } : null;
  }

  /**
   * ⚠️ sendActionResult를 쓰지 않는다 — 남의 차례 · 연출 도중에 오므로, 번호(settleSeq)를 올리면 화면이 돌던 연출을 자르고
   *    시계 · 봇의 다음 수가 처음부터 다시 걸린다. 상태만 새로 알린다.
   */
  private sendGrowth(events: GameEvent[]): void {
    if (events.length > 0) this.broadcast({ type: 'growthUpdate', events: serializeEvents(events), state: this.snapshot() });
  }

  handleDrawCard(playerId: string, place: Place): void {
    if (this.rejectIfSpectator(playerId)) return;
    if (this.rejectIfPaused(playerId)) return;
    if (this.holdUntilSettled(playerId, () => this.handleDrawCard(playerId, place))) return;
    if (!this.state || this.state.phase !== 'playing') {
      this.sendTo(playerId, { type: 'error', code: 'GAME_NOT_STARTED', message: '게임이 시작되지 않았습니다.' });
      return;
    }
    if (this.state.pendingChoice !== null) {
      this.sendTo(playerId, { type: 'error', code: 'NO_PENDING_CHOICE', message: '지금은 스킬을 선택할 차례입니다.' });
      return;
    }
    if (this.rejectIfAcorn(playerId)) return;

    const expectedId = this.expectedPlayerId(this.state.activeTeam);
    if (playerId !== expectedId) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_YOUR_TURN', message: '지금은 당신의 차례가 아닙니다.' });
      return;
    }

    // 시연은 뽑히는 카드를 대본이 정하고, 짝이 맞으면 정산 전에 멈춰 선다.
    // 그래서 뽑기와 정산을 한 번에 끝내는 processPlayerAction을 쓰지 않는다.
    if (this.demo) {
      this.broadcastResult(this.demo.draw(this.state, place));
      return;
    }

    const { state, events } = processPlayerAction(this.state, place);
    this.applyAction(state, events);
  }

  /**
   * 시연 모드의 [계속 ▶] — 멈춰 두었던 정산, 3장의 턴 넘김, 4장에서 상대가 두는 수를
   * 한 걸음씩 진행시킨다.
   *
   * ⚠️ **끝난 판에서도 받는다.** 4장의 결과 화면에 뜨는 [4장으로 복귀]가 같은 메시지를
   *    쓰기 때문이다 — 진행자에게는 똑같이 "다음으로 넘긴다"는 한 가지 동작이다.
   *    되살리는 것은 `view().replay`가 켜져 있을 때(=4장의 장면을 보던 중)뿐이라,
   *    1~3장 도중 항복으로 끝난 판이 이 길로 되살아나지는 않는다.
   */
  handleDemoContinue(playerId: string): void {
    if (!this.demo || !this.state) return;
    // ⚠️ 멈춰 있는 동안에는 받지 않는다. 화면은 멈춤 창이 덮고 있지만 **키보드는 덮이지
    //    않는다** — 진행자가 질문에 답하다 무심코 스페이스를 누르면 창 뒤에서 대본이
    //    한 걸음 나아가 버린다(화면에서 잠근 것은 서버에서도 잠근다 — 주의 12).
    if (this.pause.paused) return;
    if (playerId !== this.expectedPlayerId('A')) return;

    if (this.state.phase === 'ended') {
      if (!this.demo.view().replay) return;
      this.broadcastResult(this.demo.restart(this.state));
      return;
    }
    if (this.state.phase !== 'playing') return;
    this.broadcastResult(this.demo.resume(this.state));
  }

  /** 시연 4장 — 볼 장면(강탈승·회복승·패배)을 골랐다. */
  handleDemoScene(playerId: string, key: string): void {
    if (!this.demo || !this.state || this.state.phase !== 'playing') return;
    if (this.pause.paused) return; // 1·2·3 키도 멈춤 창을 뚫고 들어온다 — 위와 같은 이유다
    if (playerId !== this.expectedPlayerId('A')) return;
    this.broadcastResult(this.demo.chooseScene(this.state, key));
  }

  handleChooseSkill(playerId: string, animal: Animal, target?: SideId, ally?: SideId, seal?: Animal): void {
    if (this.rejectIfSpectator(playerId)) return;
    if (this.rejectIfPaused(playerId)) return;
    if (this.holdUntilSettled(playerId, () => this.handleChooseSkill(playerId, animal, target, ally, seal))) return;
    if (this.rejectIfAcorn(playerId)) return;
    if (!this.state || this.state.phase !== 'playing' || this.state.pendingChoice === null) {
      this.sendTo(playerId, { type: 'error', code: 'NO_PENDING_CHOICE', message: '지금은 스킬을 선택할 차례가 아닙니다.' });
      return;
    }

    const expectedId = this.expectedPlayerId(this.state.pendingChoice);
    if (playerId !== expectedId) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_YOUR_TURN', message: '지금은 당신의 차례가 아닙니다.' });
      return;
    }

    // 시연 2장은 기술 넷을 연달아 써 보는 장이라 **턴을 넘기지 않는다**(요구 2-2).
    // 그래서 고른 즉시 턴을 넘기는 processSkillChoice를 쓰지 않는다.
    if (this.demo) {
      this.broadcastResult(this.demo.chooseSkill(this.state, animal));
      return;
    }

    const { state, events } = processSkillChoice(this.state, animal, target, ally, Math.random, seal && ANIMALS.includes(seal) ? seal : undefined);
    // 개인전에서 받아들여지지 않은 요청(순위가 정해진 사람이나 자기 자신을 노린 특허랑이 등)은 이벤트가
    // 하나도 없다. 그대로 브로드캐스트하면 화면이 빈 갱신을 "재접속"으로 읽고, 타이머만 새로 걸려 시간을
    // 벌 수 있다 — 보낸 사람에게만 에러로 돌려준다. (팀전의 옛 동작은 건드리지 않는다.)
    if (state.mode === 'individual' && events.length === 0) {
      this.sendTo(playerId, { type: 'error', code: 'CARD_NOT_AVAILABLE', message: '선택할 수 없는 기술이거나 대상입니다.' });
      return;
    }
    this.applyAction(state, events);
  }

  handlePassSkill(playerId: string): void {
    if (this.rejectIfSpectator(playerId)) return;
    if (this.rejectIfPaused(playerId)) return;
    if (this.holdUntilSettled(playerId, () => this.handlePassSkill(playerId))) return;
    if (this.rejectIfAcorn(playerId)) return;
    if (!this.state || this.state.phase !== 'playing' || this.state.pendingChoice === null) {
      this.sendTo(playerId, { type: 'error', code: 'NO_PENDING_CHOICE', message: '지금은 스킬을 선택할 차례가 아닙니다.' });
      return;
    }

    const expectedId = this.expectedPlayerId(this.state.pendingChoice);
    if (playerId !== expectedId) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_YOUR_TURN', message: '지금은 당신의 차례가 아닙니다.' });
      return;
    }

    // ⚠️ 시연에는 [턴 마치기]가 없다 — 화면이 그 칸을 잠가 두지만, 여기까지 오면
    //    턴이 넘어가 대본이 끊긴다(상대 차례가 오고 2장의 남은 기술을 쓸 수 없다).
    //    조용히 무시한다 — 누를 수 없는 버튼에 빨간 배너까지 띄울 이유가 없다.
    if (this.demo) return;

    const { state, events } = processPass(this.state);
    this.applyAction(state, events);
  }

  /** 컴퓨터가 다음 수를 두기까지의 대기 타이머 — 일시정지 재개에서도 같은 길을 쓴다. */
  handleTimeout(): void {
    if (!this.state || this.state.phase !== 'playing') return;
    // 제한시간이 짧으면(고를 것이 없을 때 2초까지) 느린 화면의 연출 도중에 터질 수 있다 — 연출이 끝날 때까지 미룬다
    if (this.holdUntilSettled(TIMEOUT_HOLD_KEY, () => this.handleTimeout())) return;

    const { state, events } = processTimeout(this.state);
    this.state = state;

    const firstEv = events.find(e => e.type === 'draw');
    const timeoutPlace = firstEv?.type === 'draw' ? firstEv.place : null;

    const clientEvents = serializeEvents(events);
    if (timeoutPlace) {
      clientEvents.unshift({ type: 'timeout', place: timeoutPlace });
    }

    if (this.state.phase === 'playing') {
      this.resetTimer(events);
    } else {
      this.clearTimer();
    }

    this.sendActionResult(events, clientEvents);

    if (this.state.phase === 'playing') this.computer.schedule(events);
  }

  /**
   * 엔진이 낸 결과를 방에 반영한다 — 상태 → 시계 → 방송 → 다음 봇. 사람의 수와 봇의 수가 같은 길을 지난다.
   * keepTimer — 도토리 카드를 아직 고르는 중이면 시계(15초)를 그대로 둔다.
   */
  private applyAction(state: GameState, events: GameEvent[], keepTimer = false): void {
    this.state = state;
    if (!keepTimer) {
      if (state.phase === 'ended') this.clearTimer();
      else this.resetTimer(events);
    }
    this.broadcastResult(events);
    if (state.phase === 'playing') this.computer.schedule(events);
  }

  private broadcastResult(events: ReturnType<typeof processPlayerAction>['events']): void {
    if (!this.state) return;
    this.sendActionResult(events);
  }

  // ─── 화면의 연출이 끝나기를 기다린다(settleGate) ─────────────────────────

  /**
   * actionResult는 모두 여기로 보낸다 — 번호(settleSeq)를 올리고, 이번 연출을 다 볼 때까지 기다릴 화면을 정한다.
   * clientEvents는 화면에만 있는 이벤트(시간초과의 'timeout')를 얹을 때만 따로 준다.
   */
  private sendActionResult(events: GameEvent[], clientEvents = serializeEvents(events)): void {
    if (!this.state) return;
    // 시연은 진행자가 대본을 넘긴다(봇 · 시계 없음) — 기다리지 않는다
    if (!this.demo) this.settle.begin(this.settleWatchers(), settleGraceMs(events, !!this.state.enhance));
    this.broadcast({ type: 'actionResult', events: clientEvents, state: this.snapshot() });
  }

  /**
   * 연출을 다 볼 때까지 기다려 줄 사람 — 연결된 사람 중 관전석이 아닌 사람(순위가 정해져 지켜보는 사람도 포함).
   * 관전석은 기다리지 않는다 — 느린 관전자 한 명이 매 수마다 판 전체를 붙들 수 있다.
   */
  private settleWatchers(): string[] {
    return [...this.players.values()].filter(p => p.connected && p.team !== SPECTATOR).map(p => p.playerId);
  }

  /** 화면이 그 번호의 연출을 다 보였다 */
  handleSettled(playerId: string, seq: number): void {
    if (!this.players.has(playerId) || !Number.isInteger(seq)) return;
    this.settle.settled(playerId, seq);
  }

  /**
   * 다른 화면이 아직 연출 중이면 이 조작을 붙들었다가 끝나면 다시 처리한다(검사부터 다시 — 그사이 판이 바뀌었을 수 있다).
   * 붙들었으면 true. 한 사람에 하나 — 새 조작이 오면 앞의 것을 버린다.
   */
  private holdUntilSettled(key: string, run: () => void): boolean {
    if (this.demo || this.settle.isOpen()) return false;
    this.held.get(key)?.();
    let cancel = () => {};
    cancel = this.settle.wait(() => {
      if (this.held.get(key) === cancel) this.held.delete(key);
      if (this.state?.phase === 'playing' && !this.pause.paused) run();
    });
    this.held.set(key, cancel);
    return true;
  }

  /** 붙들어 둔 조작을 모두 버린다(멈춘 판 · 끝난 판에는 받지 않는다) */
  private dropHeldActions(): void {
    for (const cancel of this.held.values()) cancel();
    this.held.clear();
  }

  /**
   * 기다릴 사람이 있던 번호가 열렸다. 짐작보다 늦게 열렸으면(느린 화면) 그동안은 아무도 조작할 수 없었으므로 지금 결정하는
   * 사람의 제한시간을 처음부터 다시 준다 — "연출 시간은 제한시간에서 깎지 않는다"(CLAUDE.md 턴 타이머 규칙 3). 그사이 터진
   * 시간초과도 걷는다. 화면의 시계도 맞춰야 하므로 상태를 다시 보낸다(이벤트가 없는 갱신이라 pauseState).
   */
  private onSettleOpen(late: boolean): void {
    if (!late || !this.state || this.state.phase !== 'playing' || this.pause.paused || this.demo) return;
    const totalMs = this.turnTimer.totalMs;
    if (totalMs <= 0) return;
    const timedOut = this.held.get(TIMEOUT_HOLD_KEY);
    if (timedOut) {
      timedOut();
      this.held.delete(TIMEOUT_HOLD_KEY);
    } else if (this.turnTimer.deadline - Date.now() >= totalMs) return;
    this.turnTimer.clear();
    this.turnTimer.start(totalMs, totalMs + SETTLE_GRACE_MARGIN_MS);
    this.broadcast({ type: 'pauseState', state: this.snapshot() });
  }

  // ─── 타이머 ──────────────────────────────────────────────────────────────

  /**
   * 다음 결정의 시계를 새로 건다 — 생각할 시간(turnTimeMs) 위에 직전 액션의 연출이 재생되는 동안의 유예(settleGraceMs)를
   * 얹어 실제 타임아웃 시각을 잡는다. 연출 때문에 아직 조작할 수 없는 시간까지 제한시간에서 깎이면
   * 화면의 카운트다운이 설정값보다 적은 숫자에서 시작해버리기 때문이다.
   */
  private resetTimer(events: GameEvent[] = []): void {
    this.clearTimer();
    if (!this.state) return;
    // ⚠️ 시연에는 턴 타이머를 걸지 않는다. 진행자가 설명하는 30초 사이에
    //    handleTimeout이 대신 장소를 골라 버리면 대본이 통째로 어긋난다.
    if (this.demo) return;
    const totalMs = turnTimeMs(this.state);
    this.turnTimer.start(totalMs, totalMs + this.rouletteMs() + settleGraceMs(events, !!this.state.enhance) + SETTLE_GRACE_MARGIN_MS);
  }

  /** 턴 시계와 봇의 다음 수를 함께 걷는다 — 하나만 걷으면 봇이 두 번 둔다 */
  private clearTimer(): void {
    if (this.state?.phase === 'ended') this.surrender.reset();
    this.turnTimer.clear();
    this.computer.clear();
  }

  // ─── 일시정지 · 항복 · 나가기 ─────────────────────────────────────────────

  handlePauseRequest(playerId: string): void {
    if (this.rouletteMs() > 0) return; // 룰렛은 멈추지 않는다
    this.pause.request(playerId);
  }

  handlePauseRespond(playerId: string, accept: boolean): void {
    this.pause.respond(playerId, accept);
  }

  handleResume(playerId: string): void {
    this.pause.resume(playerId);
  }

  /** 그 자리에 실제로 앉아 게임을 뛰고 있는 사람인지 — 아니면 이유를 알려주고 null. */
  private playingMember(playerId: string): PlayerConnection | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    if (!isPlayingSeat(p.team)) {
      this.sendTo(playerId, { type: 'error', code: 'NOT_YOUR_TURN', message: '관전자는 게임에 참여할 수 없습니다.' });
      return null;
    }
    return p;
  }

  /** 그 편과 같은 팀인 편들(자신 포함) — 강화전 팀전이 아니면 자신뿐 */
  private teamOf(side: SideId): SideId[] {
    const id = this.state ? squadOf(this.state, side) : undefined;
    return id === undefined ? [side] : this.state!.squads![id]!.sides;
  }

  /** 그 편에서 지금 접속해 있는 **사람** 목록(컴퓨터는 players에 없으므로 자연히 빠진다). */
  private connectedHumansOf(side: SideId): PlayerConnection[] {
    return this.playerIdsOfSide(side)
      .map(id => this.players.get(id))
      .filter((p): p is PlayerConnection => p !== undefined && p.connected);
  }

  /**
   * 항복하기(leave 없음)와 나가기(leave: true).
   *
   * **승패 처리는 똑같다** — 포기한 사람의 팀이 지고 상대 팀이 이긴다. 다른 점은
   * 나가기가 그 뒤 방에서까지 빠진다는 것뿐이다. 관전자는 어느 팀도 아니므로 승패를
   * 건드리지 않고 나가기만 한다.
   */
  forfeit(playerId: string, leave = false): void {
    const p = this.players.get(playerId);
    if (!p) return;

    if (this.state?.phase === 'playing' && this.state.squads) {
      if (leave) this.replaceWithBot(p);
      else this.startSurrender(p);
    } else if (this.state && this.state.phase === 'playing' && this.state.mode === 'individual') {
      this.forfeitIndividual(p);
    } else if (this.state && this.state.phase === 'playing' && isPlayingSeat(p.team)) {
      const winner: Team = p.team === 'A' ? 'B' : 'A';
      this.pause.reset();
      this.clearTimer();
      this.state = { ...this.state, phase: 'ended', winner, forfeitedBy: p.team };
      const events: GameEvent[] = [{ type: 'gameEnd', winner, reason: 'forfeit' }];
      this.sendActionResult(events);
    }

    if (leave) this.removeFromGame(playerId);
  }

  /**
   * 개인전의 항복·나가기 — 그 사람만 패배(꼴찌 쪽부터 순위)가 되고 **판은 계속된다.**
   * 순위표에 남아야 하므로 편 → 사람 대응(sidePlayerIds)은 지우지 않는다.
   */
  private forfeitIndividual(p: PlayerConnection): void {
    const side = this.sideOf(p);
    if (side !== null) this.forfeitSide(side);
  }

  /** 그 편(강화전 팀전이면 그 팀 전원)이 판에서 빠진다 */
  private forfeitSide(side: SideId): void {
    const state = this.state;
    if (!state || state.phase !== 'playing' || state.teams[side].finish) return;
    const gone = this.teamOf(side);

    // 이 사람이 낸 요청은 취소되고, 이 사람에게 묻던 답은 빼고 센다(판에서 빠지는 사람이라 답할 자격이 없다).
    for (const s of gone) for (const id of this.playerIdsOfSide(s)) this.pause.dropVoter(id);
    // 이 사람이 멈춰 둔 일시정지는 풀어 준다 — 곧바로 풀 수 있는 사람이 멈춘 사람뿐이라, 그대로 두면
    // 남은 사람들이 전원 수락을 모으거나 자동 재개 시간까지 기다려야 한다.
    if (this.pause.paused && this.pause.by && gone.includes(this.pause.by.team)) this.pause.release();

    const wasActive = gone.includes(state.activeTeam);
    const { events } = processForfeit(state, side);

    if (state.phase !== 'playing') {
      this.pause.reset();
      this.clearTimer();
    } else if (wasActive) {
      // 차례가 다음 사람에게 넘어갔다 — 새 제한시간을 건다. 멈춰 있는 동안이면 재개할 때 새로 걸리도록
      // 보관해 둔 남은 시간을 비운다(release이 0이면 resetTimer를 부른다).
      if (this.pause.paused) this.pause.forgetTurnTime();
      else this.resetTimer(events);
    }
    this.sendActionResult(events);
    // 봇 방 — 항복한 사람의 차례가 봇에게 넘어갔으면 봇이 이어서 둔다(resetTimer가 컴퓨터 타이머도 걷었다)
    if (state.phase === 'playing') this.computer.schedule(events);
  }

  /** 강화전 팀전의 항복 — 팀 안 과반수 투표(봇은 세지 않는다). 혼자면 곧바로 진다 */
  private startSurrender(p: PlayerConnection): void {
    const side = this.sideOf(p);
    if (side === null || this.state!.teams[side].finish) return;
    const voters = this.teamOf(side).flatMap(s => this.connectedHumansOf(s)).map(q => q.playerId);
    this.surrender.start(squadOf(this.state!, side)!, side, p.playerId, p.nickname, voters);
  }

  handleSurrenderRespond(playerId: string, accept: boolean): void {
    this.surrender.respond(playerId, accept);
  }

  /** 강화전 팀전의 나가기 — 봇(보통)이 그 자리를 이어 둔다(체력 · 경험치 · 도토리 카드 그대로). 나간 사람은 돌아오지 못한다 */
  private replaceWithBot(p: PlayerConnection): void {
    const state = this.state!;
    const side = this.sideOf(p);
    if (side === null || state.teams[side].finish) return;
    this.surrender.drop(p.playerId);
    this.pause.dropVoter(p.playerId);
    if (this.state!.phase !== 'playing' || state.teams[side].finish) return; // 남은 표로 항복이 정해졌다
    const bot = this.bots.create(DEFAULT_BOT_LEVEL, this.nextMemberId(), p.color ?? this.firstFreeColor(), []);
    bot.nickname = `🤖 ${p.nickname}`;
    this.sidePlayerIds![side] = [bot.botId];
    this.playerSide.delete(p.playerId);
    state.teams[side].members = [bot.nickname];
    if (this.pause.paused && this.pause.by && this.teamOf(this.pause.by.team).every(s => this.connectedHumansOf(s).length === 0)) this.pause.release();
    // 이벤트가 없는 갱신이라 pauseState로 보낸다(빈 actionResult는 화면이 재접속으로 읽는다)
    this.broadcast({ type: 'pauseState', state: this.snapshot() });
    if (this.players.size > 1) this.computer.schedule();
  }

  /**
   * 게임이 시작된 방에서 한 사람을 빼낸다. 로비의 removePlayer와 달리 채팅 안내도
   * 방장 승계도 하지 않는다 — 게임 화면에는 채팅도 대기실 목록도 없어 그 안내가
   * 닿을 곳이 없기 때문이다.
   */
  private removeFromGame(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    this.sendTo(playerId, { type: 'leftRoom' });
    this.players.delete(playerId);
    this.held.get(playerId)?.();
    this.held.delete(playerId);
    this.settle.forget(playerId);
    const ids = this.teamPlayerIds[p.team];
    const idx = ids.indexOf(playerId);
    if (idx !== -1) ids.splice(idx, 1);
    if (this.players.size === 0) {
      this.clearTimer();
      this.pause.reset();
      this.dropHeldActions();
      this.settle.reset();
      this.onEmpty();
    }
  }

  /**
   * 이 연결이 **다른 방으로 옮겨갈 때** 지금 방에서 완전히 손을 뗀다.
   *
   * 게임 화면에서 뒤로가기로 로비에 돌아온 뒤 새 방을 만드는 흐름이 이 길을 쓴다.
   * 예전에는 옛 방의 자리를 그대로 둔 채 새 방을 만들어서, 끝나지 않은 혼자 놀기가
   * 남고 새 방과 옛 게임 상태가 한 화면에서 섞였다("방을 찾을 수 없습니다" 화면).
   * 진행 중이던 게임은 나가기와 똑같이 취급한다 — 말없이 사라지면 남은 상대가
   * 오지 않을 차례를 계속 기다리게 된다.
   */
  detach(playerId: string): void {
    if (!this.players.has(playerId)) return;
    if (this.started) this.forfeit(playerId, true);
    else this.removePlayer(playerId, 'left');
  }

  // ─── 재접속/이탈 ─────────────────────────────────────────────────────────

  handleDisconnect(playerId: string, ws: WebSocket): void {
    const p = this.players.get(playerId);
    if (!p) return;
    // 재접속으로 이미 새 WS로 교체된 경우 구 WS의 close 이벤트는 무시
    if (p.ws !== ws) return;
    p.connected = false;

    if (this.state === null) {
      // 대기실 — 곧바로 지우지 않고 LOBBY_RECONNECT_GRACE_MS 동안 자리를 붙든다(2026-11-06). 폰에서 초대 링크를 보내려고 카카오톡에
      // 다녀오면 브라우저가 백그라운드에서 연결을 끊는데, 예전에는 그 순간 방에서 빠져(방장이면 방장이 넘어가고, 혼자면 방이 사라졌다)
      // 돌아와도 복귀할 자리가 없었다. 그동안 목록에는 "연결 끊김"으로 보이고, 돌아오면(handleReconnect) 그대로 이어진다.
      // 시간이 다 되도록 안 돌아오면 예전처럼 나간 것으로 처리한다(방장이었다면 남은 사람에게 넘긴다).
      this.broadcastLobbyState();
      clearTimeout(this.lobbyDropTimers.get(playerId));
      this.lobbyDropTimers.set(playerId, setTimeout(() => {
        this.lobbyDropTimers.delete(playerId);
        const q = this.players.get(playerId);
        if (q && !q.connected && this.state === null) this.removePlayer(playerId, 'left');
      }, LOBBY_RECONNECT_GRACE_MS));
      return;
    }
    // 게임 중 이탈: 차례가 오면 타이머 만료로 자동 강제진행

    // 끊긴 화면의 연출은 기다리지 않는다(붙들어 둔 그 사람의 조작도 버린다)
    this.held.get(playerId)?.();
    this.held.delete(playerId);
    this.settle.forget(playerId);

    // 요청한 사람이 사라지면 그 요청은 성립하지 않는다 — 물어본 쪽 화면에
    // 20초짜리 창만 덩그러니 남지 않도록 곧바로 걷는다. 개인전에서 답할 사람이 사라지면 그 사람만 빼고 센다.
    this.pause.dropVoter(playerId);
    this.surrender.drop(playerId);

    // 혼자 놀기(옛 혼자 놀기 · 봇 방) — 기다리게 할 사람이 없으므로 끊겨도 **일시정지를 풀지 않는다**(2026-11-24 요청 —
    // 폰에서 다른 앱에 다녀오면 브라우저가 연결을 끊어, 돌아오면 판이 흐르고 있었다). 풀 수 있는 것은 [게임 계속하기]뿐이다.
    // 대신 아무도 돌아오지 않으면 방이 영영 남으므로, SOLO_ABANDON_MS 뒤에 정리한다(돌아오면 handleReconnect가 걷는다).
    if (this.vsComputer) {
      if (this.pause.paused && ![...this.players.values()].some(q => q.connected)) {
        if (this.abandonTimer !== null) clearTimeout(this.abandonTimer);
        this.abandonTimer = setTimeout(() => {
          this.abandonTimer = null;
          if ([...this.players.values()].some(q => q.connected)) return;
          this.clearTimer();
          this.pause.reset();
          this.dropHeldActions();
          this.settle.reset();
          this.onEmpty();
        }, SOLO_ABANDON_MS);
      }
      return;
    }

    // 멈춘 팀에 아무도 남지 않으면 **아무도 다시 시작할 수 없다**(재개는 그 팀만
    // 할 수 있으므로). 판이 영영 멈춘 채로 남지 않도록 여기서 대신 풀어준다.
    if (this.pause.paused && this.pause.by && this.teamOf(this.pause.by.team).every(s => this.connectedHumansOf(s).length === 0)) {
      this.pause.release();
    }
  }

  handleReconnect(ws: WebSocket, playerId: string): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;

    p.ws = ws;
    p.connected = true;
    clearTimeout(this.lobbyDropTimers.get(playerId));
    this.lobbyDropTimers.delete(playerId);
    if (this.abandonTimer !== null) {
      clearTimeout(this.abandonTimer);
      this.abandonTimer = null;
    }

    if (this.state === null) {
      // 대기실 화면이 "내가 누구인지"(memberId)와 방장 여부를 다시 알 수 있도록,
      // 처음 입장 때와 똑같이 roomJoined → lobbyState 순서로 보내고, 끊긴 사이의 대화도
      // 함께 복구해준다.
      this.sendTo(playerId, { type: 'roomJoined', roomId: this.roomId, playerId, memberId: p.memberId });
      this.sendChatHistory(playerId);
      this.broadcastLobbyState();
    } else {
      // 새 화면은 연출 없이 지금 상태로 그린다 — settled를 다시 보낼 때까지 기다리지 않는다
      this.settle.forget(playerId);
      const clientState = this.snapshot();
      this.sendTo(playerId, { type: 'gameSnapshot', state: clientState });
    }
    return true;
  }

  // ─── 브로드캐스트 ────────────────────────────────────────────────────────

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.connected && p.ws.readyState === 1 /* OPEN */) {
        p.ws.send(data);
      }
    }
  }

  sendTo(playerId: string, msg: ServerMessage): void {
    const p = this.players.get(playerId);
    if (p?.ws.readyState === 1) {
      p.ws.send(JSON.stringify(msg));
    }
  }

  private broadcastLobbyState(): void {
    this.broadcast({
      type: 'lobbyState',
      players: this.buildLobbyPlayers(),
      teamNames: this.teamNames,
      settings: this.settings,
      hostMemberId: this.hostPlayerId ? this.memberIdOf(this.hostPlayerId) : null,
      mode: this.mode,
      enhance: this.enhance,
      ...(this.squads ? { squads: this.squads.open } : {}),
      ...(this.soloLobby ? { solo: true } : {}),
    });
  }

  private buildLobbyPlayers(): LobbyRow[] {
    const rows = new Map<string, LobbyRow>();
    for (const [id, p] of this.players) {
      rows.set(id, {
        memberId: p.memberId,
        nickname: p.nickname,
        team: p.team,
        ready: p.ready,
        connected: p.connected,
        ...(p.color !== undefined ? { color: p.color } : {}),
      });
    }
    for (const [id, row] of this.bots.lobbyRows()) rows.set(id, row);
    // 목록은 **자리 순서**(teamPlayerIds — 앉은 순서) 그대로 싣는다(2026-11-29) — 강화전의 선 플레이어 [앞]/[뒤]가 "대기실 목록 맨 위부터 /
    // 맨 아래부터"이고 개인전 시작(startIndividualGame)이 그 순서로 p1…pN을 붙인다. 연결 목록 순서는 관전석 ↔ 플레이어석 이동을 모른다.
    const ordered: LobbyRow[] = [];
    for (const ids of Object.values(this.teamPlayerIds)) {
      for (const id of ids) {
        const row = rows.get(id);
        if (!row) continue;
        const squad = this.squads?.squadOf(id);
        ordered.push(squad ? { ...row, squad } : row);
        rows.delete(id);
      }
    }
    return ordered.concat([...rows.values()]);
  }
}
