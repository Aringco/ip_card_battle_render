import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { alliesOf, isResting, targetSpec } from 'shared';
import { isFinished } from '@/lib/individual';
import { boardSides } from '@/lib/squads';
import { levelOf } from '@/lib/skills';

/**
 * 대상을 고르는 기술(shared의 targetSpec)의 대상 고르기 — PC · 폰 개인전 화면이 함께 쓴다. 창은 TargetPicker가 그린다.
 * 강화전 팀전은 **아군 → 상대** 순서로 고른다(둘 다 필요한 것은 Lv.6+ 디자인어뿐). 상대 창에서 취소하면 아군 창으로 돌아간다.
 *
 * 카드를 바닥에 찍는 연출(SkillChoiceBar의 slam)은 대상을 고른 직후로 미룬다 — handleChoose가 true를 돌려주면 미룬 것이다(취소하면 버린다).
 */
export function useTargetPicking({ gameState, preview, mySide, isMyChoiceTurn, skipSingle, onOpen, onUse, showAttacked, showHelped, onChooseSkill }: {
  gameState: ClientGameState;
  /** 화면상 경험치를 얹은 상태 — 레벨에 따라 대상이 필요한 기술이 갈린다 */
  preview: ClientGameState;
  mySide: SideId | null;
  isMyChoiceTurn: boolean;
  /** 고를 상대가 한 명뿐이면 창을 띄우지 않고 그 사람에게 쓴다(강화전 팀전은 언제나) */
  skipSingle: boolean;
  /** 창을 여는 순간 · 기술을 쓰는 순간(폰의 카드 띠 머물기) */
  onOpen?: () => void;
  onUse?: () => void;
  /** 노린 상대 · 도운 아군을 판에 세운다 */
  showAttacked: (target: SideId) => void;
  showHelped: (ally: SideId) => void;
  onChooseSkill: (animal: Animal, target?: SideId, ally?: SideId) => void;
}) {
  const [step, setStep] = useState<{ animal: Animal; kind: 'ally' | 'enemy'; ally?: SideId } | null>(null);
  // 폰 — 한 번 눌러 고른 사람
  const [pickFocus, setPickFocus] = useState<SideId | null>(null);
  // 고른 기술 카드의 칸 — 창이 복제해 화면 아래 가운데로 들어 올린다(TargetPicker useSkillLift)
  const [pickCell, setPickCell] = useState<HTMLElement | null>(null);
  const pendingSlam = useRef<(() => void) | null>(null);
  // 쉬는 사람(강화전 팀전)은 뒤집힌 채 함께 보이지만 고를 수 없다
  const { allies, foes } = useMemo(() => {
    const { left, right } = boardSides(gameState, mySide, mySide ?? gameState.activeTeam);
    return { allies: left.filter(s => !isFinished(gameState, s)), foes: right.filter(s => !isFinished(gameState, s)) };
  }, [gameState, mySide]);
  const open = useCallback((sides: SideId[]) => sides.filter(s => !isResting(gameState, s)), [gameState]);

  const close = useCallback(() => {
    pendingSlam.current = null;
    setStep(null);
    setPickFocus(null);
  }, []);
  // 차례가 끝났거나(시간초과 등) 내 선택 차례가 아니게 되면 열어 둘 이유가 없다
  useEffect(() => {
    if (!isMyChoiceTurn) close();
  }, [isMyChoiceTurn, close]);

  const use = useCallback(
    (animal: Animal, target?: SideId, ally?: SideId) => {
      onUse?.();
      pendingSlam.current?.();
      if (target !== undefined) showAttacked(target);
      if (ally !== undefined) showHelped(ally);
      onChooseSkill(animal, target, ally);
      close();
    },
    [onUse, showAttacked, showHelped, onChooseSkill, close],
  );
  /** 다음에 고를 것이 있으면 그 창을 열고(true), 다 정해졌으면 기술을 쓴다 */
  const advance = useCallback(
    (animal: Animal, ally?: SideId): boolean => {
      const spec = targetSpec(gameState, animal, mySide ? levelOf(preview, mySide, animal) : 0);
      const single = skipSingle || !!gameState.squads;
      if (spec.ally && ally === undefined) {
        const list = alliesOf(gameState, mySide!);
        if (list.length > 1) {
          setStep({ animal, kind: 'ally' });
          setPickFocus(null);
          return true;
        }
        ally = list[0];
      }
      const list = open(foes);
      // 적이 모두 쉬면 디자인어는 아군 몫만 든다(특허랑이는 canUseSkill이 막는다)
      if (!spec.enemy || (list.length === 0 && spec.ally)) use(animal, undefined, ally);
      else if (list.length === 1 && single) use(animal, list[0], ally);
      else if (list.length > 0) {
        setStep({ animal, kind: 'enemy', ally });
        setPickFocus(null);
        return true;
      }
      return false;
    },
    [gameState, preview, mySide, skipSingle, open, foes, use],
  );
  const handleChoose = useCallback(
    (animal: Animal, slam: () => void, cell: HTMLElement | null) => {
      pendingSlam.current = null;
      if (!advance(animal)) return;
      pendingSlam.current = slam;
      setPickCell(cell);
      onOpen?.();
      return true;
    },
    [advance, onOpen],
  );
  const handlePick = useCallback(
    (side: SideId) => {
      if (!step) return;
      if (step.kind === 'ally') advance(step.animal, side);
      else use(step.animal, side, step.ally);
    },
    [step, advance, use],
  );
  const cancelPick = useCallback(() => {
    if (step?.kind === 'enemy' && step.ally !== undefined && alliesOf(gameState, mySide!).length > 1) {
      setStep({ animal: step.animal, kind: 'ally' });
      setPickFocus(null);
    } else close();
  }, [step, gameState, mySide, close]);

  const shown = step?.kind === 'ally' ? allies : foes;
  return {
    picking: step?.animal ?? null,
    pickKind: step?.kind ?? 'enemy',
    pickFocus, setPickFocus, pickCell,
    /** 창에 놓을 사람들 · 그중 고를 수 있는 사람 */
    shown, targets: useMemo(() => open(shown), [open, shown]),
    handleChoose, handlePick, cancelPick,
  };
}
