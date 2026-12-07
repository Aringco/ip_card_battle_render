import type { GameState, ServerMessage, SideId } from 'shared';
import { INDIVIDUAL_PAUSE_VOTE_SEC, PAUSE_REQUEST_TIMEOUT_SEC } from 'shared';
import type { ComputerPlayer, ComputerSuspend } from './computerPlayer';
import type { SettleGate } from './settleGate';
import type { TurnTimer } from './turnTimer';
import type { PlayerConnection } from './types';

/** 일시정지가 방에서 쓰는 것 */
export interface PauseContext {
  readonly state: GameState | null;
  readonly players: ReadonlyMap<string, PlayerConnection>;
  readonly turnTimer: TurnTimer;
  readonly computer: ComputerPlayer;
  /** 화면의 연출이 끝나기를 기다리는 문 — 멈춘 동안은 그 상한 시계도 멈춘다(화면의 연출도 멈춘다) */
  readonly settle: SettleGate;
  /** 연출이 끝나기를 기다리던 사람의 조작을 버린다(멈춘 판에는 받지 않는다) */
  dropHeldActions(): void;
  /** 혼자 노는 방 — 횟수 · 시간 제한이 없다(기다리게 할 상대가 없다) */
  readonly unlimited: boolean;
  /** 게임을 뛰고 있는 사람인지 — 아니면 이유를 알려주고 null */
  playingMember(playerId: string): PlayerConnection | null;
  sideOf(p: PlayerConnection): SideId | null;
  connectedHumansOf(side: SideId): PlayerConnection[];
  /** 그 편과 같은 팀인 편들(자신 포함) — 강화전 팀전이 아니면 자신뿐. 같은 팀에는 묻지 않고, 횟수도 팀이 함께 쓴다 */
  teamOf(side: SideId): SideId[];
  resetTimer(): void;
  clearTimer(): void;
  sendTo(playerId: string, msg: ServerMessage): void;
  broadcast(msg: ServerMessage): void;
  snapshot(): Extract<ServerMessage, { type: 'pauseState' }>['state'];
}

/**
 * 일시정지 — 요청 · 수락 투표 · 멈춤 · 다시 시작. 엔진이 아니라 방에서만 일어나는 일이다(규칙은 CLAUDE.md "게임 중 메뉴" 절).
 */
export class PauseController {
  // 멈춰 있는 동안 서버에는 **타이머가 하나도 걸려 있지 않다.** 남은 시간을 아래 두
  // 값에 보관했다가 재개할 때 그대로 이어 붙인다 — 데드라인을 그대로 둔 채 타이머만
  // 멈추면, 재개 순간 이미 지난 시각이 되어 턴이 곧바로 시간초과로 날아간다.
  paused = false;
  by: { playerId: string; team: SideId; nickname: string } | null = null;
  private pausedTurnRemainingMs = 0;
  // 게이지 100%에 해당하는 시간도 함께 보관한다 — clearTimer가 turnTotalMs까지 0으로
  // 되돌리기 때문이다(게임이 끝난 방의 스냅샷에 유령 카운트다운이 실리지 않게 하려고).
  // 이 값을 챙기지 않으면 멈춘 동안의 게이지 폭이 0이 되고, 재개한 뒤에도 0으로 남아
  // 남은 시간이 1초에 고정된 채 얼어붙는다(TurnTimer가 maxSeconds로 잘라 표시한다).
  private pausedTurnTotalMs = 0;
  // 봇이 다음 수를 기다리던 단계와 남은 시간(연출 최소 대기 · 화면 기다림 · 생각) — 재개하면 그 자리에서 잇는다
  private pausedCpu: ComputerSuspend | null = null;
  // 대답을 기다리는 중인 요청(멀티 플레이 전용). kind 'pause'는 일시정지 요청(묻는 동안에도 판은 멈춰 있다),
  // 'resume'은 개인전에서 멈추지 않은 사람이 낸 다시 시작 요청(이미 멈춘 판에서 묻는다).
  // waiting은 아직 답하지 않은 사람들(개인전 — **전원**이 수락해야 성립한다). 팀전은 null이고 한 사람의 답으로 정해진다.
  private asking: {
    playerId: string;
    team: SideId;
    nickname: string;
    kind: 'pause' | 'resume';
    waiting: Set<string> | null;
    deadline: number;
  } | null = null;
  private requestTimer: ReturnType<typeof setTimeout> | null = null;
  // 팀마다 쓴 일시정지 횟수(settings.pauseMaxCount까지). **요청하는 순간** 하나 깎는다 —
  // 상대가 고르는 20초 동안에도 판은 이미 멈춰 있으므로, 수락 여부와 무관하게 그 요청
  // 자체가 판을 멈춘 것이다. 깎지 않으면 거절당할 때마다 다시 요청해 판을 계속 얼릴 수 있다.
  private used: Record<SideId, number> = { A: 0, B: 0 };
  // 한 번의 일시정지가 settings.pauseMaxMin을 넘기면 서버가 대신 풀어준다 — 멈춘 팀이
  // 자리를 뜨면 상대가 영영 기다리게 되기 때문이다. 남은 시간은 화면 카운트다운에도 쓴다.
  private pauseAutoResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseAutoResumeDeadline = 0;

