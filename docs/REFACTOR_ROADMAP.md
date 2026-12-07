# 리팩토링 로드맵 — 비슷한 기능끼리 묶기 (2026-11-30)

> **이 문서를 읽고 작업할 모델(Claude Sonnet 등)에게.** 이 문서만 보고 처음부터 끝까지 작업할 수 있게 썼다.
> 작업 전에 반드시 루트 `CLAUDE.md`를 먼저 읽을 것 — 이 문서는 그 위에서 **"무엇을 어떤 순서로 옮기는가"**만 다룬다.
> 판단이 필요한 곳은 **[결정 필요]**로 표시했다. 그 자리에서는 멈추고 사용자에게 묻는다(스스로 정하지 말 것).

---

## 0. 목적 · 원칙

### 0-1. 왜 하는가

기능을 요청마다 덧붙여 오면서 같은 판단이 여러 파일에 복사되어 있다. 한쪽만 고치면 다른 쪽이 조용히 어긋나는 구조다.
CLAUDE.md에도 "한쪽만 고치면 PC와 모바일이 다르게 논다", "그 함수도 함께 고칠 것" 같은 경고가 열 군데 넘게 있다 —
**그 경고가 필요 없게 만드는 것**이 이 작업의 목표다.

측정(2026-11-30, `2f864f5`):

| 영역 | 크기 | 문제 |
| --- | --- | --- |
| `server/room.ts` | 1,996줄 · 메서드 약 90개 | 로비 · 채팅 · 봇 · 게임 진행 · 타이머 · 일시정지 · 재접속이 한 클래스 |
| `client/hooks/useAnimationQueue.ts` | 1,671줄 · useState/useRef 53개 | 연출 시각 상수와 재생 로직이 한 파일, 같은 상수를 서버가 따로 들고 있다 |
| 게임 화면 레이아웃 4개 | `GameLayout` 408 · `IndividualLayout` 510 · `MobileLayout` 383 · `MobileIndividualLayout` 517줄 | "내 차례인가 · 고를 게 없으면 자동 턴 마치기 · 화면상 값으로 가리기"가 4벌 복사 |
| `client/lib/` | 32파일, 한 폴더 | 설정 · 자산 · 게임 규칙 · 입력이 섞여 있다 |
| `client/components/game/` | 58파일 · 9,960줄 | 판 · 기술 카드 · 상대 정보 · 결과 화면이 한 폴더 |
| `client/app/styles/` | 22파일 · 12,953줄 | 강화 판이 10 · 17 · 19번에, 도토리가 15 · 20번에, 모바일이 11 · 13번에 흩어져 있다 |
| `docs/` | 22파일 | 현역 문서와 끝난 계획이 섞여 있다 |

### 0-2. 절대 원칙 — 동작을 바꾸지 않는다

1. **리팩토링은 동작 보존이다.** 화면 · 소리 · 타이밍 · 서버 응답이 한 글자도 달라지면 안 된다. 버그를 발견해도 **고치지 말고**
   이 문서 끝 "발견한 것" 표에 적는다(고치는 것은 리팩토링이 끝난 뒤 따로 한다). 고치면 "옮기다 깨진 것"과 구별할 수 없다.
2. **한 단계 = 한 커밋 = 검증 통과.** 단계 안에서 여러 파일을 고쳐도 되지만, 검증(§1)을 통과하지 못한 채 다음 단계로 가지 않는다.
3. **main에서 작업하지 않는다.** main에 푸시하면 테스트 서버(test.tupd.site)에 자동 배포된다. 브랜치 `refactor/r<단계번호>`에서
   작업하고, 단계 묶음이 끝나면 사용자에게 확인받은 뒤 main에 합친다. 푸시는 사용자가 요청할 때만.
4. **이름(문자열)을 바꾸지 않는다** — CSS 클래스 · `data-*` 속성 · 이벤트 타입 · 프로토콜 메시지 · localStorage/sessionStorage 키.
   연출이 `data-team-score-row` · `data-player-anchor` · `data-rabbit-target` · `data-hp-bar` · `[data-acorn-side]` 같은 속성으로
   칸을 찾는다. 바꾸면 타입 검사는 통과하고 연출만 엉뚱한 곳으로 날아간다.
5. **옮기기만 하고 다시 쓰지 않는다.** 함수를 다른 파일로 옮길 때 본문은 복사-붙여넣기 그대로 둔다(주석 포함). "더 깔끔하게"
   바꾸고 싶은 곳은 "발견한 것"에 적는다. 주석은 과거 버그의 기록이라 지우지 않는다(옮긴 곳으로 함께 간다).

### 0-3. 건드리면 조용히 깨지는 곳 (CLAUDE.md에서 뽑은 것 — 옮길 때 그대로 지킬 것)

| 규칙 | 어디 | 어기면 |
| --- | --- | --- |
| 서버 진실을 가리는 마스킹은 **렌더 도중**에 맞춘다(`useEffect` · `useLayoutEffect` 금지) | `useAnimationQueue`의 `lastEventsForCreditRef` 블록 · `isSettling` 보정 | 카드가 도착하기 전에 "Lv UP!"이 터진다 |
| 이벤트가 빈 `actionResult`를 보내지 않는다 | `Room` 전체 | 화면이 "재접속"으로 읽고 가림을 걷는다 |
| `roomCreated`는 `gameStart`보다 먼저 | `gameServer.ts` `createSoloRoom` | 혼자 놀기가 로비에서 못 나간다 |
| 봇은 `players`(연결 목록)에 넣지 않는다 | `Room.bots` | 브로드캐스트 · 투표 · 빈 방 정리가 깨진다 |
| 상대를 `team === 'A' ? 'B' : 'A'`로 구하지 않는다 | 전체 | 개인전에서 없는 편 `'B'` (`noTeamFlip.test.ts`가 잡는다) |
| CSS 파일 순서 = 우선순위 | `globals.css`의 `@import` 순서 | 같은 구체성 규칙의 승패가 바뀐다 |
| 연출 유예(`settleTimelineMs`)는 화면 타임라인과 같은 길이 | `server/settleTiming.ts` ↔ `useAnimationQueue` | 컴퓨터의 수가 연출 도중에 와서 판이 초기화된다 |
| 레벨은 `skillLevelFor`로만 | shared · 서버 `levelOf` · 화면 | 강화 판에서 한 단계 낮게 보인다 |
| 턴 상한은 `maxTurnOf`로만 | 전체 | 강화 판이 20턴에 끝난다 |
| 판(`.has-board-frame`)의 자식은 모두 position이 있어야 한다 | `BoardFrame`(game) | 칸이 크림 판 밑에 깔린다 |

---

## 1. 검증 — 단계마다 무엇을 돌리는가

### 1-1. 매 단계 (필수, 몇 분)

```bash
# 저장소 루트에서
npx tsc --noEmit -p server
npx tsc --noEmit -p client        # .next/dev/types 쪽 오류는 낡은 캐시다 — `client/.next`를 지우고 다시
npm test --workspace=server       # 2026-11-30 기준 전부 통과해야 한다(개수를 단계 0에서 적어 둘 것)
```

