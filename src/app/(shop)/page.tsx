import "@/styles/pages/home.scss";

// SC-01 홈 자리표시자. 실제 큐레이션 섹션 구성은 M1 구현 계획에서 채운다.
// 화면 정의: docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md#sc-01
export default function HomePage() {
  return (
    <main className="container home">
      <h1 className="home__headline">펫픽</h1>
      <p className="home__body">반려동물을 위한 무신사 — 프로젝트 스캐폴딩 완료.</p>
      <a className="home__cta" href="/admin">
        관리자 화면 보기
      </a>
    </main>
  );
}
