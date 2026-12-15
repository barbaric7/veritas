import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, Eye, EyeOff, FileAudio, FileVideo, Layers, Lock, Mail } from "lucide-react";
import { extractApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(user.role === "admin" ? "/admin" : "/analyze");
    } catch (err: unknown) {
      setError(extractApiError(err, "Login failed"));
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(role: "user" | "admin") {
    if (role === "admin") {
      setEmail("admin@veritas.local");
      setPassword("Admin@12345");
    } else {
      setEmail("user@veritas.local");
      setPassword("User@12345");
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F4F7FA]">
      {/* Left Brand / Forensic Overview Panel */}
      <div className="hidden lg:flex lg:col-span-6 flex-col justify-between bg-[#0B1221] forensic-grid-bg p-12 text-white relative overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-blue-600/15 blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-blue-600 shadow-lg shadow-teal-500/20">
            <Activity className="w-6 h-6 text-white" />
          </div>
          <div>
            <span className="font-display text-xl font-bold tracking-tight">Veritas</span>
            <p className="font-mono text-[11px] uppercase tracking-widest text-teal-300">
              Synthetic Media Forensics
            </p>
          </div>
        </div>

        <div className="relative z-10 space-y-6 max-w-lg">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-400/10 px-3 py-1 font-mono text-xs text-teal-300">
            Multi-Stage Verification Platform
          </div>
          <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight">
            Detect synthetic audio, manipulated faces, and lip-sync drift.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Built with pretrained transformer pipelines, confidence-gated uncertainty scoring, and
            explainable timestamp evidence—without forcing uncertain verdicts.
          </p>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <FileAudio className="w-4 h-4 text-teal-400 mb-2" />
              <div className="font-display text-xs font-semibold">Audio Stage</div>
              <div className="text-[11px] text-slate-400 mt-0.5">VAD + Wav2Vec2</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <FileVideo className="w-4 h-4 text-blue-400 mb-2" />
              <div className="font-display text-xs font-semibold">Video Stage</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Face ROI + SigLIP</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <Layers className="w-4 h-4 text-emerald-400 mb-2" />
              <div className="font-display text-xs font-semibold">AV Fusion</div>
              <div className="text-[11px] text-slate-400 mt-0.5">SyncNet + Gate</div>
            </div>
          </div>
        </div>

        <p className="relative z-10 font-mono text-[11px] text-slate-500">
          Probability-based forensic assessment • Role-scoped access control
        </p>
      </div>

      {/* Right Auth Form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="mb-7">
            <div className="flex items-center gap-2 lg:hidden mb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-teal-500 to-blue-600 text-white">
                <Activity className="w-5 h-5" />
              </div>
              <span className="font-display text-lg font-bold text-slate-900">Veritas</span>
            </div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Welcome back
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Sign in as an Analyst or Administrator to continue.
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="analyst@organization.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/15 transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/15 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-teal-600 to-blue-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-teal-700 hover:to-blue-700 disabled:opacity-50 transition"
            >
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Quick-Fill Seeded Accounts
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fillDemo("user")}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-400 hover:text-teal-700 transition"
              >
                Analyst (User)
              </button>
              <button
                type="button"
                onClick={() => fillDemo("admin")}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 transition"
              >
                Administrator
              </button>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-500">
            New analyst?{" "}
            <Link to="/register" className="font-semibold text-teal-600 hover:text-teal-700 hover:underline">
              Create a user account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
