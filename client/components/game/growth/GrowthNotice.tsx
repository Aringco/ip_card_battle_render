'use client';

import { useEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId, TreeCardId } from 'shared';
import { ANIMALS, treeCard } from 'shared';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';
import { sideColor, sideName } from '@/lib/individual';

/** 알림 하나가 떠 있는 시간 — 26-growth.css의 growthNote와 짝 */
const SHOW_MS = 3600;
/** 한 줄에 적는 능력 수 — 봇은 쌓인 것을 한꺼번에 고른다 */
const MAX_ITEMS = 3;
/** 한꺼번에 떠 있는 알림 수 */
const MAX_NOTES = 3;
/** 여럿이면 전설 · 희귀부터 적는다 */
const WEIGHT = { level: 0, rare: 1, legend: 2 } as const;

interface Item { animal: Animal; id: TreeCardId }
interface Note { key: number; side: SideId; items: Item[] }
type Ranks = Record<SideId, Partial<Record<TreeCardId, number>>>;

function ranksOf(state: ClientGameState): Ranks {
  return Object.fromEntries(Object.entries(state.enhance?.tree ?? {}).map(([side, t]) => [side, Object.assign({}, ...ANIMALS.map(a => t.cards[a].picks))]));
}

/**
 * 남이 스킬 트리에서 고른 것을 잠깐 알린다(SKILL_TREE_CONCEPT.md §6) — 보고 맞서는 카드를 고를 수 있게.
 * 이벤트가 아니라 **직전 상태와 견줘** 안다: 사람의 고르기는 growthUpdate로, 봇의 고르기는 actionResult에 얹혀 와서 길이 둘이다.
 * 처음 받은 상태(입장 · 재접속)는 기준으로만 삼고 알리지 않는다.
 */
export function GrowthNotice({ state, me }: { state: ClientGameState; me: SideId | null }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const before = useRef<Ranks | null>(null);
  const seq = useRef(0);
  const tree = state.enhance?.tree;
  useEffect(() => {
    const prev = before.current;
    const now = ranksOf(state);
    before.current = now;
    if (!prev) return;
    const added: Note[] = [];
    for (const side of Object.keys(now)) {
      if (side === me) continue;
      const items = ANIMALS.flatMap(animal =>
        (Object.entries(state.enhance!.tree[side].cards[animal].picks) as Array<[TreeCardId, number]>)
          .filter(([id, rank]) => rank > (prev[side]?.[id] ?? 0))
          .map(([id]) => ({ animal, id })),
      ).sort((x, y) => WEIGHT[treeCard(y.id).kind] - WEIGHT[treeCard(x.id).kind]);
      if (items.length > 0) added.push({ key: ++seq.current, side, items });
    }
    if (added.length > 0) setNotes(list => [...list, ...added].slice(-MAX_NOTES));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, me]);

  if (notes.length === 0) return null;
  return (
    <div className="growth-notes" role="status">
      {notes.map(n => (
        <NoteRow key={n.key} note={n} name={sideName(state, n.side)} color={sideColor(state, n.side)} onDone={() => setNotes(list => list.filter(x => x.key !== n.key))} />
      ))}
    </div>
  );
}

function NoteRow({ note, name, color, onDone }: { note: Note; name: string; color: string; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = gameTimeout(() => done.current(), SHOW_MS);
    return () => clearGameTimeout(t);
  }, []);
  return (
    <p className="growth-note" style={{ ['--pc' as string]: color }}>
      <strong>{name}</strong>
      {note.items.slice(0, MAX_ITEMS).map(i => (
        <span key={i.id}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/howto/face_${i.animal}.webp`} alt="" />
          {treeCard(i.id).name}
        </span>
      ))}
      {note.items.length > MAX_ITEMS && <span>외 {note.items.length - MAX_ITEMS}</span>}
    </p>
  );
}