CI(`.github/workflows/ci.yml`)가 도는 것과 같다. 셋 중 하나라도 실패하면 그 단계는 끝나지 않은 것이다.

### 1-2. 화면을 건드린 단계 (클라이언트 단계마다)

클라이언트에는 자동 테스트가 없다. 대신 저장소에 **화면 상자를 재는 스크립트**가 있다(`client/scripts/measure*.mjs`).
단계 0에서 기준값을 저장하고, 화면 단계마다 `--diff`로 "움직인 상자 0개"를 확인한다.

```bash
# 터미널 1 — WS 서버(개발 중인 8080을 쓰지 말고 다른 포트로)
cd server && PORT=8091 npx ts-node --transpile-only index.ts
# 터미널 2 — 검증용 빌드(개발 서버의 .next와 섞이지 않게 따로) · 띄우기
cd client
NEXT_PUBLIC_WS_URL=ws://localhost:8091 NEXT_DIST_DIR=.next-verify npx next build
NEXT_DIST_DIR=.next-verify npx next start -p 3200
# 터미널 3 — 재기
cd client
export PLAY_URL=http://localhost:3200 WS_URL=ws://localhost:8091
node scripts/measurePlay.mjs --diff refactor-base   # "달라진 곳 없음"이어야 한다(PC · 폰 · 판 8종)
node scripts/measureLobby.mjs http://localhost:3200  # "모두 정상"
```

⚠️ 검증 빌드가 `client/tsconfig.json`에 `.next-verify` 경로를 끼워 넣는다 — **커밋 전에 `git checkout -- client/tsconfig.json`.**
⚠️ 사용자의 개발 서버(3000 · 8080)는 끄지 않는다.

### 1-3. 눈으로 보는 확인 (단계 묶음이 끝날 때 — 사용자에게 부탁)

상자 크기는 같아도 연출 순서가 바뀔 수 있다. 묶음이 끝날 때 사용자에게 아래 시나리오를 한 번씩 해 달라고 부탁한다
(Claude가 브라우저 도구를 쓸 수 있으면 직접 해도 된다).

1. 혼자 놀기 일반 → 봇 2개 추가 → 한 판 끝까지(개인전 3명 화면)
2. 혼자 놀기 강화 → 봇 1개 → 레벨업 · 승격 · 도토리 축제 · 마무리 연출이 나올 때까지
3. 다같이 놀기 팀전 2:2(브라우저 창 4개) → 일시정지 요청 · 수락 · 재개
4. 폰 크기(`?ui=mobile`)로 1과 2를 다시 — 스와이프로 카드 띠 · 내 상세 · 상대 목록 열기
5. 시연(암호 이름 짝 — `server/demo/trigger.ts`) 1장만

---

## 2. 단계 개요 (순서가 중요하다 — 위험이 낮고 효과가 큰 것부터)

| 단계 | 내용 | 위험 | 검증 |
| --- | --- | --- | --- |
| R0 | 기준값 저장 · 작업 브랜치 | 없음 | — |
| R1 | 서버 · 화면이 따로 들고 있는 **연출 길이 상수**를 shared 한 곳으로 | 낮음 | 1-1 + 상수 비교 테스트 |
| R2 | 서버 · 화면이 따로 계산하는 **규칙 판정**을 shared 한 곳으로(쿨타임 판정 · 예상 체력) | 낮음 | 1-1 + 새 단위 테스트 |
| R3 | `server/room.ts`를 기능별 모듈로 쪼갠다(공개 메서드는 그대로) | 중간 | 1-1(방을 직접 세우는 테스트 8개 파일이 지킨다) |
| R4 | 게임 화면 4개 레이아웃의 **공통 판단**을 훅으로 뽑는다 | 중간~높음 | 1-1 + 1-2 + 1-3 |
| R5 | `client/lib` · `client/components/game` 폴더 정리(파일 이동만) | 낮음 | 1-1 (+ 1-2 한 번) |
| R6 | `useAnimationQueue`에서 **순수 함수만** 떼어낸다 | 높음 | 1-1 + 1-2 + 1-3 |
| R7 | CSS — 지도 만들기 · 파일 이름 정리(규칙 이동은 하지 않음) | 중간 | 1-2 |
| R8 | 문서 정리 · CLAUDE.md 갱신 | 없음 | — |

R1 · R2 · R3은 서버 테스트가 지켜 주므로 먼저 한다. R4 · R6은 화면이라 자동 검증이 약하다 — 단계를 잘게 나눈다.

### 2-1. 강화전 팀전과 함께 하는 순서 (2026-11-30 — 위 표보다 이것이 우선)

강화전 팀전(**[`TEAM_ENHANCE_ROADMAP.md`](TEAM_ENHANCE_ROADMAP.md)**)을 넣기로 해서, 그 설계가 지나가는 길만 먼저 정리하고 나머지는 뒤로 미룬다.
팀전은 개인전 화면(`IndividualLayout` · `MobileIndividualLayout`)만 넓히므로 옛 팀전 화면 쪽 R4는 뒤다.

1. R0 → R1 → R2 → R3 (위 그대로)
2. **R4 일부** — 개인전 두 화면만: R4-1(individual 쪽) · R4-2 · R4-5, 그리고 **R4-6(새)**: 상대 더미 · 펼치기 · 맨 위 카드 규칙(`useTopCard` ·
   `OpponentStack` · `OpponentFan`)을 왼쪽(우리 팀) · 오른쪽 공용으로 일반화(방향 인자). 동작은 지금 그대로(왼쪽은 아직 쓰지 않는다).
   **R4-7(새)**: 카드 겹침 공통 부품 — 가운데 카드 필드만 빼고(그것은 R6 뒤).
3. 팀전 구현 T1~T5(그 설계서 §10) — 리팩토링 커밋과 섞지 않는다.
4. R4 나머지(`GameLayout` · `MobileLayout` · R4-3 · R4-4) → R5 → R6 → R7 → R8.

---

## R0. 기준값 · 작업 브랜치

0. ~~측정 스크립트부터 고친다~~ — 2026-12-04 끝남: `measurePlay`가 로비를 거치지 않고 판을 열어 모든 요소를 견준다(`measureIndividual`은 여기에 합쳤다). 아래 R1~R7의 "measureIndividual · measureMobile로 견준다"는 모두 이 `measurePlay --diff`다.
1. `git switch -c refactor/main` (main에서 분기, 작업 트리가 깨끗한지 먼저 확인).
2. §1-1을 돌려 **서버 테스트 개수**를 이 문서 끝 "기록" 표에 적는다.
3. §1-2의 검증 빌드를 띄우고 기준값을 저장한다.
   ```bash
   node scripts/measurePlay.mjs --save refactor-base
   ```
   기준값 파일은 `client/play-baselines/`에 생긴다 — **커밋하지 않는다**(로컬 비교용).
