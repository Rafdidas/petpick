"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SignupForm() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const [agreements, setAgreements] = useState({ tos: false, privacy: false, marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const allChecked = agreements.tos && agreements.privacy && agreements.marketing;

  function toggleAll() {
    const next = !allChecked;
    setAgreements({ tos: next, privacy: next, marketing: next });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!agreements.tos || !agreements.privacy) {
      setError("필수 약관에 동의해 주세요");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, agreements }),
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
      setError(body?.error?.message ?? "가입에 실패했어요");
    } catch {
      setPending(false);
      setError("네트워크 연결을 확인해 주세요");
    }
  }

  return (
    <form className="auth__form" onSubmit={handleSubmit}>
      <div className="auth__field">
        <label className="auth__label" htmlFor="email">이메일</label>
        <input id="email" className="auth__input" type="email" value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required />
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="password">비밀번호</label>
        <input id="password" className="auth__input" type="password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" required />
        <p className="auth__help">영문과 숫자를 포함해 8자 이상이어야 해요</p>
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="name">이름</label>
        <input id="name" className="auth__input" type="text" value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required />
      </div>
      <div className="auth__agreements">
        <label className="auth__agreement">
          <input type="checkbox" checked={allChecked} onChange={toggleAll} />
          전체 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.tos}
            onChange={(e) => setAgreements({ ...agreements, tos: e.target.checked })} />
          (필수) 이용약관 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.privacy}
            onChange={(e) => setAgreements({ ...agreements, privacy: e.target.checked })} />
          (필수) 개인정보 수집·이용 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.marketing}
            onChange={(e) => setAgreements({ ...agreements, marketing: e.target.checked })} />
          (선택) 마케팅 정보 수신 동의
        </label>
      </div>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__submit" type="submit" disabled={pending}>
        가입하기
      </button>
      <div className="auth__links">
        <a href="/login">이미 계정이 있어요</a>
      </div>
    </form>
  );
}
