import SignupForm from "@/components/auth/SignupForm";
import "@/styles/pages/auth.scss";

// SC-09 회원가입 (화면설계서 2장)
export default function SignupPage() {
  return (
    <main className="auth">
      <h1 className="auth__logo">회원가입</h1>
      <SignupForm />
    </main>
  );
}