4. 커밋 없음. **브랜치는 `refactor/main` 하나**에 R1부터 단계별 커밋을 쌓는다(2026-11-30 사용자 결정 — 단계마다 브랜치를 새로 만들지 않는다).
   강화전 팀전 구현(T1~T5, `TEAM_ENHANCE_ROADMAP.md` §10)도 이 브랜치에서 이어 가되, 리팩토링 커밋과 동작 변경 커밋은 섞지 않는다.
   main에 합치는 시점은 사용자에게 묻는다(main에 올리면 테스트 서버에 자동 배포된다).

---

## R1. 연출 길이 상수를 한 곳으로

> 2026-12-04: **뽑기 구간은 이미 끝났다** — 화면과 서버가 `shared/drawPlan.ts`의 `planDraws`를 함께 쓴다. 남은 것은 `settleTiming.ts`의 `TL_*`
> (정산 · 효과 · 특허랑이 · 공격 여운 · 순위 · 축제 · 도토리 시작 · 틱 · 도토리 얻기 · 싹쓸이)뿐이다. 아래 줄 번호는 옛것이다.

### 문제

화면의 연출 길이(`client/hooks/useAnimationQueue.ts` 249~297줄의 `*_DUR` 상수들)를 서버가 **숫자로 베껴** 들고 있다
(`server/settleTiming.ts` 14~54줄 — `TL_SLOT_MS = 1350`, `TL_COLLECT_MS = 550 + 450 + 80`, `TL_TICK_MS = 1000` …).
주석으로 "useAnimationQueue의 X와 같은 값"이라고 적어 두었을 뿐 묶여 있지 않다. 한쪽만 고치면 컴퓨터의 수가 연출 도중에 온다.
`shared/enhance.ts` · `shared/finisher.ts`에도 일부 타임라인 값이 있다.

### 할 일

1. `shared/timeline.ts`를 새로 만든다. 서버와 화면이 **둘 다** 쓰는 길이만 옮긴다(한쪽만 쓰는 것은 옮기지 않는다).
   - 먼저 목록을 만든다: `server/settleTiming.ts`의 `TL_*` · `SETTLE_*` 상수 각각에 대해, 주석이 가리키는 화면 상수를 찾는다
     (`grep -n "SLOT_TOTAL_DUR\|EMPTY_GAP\|COLLECT_FLING_DUR\|SHAKE_CHECK_DUR\|TICK_DUR\|RANK_BANNER_DUR\|SWEEP_BANNER_DUR\|SWEEP_CARD_STEP\|SWEEP_TAIL\|FESTIVAL_START_INFO_DUR\|TIGER_RECOIL_DUR\|TIGER_HIT_DUR\|EFFECT_DUR\|WOOL_BALL_DUR\|SHEEP_DRAW_STEP\|ACORN_GET_MS\|ACORN_FLY_AT\|ACORN_FLY_MS" -r client server shared`).
   - 화면 상수가 다른 파일(`lib/drawTiming.ts`, `components/game/acorn/AcornLayer.tsx` 등)에 있으면 그것도 목록에 넣는다.
2. `shared/timeline.ts`에 **화면 쪽 이름 그대로** 상수를 선언한다(값은 화면 쪽 값을 복사). 각 상수 위에 한 줄 주석:
   "화면: 어디서 쓰는지 / 서버: settleTiming의 어느 계산".
3. `shared/index.ts`에 `export * from './timeline';` 추가.
4. 화면 쪽: 상수 선언을 지우고 `import { … } from 'shared'`로 바꾼다. **값이 같은지** 지우기 전에 한 번 더 본다.
5. 서버 쪽: `TL_*`를 shared 상수로 **표현**한다. 예: `const TL_COLLECT_MS = SHAKE_CHECK_DUR + COLLECT_FLING_DUR + EMPTY_GAP;`
   — 서버 상수 이름(`TL_*`)은 그대로 두고 오른쪽만 바꾼다(아래 코드는 이름으로 쓰고 있다).
6. ⚠️ CSS 안의 길이(`.stack-card-fling-*`의 `animation-duration` 등)는 옮길 수 없다. 화면 상수 주석에 "CSS X와 일치해야 함"이 있는 것은
   shared 상수 주석에도 그 문장을 그대로 옮긴다.
7. 회귀 방지 테스트 `server/__tests__/timeline.test.ts`: R1 전의 `settleTimelineMs` 결과를 고정한다 — 대표 이벤트 묶음 5개(뽑기 1장 ·
   예약 뽑기 12장 · 짝 2개 · 특허랑이 마무리 · 도토리 얻기)를 만들어 **R1 전 코드로** 값을 출력해 두고, 그 숫자를 기대값으로 적는다.
   (순서: 테스트를 R1 전에 먼저 써서 통과시킨 뒤 상수를 옮긴다 — 옮긴 뒤에도 같은 숫자가 나와야 한다.)

### 완료 기준

- §1-1 통과, `timeline.test.ts` 통과.
- `grep -n "= [0-9][0-9]*;" server/settleTiming.ts`에 화면 연출 길이를 베낀 숫자가 남아 있지 않다(서버 고유의 상한 `SETTLE_*_MAX_MS` 등은 남아도 된다).
- CLAUDE.md의 "연출 순서·길이를 바꾸면 그 함수도 함께 고칠 것" 문장 옆에 "길이 숫자는 `shared/timeline.ts` 한 곳" 한 줄 추가.

커밋: `refactor(r1): 연출 길이 상수를 shared/timeline.ts 한 곳으로 — 서버 연출 유예와 화면 타임라인이 같은 숫자를 쓴다`

---

## R2. 규칙 판정을 shared 한 곳으로

### 문제 · 대상

| 판정 | 서버 | 화면 | 지금 |
| --- | --- | --- | --- |
| 이 기술을 지금 쓸 수 있나(레벨 > 0 · 쿨타임 0) | `server/engine/skills.ts` `eligibleAnimals` | `client/lib/skills.ts` `canUseSkill` | 같은 식을 두 번 적었다 |
| 차례 끝의 출혈 → 회복 몫 | `server/engine/turnManager.ts`의 `tickEnhanceStatus`(상태를 고친다) | `client/lib/hpForecast.ts` `hpForecastOf`(계산만) | CLAUDE.md: "한쪽을 고치면 함께 고친다" |

### 할 일

