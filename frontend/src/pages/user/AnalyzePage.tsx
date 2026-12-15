import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Cpu,
  FileAudio,
  FileVideo,
  Info,
  Layers,
  Loader2,
  Mic,
  Square,
  UploadCloud,
} from "lucide-react";
import { api, extractApiError } from "../../api/client";
import { VerdictBadge } from "../../components/VerdictBadge";
import type { AnalysisJobDetail, AnalysisJobSummary, DetectionMode } from "../../types";

const MODE_OPTIONS: {
  id: DetectionMode;
  label: string;
  desc: string;
  stages: string[];
  accept: string;
  icon: typeof FileAudio;
}[] = [
  {
    id: "audio",
    label: "Audio Detection",
    desc: "Detect AI voice cloning, TTS, and spliced segments",
    stages: ["16kHz VAD", "Spectral Check", "Wav2Vec2"],
    accept: ".wav,.mp3,.m4a,.flac,.ogg,.webm",
    icon: FileAudio,
  },
  {
    id: "video",
    label: "Video Detection",
    desc: "Inspect face crops and spatial manipulation cues",
    stages: ["Frame Sample", "Face ROI", "SigLIP"],
    accept: ".mp4,.mov,.avi,.mkv,.webm",
    icon: FileVideo,
  },
  {
    id: "multimodal",
    label: "Combined Audio-Video",
    desc: "Cross-check voice, face frames, and lip-sync timing",
    stages: ["Audio", "Video", "SyncNet"],
    accept: ".mp4,.mov,.avi,.mkv,.webm",
    icon: Layers,
  },
];

function RiskGauge({ value, verdict }: { value: number; verdict?: string | null }) {
  const pct = Math.round(value * 100);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  const strokeColor =
    verdict === "likely_authentic"
      ? "#059669"
      : verdict === "likely_ai_generated"
      ? "#E11D48"
      : verdict === "likely_manipulated"
      ? "#D97706"
      : "#64748B";

  return (
    <div className="relative flex h-24 w-24 items-center justify-center shrink-0">
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="8" />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute text-center">
        <span className="font-display text-lg font-bold tabular-nums text-slate-900">{pct}%</span>
        <span className="block font-mono text-[9px] uppercase text-slate-500">Risk</span>
      </div>
    </div>
  );
}

