import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { needsTarget } from 'shared';
import type { TargetSkill } from '@/components/game/TargetPicker';
import { isFinished, opponentOrder } from '@/lib/individual';
import { levelOf } from '@/lib/skills';

/**
 * 상대를 고르는 기술(shared의 needsTarget)의 대상 고르기 — PC · 폰 개인전 화면이 함께 쓴다. 창은 TargetPicker가 그린다.
 *
 * 카드를 바닥에 찍는 연출(SkillChoiceBar의 slam)은 대상을 고른 직후로 미룬다 — handleChoose가 true를 돌려주면 미룬 것이다(취소하면 버린다).
 */
export function useTargetPicking({ gameState, preview, mySide, isMyChoiceTurn, skipSingle, onOpen, onUse, showAttacked, onChooseSkill }: {
  gameState: ClientGameState;
  /** 화면상 경험치를 얹은 상태 — 레벨에 따라 대상이 필요한 기술이 갈린다 */
  preview: ClientGameState;
  mySide: SideId | null;
  isMyChoiceTurn: boolean;
  /** 고를 상대가 한 명뿐이면 창을 띄우지 않고 그 사람에게 쓴다 */
  skipSingle: boolean;
  /** 창을 여는 순간 · 기술을 쓰는 순간(폰의 카드 띠 머물기) */
  onOpen?: () => void;
  onUse?: () => void;
  showAttacked: (target: SideId) => void;
  onChooseSkill: (animal: Animal, target?: SideId) => void;
}) {
  const [picking, setPicking] = useState<TargetSkill | null>(null);
  // 폰 — 한 번 눌러 고른 상대
  const [pickFocus, setPickFocus] = useState<SideId | null>(null);
  // 고른 기술 카드의 칸 — 창이 복제해 화면 아래 가운데로 들어 올린다(TargetPicker useSkillLift)
  const [pickCell, setPickCell] = useState<HTMLElement | null>(null);
  const pendingSlam = useRef<(() => void) | null>(null);
  const targets = useMemo(() => opponentOrder(gameState, mySide, mySide).filter(s => !isFinished(gameState, s)), [gameState, mySide]);

  const close = useCallback(() => {
    pendingSlam.current = null;
    setPicking(null);
    setPickFocus(null);
  }, []);
  // 차례가 끝났거나(시간초과 등) 내 선택 차례가 아니게 되면 열어 둘 이유가 없다
  useEffect(() => {
    if (!isMyChoiceTurn) close();
  }, [isMyChoiceTurn, close]);

  const use = useCallback(
    (animal: Animal, target?: SideId) => {
      onUse?.();
      pendingSlam.current?.();
      if (target !== undefined) showAttacked(target);
      onChooseSkill(animal, target);
      close();
    },
    [onUse, showAttacked, onChooseSkill, close],
  );
  const handleChoose = useCallback(
    (animal: Animal, slam: () => void, cell: HTMLElement | null) => {
      const level = mySide ? levelOf(preview, mySide, animal) : 0;
      if ((animal !== 'tiger' && animal !== 'mermaid') || !needsTarget(gameState, animal, level)) {
        use(animal);
        return;
      }
      if (targets.length === 0) return;
      if (skipSingle && targets.length === 1) {
        use(animal, targets[0]);
        return;
      }
      pendingSlam.current = slam;
      setPickCell(cell);
      setPicking(animal);
      setPickFocus(null);
      onOpen?.();
      return true;
    },
    [gameState, preview, mySide, targets, skipSingle, onOpen, use],
  );
  const handlePick = useCallback((target: SideId) => { if (picking) use(picking, target); }, [picking, use]);

  return { picking, pickFocus, setPickFocus, pickCell, targets, handleChoose, handlePick, cancelPick: close };
}