1. **쓸 수 있는 기술**
   - 두 함수가 실제로 같은 식인지 확인한다: 서버 `levelOf(state, team, a) > 0 && enhanceCooldownLeft(state, team, a) === 0`,
     화면 `levelOf(gameState, team, animal) > 0 && cooldownOf(gameState, team, animal) === 0`. `levelOf` · `cooldownOf`가 각각 무엇을 부르는지
     끝까지 따라가 shared 함수(`skillLevelFor` · `enhanceCooldownLeft` 등)로 수렴하는지 본다.
   - 수렴하면 `shared/skills.ts`(새 파일)에 `canUseSkillOn(state: { teams, enhance?, mode, … 필요한 필드만 Pick }, side, animal): boolean`을 만든다.
     타입은 서버 `GameState`와 화면 `ClientGameState`가 **둘 다** 넘길 수 있도록 `Pick<GameState, …>`로 좁힌다.
   - 서버 `eligibleAnimals`는 `ANIMALS.filter(a => canUseSkillOn(state, team, a))`로, 화면 `canUseSkill`은 `return canUseSkillOn(…)`으로 바꾼다
     (두 함수 이름은 남긴다 — 부르는 곳이 많다).
   - 수렴하지 않으면(식이 다르면) **멈추고** "발견한 것"에 적은 뒤 사용자에게 알린다. 다른 것이 버그인지 의도인지 Claude가 정하지 않는다.
2. **예상 체력**
   - `tickEnhanceStatus`에서 "얼마가 깎이고 얼마가 오르는지 계산하는 부분"과 "상태에 쓰는 부분"을 나눌 수 있는지 본다.
     계산 부분이 순수 함수로 떨어지면 `shared/enhanceTick.ts`(새 파일)에 `enhanceTickAmounts(state, side): { bleed: number; heal: number; … }`로
     옮기고, 서버 `tickEnhanceStatus`와 화면 `hpForecastOf`가 둘 다 그것을 부른다.
   - ⚠️ 서버 쪽 순서(출혈 먼저 · 출혈로 0이면 회복 없이 · `fresh` 몫 제외 · `healCut`)는 그대로. 화면 쪽은 지금 그 순서를 흉내 내고 있다 —
     옮기면서 화면 결과가 바뀌면 지금까지 화면이 틀렸던 것이다 → "발견한 것"에 적고 사용자에게 알린다(조용히 고치지 말 것).
   - 단위 테스트 `server/__tests__/enhanceTick.test.ts`: 출혈만 · 회복만 · 둘 다 · 출혈로 0 · fresh 회복 · healCut 50% 여섯 경우.
3. CLAUDE.md의 "⚠️ 쿨타임도 단일 관문"과 "예상 체력" 문단을 새 위치로 고친다.

### 완료 기준

§1-1 통과 · 새 테스트 통과 · `client/lib/hpForecast.ts`에 출혈/회복 계산식이 남아 있지 않다(문구 만들기 `hpForecastText`는 남는다).

커밋: `refactor(r2): 쓸 수 있는 기술 · 차례 끝 출혈/회복 계산을 shared 한 곳으로`

---

## R3. `server/room.ts` 쪼개기

> 2026-12-04: 2,078줄. 공개 메서드에 `setRoomMode` · `setNickname`이 늘었다 — 아래 목록은 시작할 때 `gameServer.ts`와 테스트에서 다시 뽑을 것.
> 화면은 이제 혼자 놀기 방을 만들지 않지만 서버의 그 길(`addSoloLobbyPlayer` · `addSoloPlayer` · `startSoloGame`)은 남아 있다(옛 클라이언트 · 시연). 리팩토링에서는 지우지 않는다.

### 원칙

- **`Room` 클래스의 공개 메서드 이름 · 인자 · 동작은 그대로.** `gameServer.ts`와 테스트가 부르는 목록(아래)이 하나도 바뀌지 않아야 한다.
  > addBot · addPlayer · addSoloLobbyPlayer · addSoloPlayer · detach · forfeit · handleChat · handleChooseSkill · handleDemoContinue ·
  > handleDemoScene · handleDisconnect · handleDrawCard · handleEmote · handlePassSkill · handlePauseRequest · handlePauseRespond ·
  > handlePickAcorn · handleReconnect · handleRerollAcorn · handleResume · handleTimeout · kickPlayer · leaveRoom · memberIdOf · movePlayer ·
  > selectColor · setBotLevel · setReady · setTeamName · startGame · startSoloGame · transferHost · updateSettings · sendTo
- `Room`은 바깥에 보이는 **얼굴(facade)**로 남고, 속 기능을 **협력 객체**에 맡긴다(상속 아님, 합성).
- 협력 객체가 방의 상태를 읽고 써야 하므로, 각 객체는 생성할 때 **필요한 것만 담은 좁은 인터페이스**를 받는다(방 전체를 넘기지 않는다).

### 목표 구조

```
server/room/
  Room.ts              ← 지금의 room.ts(얼굴 — 공개 메서드는 협력 객체에 넘긴다)
  types.ts             ← PlayerConnection · BotMember · RoomContext(협력 객체가 받는 좁은 인터페이스)
  turnTimer.ts         ← resetTimer · clearTimer · turnDeadline · turnTotalMs · (일시정지용) 남은 시간 보관/복원
  computerPlayer.ts    ← 봇 · 옛 CPU: scheduleComputerActionIfNeeded · requestAiDecision · chooseComputerDecision ·
                          startComputerTimer · performComputerAction · usesSearch · isBotSide · botLevelOf · botSideNow
  botRoster.ts         ← bots 목록 · createBot · findBotByMemberId · addBot · setBotLevel · removeBot · firstFreeColor(봇 포함)
  pauseController.ts   ← 일시정지 · 항복 · 나가기 절의 pause 관련 전부(handlePauseRequest ~ clearPauseState)
  lobbyChat.ts         ← chatLog · pushChat · pushSystem · sendChatHistory · handleChat
server/room.ts         ← `export * from './room/Room';` 한 줄(가져오는 쪽 경로를 바꾸지 않으려고)
```

### 순서 (한 줄 = 한 커밋)

1. **R3-1 타입 떼기**: `PlayerConnection` · `BotMember` 인터페이스와 상수(`SOLO_ABANDON_MS` · `LOBBY_RECONNECT_GRACE_MS` · `CPU_*`)를
   `server/room/types.ts`로. `room.ts`는 import로 바꾼다. 아직 파일 이동은 하지 않는다.
2. **R3-2 파일 이동**: `git mv server/room.ts server/room/Room.ts`, 새 `server/room.ts`에 `export * from './room/Room';`.
   상대 경로 import(`./engine/...` → `../engine/...`)를 고친다. §1-1.
3. **R3-3 턴 타이머**: `TurnTimer` 클래스.
   - 필드: `timerHandle` · `turnDeadline` · `turnTotalMs`(+ 일시정지용 `pausedTurnRemainingMs` · `pausedTurnTotalMs`는 R3-6에서 판단).
   - 메서드: `reset(events)` · `clear()` · `deadline` · `totalMs` 게터.
   - `resetTimer`가 쓰는 것: `state` · `demo` · `settings` · `settleGraceMs` · `handleTimeout` 콜백. 이것을 생성자에서 함수로 받는다
     (`getState: () => GameState | null`, `isDemo: () => boolean`, `onTimeout: () => void`).
   - ⚠️ `clearTimer()`는 **컴퓨터 타이머도 함께** 지운다(지금 코드). 타이머 클래스로 옮길 때 이 부수효과를 잃으면 봇이 두 번 둔다.
     `Room.clearTimer()`를 남겨 `this.turnTimer.clear(); this.computer.clearTimer();`로 두 개를 부르게 한다.
