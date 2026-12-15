import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  History,
  LogOut,
  Menu,
  PlusCircle,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems =
    user?.role === "admin"
      ? [
          { to: "/admin", label: "Admin Console", icon: Sliders, section: "Administration" },
          { to: "/analyze", label: "New Detection", icon: ShieldCheck, section: "Forensic Lab" },
          { to: "/history", label: "Analysis History", icon: History, section: "Forensic Lab" },
        ]
      : [
          { to: "/analyze", label: "Analyze Media", icon: ShieldCheck, section: "Forensic Lab" },
          { to: "/history", label: "Analysis History", icon: History, section: "Forensic Lab" },
        ];

  const pageMeta: Record<string, { title: string; subtitle: string }> = {
    "/analyze": {
      title: "Forensic Detection Workspace",
      subtitle: "Multi-stage audio, video, and lip-sync authenticity verification",
    },
    "/history": {
      title: "Analysis Archive",
      subtitle: "Inspect past verdicts, confidence metrics, and flagged segments",
    },
    "/admin": {
      title: "System Administration",
      subtitle: "Monitor pipeline throughput, model providers, user access, and retention",
    },
  };

  const currentMeta = pageMeta[location.pathname] || {
    title: "Veritas Forensics",
    subtitle: "Synthetic media analysis platform",
  };

  const initials = (user?.full_name || "U")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-blue-600 text-white shadow-lg shadow-teal-500/20">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-white">Veritas</h1>
              <p className="font-mono text-[10px] uppercase tracking-widest text-teal-300/80">
                Forensic AI v1.0
              </p>
            </div>
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <p className="px-3 pb-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  active
                    ? "bg-gradient-to-r from-teal-500/20 to-blue-500/10 text-teal-300 border border-teal-400/25 shadow-sm"
                    : "text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-teal-300" : "text-slate-400"}`} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-800/90 pt-4">
        <div className="flex items-center gap-3 rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800 font-display text-xs font-bold text-teal-300">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user?.full_name}</p>
            <p className="truncate text-xs text-slate-400">{user?.email}</p>
          </div>
          <span className="rounded-md bg-teal-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-teal-300 border border-teal-500/20">
            {user?.role}
          </span>
        </div>

        <button
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FA] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 bg-[#0B1221] border-r border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-72 bg-[#0B1221] shadow-2xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-5 py-4 lg:px-8">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
                  {currentMeta.title}
                </h2>
                <p className="text-xs text-slate-500">{currentMeta.subtitle}</p>
              </div>
            </div>

            {location.pathname !== "/analyze" && (
              <Link
                to="/analyze"
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 transition"
              >
                <PlusCircle className="w-4 h-4" />
                New Analysis
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 px-5 py-6 lg:px-8 lg:py-8">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
