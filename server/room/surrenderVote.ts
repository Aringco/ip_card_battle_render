import type { ServerMessage, SideId } from 'shared';
import { SURRENDER_VOTE_SEC } from 'shared';

/**
 * 강화전 팀전의 항복 투표 — 그 팀의 접속한 사람 과반수(h명 중 ⌊h/2⌋+1)가 찬성하면 팀 전원이 진다. 봇은 세지 않고, 무응답은 반대다.
 * 팀마다 하나씩 열린다(한 팀의 투표가 다른 팀을 막지 않는다).
 */
interface Vote {
  side: SideId;
  nickname: string;
  voters: Set<string>;
  yes: Set<string>;
  no: Set<string>;
  deadline: number;
  timer: ReturnType<typeof setTimeout>;
}

export class SurrenderVotes {
  private votes = new Map<string, Vote>(); // 팀 → 투표

  constructor(
    private sendTo: (playerId: string, msg: ServerMessage) => void,
    /** 가결 — 그 편의 팀이 진다 */
    private onPass: (side: SideId) => void,
  ) {}

  /** 항복을 꺼낸 사람은 찬성이다. 이미 열려 있으면 그 사람의 찬성으로 센다. */
  start(squad: string, side: SideId, playerId: string, nickname: string, voters: string[]): void {
    if (!this.votes.has(squad)) {
      this.votes.set(squad, {
        side, nickname, voters: new Set(voters), yes: new Set(), no: new Set(),
        deadline: Date.now() + SURRENDER_VOTE_SEC * 1000,
        timer: setTimeout(() => this.close(squad, false), SURRENDER_VOTE_SEC * 1000),
      });
    }
    this.respond(playerId, true);
  }

  respond(playerId: string, accept: boolean): void {
    for (const [squad, v] of this.votes) {
      if (!v.voters.has(playerId)) continue;
      v.yes.delete(playerId);
      v.no.delete(playerId);
      (accept ? v.yes : v.no).add(playerId);
      this.count(squad, v);
    }
  }

  /** 투표할 사람이 나가거나 끊겼다 — 빼고 다시 센다 */
  drop(playerId: string): void {
    for (const [squad, v] of this.votes) {
      if (!v.voters.delete(playerId)) continue;
      v.yes.delete(playerId);
      v.no.delete(playerId);
      if (v.yes.size === 0) this.close(squad, false);
      else this.count(squad, v);
    }
  }

  /** 판이 끝났다 */
  reset(): void {
    for (const v of this.votes.values()) clearTimeout(v.timer);
    this.votes.clear();
  }

  private count(squad: string, v: Vote): void {
    const need = Math.floor(v.voters.size / 2) + 1;
    if (v.yes.size >= need) return this.close(squad, true);
    if (v.voters.size - v.no.size < need) return this.close(squad, false);
    for (const id of v.voters) {
      this.sendTo(id, {
        type: 'surrenderVote', nickname: v.nickname, yes: v.yes.size, need,
        voted: v.yes.has(id) || v.no.has(id), timeoutMs: Math.max(0, v.deadline - Date.now()),
      });
    }
  }

  private close(squad: string, passed: boolean): void {
    const v = this.votes.get(squad);
    if (!v) return;
    clearTimeout(v.timer);
    this.votes.delete(squad);
    for (const id of v.voters) this.sendTo(id, { type: 'surrenderResult', passed });
    if (passed) this.onPass(v.side);
  }
}