4. **R3-4 봇 명단**: `BotRoster` — `bots` Map과 봇 관련 로비 메서드. `firstFreeColor`는 사람 색도 봐야 하므로 `Room`에 두고 명단의
   `colors()`를 부르게 한다. `buildLobbyPlayers`의 봇 부분은 `roster.lobbyEntries()`로.
5. **R3-5 컴퓨터 플레이어**: `ComputerPlayer` — `computerTimer` · `computerDeadline` · `aiSeq` · `aiResult`와 위 목록의 메서드.
   - 이 객체가 수를 두면 `Room`의 상태를 바꾸고 방송해야 한다 → `RoomContext`에 `applyAction(result, events)`(지금 `performComputerAction` 끝의
     "state 갱신 → 타이머 → broadcastResult → 다시 예약" 4줄)을 둔다. **그 4줄의 순서를 바꾸지 말 것.**
   - 일시정지가 컴퓨터 타이머의 남은 시간을 챙긴다(`pausedCpuRemainingMs`) — `computer.pauseRemaining()` / `computer.resume(ms)`로 노출.
6. **R3-6 일시정지**: `PauseController` — 가장 크고 얽혀 있다(턴 타이머 · 컴퓨터 타이머 · 투표 · 방송). 3 · 5가 끝난 뒤에 한다.
   - 옮길 필드: `paused` · `pausedBy` · `pauseRequest` · `pauseRequestTimer` · `pauseAutoResumeTimer` · `pauseAutoResumeDeadline` · `pauseUsed` ·
     `pausedTurnRemainingMs` · `pausedTurnTotalMs` · `pausedCpuRemainingMs` · `abandonTimer`.
   - `snapshot()`이 일시정지 값을 읽는다 → `pause.snapshotFields()`가 `serializeState`의 `pause` 인자 객체를 그대로 만들어 준다.
   - `handleDisconnect`의 "혼자 놀기면 일시정지를 풀지 않는다 · 30분 뒤 정리" 분기는 `pause.onDisconnect(...)`로 옮기되 **조건 순서 그대로**.
   - ⚠️ CLAUDE.md "게임 중 메뉴" 절의 규칙(묻는 동안에도 멈춤 · 횟수는 요청 순간 깎임 · `turnTotalMs`도 보관 · 개인전 전원 수락 ·
     혼자 놀기 무제한)을 하나씩 확인한다 — `pause.test.ts` · `individualRoom.test.ts` · `soloBots.test.ts`가 대부분 지킨다.
7. **R3-7 대기실 채팅**: `LobbyChat` — 가장 쉬운 것이라 마지막에 해도 된다. ⚠️ `addPlayer`의 `sendChatHistory → pushSystem` 순서와
   `removePlayer`의 "퇴장 안내 → 방장 승계 안내 → onEmpty 검사" 순서는 `Room`에 남는다(채팅 객체는 부품만 준다).

### 완료 기준

- 단계마다 §1-1 통과. 테스트 파일은 **고치지 않는다**(고쳐야 통과한다면 동작이 바뀐 것이다 — 멈추고 원인을 찾는다).
- `server/room/Room.ts`가 900줄 이하(목표 — 넘어도 실패는 아니지만 "발견한 것"에 이유를 적는다).
- CLAUDE.md의 `room.ts` 언급(약 20곳)을 새 파일 이름으로 고친다: `grep -n "room\.ts\|Room\.[a-zA-Z]" CLAUDE.md`로 찾아 하나씩.

---

## R4. 게임 화면 레이아웃 4개의 공통 판단

### 문제

`GameLayout`(팀전 PC) · `IndividualLayout`(개인전 3명+ PC) · `MobileLayout`(팀전 폰) · `MobileIndividualLayout`(개인전 3명+ 폰)이 같은 판단을
각자 들고 있다. CLAUDE.md: "판단은 `GameLayout`과 같은 기준을 옮겨 왔다 — 한쪽만 고치면 PC와 모바일이 다르게 논다".

복사된 판단(파일:줄은 2026-11-30 기준 — 작업 전에 다시 찾을 것):

| 판단 | GameLayout | IndividualLayout | MobileLayout | MobileIndividualLayout |
| --- | --- | --- | --- | --- |
| `isMyChoiceTurn` · `isMyDrawTurn` · `isMyPlayerTurn` | 98~110 | 107~ | 104~ | 101~104 |
| `skillPreviewTeam` | 114 | 있음 | 있음 | 106 |
| `viewState` · `hpState` (`withDisplayedTeams` · `withDisplayedHp`) | 142~145 | 118~ | 116~117 | 107~108 |
| `skillPreviewGameState`(`withDisplayedExp`) | 146 | 있음 | 있음 | 141 |
| `noEligible`(`canUseSkill`) | 116 | 125 | 112 | 143 |
| 고를 게 없으면 자동 턴 마치기(`useEffect` + `setTimeout`) | 165~176 | 155~ | 151~ | 146~150 |
| `choiceStageVisible` · `myTeamChoosing` · `boardTurnGlow` | 133~137 | 있음 | 있음 | 111~113 |
| 단계 표시 · 카드 레벨 붙들기(phase · turnSeq · phaseKey · gateKey · holdLevels) | — | — | 있음 | 118~139 |
| 카드 띠 머물기 · 레벨업 동안 띠 올리기(linger · fxOpen) | — | — | 있음 | 152~176 |
| 공격 대상 고르기(picking · pickFocus · targets · handleChoose) | — | 있음 | — | 178~ |

### ⚠️ 먼저 확인할 차이 — [결정 필요]

네 벌이 **완전히 같지는 않다.** 옮기기 전에 표로 정리해 사용자에게 보인다. 지금 알려진 차이:

1. `noEligible`: 팀전 두 화면은 `canUseSkill(gameState, …)`(서버 진실), 개인전 두 화면은 `canUseSkill(skillPreviewGameState, …)`(화면상 경험치).
2. 자동 턴 마치기: `GameLayout`은 `gameState.demo`면 세지 않는다. `MobileIndividualLayout`은 demo 검사가 없다(개인전에 시연이 없어서일 수 있다).
3. 모바일 두 화면은 `skillPreviewGameState`에 "카드 레벨 붙들기(holdLevels)"를 거친 경험치를 쓴다.
4. 팀전은 `isMyPlayerTurn`이 팀 안 순번(`memberIds[team][activePlayerIndex] === playerId`)을 보고, 개인전은 한 편에 한 사람이다.

**규칙: 공통 훅은 차이를 인자로 받아 지금 동작을 그대로 낸다.** 차이를 없애는(한쪽으로 맞추는) 것은 리팩토링이 아니다 — 사용자가 정하면 따로 한다.

### 할 일 (한 줄 = 한 커밋)

