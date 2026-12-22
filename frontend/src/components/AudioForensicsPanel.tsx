import { useState } from "react";
import { Play } from "lucide-react";
import { AudioWaveformTimeline } from "./AudioWaveformTimeline";
import type { AnalysisJobDetail } from "../types";

interface AudioIndicators {
  inference_backend?: string;
  preprocessing_method?: string;
  sample_rate?: number;
  deep_model_windows_scored?: number;
  total_windows?: number;
  quality?: {
    duration_seconds?: number;
    speech_ratio?: number;
    estimated_snr_db?: number;
    quality_insufficient?: boolean;
  };
  acoustic_features?: {
    spectral_centroid_hz?: number;
    spectral_flatness?: number;
    high_freq_energy_ratio?: number;
    dynamic_range_db?: number;
    pitch_proxy_hz?: number;
    pitch_std_hz?: number;
  };
  waveform_peaks?: number[];
}

export function AudioForensicsPanel({
  job,
  localAudioUrl,
}: {
  job: AnalysisJobDetail;
  localAudioUrl?: string | null;
}) {
  const [seekRequest, setSeekRequest] = useState<{ sec: number; nonce: number } | null>(null);
  const audioInd = (job.technical_indicators_json?.audio || {}) as AudioIndicators;
  const peaks = Array.isArray(audioInd.waveform_peaks) ? audioInd.waveform_peaks : [];
  const quality = audioInd.quality || {};
  const feats = audioInd.acoustic_features || {};

  if (!peaks.length && !audioInd.inference_backend) {
    return null;
  }

  const telemetry = [
    {
      label: "Speech ratio",
      value: quality.speech_ratio != null ? `${Math.round(quality.speech_ratio * 100)}%` : "—",
    },
    {
      label: "Est. SNR",
      value: quality.estimated_snr_db != null ? `${quality.estimated_snr_db.toFixed(1)} dB` : "—",
    },
    {
      label: "Centroid",
      value:
        feats.spectral_centroid_hz != null ? `${Math.round(feats.spectral_centroid_hz)} Hz` : "—",
    },
    {
      label: "HF ratio (>4kHz)",
      value: feats.high_freq_energy_ratio != null ? feats.high_freq_energy_ratio.toFixed(4) : "—",
    },
    {
      label: "Flatness",
      value: feats.spectral_flatness != null ? feats.spectral_flatness.toFixed(4) : "—",
    },
    {
      label: "Dynamic range",
      value: feats.dynamic_range_db != null ? `${feats.dynamic_range_db.toFixed(1)} dB` : "—",
    },
    {
      label: "Pitch proxy",
      value:
        feats.pitch_proxy_hz && feats.pitch_proxy_hz > 0
          ? `${feats.pitch_proxy_hz.toFixed(0)} Hz`
          : "N/A",
    },
    {
      label: "Engine",
      value: audioInd.inference_backend || "—",
    },
  ];

  const audioSegments = job.segments.filter((s) => s.modality === "audio");

  return (
    <div className="space-y-4">
      {peaks.length > 0 && (
        <AudioWaveformTimeline
          jobId={job.id}
          peaks={peaks}
          durationSeconds={job.duration_seconds || quality.duration_seconds || 0}
          segments={job.segments}
          localAudioUrl={localAudioUrl}
          seekRequest={seekRequest}
        />
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {telemetry.map((item) => (
          <div
            key={item.label}
            className="rounded-[12px] border border-[#2A2A2F] bg-[#0B0B0C] px-3 py-2.5"
          >
            <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#625F5A]">
              {item.label}
            </div>
            <div className="font-mono text-[13px] tabular-nums text-[#F2EFEA] mt-1 truncate">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {audioSegments.length > 0 && peaks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {audioSegments.map((seg) => {
            const cls =
              seg.label === "suspicious"
                ? "border-[#FF4F1F]/40 bg-[#FF4F1F]/10 text-[#FF4F1F]"
                : seg.label === "inconclusive"
                ? "border-[#2A2A2F] text-[#F2EFEA]"
                : "border-[#C8F169]/35 bg-[#C8F169]/10 text-[#C8F169]";
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSeekRequest({ sec: seg.start_sec, nonce: Date.now() })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 h-7 font-mono text-[11px] hover:opacity-85 transition ${cls}`}
              >
                <Play className="w-3 h-3" />
                {seg.start_sec.toFixed(1)}s–{seg.end_sec.toFixed(1)}s
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