export function AnalyzePage() {
  const [mode, setMode] = useState<DetectionMode>("audio");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [activeJob, setActiveJob] = useState<AnalysisJobDetail | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const previewUrl = useMemo(() => {
    if (!selectedFile) return null;
    return URL.createObjectURL(selectedFile);
  }, [selectedFile]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const t = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  useEffect(() => {
    if (!activeJob || !["queued", "processing"].includes(activeJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.get<AnalysisJobDetail>(`/analyses/${activeJob.id}`);
        setActiveJob(res.data);
      } catch {
        clearInterval(timer);
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [activeJob]);

  async function toggleMicRecording() {
    setError("");
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const recordedFile = new File([blob], `mic-recording-${Date.now()}.webm`, {
          type: "audio/webm",
        });
        setSelectedFile(recordedFile);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError("Microphone access denied or unavailable.");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    setError("");
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("mode", mode);
      formData.append("file", selectedFile);

      const created = await api.post<AnalysisJobSummary>("/analyses", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const detail = await api.get<AnalysisJobDetail>(`/analyses/${created.data.id}`);
      setActiveJob(detail.data);
    } catch (err: unknown) {
      setError(extractApiError(err, "Upload failed"));
    } finally {
      setSubmitting(false);
    }
  }

  const currentMode = MODE_OPTIONS.find((m) => m.id === mode)!;

  return (
    <div className="space-y-6">
      {/* Mode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {MODE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setMode(opt.id);
                setSelectedFile(null);
                setError("");
              }}
              className={`group text-left rounded-2xl border p-5 transition-all ${
                active
                  ? "border-teal-500 bg-white shadow-[0_4px_20px_rgba(13,148,136,0.12)] ring-1 ring-teal-500/30"
                  : "border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white"
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                    active
                      ? "bg-teal-600 text-white"
                      : "bg-slate-100 text-slate-600 group-hover:bg-slate-200"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                {active && (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3" /> Selected
                  </span>
                )}
              </div>
              <div className="font-display text-sm font-bold text-slate-900">{opt.label}</div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">{opt.desc}</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {opt.stages.map((s) => (
                  <span
                    key={s}
                    className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Upload & Preview Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5"
      >
        <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 cursor-pointer hover:border-teal-500 hover:bg-teal-50/30 transition">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-600 mb-3">
            <UploadCloud className="w-6 h-6" />
          </div>
          <span className="font-display text-sm font-semibold text-slate-900">
            {selectedFile ? selectedFile.name : `Drop or browse a file for ${currentMode.label}`}
          </span>
          <span className="font-mono text-xs text-slate-500 mt-1">
            {selectedFile
              ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB ready for analysis`
              : `Supported: ${currentMode.accept}`}
          </span>
          <input
            type="file"
            accept={currentMode.accept}
            className="hidden"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          />
        </label>

        {previewUrl && selectedFile && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500 mb-2">
              Local Media Preview
            </p>
            {mode === "audio" ? (
              <audio src={previewUrl} controls className="w-full h-10" />
            ) : (
              <video src={previewUrl} controls className="w-full max-h-64 rounded-lg bg-black" />
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {mode === "audio" ? (
            <button
              type="button"
              onClick={toggleMicRecording}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                recording
                  ? "border-rose-300 bg-rose-50 text-rose-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {recording ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-rose-600 animate-pulse" />
                  <Square className="w-3.5 h-3.5" />
                  Stop Recording ({String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
                  {String(recordSeconds % 60).padStart(2, "0")})
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-teal-600" />
                  Record Voice Sample
                </>
              )}
            </button>
          ) : (
            <div className="text-xs text-slate-500">
              Max upload size: 100 MB • Processed asynchronously
            </div>
          )}

          <button
            type="submit"
            disabled={!selectedFile || submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-teal-700 hover:to-blue-700 disabled:opacity-50 transition"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {submitting ? "Submitting Job..." : "Run Multi-Stage Detection"}
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}
      </form>

      {/* Forensic Result Panel */}
      {activeJob && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.05)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="flex items-center gap-5">
              {activeJob.fake_probability != null ? (
                <RiskGauge value={activeJob.fake_probability} verdict={activeJob.verdict} />
              ) : (
                <div className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-slate-100">
                  <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {activeJob.original_filename}
                  </h3>
                  <VerdictBadge verdict={activeJob.verdict} size="lg" />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 font-mono uppercase">
                    <Cpu className="w-3.5 h-3.5 text-slate-400" />
                    {activeJob.mode}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {activeJob.processing_time_ms != null
                      ? `${activeJob.processing_time_ms} ms`
                      : activeJob.status}
                  </span>
                  {activeJob.confidence_score != null && (
                    <span className="font-mono tabular-nums">
                      Confidence: {(activeJob.confidence_score * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Modality Breakdown */}
          {(activeJob.audio_score != null ||
            activeJob.video_score != null ||
            activeJob.sync_score != null) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { label: "Audio Pipeline", value: activeJob.audio_score, color: "bg-teal-600" },
                { label: "Video Pipeline", value: activeJob.video_score, color: "bg-blue-600" },
                { label: "Lip-Sync Alignment", value: activeJob.sync_score, color: "bg-amber-500" },
              ]
                .filter((m) => m.value != null)
                .map((m) => {
                  const pct = Math.round((m.value || 0) * 100);
                  return (
                    <div key={m.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
                        <span>{m.label}</span>
                        <span className="font-mono tabular-nums">{pct}% risk</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${m.color} transition-all duration-500`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {/* Explainable Findings */}
          {activeJob.summary_reasons_json.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                Explainable Stage Findings
              </h4>
              <ul className="space-y-1.5 text-sm text-slate-700">
                {activeJob.summary_reasons_json.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-teal-500 shrink-0" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Segment Timeline */}
          {activeJob.segments.length > 0 && (
            <div>
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                Segment-Level Risk Timeline
              </h4>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 mb-3 border border-slate-200">
                {activeJob.segments.map((seg) => {
                  const segColor =
                    seg.label === "suspicious"
                      ? "bg-rose-500"
                      : seg.label === "inconclusive"
                      ? "bg-amber-400"
                      : "bg-emerald-500";
                  return (
                    <div
                      key={seg.id}
                      style={{ flex: Math.max(1, seg.end_sec - seg.start_sec) }}
                      title={`${seg.start_sec.toFixed(1)}s–${seg.end_sec.toFixed(1)}s: ${(
                        seg.fake_score * 100
                      ).toFixed(1)}%`}
                      className={`${segColor} border-r border-white/60 last:border-r-0`}
                    />
                  );
                })}
              </div>

              <div className="space-y-2">
                {activeJob.segments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700">
                        {seg.modality}
                      </span>
                      <span className="font-mono font-semibold text-teal-700 tabular-nums">
                        {seg.start_sec.toFixed(1)}s – {seg.end_sec.toFixed(1)}s
                      </span>
                    </div>
                    <span className="text-slate-600 flex-1">{seg.reason}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {(seg.fake_score * 100).toFixed(1)}% • {seg.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
            <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              This result is an AI-assisted probability assessment based on pretrained forensic models and
              should not be treated as absolute proof of authenticity or manipulation.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