1. **R4-1 차례 판단 훅** `client/components/game/layout/useTurnView.ts`(R5에서 폴더를 만들기 전이면 `client/hooks/useTurnView.ts`):
   ```ts
   type Seat =
     | { kind: 'team'; myTeam: Team | null; playerId: string | null }          // GameLayout · MobileLayout
     | { kind: 'individual'; mySide: SideId | null; playerId: string | null };  // IndividualLayout · MobileIndividualLayout
   interface TurnViewOptions {
     /** noEligible을 무엇으로 판정하나 — 지금 동작 보존(위 차이 1) */
     eligibleFrom: 'server' | 'preview';
     /** 모바일의 카드 레벨 붙들기를 거친 경험치(차이 3) — 없으면 animState.displayedExp를 쓴다 */
     previewExp?: Record<Animal, number>;
   }
   function useTurnView(gameState, animState, seat, options): {
     spectating: boolean; observer: boolean; activeSide: SideId;
     isMyPlayerTurn: boolean; isMyChoiceTurn: boolean; isMyDrawTurn: boolean;
     skillPreviewTeam: SideId; viewState: ClientGameState; hpState: ClientGameState; skillPreviewGameState: ClientGameState;
     noEligible: boolean; choiceStageVisible: boolean; myTeamChoosing: boolean; boardTurnGlow: boolean;
   }
   ```
   - 각 값의 식은 **지금 레이아웃에서 그대로 복사**한다(팀전 식과 개인전 식이 다르면 `seat.kind`로 갈라 둘 다 둔다).
   - ⚠️ 훅 안에서 `useEffect`로 값을 맞추지 말 것 — 지금 모두 **렌더 중 계산**이다. 그대로 렌더 중 계산(필요하면 `useMemo`).
   - 한 번에 네 파일을 바꾸지 말고 **`GameLayout` 하나만** 먼저 훅으로 바꾼다 → §1-1 · §1-2(measurePlay) → 커밋. 이어서 하나씩.
2. **R4-2 자동 턴 마치기 훅** `useAutoPass({ noEligible, paused, skipDemo: boolean, demo, noActionMs, onPassSkill })`.
   네 레이아웃의 `useEffect` 블록과 그 위의 긴 주석을 훅 파일로 옮긴다. `skipDemo`는 `GameLayout`만 true(차이 2 보존).
3. **R4-3 모바일 단계 표시 훅** `useMobilePhase(...)` → `{ phase, phaseKey, holdLevels, cardExp }`. 두 모바일 레이아웃에서 같은 블록을 옮긴다.
   ⚠️ 이 블록은 **렌더 중에 ref를 고친다**(`lastPhase.current = phase`, `turnSeq.current…`). 훅 안에서도 렌더 중에 그대로 두어야 한다 —
   이펙트로 옮기면 CLAUDE.md "phaseKey가 두 번 떴다" 버그가 돌아온다.
4. **R4-4 모바일 카드 띠 훅** `useCardBand(...)` → `{ linger, holdCards, fxOpen }`(머물기 · 레벨업/승격 동안 띠 올리기).
5. **R4-5 대상 고르기 훅** `useTargetPicking(...)` → `{ picking, pickFocus, setPickFocus, targets, handleChoose, handlePick, cancel, pickCell }`.
   `IndividualLayout`과 `MobileIndividualLayout`의 같은 블록을 옮긴다. 두 쪽 `handleChoose`가 다르면(PC는 `TargetPicker`, 폰은 팬 닫기 등) 차이를
   콜백 인자로 받는다.
6. **R4-6 더미 · 펼치기 방향 일반화**(2026-11-30 추가 — 강화전 팀전의 "우리 팀 더미"가 이 위에 선다, §2-1):
   `useTopCard`(우선순위 forced › 미리보기 › 방금 노린 상대 › 고정 › 자동)를 한쪽 칸 공용 훅으로, `OpponentStack` · `OpponentFan`에
   `side: 'left' | 'right'`(층이 쌓이는 쪽 · 펼쳐지는 방향)를 더한다. 기본값은 지금 동작('right') — 화면은 하나도 바뀌지 않아야 한다(measureIndividual 0).
7. **R4-7 카드 겹침 공통 부품**(2026-11-30 추가 — 사용자 요청 "겹침은 모든 판 공통 디자인으로 재사용", `TEAM_ENHANCE_ROADMAP.md` §8-0):
   `client/components/ui/CardSpread.tsx` + `useCardSpread` + CSS `.card-spread` — 폭이 모자랄 때만 겹침 · 묶음 지원 · 카드마다 `isolation: isolate`와 앞 카드일수록 높은 z ·
   초점 카드 맨 앞 · 겹친 모서리에 뒤 카드 테 색(`--prev-pc`). 지금 따로 짜인 겹침(`TargetPicker` · `OpponentFan` · `OpponentStack` · `AcornDeck` 펼침 · 도토리 카드 보기 ·
   `AcornLayer`)을 **자리마다 지금 값 그대로(옵션)** 옮긴다 — 한 자리 = 한 커밋, measureIndividual · measureMobile "움직인 상자 0".
   ⚠️ 가운데 카드 필드의 카드 줄(`AnimalStackArea`)은 연출이 카드를 id로 찾아 날리므로 **R6 뒤에** 옮긴다.

> **진행(2026-12-04)**: 개인전 두 화면의 R4-1 · R4-2 · R4-5 끝 — `hooks/useIndividualTurn.ts`(차례 판단 · 자동 턴 마치기 · 감정표현 풍선) · `hooks/useTargetPicking.ts`. 측정 화면 55개(펼치기 · 초점 · 내 카드 · 대상 고르기 포함) 차이 0.
> R4-6 · R4-7은 왼쪽 더미 · 팀별 상자가 **실제로 생기는 T3 안에서** 만든다(쓰는 곳 없이 먼저 만들면 짐작이 된다) — 커밋은 그대로 나눈다.
>
> **R4-7 끝(2026-12-08)**: `components/ui/CardSpread.tsx`(줄 · 칸) · `lib/cardSpread.ts`(`spreadGap` — JS로 재는 자리) · `styles/25-card-spread.css`(식 · 겹친 귀퉁이 채우기). 옮긴 자리: 대상 고르기 · 정보 카드 펼치기(팀 상자 포함) · 도토리 카드 보기 창 · 도토리 더미 펼치기 — 자리마다 지금 값 그대로(`--g` · `--spread-avail` · JS 간격). measurePlay 73화면(팀전 펼침 · 대상 추가) 차이 0, 겹친 귀퉁이(가상 요소)는 스크린샷 픽셀 비교로, 도토리 두 자리는 옛 식과의 위치 비교(81조합)로 확인. **상대 정보 카드 더미(`OpponentStack`)는 겹침이 아니라 층(1.8px) 표현이라 옮기지 않았다.** 도토리 축제 고르기 창은 겹치지 않는 고정 장수라 그대로. 가운데 카드 필드는 R6 뒤.

### 완료 기준

