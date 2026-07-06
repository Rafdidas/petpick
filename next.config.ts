import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const nextConfig: NextConfig = {
  /* config options here */
};

// `next dev`에서도 D1/KV/R2 바인딩에 접근할 수 있게 한다 (로컬 Cloudflare 에뮬레이션).
// next build/start에서는 절대 실행하지 않는다 — 라이브러리에 phase 가드가 없어
// 무조건 호출 시 프로덕션 빌드 중에도 워커 런타임을 띄우려 시도한다.
if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}

export default nextConfig;
