import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { api, extractApiError } from "../../api/client";
import { AudioForensicsPanel } from "../../components/AudioForensicsPanel";
import type { AnalysisJobDetail, AnalysisJobSummary, DetectionMode } from "../../types";

const CONFIG: Record<
  DetectionMode,
  {
    acceptLabel: string;
    accept: string;
    dropTitle: string;
    dropHint: string;
    emptySymbol: string;
    steps: string[];
    runLabel: string;
  }
> = {
  audio: {
    acceptLabel: "Audio · wav, mp3, m4a, flac, webm",
    accept: ".wav,.mp3,.m4a,.flac,.ogg,.webm",
    dropTitle: "Drop an audio file here",
    dropHint: "or click to choose one, or record live from your microphone.",
    emptySymbol: "∿",
    steps: [
      "Quality gate · speech and noise",
      "Spectral consistency",
      "Pitch continuity",
      "Splice detection",
      "Model inference · hf_api / signal",
    ],
    runLabel: "Run analysis",
  },
  video: {
    acceptLabel: "Video · mp4, mov, avi, mkv, webm",
    accept: ".mp4,.mov,.avi,.mkv,.webm",
    dropTitle: "Drop a video here",
    dropHint: "We sample key frames and track facial regions across them.",
    emptySymbol: "▢",
    steps: [
      "Extract video frames",
      "Track face and landmarks",
      "Boundary blend screening",
      "Frame classifier",
      "Temporal flicker check",
    ],
    runLabel: "Run analysis",
  },
  multimodal: {
    acceptLabel: "Combined · mp4, mov, avi, mkv, webm",
    accept: ".mp4,.mov,.avi,.mkv,.webm",
    dropTitle: "Drop a video with audio",
    dropHint: "Veritas separates audio and face tracks to verify lip-sync agreement.",
    emptySymbol: "⇋",
    steps: ["Audio branch", "Video branch", "Lip-sync agreement", "Fusion & verdict"],
    runLabel: "Verify both",
  },
};

function verdictTheme(job: AnalysisJobDetail): { label: string; color: string } {
  if (job.status === "failed") return { label: "Failed", color: "#FF4F1F" };
  if (job.status === "queued" || job.status === "processing") {
    return { label: job.status === "processing" ? "Analysing" : "Queued", color: "#F2EFEA" };
  }
  if (job.verdict === "likely_authentic") return { label: "Authentic", color: "#C8F169" };
  if (job.verdict === "likely_ai_generated") return { label: "Synthetic", color: "#FF4F1F" };
  if (job.verdict === "likely_manipulated") return { label: "Manipulated", color: "#FF4F1F" };
  return { label: "Inconclusive", color: "#F2EFEA" };
}

function ScoreRing({
  score,
  color,
  size = 132,
}: {
  score: number;
  color: string;
  size?: number;
}) {
  const radius = 54;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - Math.max(0, Math.min(1, score)));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#222226" strokeWidth="8" />
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center font-semibold tracking-[-0.04em] tabular-nums" style={{ fontSize: Math.round(size * 0.3), color: size < 120 ? "#0B0B0C" : "#F2EFEA" }}>
        {Math.round(score * 100)}
        <span className="text-[14px] text-[#9A978F] ml-0.5 mt-2 font-medium">%</span>
      </div>
    </div>
  );
}

function previewBars(seedName: string): number[] {
  let h = 7;
  for (let i = 0; i < seedName.length; i++) h = (h * 31 + seedName.charCodeAt(i)) >>> 0;
  let s = h % 2147483647 || 3;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 76 }, (_, i) => {
    const env = Math.exp(-Math.pow((i - 38) / 30, 2));
    return Math.round(8 + (rnd() * 0.7 + 0.3) * env * 112 + rnd() * 10);
  });
}

