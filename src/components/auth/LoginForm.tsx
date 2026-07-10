"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const ERROR_MESSAGES: Record<string, string> = {
  kakao: "카카오 로그인에 실패했어요. 다시 시도해 주세요",
  "email-exists": "이미 이메일로 가입된 계정이에요. 이메일로 로그인 후 연동할 수 있어요",
};

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    ERROR_MESSAGES[searchParams.get("error") ?? ""] ?? null,
  );
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      setPending(false);
      if (res.ok) {
        router.push("/");
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? "로그인에 실패했어요");
    } catch {
      setPending(false);
      setError("네트워크 연결을 확인해 주세요");
    }
  }

  return (
    <form className="auth__form" onSubmit={handleSubmit}>
      <div className="auth__field">
        <label className="auth__label" htmlFor="email">이메일</label>
        <input
          id="email"
          className="auth__input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="password">비밀번호</label>
        <input
          id="password"
          className="auth__input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </div>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__submit" type="submit" disabled={pending}>
        로그인
      </button>
      <a className="auth__kakao" href="/api/v1/auth/kakao" role="button">
        카카오로 시작하기
      </a>
      <p className="auth__notice">
        카카오로 시작하면 이용약관과 개인정보처리방침에 동의한 것으로 봐요
      </p>
      <div className="auth__links">
        <a href="/signup">회원가입</a>
      </div>
    </form>
  );
}
