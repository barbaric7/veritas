import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractApiError } from "../api/client";
import { VeritasLockup } from "../components/VeritasLogo";
import { useAuth } from "../context/AuthContext";

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await register(email, fullName, password);
      navigate("/overview");
    } catch (err: unknown) {
      setError(extractApiError(err, "Registration failed"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0B0B0C] text-[#F2EFEA] p-6">
      <div className="w-full max-w-[440px] rounded-[24px] border border-[#2A2A2F] bg-[#121214] p-9">
        <div className="mb-8">
          <VeritasLockup size={34} />
        </div>

        <span className="v-mono">Create account</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">Start verifying</h1>
        <p className="mt-1.5 text-[14px] text-[#9A978F]">
          Analyse audio, video and lip-sync authenticity.
        </p>

        {error && (
          <div className="mt-5 rounded-[14px] border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 px-4 py-3 text-[13px] text-[#FF4F1F]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] px-[18px] py-[13px] focus-within:border-[#9A978F]">
            <label className="block font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] mb-1">
              Full name
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Aaditya Kalmekh"
              className="w-full bg-transparent text-[15px] text-[#F2EFEA] outline-none placeholder:text-[#625F5A]"
            />
          </div>

          <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] px-[18px] py-[13px] focus-within:border-[#9A978F]">
            <label className="block font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full bg-transparent text-[15px] text-[#F2EFEA] outline-none placeholder:text-[#625F5A]"
            />
          </div>

          <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] px-[18px] py-[13px] focus-within:border-[#9A978F]">
            <label className="block font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] mb-1">
              Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-transparent text-[15px] text-[#F2EFEA] outline-none placeholder:text-[#625F5A]"
            />
          </div>

          <button type="submit" disabled={submitting} className="v-btn w-full mt-2">
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-[13px] text-[#9A978F]">
          Already registered?{" "}
          <Link to="/login" className="text-[#F2EFEA] font-medium hover:text-[#FF4F1F] transition">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
