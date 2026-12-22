import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { VeritasLockup } from "./VeritasLogo";

interface ProviderStatus {
  modality: string;
  provider: string;
  model_id: string;
  is_active: boolean;
}

const PAGE_META: Record<string, [string, string]> = {
  "/overview": ["Overview", "Here is what Veritas has checked for you."],
  "/audio": ["Audio detection", "Voice, speech and cloned audio. Drop a file, we do the rest."],
  "/video": ["Video detection", "Frame-level checks on faces, edges and motion."],
  "/combined": ["Combined verification", "Does the voice match the mouth? Check both at once."],
  "/history": ["Analysis history", "Every file you have checked, with its evidence."],
  "/admin": ["Administration", "Accounts, models, jobs and the audit trail."],
};

function NavIcon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    overview: <path d="M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z" />,
    audio: <path d="M4 12h2M8 8v8M12 5v14M16 9v6M20 12h0" />,
    video: (
      <>
        <rect x="3" y="6" width="13" height="12" rx="2" />
        <path d="m16 10 5-3v10l-5-3" />
      </>
    ),
    combined: (
      <>
        <circle cx="8" cy="12" r="5" />
        <circle cx="16" cy="12" r="5" />
      </>
    ),
    history: (
      <>
        <path d="M4 12a8 8 0 1 0 2.3-5.7L4 9" />
        <path d="M4 4v5h5M12 8v4l3 2" />
      </>
    ),
    admin: <path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" />,
  };
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      {paths[name]}
    </svg>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);

  useEffect(() => {
    api
      .get<ProviderStatus[]>("/analyses/providers/status")
      .then((res) => setProviders(res.data))
      .catch(() => {});
  }, [location.pathname]);

  const sections: [string, { to: string; label: string; icon: string }[]][] = [
    [
      "Analyse",
      [
        { to: "/overview", label: "Overview", icon: "overview" },
        { to: "/audio", label: "Audio", icon: "audio" },
        { to: "/video", label: "Video", icon: "video" },
        { to: "/combined", label: "Combined", icon: "combined" },
      ],
    ],
    ["Records", [{ to: "/history", label: "History", icon: "history" }]],
  ];

  if (user?.role === "admin") {
    sections.push([
      "Administration",
      [{ to: "/admin", label: "Admin console", icon: "admin" }],
    ]);
  }

  const [title, subtitle] = PAGE_META[location.pathname] || [
    "Veritas",
    "Synthetic media detection platform",
  ];
  const initial = (user?.full_name || "U")[0]?.toUpperCase() || "U";

  const audioProv = providers.find((p) => p.modality === "audio");
  const videoProv = providers.find((p) => p.modality === "video");

  const sidebar = (
    <div className="flex flex-col h-full p-4 bg-[#121214]">
      <div className="flex items-center justify-between px-2.5 pt-1.5 pb-6">
        <Link to="/overview" onClick={() => setMobileOpen(false)}>
          <VeritasLockup size={32} />
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#9A978F] hover:text-[#F2EFEA]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1">
        {sections.map(([heading, items]) => (
          <div key={heading}>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#625F5A] px-3 pt-4 pb-2">
              {heading}
            </div>
            {items.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 h-10 px-3 rounded-[10px] text-[15px] transition ${
                    active
                      ? "bg-[#F2EFEA] text-[#0B0B0C] font-semibold"
                      : "text-[#9A978F] hover:bg-[#19191C] hover:text-[#F2EFEA]"
                  }`}
                >
                  <NavIcon name={item.icon} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mt-6 rounded-[14px] border border-[#2A2A2F] p-3.5 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-[34px] h-[34px] rounded-full bg-[#F2EFEA] text-[#0B0B0C] flex items-center justify-center font-bold text-[14px] shrink-0">
            {initial}
          </div>
          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold text-[#F2EFEA] truncate">
              {user?.full_name}
            </div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#9A978F]">
              {user?.role === "admin" ? "Administrator" : "User"}
            </div>
          </div>
        </div>
        <button onClick={logout} className="v-btn v-btn-ghost v-btn-sm w-full">
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#0B0B0C] text-[#F2EFEA]">
      <aside className="hidden lg:block w-[248px] shrink-0 border-r border-[#2A2A2F] bg-[#121214] sticky top-0 h-screen">
        {sidebar}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[248px] border-r border-[#2A2A2F]">{sidebar}</aside>
        </div>
      )}

      <main className="flex-1 min-w-0 px-5 py-7 lg:px-11 lg:py-9">
        <div className="max-w-[1160px] mx-auto">
          <header className="flex flex-wrap items-center justify-between gap-4 mb-9">
            <div className="flex items-start gap-3">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden mt-1 p-2 rounded-[10px] border border-[#2A2A2F] text-[#9A978F]"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-[32px] lg:text-[40px] font-semibold tracking-[-0.04em] leading-none text-[#F2EFEA]">
                  {title}
                </h1>
                <p className="mt-2.5 text-[15px] text-[#9A978F]">{subtitle}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {audioProv && (
                <span className="v-tag">
                  <span
                    className={`w-[7px] h-[7px] rounded-full ${
                      audioProv.is_active ? "bg-[#C8F169]" : "bg-[#FF4F1F]"
                    }`}
                  />
                  Audio · {audioProv.provider}
                </span>
              )}
              {videoProv && (
                <span className="v-tag">
                  <span
                    className={`w-[7px] h-[7px] rounded-full ${
                      videoProv.is_active ? "bg-[#C8F169]" : "bg-[#FF4F1F]"
                    }`}
                  />
                  Video · {videoProv.provider}
                </span>
              )}
            </div>
          </header>

          <div className="v-fade-in">{children}</div>
        </div>
      </main>
    </div>
  );
}
