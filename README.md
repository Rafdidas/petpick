# 펫픽 (PetPick)

반려동물을 위한 무신사 — 반려동물 용품 버티컬 커머스 (Phase 1: 커머스 + 정기구독 + 등급제)

## 문서

- [HANDOFF.md](./HANDOFF.md) — 인수인계 문서(먼저 읽기): 의사결정 이력, 체크리스트, 오픈 이슈
- [docs/superpowers/specs/2026-07-06-petpick-phase1-design.md](./docs/superpowers/specs/2026-07-06-petpick-phase1-design.md) — 시스템 설계서 (아키텍처·DB·API·정책)
- [docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md](./docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md) — 화면설계서
- [docs/DESIGN.md](./docs/DESIGN.md) — 디자인 시스템 (29CM 기반 에디토리얼 모노크롬)

## 기술 스택

Next.js (App Router) + React + SCSS(BEM) · Cloudflare Workers(`@opennextjs/cloudflare`) + D1(Drizzle ORM) + KV + R2 · 토스페이먼츠 · 초소형 Cron Worker(`workers/cron`)

## 시작하기

```bash
npm install
npm run dev
```

http://localhost:3000 에서 확인. `next dev`는 `initOpenNextCloudflareForDev()`로 로컬에서도 D1/KV/R2 바인딩에 접근한다 (`wrangler.jsonc`에 실제 리소스 id 설정 필요).

## 주요 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` | 로컬 개발 서버 |
| `npm run build` | Next.js 프로덕션 빌드 |
| `npm run preview` | OpenNext 빌드 후 Cloudflare 로컬 프리뷰 |
| `npm run deploy` | OpenNext 빌드 후 Cloudflare Workers 배포 |
| `npm run db:generate` | Drizzle 스키마 기반 마이그레이션 SQL 생성 |
| `npm run db:migrate:local` / `:remote` | D1 마이그레이션 적용 |
| `npm run cron:dev` / `cron:deploy` | Cron Worker(`workers/cron`) 개발/배포 |

## 디렉토리 구조

설계서 3장 참고. 핵심만 요약:

```
src/app/(shop)/     사용자 화면
src/app/admin/      관리자 화면
src/app/api/v1/     API Route Handlers
src/services/       비즈니스 로직 (순수 함수 지향)
src/db/schema.ts     Drizzle 스키마 단일 소스
src/styles/          SCSS: abstracts / base / components / pages
workers/cron/        구독 배치 · 등급 재산정 등 Cron Worker (별도 배포, DB/KV 공유)
```

## 현재 상태

프로젝트 스캐폴딩 완료 (라우팅·스타일 시스템·Cloudflare/Drizzle 설정 골격). 비즈니스 로직·DB 스키마·화면 구현은 M1 구현 계획서 작성 후 진행 예정. 자세한 내용은 [HANDOFF.md](./HANDOFF.md) 참고.
