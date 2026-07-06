// 초소형 Cron Worker — Next.js 앱과 D1/KV 바인딩을 공유한다 (설계서 3장).
// 실제 배치 로직은 services/ 레이어를 그대로 import해 재사용할 예정이며,
// M1(자동 구매확정) → M2(구독 배치) → M3(등급 재산정) 순서로 구현한다.

export interface Env {
  DB: D1Database;
  SESSION_KV: KVNamespace;
}

export default {
  async scheduled(event: ScheduledController, _env: Env): Promise<void> {
    switch (event.cron) {
      case "0 19 * * *":
        // TODO(M2): 구독 자동결제 배치 — subscriptions.next_billing_date <= today
        break;
      case "0 20 * * *":
        // TODO(M2): 결제 실패 재시도 (D+1, D+3), 3회 실패 시 구독 일시정지
        break;
      case "0 15 * * *":
        // TODO(M1): PENDING 주문 30분 만료 처리, 배송완료 7일 경과 자동 구매확정
        break;
      case "0 16 1 * *":
        // TODO(M3): 등급 재산정 (직전 3개월 구매확정액, 구독 1.5배 가산, 강등 1개월 유예)
        break;
      default:
        break;
    }
  },
} satisfies ExportedHandler<Env>;
