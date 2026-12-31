import type { SquadId } from 'shared';
import { SQUADS, SQUAD_COUNT } from 'shared';

/**
 * 강화전 팀전의 대기실 자리 — 누가 어느 팀인가(사람의 playerId · 봇의 botId → 팀).
 * 자리 자체는 개인전의 플레이어석 그대로이고, 이것은 그 위에 얹은 팀 표시다. 플레이어석에서 빠지면 leave로 지운다.
 */
export class SquadSeats {
  private of = new Map<string, SquadId>();
  /** 방의 두 팀(빈 팀도) */
  readonly open: SquadId[] = SQUADS.slice(0, SQUAD_COUNT).map(s => s.id);

  squadOf(id: string): SquadId | undefined {
    return this.of.get(id);
  }

  size(squad: SquadId): number {
    let n = 0;
    for (const s of this.of.values()) if (s === squad) n++;
    return n;
  }

  /**
   * 앉힌다 — 팀을 정하지 않으면 가장 적은 팀. 그 팀이 없으면 false.
   * 한 팀의 인원은 여기서 막지 않는다 — 막으면 2:2로 찬 방에서 아무도 팀을 바꿀 수 없다. 잠시 3:1이 되어도 시작 조건(팀 인원이 같다)이 거른다.
   */
  sit(id: string, squad?: SquadId): boolean {
    const want = squad ?? [...this.open].sort((a, b) => this.size(a) - this.size(b))[0];
    if (!this.open.includes(want)) return false;
    this.of.set(id, want);
    return true;
  }

  leave(id: string): void {
    this.of.delete(id);
  }
}
