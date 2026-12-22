import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2 } from "lucide-react";
import { api } from "../api/client";
import type { AnalysisSegment } from "../types";

interface AudioWaveformTimelineProps {
  jobId: string;
  peaks: number[];
  durationSeconds: number;
  segments: AnalysisSegment[];
  localAudioUrl?: string | null;
  seekRequest?: { sec: number; nonce: number } | null;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

export function AudioWaveformTimeline({
  jobId,
  peaks,
  durationSeconds,
  segments,
  localAudioUrl,
  seekRequest,
}: AudioWaveformTimelineProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(durationSeconds || 0);
  const [loadError, setLoadError] = useState(false);

  const audioSrc = localAudioUrl || blobUrl;
  const effectiveDuration = Math.max(mediaDuration || durationSeconds || 0.1, 0.1);

  useEffect(() => {
    if (localAudioUrl) return;
    let active = true;
    let objectUrl: string | null = null;
    setLoadError(false);

    api
      .get(`/analyses/${jobId}/media`, { responseType: "blob" })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(res.data);
        setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [jobId, localAudioUrl]);

  useEffect(() => {
    if (!seekRequest || !audioRef.current) return;
    audioRef.current.currentTime = Math.max(0, Math.min(seekRequest.sec, effectiveDuration));
    setCurrentTime(seekRequest.sec);
    audioRef.current.play().then(() => setPlaying(true)).catch(() => {});
  }, [seekRequest, effectiveDuration]);

  function togglePlay() {
    const el = audioRef.current;
    if (!el || !audioSrc) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.play().then(() => setPlaying(true)).catch(() => {});
    }
  }

  function handleSeekClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!audioRef.current || !audioSrc) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = frac * effectiveDuration;
    audioRef.current.currentTime = target;
    setCurrentTime(target);
  }

  function barRiskColor(barIndex: number): string {
    const barTime = (barIndex / Math.max(1, peaks.length)) * effectiveDuration;
    let worst = "normal";
    for (const seg of segments) {
      if (seg.modality !== "audio") continue;
      if (barTime >= seg.start_sec && barTime <= seg.end_sec) {
        if (seg.label === "suspicious") return "bg-[#FF4F1F]";
        if (seg.label === "inconclusive") worst = "inconclusive";
      }
    }
    return worst === "inconclusive" ? "bg-[#F2EFEA]" : "bg-[#C8F169]";
  }

  const playheadPct = Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100));

  return (
    <div className="rounded-[16px] border border-[#2A2A2F] bg-[#0B0B0C] p-4 space-y-3">
      {audioSrc && (
        <audio
          ref={audioRef}
          src={audioSrc}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setMediaDuration(e.currentTarget.duration);
            }
          }}
          onEnded={() => setPlaying(false)}
          className="hidden"
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlay}
            disabled={!audioSrc}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2EFEA] text-[#0B0B0C] hover:bg-white disabled:opacity-35 transition"
            title={playing ? "Pause" : "Play audio"}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <div>
            <span className="v-mono">Interactive waveform</span>
            <div className="font-mono text-[12px] tabular-nums text-[#9A978F]">
              {formatTimecode(currentTime)} / {formatTimecode(effectiveDuration)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.06em] text-[#9A978F]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#C8F169]" /> Authentic
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F2EFEA]" /> Inconclusive
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#FF4F1F]" /> Synthetic
          </span>
        </div>
      </div>

      <div
        onClick={handleSeekClick}
        className="relative h-24 w-full rounded-[12px] border border-[#2A2A2F] bg-[#121214] px-2 py-3 cursor-pointer flex items-center gap-[2px] overflow-hidden select-none"
        title="Click anywhere on the waveform to seek"
      >
        {segments
          .filter((s) => s.modality === "audio" && s.label === "suspicious")
          .map((seg) => {
            const left = Math.max(0, (seg.start_sec / effectiveDuration) * 100);
            const width = Math.min(
              100 - left,
              ((seg.end_sec - seg.start_sec) / effectiveDuration) * 100
            );
            return (
              <div
                key={`bg-${seg.id}`}
                style={{ left: `${left}%`, width: `${width}%` }}
                className="pointer-events-none absolute inset-y-0 bg-[#FF4F1F]/12 border-x border-[#FF4F1F]/40"
              />
            );
          })}

        {peaks.map((peak, idx) => {
          const heightPct = Math.max(8, Math.round(peak * 100));
          const isPast = (idx / Math.max(1, peaks.length)) * 100 <= playheadPct;
          return (
            <div
              key={idx}
              style={{ height: `${heightPct}%` }}
              className={`relative z-10 flex-1 rounded-[2px] transition-opacity ${barRiskColor(idx)} ${
                isPast ? "opacity-100" : "opacity-40"
              }`}
            />
          );
        })}

        <div
          style={{ left: `${playheadPct}%` }}
          className="pointer-events-none absolute inset-y-0 z-20 w-[2px] bg-[#F2EFEA]"
        />
      </div>

      {loadError && (
        <div className="flex items-center gap-1.5 text-[11px] text-[#9A978F]">
          <Volume2 className="w-3.5 h-3.5" />
          Stored audio preview is unavailable (file may have been purged by retention policy).
        </div>
      )}
    </div>
  );
}
