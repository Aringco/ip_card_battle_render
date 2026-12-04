import type { LobbyChatMessage, ServerMessage } from 'shared';
import { CHAT_HISTORY_MAX } from 'shared';

/** 대기실 채팅 — 사람이 친 말과 방에서 일어난 일(안내줄)이 한 줄기로 섞인다 */
export class LobbyChat {
  /** 기록(링 버퍼) — 나중에 들어오거나 재접속한 사람에게 그대로 넘겨준다 */
  readonly log: LobbyChatMessage[] = [];
  private seq = 0;

  constructor(private broadcast: (msg: ServerMessage) => void) {}

  /** 채팅 한 줄을 기록에 남기고 방 전체에 중계한다. */
  push(msg: Omit<LobbyChatMessage, 'id'>): void {
    this.seq += 1;
    const message: LobbyChatMessage = { ...msg, id: this.seq };
    this.log.push(message);
    if (this.log.length > CHAT_HISTORY_MAX) this.log.shift();
    this.broadcast({ type: 'chatMessage', message });
  }

  /** 방에서 일어난 일(입장·퇴장·팀 변경 등)의 안내줄 */
  system(text: string): void {
    this.push({ kind: 'system', memberId: null, nickname: '', team: null, wasHost: false, text });
  }
}