- 단계마다 §1-1 · §1-2의 해당 화면 측정(PC → `measurePlay`/`measureIndividual`, 폰 → `measureMobile`) "움직인 상자 0".
- R4 전체가 끝나면 §1-3의 시나리오 1 · 2 · 4를 사용자에게 부탁한다.
- 네 레이아웃 각각 120줄 이상 줄어든다(목표).
- CLAUDE.md "판단(…)은 `GameLayout`과 같은 기준을 옮겨 왔다" 문장을 "판단은 `useTurnView` · `useAutoPass` 한 곳"으로 고친다.

---

## R5. 폴더 정리 — 파일 이동만

### 규칙

- `git mv`로 옮기고 import 경로만 고친다. **파일 내용은 바꾸지 않는다.**
- 한 폴더씩, 한 커밋씩. 옮긴 뒤 `npx tsc --noEmit -p client` 통과.
- 묶음 파일(`index.ts` barrel)은 만들지 않는다 — 어디서 무엇을 가져오는지 경로가 그대로 알려 주는 편이 낫다.
- import는 `@/lib/...` 별칭을 쓴다(지금 방식 그대로).

### R5-1 `client/lib/` (32파일 → 6묶음)

| 새 폴더 | 옮길 파일 |
| --- | --- |
| `lib/game/` | `skills.ts` · `skillInfo.ts` · `skillDetail.ts` · `hpForecast.ts` · `individual.ts` · `duel.ts` · `animals.ts` · `drawTiming.ts` · `gameClock.ts` |
| `lib/acorn/` | `acornCollection.ts` · `acornDetail.ts` · `acornIcons.tsx` |
| `lib/settings/` | `audioSettings.ts` · `guideSettings.ts` · `tooltipSettings.ts` · `uiSettings.ts` |
| `lib/assets/` | `assetManifest.ts` · `lobbyAssets.ts` · `playAssets.ts` · `preload.ts` · `sounds.ts` · `bgm.ts` |
| `lib/input/` | `hotkeys.ts` · `demoKeys.ts` |
| `lib/view/` | `mobileLayout.ts` · `fullscreen.ts` · `textFit.ts` · `teamColors.ts` · `seatInfo.ts` · `skin.ts` |
| `hooks/` | `useGameHotkeys.ts` · `useTopCard.ts`(이름이 use로 시작하는 훅은 hooks로) |

⚠️ **`lib/assetManifest.ts`는 스크립트가 만든다** — `client/scripts/generateAssetManifest.mjs`의 출력 경로(`outFile`)를 함께 고친다. 안 고치면
다음 `npm run dev`(predev)가 옛 자리에 새 파일을 만든다.
⚠️ CLAUDE.md가 `lib/…` 경로를 많이 적어 두었다 — 옮긴 커밋에서 함께 고친다(`grep -n "lib/" CLAUDE.md`).

### R5-2 `client/components/game/` (58파일)

| 새 폴더 | 옮길 파일 |
| --- | --- |
| `game/layout/` | `GameLayout` · `IndividualLayout` · `GameHeader` · `EnhanceHeader` · `IndividualHeader` · `BoardFrame` · (R4의 훅들) |
| `game/board/` | `GameBoard` · `PlaceTile` · `AnimalStackArea` · `StackCardView` · `GuideFinger` · `ActionPrompt` · `IndividualPrompt` · `TurnTimer` |
| `game/skills/` | `SkillChoiceBar` · `SkillQuake` · `TargetPicker` · `TargetInfo` · `MermaidPopup` · `SheepProgressBar` |
| `game/players/` | `TeamPanel` · `TeamTotalPanel` · `ScorePanel` · `SelfPanel` · `PlayerList` · `PlayerCard` · `PlayerInfoCols` · `OpponentFan` · `OpponentList` · `OpponentStack` · `TipHpLine` · `PinIcon` |
| `game/end/` | `GameEndScreen` · `IndividualEndScreen` |
| `game/menu/` | `PauseMenu` · `EmotePicker` · `RotateHint` · `FestivalProgressBar` |
| `game/demo/` | `DemoCaption` · `DemoSceneMenu` |
| 그대로 | `game/mobile/` · `game/acorn/` |

위 표에 없는 파일(새로 생긴 것)이 있으면 가장 가까운 묶음에 넣고 표에 한 줄 더한다.

### R5-3 이름이 겹치는 컴포넌트

`components/ui/BoardFrame.tsx`(로비 · 대기실 · 결과 창의 **나무 액자 + 귀퉁이 장식**)와 `components/game/BoardFrame.tsx`(PC 게임 판의 **SVG 액자**)가
같은 이름이다. **[결정 필요]** 이름을 바꿀지 사용자에게 묻는다. 제안: game 쪽을 `PlayBoardFrame`, ui 쪽은 그대로.
바꾸기로 하면 컴포넌트 이름만 바꾸고 CSS 클래스(`.has-board-frame` 등)는 그대로 둔다(원칙 4). CLAUDE.md의 "`BoardFrame`" 언급도 구분해 고친다.

### 완료 기준

§1-1 통과 · §1-2 `measurePlay --diff` 0(파일 이동만이라 당연히 0이어야 한다 — 아니면 import가 다른 파일을 가리키는 것).

---

## R6. `useAnimationQueue` — 순수 함수만 떼어내기

### 위험

가장 위험한 파일이다. 과거 버그의 방어 로직(렌더 도중 보정 · 타이머 통째 취소 · 빈 이벤트 = 재접속)이 곳곳에 있다.
**훅의 상태(useState · useRef 53개)와 렌더 도중 보정 블록은 옮기지 않는다.** 이 단계에서 하는 일은 "입력을 받아 값을 돌려주는 계산"을
훅 밖으로 빼는 것뿐이다.

### 할 일

1. 파일을 처음부터 끝까지 읽고, **훅 안에서 정의됐지만 훅의 상태를 읽지 않는 함수**(인자만 보는 계산)를 목록으로 만든다.
   예: `emoticonFile` · `randomDespairMood`(이미 밖에 있다), 이벤트 배열에서 "이번 액션의 뽑기 수 · 짝 묶음 · 순위 이벤트 순서"를 세는 부분,
   Pass 1~1.6의 **시작 시각 계산**(무엇이 몇 ms에 시작하는가).
2. 그런 함수만 `client/hooks/animation/` 폴더(새로)로 옮긴다:
   - `animation/timings.ts` — R1에서 shared로 가지 않은 화면 전용 길이 상수(`SCORE_FLASH_DUR` 등).
   - `animation/plan.ts` — 이벤트 배열 → "언제 무엇을 재생하나" 계획(순수 함수). 가능하면 `server/settleTiming.ts`의 `settleTimelineMs`와
     같은 계산이 되는지 본다 — 같다면 **[결정 필요]** shared로 올려 서버와 화면이 같은 계획 함수를 쓰게 할지 사용자에게 묻는다
     (그러면 R1의 "길이는 같지만 순서 계산은 두 벌" 문제까지 사라진다. 다만 화면 계획이 서버보다 자세하면 억지로 맞추지 않는다).
   - `animation/despair.ts` 등 연출별 도우미.
