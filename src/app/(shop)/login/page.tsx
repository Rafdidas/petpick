import { Suspense } from "react";
import LoginForm from "@/components/auth/LoginForm";
import "@/styles/pages/auth.scss";

// SC-08 로그인 (화면설계서 2장)
export default function LoginPage() {
  return (
    <main className="auth">
      <h1 className="auth__logo">펫픽</h1>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
