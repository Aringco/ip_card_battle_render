import type { BotLevel, GameEvent, GameState, SideId } from 'shared';
import { aiMode, getBotPool } from '../ai/pool';
import { heuristicDecision, isLegalDecision, type BotDecision } from '../ai/searchBot';
import { acornOfferOpen } from '../engine/acorn';
import { processAcornPick, processPass, processPlayerAction, processSkillChoice } from '../engine/gameEngine';
import { settleGraceMs } from '../settleTiming';
import { CPU_SKILL_THINK_MAX_MS, CPU_SKILL_THINK_MIN_MS, CPU_THINK_MAX_MS, CPU_THINK_MIN_MS } from './types';

/** 봇이 방에 묻는 것 · 부탁하는 것 */
export interface ComputerContext {
  state(): GameState | null;
  /** 지금 봇이 두어도 되는가(멈춘 판 · 시연 · 봇이 없는 방이면 false) */
  enabled(): boolean;
  individual(): boolean;
  /** 지금 봇이 두어야 하는 편 — 없으면 null */
  sideNow(): SideId | null;
  levelOf(side: SideId): BotLevel;
  /** 판이 아직 붙들려 있는 시간(시작 룰렛) — 그 뒤에 생각하기 시작한다 */
  holdMs(): number;
  /** 엔진이 낸 결과를 방에 반영한다(시계 · 방송 · 다음 봇). keepTimer면 시계는 그대로 둔다 */
  apply(state: GameState, events: GameEvent[], keepTimer?: boolean): void;
}

