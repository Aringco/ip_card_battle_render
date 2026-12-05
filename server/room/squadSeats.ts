import type { SquadId } from 'shared';
import { SQUADS, SQUAD_MAX, SQUAD_MIN, SQUAD_SIZE_MAX } from 'shared';

/**
 * 강화전 팀전의 대기실 자리 — 누가 어느 팀인가(사람의 playerId · 봇의 botId → 팀).
 * 자리 자체는 개인전의 플레이어석 그대로이고, 이것은 그 위에 얹은 팀 표시다. 플레이어석에서 빠지면 leave로 지운다.
 */
export class SquadSeats {
  private of = new Map<string, SquadId>();
  /** 열려 있는 팀(빈 팀도) — SQUADS의 순서 */
  open: SquadId[] = SQUADS.slice(0, SQUAD_MIN).map(s => s.id);

  squadOf(id: string): SquadId | undefined {
    return this.of.get(id);
  }

  size(squad: SquadId): number {
    let n = 0;
    for (const s of this.of.values()) if (s === squad) n++;
    return n;
  }

  /** 앉힌다 — 팀을 정하지 않으면 가장 적은 팀. 그 팀이 없거나 가득 찼으면 false */
  sit(id: string, squad?: SquadId): boolean {
    const want = squad ?? [...this.open].sort((a, b) => this.size(a) - this.size(b))[0];
    if (!this.open.includes(want)) return false;
    if (this.of.get(id) === want) return true;
    if (this.size(want) >= SQUAD_SIZE_MAX) return false;
    this.of.set(id, want);
    return true;
  }

  leave(id: string): void {
    this.of.delete(id);
  }

  /** 팀 하나 더하기 — 비어 있는 첫 색 */
  add(): boolean {
    const next = SQUADS.find(s => !this.open.includes(s.id));
    if (!next || this.open.length >= SQUAD_MAX) return false;
    this.open = SQUADS.map(s => s.id).filter(id => id === next.id || this.open.includes(id));
    return true;
  }

  /** 빈 팀 지우기 — 두 팀 아래로는 못 지운다 */
  remove(squad: SquadId): boolean {
    if (!this.open.includes(squad) || this.open.length <= SQUAD_MIN || this.size(squad) > 0) return false;
    this.open = this.open.filter(id => id !== squad);
    return true;
  }
}