  constructor(private readonly room: PauseContext) {}

  /** 게임 시작 — 쓴 횟수를 새로 센다 */
  start(sides: SideId[]): void {
    this.used = Object.fromEntries(sides.map(s => [s, 0]));
  }

  /** 멈춰 있는 동안의 턴 시계(보관해 둔 남은 시간으로 다시 만든 것) */
  clock(): { deadline: number; totalMs: number } {
    return { deadline: this.pausedTurnRemainingMs > 0 ? Date.now() + this.pausedTurnRemainingMs : 0, totalMs: this.pausedTurnTotalMs };
  }

  /** 멈춘 사이 차례가 넘어갔다 — 풀릴 때 새 시계를 걸게 한다(release가 0이면 resetTimer를 부른다) */
  forgetTurnTime(): void {
    this.pausedTurnRemainingMs = 0;
  }

  /** 화면에 보내는 일시정지 상태 */
  view() {
    return {
      paused: this.paused,
      pausedBy: this.by ? { team: this.by.team, nickname: this.by.nickname } : null,
      pendingAnswer: this.asking?.kind === 'pause',
      resumeVote: this.asking?.kind === 'resume'
        ? { team: this.asking.team, nickname: this.asking.nickname, remainingMs: Math.max(0, this.asking.deadline - Date.now()) }
        : null,
      used: { ...this.used },
      unlimited: this.room.unlimited,
      // 절대 시각이 아니라 **남은 ms**를 보낸다 — 턴 타이머와 같은 이유다(CLAUDE.md의
      // "턴 타이머를 화면에 그리는 규칙 3가지" 참고). 멈춰 있지 않으면 0.
      remainingMs: this.paused ? Math.max(0, this.pauseAutoResumeDeadline - Date.now()) : 0,
    };
  }

