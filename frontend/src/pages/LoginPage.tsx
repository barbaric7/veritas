import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractApiError } from "../api/client";
import { LiveWaveformCanvas } from "../components/LiveWaveformCanvas";
import { VeritasLockup } from "../components/VeritasLogo";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState<"user" | "admin">("user");
  const [email, setEmail] = useState("user@veritas.com");
  const [password, setPassword] = useState("User@12345");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function selectRole(next: "user" | "admin") {
    setRole(next);
    setError("");
    if (next === "admin") {
      setEmail("admin@veritas.com");
      setPassword("Admin@12345");
    } else {
      setEmail("user@veritas.com");
      setPassword("User@12345");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(user.role === "admin" ? "/admin" : "/overview");
    } catch (err: unknown) {
      setError(extractApiError(err, "Login failed"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.2fr_1fr] bg-[#0B0B0C] text-[#F2EFEA]">
      {/* Left Animated Waveform Hero */}
      <div className="hidden lg:flex relative flex-col justify-between p-14 border-r border-[#2A2A2F] overflow-hidden">
        <LiveWaveformCanvas bars={64} mode="centered" className="absolute inset-0 w-full h-full" />

        <div className="relative z-10 flex items-center justify-between">
          <VeritasLockup size={34} />
          <span className="v-mono">Detection platform</span>
        </div>

        <div className="relative z-10 mt-auto">
          <h1 className="font-bold tracking-[-0.05em] leading-[0.92] text-[clamp(64px,7.5vw,116px)]">
            Is it <span className="text-[#FF4F1F]">real</span>?
          </h1>
          <p className="mt-5 max-w-[400px] text-[17px] leading-[1.55] text-[#9A978F]">
            Forensic checks for synthetic audio, video and lip-sync. Every verdict arrives with the
            evidence behind it.
          </p>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="flex flex-col justify-center px-8 py-12 sm:px-14 max-w-[460px] w-full mx-auto">
        <div className="lg:hidden mb-10">
          <VeritasLockup size={34} />
        </div>

        <span className="v-mono">Sign in</span>
        <h2 className="mt-2.5 text-[30px] font-semibold tracking-[-0.035em] text-[#F2EFEA]">
          Welcome back
        </h2>

        {/* Segmented Role Toggle */}
        <div className="grid grid-cols-2 rounded-full bg-[#19191C] p-1 mt-4 mb-6">
          <button
            type="button"
            onClick={() => selectRole("user")}
            className={`h-10 rounded-full text-[14px] font-medium transition ${
              role === "user" ? "bg-[#F2EFEA] text-[#0B0B0C]" : "text-[#9A978F] hover:text-[#F2EFEA]"
            }`}
          >
            User
          </button>
          <button
            type="button"
            onClick={() => selectRole("admin")}
            className={`h-10 rounded-full text-[14px] font-medium transition ${
              role === "admin"
                ? "bg-[#F2EFEA] text-[#0B0B0C]"
                : "text-[#9A978F] hover:text-[#F2EFEA]"
            }`}
          >
            Administrator
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-[14px] border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 px-4 py-3 text-[13px] text-[#FF4F1F]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="rounded-[14px] border border-[#2A2A2F] bg-[#121214] px-[18px] py-[14px] focus-within:border-[#9A978F] transition">
            <label className="block font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] mb-1">
              Email
            </label>
            <input
              type="text"
              required
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-transparent text-[16px] text-[#F2EFEA] outline-none placeholder:text-[#625F5A]"
              placeholder="user@veritas.com"
            />
          </div>

          <div className="rounded-[14px] border border-[#2A2A2F] bg-[#121214] px-[18px] py-[14px] focus-within:border-[#9A978F] transition">
            <label className="block font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-transparent text-[16px] text-[#F2EFEA] outline-none placeholder:text-[#625F5A]"
              placeholder="••••••••"
            />
          </div>

          <button type="submit" disabled={submitting} className="v-btn w-full mt-2">
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-[13px] leading-[1.55] text-[#625F5A]">
          Users analyse and review their own files. Administrators also manage accounts, models and
          the audit trail.
        </p>

        <p className="mt-5 text-[13px] text-[#9A978F]">
          New user?{" "}
          <Link to="/register" className="text-[#F2EFEA] font-medium hover:text-[#FF4F1F] transition">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
