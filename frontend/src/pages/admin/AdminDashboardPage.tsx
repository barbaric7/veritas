import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  HardDrive,
  Shield,
  Users,
} from "lucide-react";
import { api } from "../../api/client";
import type { AuditLog, ModelConfig, MonitoringOverview, StorageStatus, User } from "../../types";

type AdminTab = "models" | "users" | "security";

export function AdminDashboardPage() {
  const [tab, setTab] = useState<AdminTab>("models");
  const [monitoring, setMonitoring] = useState<MonitoringOverview | null>(null);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [retentionInput, setRetentionInput] = useState<number>(30);
  const [message, setMessage] = useState("");

  async function loadAll() {
    const [mRes, modRes, uRes, sRes, aRes] = await Promise.all([
      api.get<MonitoringOverview>("/admin/monitoring"),
      api.get<ModelConfig[]>("/admin/models"),
      api.get<User[]>("/admin/users"),
      api.get<StorageStatus>("/admin/storage"),
      api.get<AuditLog[]>("/admin/audit-logs?limit=30"),
    ]);
    setMonitoring(mRes.data);
    setModels(modRes.data);
    setUsers(uRes.data);
    setStorage(sRes.data);
    setRetentionInput(sRes.data.retention_days);
    setAuditLogs(aRes.data);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function updateProvider(model: ModelConfig, provider: ModelConfig["provider"]) {
    await api.patch(`/admin/models/${model.id}`, { provider });
    setMessage(`Updated ${model.name} provider to ${provider}`);
    await loadAll();
  }

  async function toggleModelActive(model: ModelConfig) {
    await api.patch(`/admin/models/${model.id}`, { is_active: !model.is_active });
    setMessage(`${model.name} is now ${!model.is_active ? "active" : "paused"}`);
    await loadAll();
  }

  async function toggleUserActive(u: User) {
    await api.patch(`/admin/users/${u.id}`, { is_active: !u.is_active });
    setMessage(`Updated account status for ${u.email}`);
    await loadAll();
  }

  async function saveRetention() {
    await api.put("/admin/storage/retention", { retention_days: retentionInput });
    setMessage(`Retention policy set to ${retentionInput} days`);
    await loadAll();
  }

  async function runCleanup() {
    const res = await api.post<{ purged_files: number }>("/admin/storage/cleanup");
    setMessage(`Cleanup purged ${res.data.purged_files} expired files.`);
    await loadAll();
  }

  const statCards = monitoring
    ? [
        {
          label: "Total Analyses",
          value: monitoring.total_jobs,
          icon: Activity,
          tone: "text-teal-600 bg-teal-50",
        },
        {
          label: "Inconclusive Jobs",
          value: monitoring.by_status.inconclusive || 0,
          icon: AlertTriangle,
          tone: "text-amber-600 bg-amber-50",
        },
        {
          label: "Failed Jobs",
          value: monitoring.by_status.failed || 0,
          icon: Shield,
          tone: "text-rose-600 bg-rose-50",
        },
        {
          label: "Avg Latency",
          value:
            monitoring.avg_processing_time_ms != null
              ? `${Math.round(monitoring.avg_processing_time_ms)} ms`
              : "—",
          icon: Clock,
          tone: "text-blue-600 bg-blue-50",
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800">
          <CheckCircle2 className="w-4 h-4 text-teal-600" />
          {message}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{card.label}</span>
                <span className={`rounded-lg p-2 ${card.tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-2xl font-bold tabular-nums text-slate-900 mt-3">
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Admin Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "models" as const, label: "Model & Performance Registry", icon: Cpu },
          { id: "users" as const, label: "User Access Management", icon: Users },
          { id: "security" as const, label: "Storage & Audit Logs", icon: HardDrive },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Models */}
      {tab === "models" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Pretrained Model Registry & Uncertainty Gates
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Switch seamlessly between zero-VRAM cloud API inference and FP16 local GPU stages.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 pr-4">Model Name</th>
                  <th className="py-3 pr-4">Modality</th>
                  <th className="py-3 pr-4">Model ID</th>
                  <th className="py-3 pr-4">Inconclusive Band</th>
                  <th className="py-3 pr-4">Provider</th>
                  <th className="py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {models.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 pr-4 font-semibold text-slate-900">{m.name}</td>
                    <td className="py-3.5 pr-4 font-mono text-xs uppercase text-slate-600">
                      {m.modality}
                    </td>
                    <td className="py-3.5 pr-4 font-mono text-xs text-teal-700">{m.model_id}</td>
                    <td className="py-3.5 pr-4 font-mono text-xs tabular-nums text-slate-600">
                      {(m.inconclusive_low * 100).toFixed(0)}% – {(m.inconclusive_high * 100).toFixed(0)}%
                    </td>
                    <td className="py-3.5 pr-4">
                      <select
                        value={m.provider}
                        onChange={(e) => updateProvider(m, e.target.value as ModelConfig["provider"])}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-500 focus:outline-none"
                      >
                        <option value="hf_api">hf_api (Cloud API)</option>
                        <option value="local_gpu">local_gpu (4GB FP16)</option>
                        <option value="heuristic">heuristic (Fallback)</option>
                      </select>
                    </td>
                    <td className="py-3.5 text-right">
                      <button
                        onClick={() => toggleModelActive(m)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                          m.is_active
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-600 border-slate-200"
                        }`}
                      >
                        {m.is_active ? "Active" : "Paused"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 2: Users */}
      {tab === "users" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900">Registered Accounts</h3>
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{u.full_name}</p>
                  <p className="text-xs text-slate-500">
                    {u.email} •{" "}
                    <span className="font-mono uppercase text-slate-700">{u.role}</span>
                  </p>
                </div>
                <button
                  onClick={() => toggleUserActive(u)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                    u.is_active
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                      : "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                  }`}
                >
                  {u.is_active ? "Active" : "Disabled"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tab 3: Storage & Audit Logs */}
      {tab === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              Media Storage & Retention Policy
            </h3>
            {storage && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                  <span className="text-xs text-slate-500">Stored Files</span>
                  <div className="font-display text-lg font-bold tabular-nums text-slate-900">
                    {storage.total_files}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                  <span className="text-xs text-slate-500">Disk Usage</span>
                  <div className="font-display text-lg font-bold tabular-nums text-slate-900">
                    {(storage.total_bytes / (1024 * 1024)).toFixed(2)} MB
                  </div>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="number"
                min={1}
                max={3650}
                value={retentionInput}
                onChange={(e) => setRetentionInput(Number(e.target.value))}
                className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-500 focus:outline-none"
              />
              <button
                onClick={saveRetention}
                className="rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 transition"
              >
                Save Days
              </button>
              <button
                onClick={runCleanup}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                Purge Expired
              </button>
            </div>
          </section>

          <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Security Audit Trail</h3>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs"
                >
                  <span className="font-mono font-semibold text-teal-700">{log.action}</span>
                  <span className="text-slate-600">
                    {log.resource_type} {log.resource_id ? `• ${log.resource_id.slice(0, 8)}` : ""}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
