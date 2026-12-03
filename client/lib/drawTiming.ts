// 뽑기 슬롯머신·울 볼 연출의 타이밍. 값은 shared/constants.ts의 drawTiming(enhance) 한 곳에 있고(서버의 연출 유예도 같은 값을 쓴다),
// 장마다 언제 나오는지는 shared/drawPlan.ts의 planDraws가 정한다. 화면의 층은 큐가 실어 준 timing을 그대로 쓴다(스케줄러와 어긋나지 않게).
export { drawTiming } from 'shared';
export type { DrawTiming } from 'shared';