3. 옮길 때마다 §1-1 · §1-2 · 한 판 직접 해 보기(시나리오 2). 한 번에 하나씩.

### 하지 말 것

- `setTimeout` 체인의 순서 · 지연을 바꾸지 않는다.
- `lastEventsForCreditRef` 블록, `isSettling`을 렌더 도중에 켜는 블록, "다음 액션이 오면 타이머를 통째로 취소" 블록은 **읽기만** 한다.
- 훅을 여러 훅으로 쪼개지 않는다(상태 사이의 순서가 한 렌더 안에서 맞물려 있다). 쪼개기는 이 로드맵의 범위 밖이다.

### 완료 기준

§1-1 · §1-2 0 · §1-3 시나리오 2 · 4. 줄 수는 목표로 두지 않는다(안전이 먼저).

---

## R7. CSS — 지도 만들기 · 파일 이름 정리

### 위험

`globals.css`가 22개 파일을 **순서대로** 불러오고, 그 순서가 같은 구체성 규칙의 승패를 정한다. 규칙을 다른 파일로 옮기면 순서가 바뀌어
조용히 다른 규칙이 이긴다. 그래서 **이 단계에서는 규칙을 옮기지 않는다.**

### 할 일

1. **지도** `client/app/styles/README.md`(새로): 파일마다 한 줄 — 무엇을 다루는지, 어느 컴포넌트가 쓰는지, 뒤 파일 중 이 파일을 덮는 것.
   같은 주제가 여러 파일에 흩어진 것을 표로 묶는다:
   | 주제 | 파일 |
   | --- | --- |
   | 카드 강화 판 | `10-enhance` · `17-enhance-pc` · `19-enhance-skin` |
   | 도토리 | `15-acorn` · `20-acorn-cards` |
   | 모바일 게임 화면 | `11-mobile` · `13-mobile-individual` |
   | 폰 · 게임 밖 화면 | `12-phone-outside-game` · `14-phone-results-tooltips` |
   | 로비 | `04-lobby` · `18-lobby-kind` |
   | 플레이어 정보 카드 | `22-player-cards` |
2. **이름 정리(선택)**: 번호를 유지한 채 이름만 주제가 드러나게 바꿀 수 있다(예: `21-readable-text.css` → 그대로). 번호를 바꾸면 순서가 바뀌므로
   **번호는 절대 바꾸지 않는다.** 이름을 바꾸면 `globals.css`의 `@import` 줄만 고친다.
3. **합치기는 하지 않는다.** 합치고 싶다면 별도 계획으로 — 그때는 화면 캡처 비교 도구가 먼저 있어야 한다(아래 "다음에 할 수 있는 것").

### 완료 기준

§1-2 0(이름만 바꿨다면 당연히 0).

---

## R8. 문서 정리 · CLAUDE.md

1. `docs/README.md`(새로): 22개 문서를 **현역 · 끝난 계획 · 참고** 셋으로 나눈 목록. 끝난 계획(예: 다 구현된 로드맵)은 지우지 않고 목록에서
   "끝남(날짜)"으로 표시만 한다 — CLAUDE.md가 그 안의 설계 배경을 가리키고 있다.
2. CLAUDE.md: R1~R7에서 바뀐 경로 · 이름 · "한쪽만 고치면" 경고를 정리한다. 경고가 더는 필요 없어진 곳(R1 · R2 · R4가 없앤 것)은 문장을
   "X 한 곳"으로 바꾼다. 새 절 "코드 지도"(1쪽 이내): 서버 `room/` 협력 객체 표 · 화면 레이아웃 훅 표 · lib 묶음 표.
3. 이 문서 끝 "기록"을 채우고, "발견한 것"을 사용자에게 보고한다.

---

## 다음에 할 수 있는 것 (이 로드맵의 범위 밖 — 사용자가 원하면)

- **`GameState.teams` → `players` 이름 바꾸기**(2026-11-30 확인): 개인전에서도 사람 한 명의 상태가 `teams[side]` · `TeamState`이고
  `activeTeam` · `myTeam` 등이 "사람"을 뜻한다(`.teams` 495곳 · 56파일, 차례 · 편 이름 438곳). 프로토콜까지 바뀌므로 R5보다 크다.
  강화전 팀전은 새 묶음을 `squad`로 불러 이 일과 떼어 두었다(`TEAM_ENHANCE_ROADMAP.md` §1).

- **화면 캡처 비교 도구**: 같은 장면을 리팩토링 전후로 찍어 픽셀 차이를 세는 스크립트(`client/scripts/shotDiff.mjs` — `sharp`가 이미 설치돼 있어
  raw 픽셀 비교가 된다). CSS 합치기 · R6의 훅 쪼개기를 하려면 이것이 먼저다.
- **화면 단위 테스트**: `lib/game/*`(순수 함수)부터 vitest 등으로. 지금은 클라이언트 테스트가 전혀 없다.
- R4에서 드러난 레이아웃 간 차이(noEligible 판정 등)를 한쪽으로 맞추기 — 동작 변경이라 별도로.

---

## 기록

| 날짜 | 단계 | 결과 |
| --- | --- | --- |
| 2026-11-30 | 로드맵 작성(`2f864f5` 기준 측정) | — |
| 2026-12-04 | R0 서버 테스트 개수 | 17묶음 420개(`94cb950`) |
| 2026-12-04 | R0 측정 스크립트 · 기준값 | 화면 38개, 같은 코드로 5번 재어 달라진 곳 0 |
| 2026-12-04 | R1 연출 길이 → `shared/timeline.ts` | 서버 유예 값 8가지가 옮기기 전과 같음(`timeline.test.ts`) |
| 2026-12-04 | R2 쓸 수 있는 기술 · 차례 끝 출혈/회복 → `shared/skills.ts` | 두 식이 같았다. 화면 예상과 서버 결과를 8가지로 견줌(`hpForecast.test.ts`) |
| 2026-12-04 | R3 `server/room/` 나누기 | Room.ts 2,078 → 1,466줄(목표 900줄에는 못 미친다 — 남은 것은 로비 명령과 게임 조작이라 더 나누면 방의 상태를 거의 다 넘겨야 한다). 테스트는 파일 경로 목록만 고쳤다 |

## 발견한 것 (리팩토링 중 찾은 버그 · 이상한 점 — 고치지 말고 여기에)

| 날짜 | 단계 | 어디 | 무엇 | 사용자 결정 |
| --- | --- | --- | --- | --- |
| 2026-11-30 | 작성 | `client/components/game/{GameLayout,IndividualLayout}.tsx` | `noEligible`이 팀전은 서버 경험치, 개인전은 화면상 경험치로 판정 — 의도인지 확인 필요 | |
| 2026-11-30 | 작성 | `client/components/ui/BoardFrame.tsx` · `client/components/game/BoardFrame.tsx` | 이름이 같은 다른 컴포넌트 둘 | |
