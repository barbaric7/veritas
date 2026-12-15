import { AlertTriangle, CheckCircle2, HelpCircle, ShieldX } from "lucide-react";

export function VerdictBadge({ verdict, size = "sm" }: { verdict?: string | null; size?: "sm" | "lg" }) {
  const config: Record<
    string,
    { label: string; classes: string; icon: typeof CheckCircle2 }
  > = {
    likely_authentic: {
      label: "Likely Authentic",
      classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
      icon: CheckCircle2,
    },
    likely_ai_generated: {
      label: "Likely AI-Generated",
      classes: "bg-rose-50 text-rose-700 border-rose-200",
      icon: ShieldX,
    },
    likely_manipulated: {
      label: "Likely Manipulated",
      classes: "bg-amber-50 text-amber-700 border-amber-200",
      icon: AlertTriangle,
    },
    inconclusive: {
      label: "Inconclusive",
      classes: "bg-slate-100 text-slate-700 border-slate-300",
      icon: HelpCircle,
    },
  };

  const item = config[verdict || "inconclusive"] || config.inconclusive;
  const Icon = item.icon;
  const sizeClasses = size === "lg" ? "px-3.5 py-1.5 text-sm gap-2" : "px-2.5 py-1 text-xs gap-1.5";

  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold tracking-tight ${item.classes} ${sizeClasses}`}
    >
      <Icon className={size === "lg" ? "w-4 h-4" : "w-3.5 h-3.5"} />
      {item.label}
    </span>
  );
}
