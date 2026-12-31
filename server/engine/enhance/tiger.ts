import type { Cast, CastResult } from './cast';

export function castTiger(c: Cast): CastResult {
  throw new Error('아직 만들지 않았다: tiger ' + c.side);
}
