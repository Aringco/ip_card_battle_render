import { SETTLE_WAIT_EXTRA_MS } from '../settleTiming';

/**
 * 화면의 연출이 끝났는가 — 다음 수(봇 · 사람 · 시간초과)를 그때까지 붙든다(2026-12-06).
 *
 * 예전에는 서버가 연출 길이를 **짐작만** 했다(settleGraceMs). 화면이 그보다 느리면(느린 기기 · 서버와 화면의 버전이 어긋남)
 * 다음 수가 연출 도중에 도착하고, 화면은 그 순간 돌던 연출을 모두 걷어 서버 진실로 맞춘다 — 짝이 상대 카드로 날아가는 연출이
 * 통째로 사라졌다. 지금은 actionResult마다 번호(seq)를 붙이고, 화면이 그 번호의 연출을 다 보이면 `settled`로 알린다.
 * 짐작(settleGraceMs)은 **최소** 대기로 남는다 — 빠른 화면에서는 예전과 같고, 느린 화면만 그만큼 더 기다린다.
 *
 * - 기다리는 사람: 연결된 사람 중 관전석이 아닌 사람(순위가 정해져 지켜보는 사람 포함) — 그중 `settled`를 한 번이라도 보낸 연결만
 *   (옛 화면 · 부하 시험 스크립트 · 테스트의 가짜 ws는 보내지 않으므로 예전처럼 짐작만 한다). 재접속하면 다시 보낼 때까지 빠진다.
 * - 상한: 짐작 + SETTLE_WAIT_EXTRA_MS. 화면이 멈추거나 사라져도 판이 영영 서지 않는다.
 * - 일시정지 동안은 상한 시계도 멈춘다(화면의 연출도 그 자리에서 멈춘다 — lib/gameClock). 그동안 열려도 기다리던 것은 재개 뒤에 푼다.
 */
export class SettleGate {
  /** 마지막으로 보낸 actionResult의 번호 — snapshot에 실린다 */
  seq = 0;
  private waiting = new Set<string>();
  /** 상한 시각 — 지나면 기다리지 않는다 */
  private capAt = 0;
  /** 짐작한 연출 끝 시각 — 이보다 늦게 열리면 "늦게 열렸다" */
  private estimateAt = 0;
  private capTimer: ReturnType<typeof setTimeout> | null = null;
  /** 멈춰 있는 동안 남은 상한(ms) — null이면 멈추지 않았다 */
  private frozenCapMs: number | null = null;
  private frozenEstimateMs = 0;
  /** `settled`를 보낸 적 있는 연결(사람 id) */
  private capable = new Set<string>();
  private waiters: Array<() => void> = [];
  /** 이번 번호에 기다릴 사람이 있었고 아직 열리지 않았다 — 열리는 순간 onOpen을 한 번 부른다 */
  private closed = false;

  /**
   * @param onOpen 기다릴 사람이 있던 번호가 열리는 순간(기다리던 것을 풀기 전에) 부른다 — late는 짐작보다 늦게 열렸는가
   */
  constructor(private onOpen: (late: boolean) => void = () => {}) {}

  /** 새 actionResult를 보낸다 — 이번에 기다릴 사람(후보 중 settled를 보내는 연결)과 짐작한 연출 길이 */
  begin(candidates: Iterable<string>, estimateMs: number): number {
    this.seq++;
    this.waiting = new Set([...candidates].filter(id => this.capable.has(id)));
    const now = Date.now();
    this.estimateAt = now + estimateMs;
    this.capAt = now + estimateMs + SETTLE_WAIT_EXTRA_MS;
    this.closed = this.waiting.size > 0;
    this.armCap();
    return this.seq;
  }

  /** 화면이 그 번호의 연출을 다 보였다 */
  settled(playerId: string, seq: number): void {
    this.capable.add(playerId);
    if (seq !== this.seq) return;
    if (this.waiting.delete(playerId)) this.flushIfOpen();
  }

  /** 연결이 끊겼다 · 다시 붙었다 — 다시 settled를 보낼 때까지 기다리지 않는다 */
  forget(playerId: string): void {
    this.capable.delete(playerId);
    if (this.waiting.delete(playerId)) this.flushIfOpen();
  }

  /** 지금 다음 수를 받아도 되는가 */
  isOpen(): boolean {
    if (this.frozenCapMs !== null) return false;
    return this.waiting.size === 0 || Date.now() >= this.capAt;
  }

  /** 열리면 fn을 부른다(이미 열려 있으면 곧바로). 돌려준 함수로 취소한다 */
  wait(fn: () => void): () => void {
    if (this.isOpen()) {
      fn();
      return () => {};
    }
    this.waiters.push(fn);
    return () => {
      const i = this.waiters.indexOf(fn);
      if (i >= 0) this.waiters.splice(i, 1);
    };
  }

  /** 일시정지 — 상한 시계를 멈춘다 */
  freeze(): void {
    if (this.frozenCapMs !== null) return;
    const now = Date.now();
    this.frozenCapMs = Math.max(0, this.capAt - now);
    this.frozenEstimateMs = Math.max(0, this.estimateAt - now);
    this.clearCap();
  }

  /** 재개 — 멈췄던 만큼 상한을 미루고, 그사이 열렸으면 기다리던 것을 푼다 */
  thaw(): void {
    if (this.frozenCapMs === null) return;
    const now = Date.now();
    this.capAt = now + this.frozenCapMs;
    this.estimateAt = now + this.frozenEstimateMs;
    this.frozenCapMs = null;
    this.armCap();
    this.flushIfOpen();
  }

  /** 판이 끝났다 · 방이 정리된다 — 기다리던 것을 버린다 */
  reset(): void {
    this.waiters = [];
    this.waiting.clear();
    this.closed = false;
    this.frozenCapMs = null;
    this.clearCap();
  }

  private armCap(): void {
    this.clearCap();
    if (this.waiting.size === 0) return;
    const ms = Math.max(0, this.capAt - Date.now());
    this.capTimer = setTimeout(() => {
      this.capTimer = null;
      this.flushIfOpen();
    }, ms);
  }

  private clearCap(): void {
    if (this.capTimer !== null) {
      clearTimeout(this.capTimer);
      this.capTimer = null;
    }
  }

  private flushIfOpen(): void {
    if (!this.isOpen()) return;
    this.clearCap();
    this.waiting.clear();
    if (this.closed) {
      this.closed = false;
      this.onOpen(Date.now() > this.estimateAt);
    }
    // 하나씩 푼다 — 푼 것이 새 actionResult를 보내면(begin) 다시 닫히고, 남은 것은 다음에 열릴 때까지 기다린다
    while (this.waiters.length > 0 && this.isOpen()) this.waiters.shift()!();
  }
}
