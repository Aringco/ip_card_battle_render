import type { SideId } from 'shared';

export function PlayerList({
  team,
  members,
  activePlayerIndex,
  isActiveTeam,
}: {
  team: SideId;
  members: string[];
  activePlayerIndex: number;
  isActiveTeam: boolean;
}) {
  return (
    // 셋부터는 두 줄로 나란히 — 한 줄씩 쌓으면 아래 경험치 네 줄이 눌린다
    <div className={members.length > 2 ? 'grid grid-cols-2 gap-1' : 'flex flex-col gap-1'}>
      {members.map((name, i) => {
        const isActive = isActiveTeam && i === activePlayerIndex;
        return (
          <div
            key={name}
            data-player-anchor={`${team}:${i}`}
            // 글자·안여백은 `.play-team-member`(globals.css)가 무대 크기를 따라 정한다 —
            // 고정 크기로 두면 좁은 칸에서 이 줄이 경험치 네 줄을 밀어낸다.
            className={`play-team-member rounded-full transition-all ${
              isActive
                ? 'glow-pulse bg-jungle-700 text-white font-bold'
                : 'bg-jungle-50 text-jungle-800'
            }`}
          >
            {/* 말줄임은 안쪽이 한다 — 바깥이 자르면 둘레의 빛(.glow-pulse::before)까지 잘린다 */}
            <span className="block truncate">
              {isActive && <span className="mr-1">▶</span>}
              {name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