  /**
   * 일시정지 요청.
   *
   * 상대 팀에 사람이 한 명도 없으면(싱글 모드이거나 상대가 전부 끊긴 경우) 물어볼
   * 사람이 없으므로 곧바로 멈춘다. 있으면 그 사람들에게 물어보는데, **묻는 동안에도
   * 판은 이미 멈춰 있다** — 답을 기다리는 PAUSE_REQUEST_TIMEOUT_SEC 동안 시계가 계속
   * 흐르면, 요청을 띄운 쪽은 창에 가려 아무것도 못 하는 사이 자기 턴이 시간초과로
   * 날아가고 답하는 쪽도 판을 보지 못한 채 시간을 잃는다. 거절·무응답이면
   * `settlePauseRequest`가 그 즉시 풀어주고, **멈춰 있던 동안 흐른 시간은 남은 시간에서
   * 깎이지 않는다**(applyPause/release이 남은 시간을 그대로 보관했다 이어 붙인다).
   */
  request(playerId: string): void {
    if (!this.room.state || this.room.state.phase !== 'playing') {
      this.room.sendTo(playerId, { type: 'error', code: 'GAME_NOT_STARTED', message: '진행 중인 게임이 없습니다.' });
      return;
    }
    const p = this.room.playingMember(playerId);
    if (!p) return;
    const side = this.room.sideOf(p);
    if (side === null) return;
    // 개인전에서 순위가 정해진 사람은 이미 판에서 빠진 관전자와 같다 — 남은 사람들의 판을 멈출 수 없다.
    if (this.room.state.mode === 'individual' && this.room.state.teams[side]?.finish) {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '순위가 정해진 뒤에는 일시정지를 쓸 수 없습니다.' });
      return;
    }
    if (this.paused) return; // 이미 멈춰 있다 — 화면은 곧 pauseState로 맞춰진다
    if (this.asking) {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '이미 일시정지 요청이 진행 중입니다.' });
      return;
    }
    // 팀마다 정해진 횟수까지만. 0으로 둔 방에서는 아무도 멈출 수 없다.
    // ⚠️ 혼자 놀기는 제한이 없다 — 기다리게 할 상대가 없으니 제한이 보호하는 것이 없고,
    //    그래서 로비에서도 이 두 항목을 아예 보여주지 않는다(GameRulesFields의 hidePause).
    const maxCount = this.room.unlimited ? Infinity : this.room.state.settings.pauseMaxCount;
    if ((this.used[side] ?? 0) >= maxCount) {
      this.room.sendTo(playerId, {
        type: 'error',
        code: 'PAUSE_UNAVAILABLE',
        message: maxCount === 0 ? '이 방은 일시정지를 쓸 수 없습니다.' : `일시정지를 ${maxCount}번 모두 썼습니다.`,
      });
      return;
    }
    // ⚠️ 횟수는 **여기서** 깎는다(수락된 뒤가 아니라). 묻는 20초 동안에도 판이 멈추므로,
    // 거절당할 때마다 다시 요청하면 횟수 제한이 무의미해진다.
    for (const s of this.room.teamOf(side)) this.used[s] = (this.used[s] ?? 0) + 1;

    // 개인전 — 판에 남은 다른 사람 **전원**에게 묻는다(2026-10-30 — 그 전에는 묻지 않고 즉시 멈췄다). 모두 수락해야 멈춘 채로 남고,
    // 한 명이라도 거절하거나 INDIVIDUAL_PAUSE_VOTE_SEC 안에 다 답하지 않으면 풀린다. 묻는 동안의 시간은 일시정지 시간에서 빠진다.
    const individual = this.room.state.mode === 'individual';
    const askable = individual
      ? this.askableIndividuals(playerId, side)
      : this.room.connectedHumansOf(p.team === 'A' ? 'B' : 'A');
    if (askable.length === 0) {
      this.applyPause({ playerId, team: side, nickname: p.nickname });
      return;
    }

    const timeoutMs = (individual ? INDIVIDUAL_PAUSE_VOTE_SEC : PAUSE_REQUEST_TIMEOUT_SEC) * 1000;
    this.asking = {
      playerId,
      team: side,
      nickname: p.nickname,
      kind: 'pause',
      waiting: individual ? new Set(askable.map(o => o.playerId)) : null,
      deadline: Date.now() + timeoutMs,
    };
    // 답을 기다리는 동안에도 멈춰 둔다(위 주석 참고). pauseState를 먼저 보내야 요청
    // 창이 뜬 화면의 뒤쪽 판이 이미 회색으로 죽어 있어, 무엇을 고르는 중인지 읽힌다.
    this.applyPause({ playerId, team: side, nickname: p.nickname });
    for (const o of askable) {
      this.room.sendTo(o.playerId, { type: 'pauseRequest', fromTeam: side, fromNickname: p.nickname, timeoutMs, kind: 'pause' });
    }
    this.requestTimer = setTimeout(() => this.settlePauseRequest(false, 'timeout'), timeoutMs);
  }

  /** 개인전에서 수락을 물을 사람 — 순위가 정해지지 않은 편의, 지금 접속해 있는, 나 아닌 사람(관전자는 자리가 없어 빠진다). */
  private askableIndividuals(exceptPlayerId: string, asker: SideId): PlayerConnection[] {
    const state = this.room.state;
    if (!state) return [];
    const mates = this.room.teamOf(asker);
    return state.turnOrder
      .filter(side => !state.teams[side]?.finish && !mates.includes(side))
      .flatMap(side => this.room.connectedHumansOf(side))
      .filter(o => o.playerId !== exceptPlayerId);
  }

  /**
   * 요청받은 쪽의 대답. 요청한 사람(팀)은 자기 요청에 스스로 답할 수 없다.
   * 팀전은 한 사람의 답으로 정해지고, 개인전은 물어본 사람 **전원**이 수락해야 성립한다(한 명이라도 거절하면 그 자리에서 끝).
   */
  respond(playerId: string, accept: boolean): void {
    const req = this.asking;
    if (!req) return;
    const p = this.room.playingMember(playerId);
    if (!p || this.room.sideOf(p) === req.team) return;
    if (req.waiting) {
      if (!req.waiting.has(playerId)) return;
      if (!accept) {
        this.settlePauseRequest(false, 'declined');
        return;
      }
      req.waiting.delete(playerId);
      if (req.waiting.size === 0) this.settlePauseRequest(true, 'accepted');
      return;
    }
    this.settlePauseRequest(accept, accept ? 'accepted' : 'declined');
  }

  /**
   * 개인전 투표에서 한 사람이 빠졌다(연결 끊김 · 항복 · 나가기). 요청한 사람이면 요청이 취소되고,
   * 답할 사람이면 그 사람을 빼고 — 남은 사람이 모두 이미 수락했으면 그 자리에서 성립한다.
   */
  dropVoter(playerId: string): void {
    const req = this.asking;
    if (!req) return;
    if (req.playerId === playerId) {
      this.settlePauseRequest(false, 'cancelled');
      return;
    }
    if (req.waiting?.delete(playerId) && req.waiting.size === 0) this.settlePauseRequest(true, 'accepted');
  }

  /**
   * 멈춘 게임을 다시 시작한다. **멈춘 사람(팀)은 곧바로** 푼다 — 팀전에서 상대가 곧바로 풀어버릴 수
   * 있으면 일시정지가 아무 의미도 없기 때문이다(그 팀이 전부 끊기면 방의 handleDisconnect가
   * 대신 풀어주므로 판이 영영 멈춰 있을 일은 없다).
   * 개인전에서는 멈추지 않은 사람도 누를 수 있다 — 그 사람을 뺀 나머지 전원에게 INDIVIDUAL_PAUSE_VOTE_SEC 동안 수락을 묻고,
   * 모두 수락하면 다시 시작한다(2026-10-30). 이 시간은 일시정지 시간 안에서 흐른다 — 자동 재개 시각이 먼저 오면 답과 무관하게 풀린다.
   */
  resume(playerId: string): void {
    if (!this.paused || !this.room.state) return;
    const p = this.room.players.get(playerId);
    if (!p) return;
    // 상대가 아직 고르는 중이면 풀지 않는다 — 그 시간은 "멈춤"이 아니라 "묻는 중"이고,
    // 여기서 풀어버리면 답이 도착했을 때 이미 흐르는 판을 다시 멈추게 된다.
    if (this.asking?.kind === 'pause') {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '상대의 답을 기다리는 중입니다.' });
      return;
    }
    const side = this.room.sideOf(p);
    if (!this.by || (side !== null && this.room.teamOf(this.by.team).includes(side))) {
      this.release();
      return;
    }
    if (this.room.state.mode !== 'individual') {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '일시정지를 요청한 쪽만 다시 시작할 수 있습니다.' });
      return;
    }
    // 개인전 — 순위가 정해진 사람 · 관전자는 판을 다시 열 수 없다
    if (side === null || this.room.state.teams[side]?.finish) {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '판에 남은 사람만 다시 시작을 요청할 수 있어요.' });
      return;
    }
    if (this.asking) {
      this.room.sendTo(playerId, { type: 'error', code: 'PAUSE_UNAVAILABLE', message: '이미 다시 시작 요청이 진행 중이에요.' });
      return;
    }
    const askable = this.askableIndividuals(playerId, side);
    if (askable.length === 0) {
      this.release();
      return;
    }
    const timeoutMs = INDIVIDUAL_PAUSE_VOTE_SEC * 1000;
    this.asking = {
      playerId,
      team: side,
      nickname: p.nickname,
      kind: 'resume',
      waiting: new Set(askable.map(o => o.playerId)),
      deadline: Date.now() + timeoutMs,
    };
    for (const o of askable) {
      this.room.sendTo(o.playerId, { type: 'pauseRequest', fromTeam: side, fromNickname: p.nickname, timeoutMs, kind: 'resume' });
    }
    this.requestTimer = setTimeout(() => this.settlePauseRequest(false, 'timeout'), timeoutMs);
    // 요청한 사람의 버튼이 "답을 기다리는 중"으로 바뀌도록(resumeVote) 상태를 다시 보낸다
    this.room.broadcast({ type: 'pauseState', state: this.room.snapshot() });
  }

  private settlePauseRequest(accepted: boolean, reason: 'accepted' | 'declined' | 'timeout' | 'cancelled'): void {
    const req = this.asking;
    if (!req) return;
    this.asking = null;
    if (this.requestTimer !== null) {
      clearTimeout(this.requestTimer);
      this.requestTimer = null;
    }
    // 요청자와 요청받은 쪽의 창을 **함께** 닫아야 하므로 방 전체에 알린다.
    this.room.broadcast({ type: 'pauseRequestResult', accepted, reason, kind: req.kind });

    // 다시 시작 요청 — 모두 수락했으면 풀고, 아니면 멈춘 채로 둔다(버튼을 "답을 기다리는 중"에서 되돌리도록 상태를 다시 보낸다).
    if (req.kind === 'resume') {
      if (accepted) this.release();
      else if (this.paused) this.room.broadcast({ type: 'pauseState', state: this.room.snapshot() });
      return;
    }

    // 묻는 동안 이미 멈춰 있었다(request 참고). 수락이면 그대로 두고 그때부터 자동 재개 시계를 건다
    // (묻던 시간은 일시정지 시간에서 뺀다). 거절·무응답·요청자 이탈이면 그 자리에서 풀어 판을 되돌린다.
    if (!accepted) {
      this.release();
    } else if (this.paused) {
      // ⚠️ 멈춤 자체는 달라진 것이 없어도 **한 번 더 보내야 한다** — 방금 pauseRequest를
      // 비웠으니 pausePendingAnswer가 false로 바뀌었고, 그걸 알리지 않으면 요청한 쪽
      // 버튼이 "응답을 기다리는 중"에 붙박인다(applyPause는 이미 멈춘 방에서 아무것도 안 한다).
      this.startPauseClock();
      this.room.broadcast({ type: 'pauseState', state: this.room.snapshot() });
    } else {
      this.applyPause(req);
    }
  }

  /**
   * 실제로 멈춘다 — 걸려 있던 타이머를 **남은 시간만 챙겨** 모두 걷어낸다.
   * 데드라인을 그대로 둔 채 타이머만 멈추면, 재개하는 순간 이미 지나간 시각이 되어
   * 그 턴이 곧바로 시간초과로 날아간다.
   */
  private applyPause(by: { playerId: string; team: SideId; nickname: string }): void {
    if (!this.room.state || this.room.state.phase !== 'playing' || this.paused) return;
    this.pausedTurnRemainingMs = this.room.turnTimer.deadline === 0 ? 0 : Math.max(0, this.room.turnTimer.deadline - Date.now());
    this.pausedTurnTotalMs = this.room.turnTimer.totalMs;
    this.pausedCpu = this.room.computer.suspend();
    this.room.settle.freeze();
    this.room.dropHeldActions();
    this.room.clearTimer(); // ⚠️ turnDeadline·turnTotalMs를 0으로 되돌린다 — 위에서 먼저 챙긴 이유다.
    this.paused = true;
    this.by = by;
    // 수락을 묻는 중이면 자동 재개 시계는 아직 걸지 않는다 — 묻는 시간은 일시정지 시간에서 뺀다(수락되면 settlePauseRequest가 건다).
    if (this.asking?.kind !== 'pause') this.startPauseClock();
    this.room.broadcast({ type: 'pauseState', state: this.room.snapshot() });
  }

  /**
   * 한 번의 일시정지에 상한을 둔다 — 멈춘 팀이 자리를 뜨면 상대는 풀 수도 없어
   * 영영 기다리게 된다(팀전은 푸는 것이 멈춘 팀뿐이다). 시간이 다 되면 서버가 대신 푼다 —
   * 개인전의 다시 시작 요청이 답을 기다리는 중이어도 그렇다(그 시간은 일시정지 시간 안이다).
   * 혼자 놀기에는 기다릴 상대가 없으므로 상한을 두지 않는다(원하는 만큼 멈춰둔다).
   */
  private startPauseClock(): void {
    if (!this.room.state || this.room.unlimited) return;
    this.clearPauseAutoResume();
    const maxMs = this.room.state.settings.pauseMaxMin * 60_000;
    this.pauseAutoResumeDeadline = Date.now() + maxMs;
    this.pauseAutoResumeTimer = setTimeout(() => {
      // 일시정지를 묻는 중에는 시계가 걸리지 않지만(applyPause), 설정을 바꿔도 안전하도록 그 요청은 거절과 같이 정리한다 —
      // 그쪽이 release까지 마친다. 다시 시작 요청은 release이 함께 걷는다.
      if (this.asking?.kind === 'pause') this.settlePauseRequest(false, 'timeout');
      else this.release();
    }, maxMs);
  }

  release(): void {
    if (!this.paused) return;
    // 답을 기다리던 요청이 남아 있으면 먼저 걷는다 — 다시 시작 요청은 성립한 것과 같고(판이 다시 흐른다),
    // 일시정지 요청은 취소다(멈춘 사람이 항복해 풀린 경우).
    const req = this.asking;
    if (req) {
      this.asking = null;
      if (this.requestTimer !== null) {
        clearTimeout(this.requestTimer);
        this.requestTimer = null;
      }
      this.room.broadcast({
        type: 'pauseRequestResult',
        accepted: req.kind === 'resume',
        reason: req.kind === 'resume' ? 'accepted' : 'cancelled',
        kind: req.kind,
      });
    }
    this.paused = false;
    this.by = null;
    this.clearPauseAutoResume();

    const turnMs = this.pausedTurnRemainingMs;
    const totalMs = this.pausedTurnTotalMs;
    const cpu = this.pausedCpu;
    this.pausedTurnRemainingMs = 0;
    this.pausedTurnTotalMs = 0;
    this.pausedCpu = null;
    this.room.settle.thaw();

    if (this.room.state && this.room.state.phase === 'playing') {
      if (turnMs > 0) {
        this.room.turnTimer.start(totalMs, turnMs);
      } else {
        // 남은 시간이 0이면(멈추기 직전에 이미 다 써버린 경우) 그 턴을 그대로 시간초과로
        // 날리지 않고 새로 시간을 준다 — 멈춰 있는 동안에는 아무도 생각할 수 없었다.
        this.room.resetTimer();
      }
      if (cpu !== null) this.room.computer.resume(cpu);
      else this.room.computer.schedule(); // 멈춘 사이 차례가 봇에게 넘어갔을 수 있다
    }

    this.room.broadcast({ type: 'pauseState', state: this.room.snapshot() });
  }

  /** 최대 시간 타이머만 걷어낸다 — 재개·종료 양쪽이 함께 쓴다. */
  private clearPauseAutoResume(): void {
    if (this.pauseAutoResumeTimer !== null) {
      clearTimeout(this.pauseAutoResumeTimer);
      this.pauseAutoResumeTimer = null;
    }
    this.pauseAutoResumeDeadline = 0;
  }

  /** 게임이 끝났을 때 남아 있는 일시정지 상태·요청을 조용히 걷어낸다(알림 없음). */
  reset(): void {
    this.paused = false;
    this.by = null;
    this.clearPauseAutoResume();
    this.pausedTurnRemainingMs = 0;
    this.pausedTurnTotalMs = 0;
    this.pausedCpu = null;
    this.room.settle.thaw();
    this.asking = null;
    if (this.requestTimer !== null) {
      clearTimeout(this.requestTimer);
      this.requestTimer = null;
    }
  }
}