/** 컴퓨터 플레이어 — 생각하는 척 기다렸다가 한 수를 둔다(옛 혼자 놀기의 컴퓨터와 개인전 봇이 같은 길) */
export class ComputerPlayer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  // 컴퓨터 타이머가 터질 예정인 시각 — 일시정지할 때 "얼마나 남았는지"를 재려면
  // 핸들만으로는 알 수 없어 따로 기억해둔다.
  private deadline = 0;
  // 탐색 봇(AI_BOT=on|shadow) — 컴퓨터가 "생각하는 척" 기다리는 동안 worker에서 미리 계산해 둔 답.
  // seq는 결정 지점마다 오른다 — 늦게 온 지난 지점의 답을 지금 지점에 쓰지 않는다.
  private aiSeq = 0;
  private aiResult: { seq: number; side: SideId; decision: BotDecision | null } | null = null;

  constructor(private room: ComputerContext) {}

  clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** 다음 수까지 남은 시간 — 기다리는 수가 없으면 null */
  remaining(): number | null {
    return this.timer !== null ? Math.max(0, this.deadline - Date.now()) : null;
  }

  /**
   * 싱글 모드 — 컴퓨터(B팀) 차례(장소 클릭 또는 스킬 선택)가 되면 잠시 "생각하는" 척한 뒤
   * 무작위로 진행한다. lastActionEvents는 방금 브로드캐스트한 액션의 이벤트로, 행동 선택
   * 차례일 때 그 연출이 화면에서 끝날 때까지 기다리는 데 쓴다(CPU_SKILL_THINK_* 참고).
   */
  schedule(lastActionEvents?: GameEvent[]): void {
    const state = this.room.state();
    if (!this.room.enabled() || !state || state.phase !== 'playing') return;
    if (this.timer !== null) return;
    // 지금 봇이 둘 편(옛 혼자 놀기는 B, 봇 방은 자리 주인이 봇인 편) — 없으면 사람 차례다
    const side = this.room.sideNow();
    if (side === null) return;
    // 도토리 카드 고르기 — 봇은 고르기 창이 뜬 뒤(직전 연출이 끝난 뒤) 잠시 생각하고 고른다(여럿이면 하나씩 차례로)
    if (state.enhance?.acorn?.offer) {
      const graceMs = this.room.holdMs() + (lastActionEvents ? settleGraceMs(lastActionEvents, true) : 0);
      const acornDelay = graceMs + CPU_SKILL_THINK_MIN_MS + Math.floor(Math.random() * (CPU_THINK_MAX_MS - CPU_SKILL_THINK_MIN_MS));
      this.requestAiDecision(side, acornDelay);
      this.start(acornDelay);
      return;
    }

    // 행동 선택은 자기가 방금 뽑은 카드의 연출이 끝난 뒤부터 시간을 센다. 장소 선택은
    // 직전 액션이 이미 상대 턴에 끝나 있으므로 기존대로 처리 시각부터 그대로 센다.
    // ⚠️ 개인전은 봇끼리 차례가 이어지므로 장소 선택도 직전 연출(앞 봇의 기술 등)을 기다린다 — 안 그러면 연출 도중에 다음 봇이 뽑는다.
    const isSkillChoice = state.pendingChoice === side;
    const [minMs, maxMs] = isSkillChoice
      ? [CPU_SKILL_THINK_MIN_MS, CPU_SKILL_THINK_MAX_MS]
      : [CPU_THINK_MIN_MS, CPU_THINK_MAX_MS];
    const needsGrace = isSkillChoice || this.room.individual();
    const graceMs = needsGrace && lastActionEvents ? settleGraceMs(lastActionEvents, !!state.enhance) : 0;

    const delay = this.room.holdMs() + graceMs + minMs + Math.floor(Math.random() * (maxMs - minMs));
    this.requestAiDecision(side, delay);
    this.start(delay);
  }

  /**
   * 이 편의 수를 탐색 봇에게 묻는가 — 봇 방은 '어려움' 봇, 옛 혼자 놀기 컴퓨터는 AI_BOT(on · shadow)이 켜져 있을 때.
   * 쉬움 · 보통은 규칙형이라 묻지 않는다.
   */
  private usesSearch(side: SideId): 'on' | 'shadow' | null {
    if (this.room.individual()) return this.room.levelOf(side) === 'hard' ? 'on' : null;
    const mode = aiMode();
    return mode === 'off' ? null : mode;
  }

  /**
   * 탐색 봇에게 이 결정 지점의 수를 묻는다 — 컴퓨터가 어차피 기다리는 시간(연출 + 생각하는 척) 안에서 worker가 계산하므로
   * 사람이 느끼는 지연은 늘지 않는다. 그 시간 안에 답이 없으면(바쁨 · 늦음) act가 규칙형(보통)으로 둔다.
   */
  private requestAiDecision(side: SideId, waitMs: number): void {
    const seq = ++this.aiSeq;
    this.aiResult = null;
    const state = this.room.state();
    if (!state || this.usesSearch(side) === null) return;
    void getBotPool().decide(state, side, waitMs).then(decision => {
      if (seq === this.aiSeq) this.aiResult = { seq, side, decision };
    });
  }

  /** 이번 수 — 탐색 봇을 쓰는 편이고 쓸 수 있는 답이 있으면 그것, 아니면 규칙형의 수(heuristic) */
  private choose(side: SideId, heuristic: BotDecision): BotDecision {
    const state = this.room.state();
    const mode = this.usesSearch(side);
    const r = this.aiResult;
    this.aiResult = null;
    this.aiSeq++;
    if (mode === null || !state) return heuristic;
    const pool = getBotPool();
    if (!r || r.side !== side || r.decision === null) { pool.note('notReady'); return heuristic; }
    if (!isLegalDecision(state, side, r.decision)) { pool.note('illegal'); return heuristic; }
    if (mode === 'shadow') {
      pool.note(JSON.stringify(r.decision) === JSON.stringify(heuristic) ? 'shadowSame' : 'shadowDiff');
      return heuristic;
    }
    pool.note('used');
    return r.decision;
  }

  /** 다음 수를 두기까지의 대기 타이머 — 일시정지 재개에서도 같은 길을 쓴다. */
  start(delayMs: number): void {
    this.deadline = Date.now() + delayMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.act();
    }, delayMs);
  }

  private act(): void {
    const state = this.room.state();
    if (!state || state.phase !== 'playing') return;

    let result: { state: GameState; events: ReturnType<typeof processPlayerAction>['events'] };
    // 먼저 기존 컴퓨터의 수를 정해 두고(탐색 봇이 꺼져 있거나 답이 없을 때 그대로 쓴다), choose가 최종 수를 고른다
    // (도토리 카드 고르기가 떠 있는데 봇이 모두 골랐으면 null — 사람이 고를 때까지 기다린다)
    const side = this.room.sideNow();
    if (side === null) return;
    // 어려움 봇이 답을 못 받으면 보통으로 대신 둔다(쉬움으로 떨어지지 않게)
    const level = this.room.levelOf(side) === 'easy' ? 'easy' : 'normal';
    const heuristic = heuristicDecision(state, side, Math.random, level);
    if (heuristic === null) return;
    const decision = this.choose(side, heuristic);

    if (decision.kind === 'acorn') {
      // 고르기가 닫히지 않았으면(사람 · 다른 봇이 아직) 타이머는 그대로 둔다
      const picked = processAcornPick(state, side, decision.id);
      this.room.apply(picked.state, picked.events, acornOfferOpen(picked.state));
      return;
    }
    if (decision.kind === 'skill') {
      result = processSkillChoice(state, decision.animal, decision.target);
      // 엔진이 받지 않았으면(대상이 틀렸다 등) 이벤트가 없다 — 빈 actionResult는 화면이 "재접속"으로 읽으므로 턴을 마친다
      if (result.events.length === 0) result = processPass(state);
    }
    else if (decision.kind === 'pass') result = processPass(state);
    else result = processPlayerAction(state, decision.place);

    this.room.apply(result.state, result.events);
  }
}
