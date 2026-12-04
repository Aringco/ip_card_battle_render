import type { BotLevel, LobbyPlayer, PlayerColorId } from 'shared';
import { PLAYER_SEAT } from 'shared';
import type { BotMember } from './types';

/** 방의 봇 명단(botId → 봇). 자리 목록에 앉히는 일은 방이 한다. */
export class BotRoster extends Map<string, BotMember> {
  private seq = 0;

  /** 새 봇 — 이름은 "봇 1"부터 비어 있는 번호 */
  create(level: BotLevel, memberId: string, color: PlayerColorId, humanNames: string[]): BotMember {
    const taken = new Set<string>([...humanNames, ...[...this.values()].map(b => b.nickname)]);
    let n = 1;
    while (taken.has(`🤖 봇 ${n}`)) n++;
    const bot: BotMember = { botId: `bot:${++this.seq}`, memberId, nickname: `🤖 봇 ${n}`, color, level };
    this.set(bot.botId, bot);
    return bot;
  }

  byMemberId(memberId: string): BotMember | undefined {
    for (const b of this.values()) if (b.memberId === memberId) return b;
    return undefined;
  }

  /** 대기실 목록의 줄 — 봇은 언제나 준비 완료 · 접속 중이다 */
  lobbyRows(): [string, LobbyPlayer][] {
    return [...this.values()].map(b => [b.botId, {
      memberId: b.memberId, nickname: b.nickname, team: PLAYER_SEAT, ready: true, connected: true, color: b.color, bot: b.level,
    }]);
  }
}
