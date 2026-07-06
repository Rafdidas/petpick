// 사용자 화면 공통 레이아웃 (GNB·푸터는 M1 구현 계획에서 채운다).
// 구조는 화면설계서 1-3 공통 레이아웃 참고: docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md
export default function ShopLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