export function AnalyzePage({ fixedMode }: { fixedMode?: DetectionMode }) {
  const mode: DetectionMode = fixedMode || "audio";
  const cfg = CONFIG[mode];

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [activeJob, setActiveJob] = useState<AnalysisJobDetail | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Reset cleanly when switching between /audio, /video, /combined
  useEffect(() => {
    setSelectedFile(null);
    setActiveJob(null);
    setError("");
    setRecording(false);
  }, [mode]);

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
    }, 1000);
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

  async function handleSubmit() {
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

  const fakeBars = useMemo(
    () => (selectedFile ? previewBars(selectedFile.name) : []),
    [selectedFile]
  );

  const isRunning =
    submitting || Boolean(activeJob && ["queued", "processing"].includes(activeJob.status));
  const isFinished = Boolean(
    activeJob && ["completed", "inconclusive", "failed"].includes(activeJob.status)
  );

  const stepState = (idx: number) => {
    if (!activeJob && !submitting) return "idle";
    if (isFinished && activeJob?.status !== "failed") return "done";
    if (activeJob?.status === "failed") return idx === 0 ? "fail" : "idle";
    if (isRunning) return idx === 1 ? "act" : idx < 1 ? "done" : "idle";
    return "idle";
  };

  return (
    <div className="space-y-4">
      <div className={`grid gap-4 items-start ${mode === "multimodal" ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-[1.08fr_1fr]"}`}>
        {/* Left: Dropzone + Preview + Controls */}
        <div className="space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) {
                setSelectedFile(f);
                setActiveJob(null);
              }
            }}
            className={`block rounded-[20px] border border-dashed p-8 cursor-pointer transition ${
              dragOver
                ? "border-[#F2EFEA] bg-[#19191C]"
                : "border-[#3A3A40] bg-[#121214] hover:border-[#9A978F] hover:bg-[#19191C]"
            }`}
          >
            <input
              type="file"
              accept={cfg.accept}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSelectedFile(f);
                  setActiveJob(null);
                }
              }}
            />
            <span className="v-mono">{cfg.acceptLabel}</span>
            <div className="text-[22px] font-semibold tracking-[-0.02em] mt-4 mb-1.5 text-[#F2EFEA] break-all">
              {selectedFile ? selectedFile.name : cfg.dropTitle}
            </div>
            <div className="text-[14px] leading-[1.5] text-[#9A978F]">
              {selectedFile
                ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · ready`
                : cfg.dropHint}
            </div>
          </label>

          {/* Preview + Action Card */}
          <div className="v-card p-6 space-y-5">
            {mode === "audio" && (
              <div className="h-[116px] flex items-center gap-[3px]">
                {fakeBars.length > 0 ? (
                  fakeBars.map((h, i) => (
                    <i
                      key={i}
                      style={{ height: `${h}px` }}
                      className={`flex-1 rounded-[3px] min-h-[4px] transition-colors ${
                        isRunning ? "bg-[#FF4F1F]/70" : "bg-[#2A2A2F]"
                      }`}
                    />
                  ))
                ) : (
                  <div className="w-full text-center font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A]">
                    Select an audio track to preview waveform
                  </div>
                )}
              </div>
            )}

            {previewUrl && mode !== "audio" && (
              <video
                src={previewUrl}
                controls
                className="w-full max-h-[240px] rounded-[12px] bg-black border border-[#2A2A2F]"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="v-mono">
                {selectedFile
                  ? `${selectedFile.name.slice(0, 28)}${selectedFile.name.length > 28 ? "…" : ""}`
                  : "No file selected"}
              </span>
              <div className="flex items-center gap-2.5">
                {mode === "audio" && (
                  <button
                    type="button"
                    onClick={toggleMicRecording}
                    className={`v-btn v-btn-ghost v-btn-sm ${
                      recording ? "!border-[#FF4F1F] !text-[#FF4F1F]" : ""
                    }`}
                  >
                    {recording ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        Stop ({String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
                        {String(recordSeconds % 60).padStart(2, "0")})
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        Record mic
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!selectedFile || isRunning}
                  className="v-btn v-btn-sm"
                >
                  {isRunning ? "Analysing…" : cfg.runLabel}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-[12px] border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 px-3.5 py-2.5 text-[13px] text-[#FF4F1F]">
                {error}
              </div>
            )}

            {/* Step Tracker */}
            <ul className="space-y-3 pt-1">
              {cfg.steps.map((label, idx) => {
                const st = stepState(idx);
                return (
                  <li
                    key={label}
                    className={`flex items-center gap-3 text-[14.5px] ${
                      st === "done"
                        ? "text-[#9A978F]"
                        : st === "act"
                        ? "text-[#F2EFEA]"
                        : st === "fail"
                        ? "text-[#FF4F1F]"
                        : "text-[#625F5A]"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center text-[11px] shrink-0 ${
                        st === "done"
                          ? "bg-[#F2EFEA] border-[#F2EFEA] text-[#0B0B0C]"
                          : st === "act"
                          ? "border-[#FF4F1F] bg-[#FF4F1F] v-pulse"
                          : st === "fail"
                          ? "border-[#FF4F1F] text-[#FF4F1F]"
                          : "border-[#2A2A2F]"
                      }`}
                    >
                      {st === "done" ? (
                        "✓"
                      ) : st === "fail" ? (
                        "!"
                      ) : st === "idle" ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#625F5A]" />
                      ) : null}
                    </span>
                    {label}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Right: Result / Empty State */}
        <div className="v-card p-6 min-h-[480px]">
          {!activeJob ? (
            <div className="flex flex-col items-center justify-center text-center py-20 px-4">
              <div className="text-[84px] font-bold tracking-[-0.06em] leading-none text-[#222226]">
                {cfg.emptySymbol}
              </div>
              <p className="mt-4 text-[16px] text-[#9A978F]">
                Your verdict and its evidence appear here.
              </p>
              <p className="v-mono mt-2.5">Nothing leaves this screen until you run it</p>
            </div>
          ) : (
            <div className="space-y-6">
              {(() => {
                const v = verdictTheme(activeJob);
                return (
                  <div className="flex flex-wrap items-center gap-5">
                    {activeJob.fake_probability != null ? (
                      <ScoreRing score={activeJob.fake_probability} color={v.color} />
                    ) : (
                      <div className="w-[132px] h-[132px] rounded-full border-4 border-[#222226] flex items-center justify-center font-mono text-[11px] uppercase text-[#9A978F]">
                        {activeJob.status}
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="v-mono">Verdict</span>
                      <div
                        className="text-[34px] font-semibold tracking-[-0.04em] leading-none mt-2"
                        style={{ color: v.color }}
                      >
                        {v.label}
                      </div>
                      <div className="v-mono mt-3">
                        {activeJob.confidence_score != null
                          ? `Confidence ${(activeJob.confidence_score * 100).toFixed(1)}%`
                          : activeJob.status}
                        {activeJob.processing_time_ms != null
                          ? ` · ${(activeJob.processing_time_ms / 1000).toFixed(2)}s`
                          : ""}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Failed Job Explicit Error Reason */}
              {activeJob.status === "failed" && activeJob.error_message && (
                <div className="rounded-[14px] border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 p-4 text-[13.5px] leading-relaxed text-[#F2EFEA]">
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#FF4F1F] block mb-1.5">
                    Pipeline Error
                  </span>
                  {activeJob.error_message}
                </div>
              )}

              {/* Multimodal Branch Cards */}
              {mode === "multimodal" && activeJob.status !== "failed" && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#2A2A2F]">
                    {[
                      ["Audio branch", activeJob.audio_score],
                      ["Video branch", activeJob.video_score],
                      ["Lip-sync check", activeJob.sync_score],
                    ].map(([label, val]) => {
                      const num = typeof val === "number" ? val : null;
                      const color =
                        num == null
                          ? "#9A978F"
                          : num >= 0.7
                          ? "#FF4F1F"
                          : num >= 0.4
                          ? "#F2EFEA"
                          : "#C8F169";
                      return (
                        <div key={String(label)}>
                          <span className="v-mono">{label}</span>
                          <div
                            className="text-[24px] font-semibold tracking-[-0.03em] mt-2"
                            style={{ color }}
                          >
                            {num != null ? `${Math.round(num * 100)}%` : "—"}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {activeJob.fake_probability != null && (
                    <div className="rounded-[20px] bg-[#F2EFEA] text-[#0B0B0C] p-6 grid grid-cols-[auto_1fr] gap-5 items-center">
                      <ScoreRing
                        score={activeJob.fake_probability}
                        color={verdictTheme(activeJob).color}
                        size={104}
                      />
                      <div>
                        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6B6760]">
                          Fused verdict
                        </span>
                        <div className="text-[28px] font-semibold tracking-[-0.04em] mt-1 mb-1.5">
                          {verdictTheme(activeJob).label}
                        </div>
                        <p className="text-[14px] leading-[1.5] text-[#4B4843]">
                          Combined weighted assessment across audio, face frames and lip-sync timing.
                        </p>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Phase 2 Interactive Audio Waveform & Telemetry */}
              {(activeJob.mode === "audio" || Boolean(activeJob.technical_indicators_json?.audio)) &&
                activeJob.status !== "failed" && (
                  <AudioForensicsPanel
                    job={activeJob}
                    localAudioUrl={mode === "audio" ? previewUrl : null}
                  />
                )}

              {/* Plain-Language Findings */}
              {activeJob.summary_reasons_json.length > 0 && (
                <div className="space-y-2 border-t border-[#2A2A2F] pt-4">
                  <span className="v-mono">Evidence & findings</span>
                  <ul className="space-y-2 text-[14.5px] leading-[1.55] text-[#9A978F]">
                    {activeJob.summary_reasons_json.map((r, i) => (
                      <li key={i} className="flex gap-2.5">
                        <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#FF4F1F] shrink-0" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Segments */}
              {activeJob.segments.length > 0 && (
                <div className="space-y-2.5 border-t border-[#2A2A2F] pt-4">
                  <span className="v-mono">Segment breakdown</span>
                  <div className="space-y-2">
                    {activeJob.segments.map((seg) => {
                      const pct = Math.round(seg.fake_score * 100);
                      const isBad = seg.label === "suspicious";
                      return (
                        <div key={seg.id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[13px]">
                            <span className="font-mono text-[#F2EFEA] tabular-nums">
                              [{seg.modality}] {seg.start_sec.toFixed(1)}s–{seg.end_sec.toFixed(1)}s
                            </span>
                            <span
                              className="font-mono tabular-nums"
                              style={{ color: isBad ? "#FF4F1F" : "#9A978F" }}
                            >
                              {pct}% · {seg.label}
                            </span>
                          </div>
                          <div className="v-bar">
                            <i
                              className={isBad ? "bg-[#FF4F1F]" : seg.label === "normal" ? "bg-[#C8F169]" : "bg-[#F2EFEA]"}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#2A2A2F] flex flex-wrap items-center justify-between gap-3">
                <span className="v-mono">Probability assessment · not absolute proof</span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.get(`/analyses/${activeJob.id}/report`, {
                      responseType: "blob",
                    });
                    const url = URL.createObjectURL(res.data);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `veritas-${activeJob.original_filename}.pdf`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="v-btn v-btn-ghost v-btn-sm"
                >
                  Download PDF report
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
