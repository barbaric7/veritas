"""
Multi-stage audio preprocessing, VAD quality gating, acoustic feature extraction,
and sliding-window chunking for Veritas Phase 2.

Works out-of-the-box with zero heavy dependencies (stdlib wave/struct/math + optional FFmpeg),
and automatically uses librosa/numpy/scipy when installed for richer spectral & MFCC analysis.
"""

from __future__ import annotations

import io
import math
import shutil
import struct
import subprocess
import tempfile
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TARGET_SAMPLE_RATE = 16000
FRAME_DURATION_MS = 30
MAX_WINDOWS = 12


@dataclass
class PreprocessedAudio:
    samples: list[float]  # Normalized mono PCM in [-1.0, 1.0]
    sample_rate: int
    duration_seconds: float
    original_sample_rate: int
    original_channels: int
    preprocessing_method: str  # "ffmpeg" | "librosa" | "stdlib_wave"


@dataclass
class QualityMetrics:
    duration_seconds: float
    speech_duration_seconds: float
    speech_ratio: float
    estimated_snr_db: float
    clipping_ratio: float
    quality_flags: list[str]
    quality_insufficient: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "duration_seconds": round(self.duration_seconds, 3),
            "speech_duration_seconds": round(self.speech_duration_seconds, 3),
            "speech_ratio": round(self.speech_ratio, 4),
            "estimated_snr_db": round(self.estimated_snr_db, 2),
            "clipping_ratio": round(self.clipping_ratio, 5),
            "quality_flags": self.quality_flags,
            "quality_insufficient": self.quality_insufficient,
        }


@dataclass
class AudioWindow:
    index: int
    start_sec: float
    end_sec: float
    samples: list[float]
    speech_ratio: float
    acoustic_score: float
    acoustic_reasons: list[str]
    metrics: dict[str, float]


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _std(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    m = _mean(values)
    return math.sqrt(sum((v - m) ** 2 for v in values) / len(values))


def _percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    sorted_vals = sorted(values)
    idx = (len(sorted_vals) - 1) * _clamp(p, 0.0, 1.0)
    lo = int(math.floor(idx))
    hi = min(len(sorted_vals) - 1, lo + 1)
    frac = idx - lo
    return sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac


def _resample_linear(samples: list[float], src_sr: int, dst_sr: int) -> list[float]:
    if src_sr == dst_sr or not samples:
        return samples
    ratio = dst_sr / float(src_sr)
    new_len = max(1, int(round(len(samples) * ratio)))
    out: list[float] = []
    max_idx = len(samples) - 1
    for i in range(new_len):
        src_pos = i / ratio
        lo = int(math.floor(src_pos))
        hi = min(max_idx, lo + 1)
        frac = src_pos - lo
        out.append(samples[lo] * (1.0 - frac) + samples[hi] * frac)
    return out


def _read_pcm_wav(wav_path: Path) -> tuple[list[float], int, int]:
    """Read 8/16/24/32-bit PCM WAV via stdlib `wave` and return normalized mono float samples."""
    with wave.open(str(wav_path), "rb") as wf:
        channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        src_sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    if n_frames == 0 or not raw:
        return [], src_sr, channels

    total_samples = n_frames * channels
    floats: list[float]

    if sample_width == 1:
        floats = [(b - 128) / 128.0 for b in raw[:total_samples]]
    elif sample_width == 2:
        unpacked = struct.unpack(f"<{total_samples}h", raw[: total_samples * 2])
        floats = [v / 32768.0 for v in unpacked]
    elif sample_width == 3:
        floats = []
        for i in range(0, total_samples * 3, 3):
            b0, b1, b2 = raw[i], raw[i + 1], raw[i + 2]
            val = b0 | (b1 << 8) | (b2 << 16)
            if val & 0x800000:
                val -= 0x1000000
            floats.append(val / 8388608.0)
    elif sample_width == 4:
        unpacked = struct.unpack(f"<{total_samples}i", raw[: total_samples * 4])
        floats = [v / 2147483648.0 for v in unpacked]
    else:
        raise ValueError(f"Unsupported WAV sample width: {sample_width} bytes")

    if channels > 1:
        mono = [
            sum(floats[i : i + channels]) / channels
            for i in range(0, len(floats), channels)
        ]
    else:
        mono = floats

    return mono, src_sr, channels


def encode_wav_bytes(samples: list[float], sample_rate: int = TARGET_SAMPLE_RATE) -> bytes:
    """Encode normalized [-1.0, 1.0] mono floats to 16-bit PCM WAV bytes."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        pcm = [max(-32768, min(32767, int(round(s * 32767.0)))) for s in samples]
        wf.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))
    return buf.getvalue()


def _normalize_peak(samples: list[float], target_peak: float = 0.92) -> list[float]:
    if not samples:
        return samples
    peak = max(abs(s) for s in samples)
    if peak < 1e-6:
        return samples
    gain = target_peak / peak
    # Avoid boosting pure silence/noise excessively
    gain = min(gain, 10.0)
    return [_clamp(s * gain, -1.0, 1.0) for s in samples]


def resolve_ffmpeg_binary() -> str | None:
    """Locate FFmpeg on system PATH or via bundled `imageio-ffmpeg` package."""
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def preprocess_audio(file_path: Path, target_sr: int = TARGET_SAMPLE_RATE) -> PreprocessedAudio:
    """
    Decode and normalize an audio/video file to 16 kHz mono PCM samples.
    Priority: FFmpeg (system or imageio-ffmpeg) -> librosa -> stdlib wave (PCM .wav).
    """
    if not file_path.exists():
        raise FileNotFoundError(f"Audio file not found: {file_path}")

    ffmpeg_bin = resolve_ffmpeg_binary()
    if ffmpeg_bin:
        with tempfile.TemporaryDirectory(prefix="veritas_audio_") as tmp_dir:
            out_wav = Path(tmp_dir) / "normalized.wav"
            cmd = [
                ffmpeg_bin,
                "-y",
                "-i",
                str(file_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                str(target_sr),
                "-acodec",
                "pcm_s16le",
                str(out_wav),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if proc.returncode == 0 and out_wav.exists() and out_wav.stat().st_size > 44:
                mono, orig_sr, orig_ch = _read_pcm_wav(out_wav)
                normalized = _normalize_peak(mono)
                duration = len(normalized) / float(target_sr)
                return PreprocessedAudio(
                    samples=normalized,
                    sample_rate=target_sr,
                    duration_seconds=duration,
                    original_sample_rate=orig_sr,
                    original_channels=orig_ch,
                    preprocessing_method="ffmpeg",
                )

    # Try librosa if installed
    try:
        import librosa

        y, orig_sr = librosa.load(str(file_path), sr=None, mono=False)
        if getattr(y, "ndim", 1) > 1:
            orig_ch = int(y.shape[0])
            y_mono = y.mean(axis=0)
        else:
            orig_ch = 1
            y_mono = y
        if orig_sr != target_sr:
            y_mono = librosa.resample(y_mono, orig_sr=orig_sr, target_sr=target_sr)
        samples = _normalize_peak([float(x) for x in y_mono])
        return PreprocessedAudio(
            samples=samples,
            sample_rate=target_sr,
            duration_seconds=len(samples) / float(target_sr),
            original_sample_rate=int(orig_sr),
            original_channels=orig_ch,
            preprocessing_method="librosa",
        )
    except ImportError:
        pass
    except Exception:
        pass

    # Fallback: stdlib wave for PCM .wav files
    if file_path.suffix.lower() == ".wav":
        mono, orig_sr, orig_ch = _read_pcm_wav(file_path)
        resampled = _resample_linear(mono, orig_sr, target_sr)
        normalized = _normalize_peak(resampled)
        return PreprocessedAudio(
            samples=normalized,
            sample_rate=target_sr,
            duration_seconds=len(normalized) / float(target_sr),
            original_sample_rate=orig_sr,
            original_channels=orig_ch,
            preprocessing_method="stdlib_wave",
        )

    raise RuntimeError(
        f"Cannot decode '{file_path.suffix}' without FFmpeg or librosa. "
        "Install FFmpeg (recommended) or `pip install -r backend/requirements-ml.txt`, "
        "or upload a PCM .wav file."
    )


def _frame_rms_and_zcr(samples: list[float], sample_rate: int) -> tuple[list[float], list[float]]:
    frame_len = max(1, int(sample_rate * FRAME_DURATION_MS / 1000))
    rms_list: list[float] = []
    zcr_list: list[float] = []
    for start in range(0, len(samples) - frame_len + 1, frame_len):
        frame = samples[start : start + frame_len]
        rms = math.sqrt(sum(s * s for s in frame) / frame_len)
        crossings = 0
        prev = frame[0]
        for s in frame[1:]:
            if (s >= 0.0 and prev < 0.0) or (s < 0.0 and prev >= 0.0):
                crossings += 1
            prev = s
        rms_list.append(rms)
        zcr_list.append(crossings / float(frame_len - 1 if frame_len > 1 else 1))
    return rms_list, zcr_list


def compute_vad_and_quality(audio: PreprocessedAudio) -> QualityMetrics:
    """Energy-based VAD + SNR + clipping quality gate."""
    samples = audio.samples
    duration = audio.duration_seconds
    flags: list[str] = []

    if not samples or duration < 0.1:
        return QualityMetrics(
            duration_seconds=duration,
            speech_duration_seconds=0.0,
            speech_ratio=0.0,
            estimated_snr_db=0.0,
            clipping_ratio=0.0,
            quality_flags=["empty_or_corrupt_audio"],
            quality_insufficient=True,
        )

    clipping_ratio = sum(1 for s in samples if abs(s) >= 0.99) / float(len(samples))
    rms_frames, _ = _frame_rms_and_zcr(samples, audio.sample_rate)

    if not rms_frames:
        return QualityMetrics(
            duration_seconds=duration,
            speech_duration_seconds=0.0,
            speech_ratio=0.0,
            estimated_snr_db=0.0,
            clipping_ratio=clipping_ratio,
            quality_flags=["too_short"],
            quality_insufficient=True,
        )

    noise_floor = max(1e-5, _percentile(rms_frames, 0.15))
    speech_thresh = max(0.015, noise_floor * 2.8)
    speech_frames = [r for r in rms_frames if r >= speech_thresh]
    quiet_frames = [r for r in rms_frames if r < speech_thresh]

    speech_ratio = len(speech_frames) / float(len(rms_frames))
    speech_duration = speech_ratio * duration

    if speech_frames and quiet_frames:
        speech_rms = _mean(speech_frames)
        quiet_rms = max(1e-5, _mean(quiet_frames))
        snr_db = max(-10.0, min(60.0, 20.0 * math.log10(max(1e-5, speech_rms) / quiet_rms)))
    elif speech_frames:
        # Very clean/constant audio without silence gaps
        snr_db = 28.0
    else:
        snr_db = 0.0

    if duration < 1.5:
        flags.append("too_short")
    if speech_duration < 0.8:
        flags.append("insufficient_speech")
    if snr_db < 3.0 and len(quiet_frames) >= 5:
        flags.append("low_snr")
    if clipping_ratio > 0.05:
        flags.append("heavy_clipping")

    insufficient = any(f in flags for f in ("too_short", "insufficient_speech", "low_snr"))
    return QualityMetrics(
        duration_seconds=duration,
        speech_duration_seconds=speech_duration,
        speech_ratio=speech_ratio,
        estimated_snr_db=snr_db,
        clipping_ratio=clipping_ratio,
        quality_flags=flags,
        quality_insufficient=insufficient,
    )


def compute_waveform_peaks(samples: list[float], num_bars: int = 120) -> list[float]:
    """Downsample PCM samples into normalized [0.0, 1.0] peak amplitudes for UI rendering."""
    if not samples:
        return []
    n = len(samples)
    bars = min(num_bars, n)
    chunk = n / float(bars)
    peaks: list[float] = []
    for i in range(bars):
        start = int(i * chunk)
        end = max(start + 1, int((i + 1) * chunk))
        seg = samples[start:end]
        peaks.append(round(max(abs(s) for s in seg), 3))
    max_peak = max(peaks) if peaks else 1.0
    if max_peak > 1e-6:
        peaks = [round(p / max_peak, 3) for p in peaks]
    return peaks


def _spectral_features_simple(samples: list[float], sample_rate: int) -> dict[str, float]:
    """
    Lightweight Goertzel/DFT-band spectral descriptor extractor with zero heavy deps.
    Uses librosa/numpy FFT when available for speed and precision.
    """
    if not samples:
        return {
            "spectral_centroid_hz": 0.0,
            "spectral_bandwidth_hz": 0.0,
            "spectral_rolloff_hz": 0.0,
            "spectral_flatness": 0.0,
            "high_freq_energy_ratio": 0.0,
            "pitch_proxy_hz": 0.0,
            "pitch_std_hz": 0.0,
        }

    # Fast numpy FFT path if installed
    try:
        import numpy as np

        arr = np.asarray(samples, dtype=np.float32)
        n_fft = 1024
        hop = 512
        if arr.size < n_fft:
            arr = np.pad(arr, (0, n_fft - arr.size))
        window = np.hanning(n_fft).astype(np.float32)
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / sample_rate)

        centroids, bandwidths, rolloffs, flatnesses, hf_ratios = [], [], [], [], []
        for start in range(0, arr.size - n_fft + 1, hop):
            frame = arr[start : start + n_fft] * window
            mag = np.abs(np.fft.rfft(frame)) + 1e-10
            power = mag ** 2
            total_mag = float(np.sum(mag))
            total_power = float(np.sum(power))
            if total_power < 1e-9:
                continue
            centroid = float(np.sum(freqs * mag) / total_mag)
            bw = float(np.sqrt(np.sum(((freqs - centroid) ** 2) * mag) / total_mag))
            cumsum = np.cumsum(power)
            roll_idx = int(np.searchsorted(cumsum, 0.85 * total_power))
            rolloff = float(freqs[min(roll_idx, freqs.size - 1)])
            geo_mean = float(np.exp(np.mean(np.log(mag))))
            arith_mean = float(np.mean(mag))
            flatness = geo_mean / max(1e-10, arith_mean)
            hf_mask = freqs >= 4000.0
            hf_ratio = float(np.sum(power[hf_mask]) / total_power)

            centroids.append(centroid)
            bandwidths.append(bw)
            rolloffs.append(rolloff)
            flatnesses.append(flatness)
            hf_ratios.append(hf_ratio)

        # Autocorrelation pitch proxy over voiced frames
        pitches = []
        min_lag = int(sample_rate / 400.0)
        max_lag = int(sample_rate / 70.0)
        for start in range(0, arr.size - 1024 + 1, 1024):
            frame = arr[start : start + 1024]
            if float(np.sqrt(np.mean(frame ** 2))) < 0.03:
                continue
            ac = np.correlate(frame, frame, mode="full")[1023:]
            if max_lag < ac.size:
                seg = ac[min_lag:max_lag]
                if seg.size > 0 and float(ac[0]) > 1e-6:
                    peak_idx = int(np.argmax(seg))
                    if float(seg[peak_idx]) / float(ac[0]) > 0.35:
                        pitches.append(sample_rate / float(min_lag + peak_idx))

        return {
            "spectral_centroid_hz": round(_mean(centroids), 1),
            "spectral_bandwidth_hz": round(_mean(bandwidths), 1),
            "spectral_rolloff_hz": round(_mean(rolloffs), 1),
            "spectral_flatness": round(_mean(flatnesses), 4),
            "high_freq_energy_ratio": round(_mean(hf_ratios), 4),
            "pitch_proxy_hz": round(_mean(pitches), 1) if pitches else 0.0,
            "pitch_std_hz": round(_std(pitches), 1) if pitches else 0.0,
        }
    except ImportError:
        pass

    # Pure-Python fallback (small DFT on sampled frames so runtime stays fast)
    n_fft = 256
    step = max(n_fft, len(samples) // 16)
    freqs = [k * sample_rate / float(n_fft) for k in range(n_fft // 2 + 1)]
    centroids, bandwidths, rolloffs, flatnesses, hf_ratios = [], [], [], [], []

    for start in range(0, max(1, len(samples) - n_fft + 1), step):
        frame = samples[start : start + n_fft]
        if len(frame) < n_fft:
            frame = frame + [0.0] * (n_fft - len(frame))
        mags: list[float] = []
        for k in range(n_fft // 2 + 1):
            re = 0.0
            im = 0.0
            ang_step = -2.0 * math.pi * k / n_fft
            for n_idx, x in enumerate(frame):
                w = 0.5 - 0.5 * math.cos(2.0 * math.pi * n_idx / (n_fft - 1))
                xw = x * w
                ang = ang_step * n_idx
                re += xw * math.cos(ang)
                im += xw * math.sin(ang)
            mags.append(math.sqrt(re * re + im * im) + 1e-10)
        powers = [m * m for m in mags]
        total_mag = sum(mags)
        total_power = sum(powers)
        if total_power < 1e-9:
            continue
        centroid = sum(f * m for f, m in zip(freqs, mags)) / total_mag
        bw = math.sqrt(sum(((f - centroid) ** 2) * m for f, m in zip(freqs, mags)) / total_mag)
        acc = 0.0
        rolloff = freqs[-1]
        for f, p in zip(freqs, powers):
            acc += p
            if acc >= 0.85 * total_power:
                rolloff = f
                break
        geo = math.exp(sum(math.log(m) for m in mags) / len(mags))
        arith = total_mag / len(mags)
        hf_power = sum(p for f, p in zip(freqs, powers) if f >= 4000.0)

        centroids.append(centroid)
        bandwidths.append(bw)
        rolloffs.append(rolloff)
        flatnesses.append(geo / max(1e-10, arith))
        hf_ratios.append(hf_power / total_power)

    return {
        "spectral_centroid_hz": round(_mean(centroids), 1),
        "spectral_bandwidth_hz": round(_mean(bandwidths), 1),
        "spectral_rolloff_hz": round(_mean(rolloffs), 1),
        "spectral_flatness": round(_mean(flatnesses), 4),
        "high_freq_energy_ratio": round(_mean(hf_ratios), 4),
        "pitch_proxy_hz": 0.0,
        "pitch_std_hz": 0.0,
    }


def extract_acoustic_features(samples: list[float], sample_rate: int = TARGET_SAMPLE_RATE) -> dict[str, Any]:
    """Compute acoustic & spectral forensic metrics across an audio array."""
    if not samples:
        return {}

    rms_frames, zcr_frames = _frame_rms_and_zcr(samples, sample_rate)
    overall_rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    peak = max(abs(s) for s in samples)
    crest_factor = peak / max(1e-6, overall_rms)
    noise_floor = max(1e-5, _percentile(rms_frames, 0.15)) if rms_frames else 1e-5
    loud_level = max(noise_floor, _percentile(rms_frames, 0.95)) if rms_frames else overall_rms
    dynamic_range_db = max(0.0, min(80.0, 20.0 * math.log10(loud_level / noise_floor)))

    spectral = _spectral_features_simple(samples, sample_rate)

    # Detect abrupt quiet-frame shifts (splicing indicator)
    noise_jumps = 0.0
    if len(rms_frames) >= 8:
        half = len(rms_frames) // 2
        q1 = _percentile(rms_frames[:half], 0.15)
        q2 = _percentile(rms_frames[half:], 0.15)
        noise_jumps = abs(q2 - q1) / max(1e-4, max(q1, q2))

    features: dict[str, Any] = {
        "rms_energy": round(overall_rms, 4),
        "dynamic_range_db": round(dynamic_range_db, 2),
        "crest_factor": round(crest_factor, 2),
        "zcr_mean": round(_mean(zcr_frames), 4),
        "zcr_std": round(_std(zcr_frames), 4),
        "noise_floor_jump": round(noise_jumps, 3),
        **spectral,
    }

    # Optional MFCC summary via librosa if installed
    try:
        import librosa
        import numpy as np

        mfcc = librosa.feature.mfcc(y=np.asarray(samples, dtype=np.float32), sr=sample_rate, n_mfcc=13)
        features["mfcc_mean"] = [round(float(v), 2) for v in np.mean(mfcc, axis=1)]
        features["mfcc_std"] = [round(float(v), 2) for v in np.std(mfcc, axis=1)]
    except ImportError:
        pass
    except Exception:
        pass

    return features


def score_acoustic_anomalies(features: dict[str, Any], speech_ratio: float) -> tuple[float, list[str]]:
    """
    Signal-level anomaly heuristic returning (risk_score [0..1], human-readable reasons).
    Acts as Stage 1 screening AND supplementary evidence alongside deep neural models.
    """
    if not features:
        return 0.5, ["Insufficient audio frames for acoustic scoring."]

    risk = 0.24  # Neutral baseline prior
    reasons: list[str] = []

    flatness = float(features.get("spectral_flatness", 0.0))
    hf_ratio = float(features.get("high_freq_energy_ratio", 0.0))
    zcr_std = float(features.get("zcr_std", 0.0))
    dyn_db = float(features.get("dynamic_range_db", 20.0))
    pitch_hz = float(features.get("pitch_proxy_hz", 0.0))
    pitch_std = float(features.get("pitch_std_hz", 0.0))
    noise_jump = float(features.get("noise_floor_jump", 0.0))

    # Neural vocoders frequently attenuate upper frequencies sharply or yield ultra-low dynamic variance
    if hf_ratio < 0.008 and speech_ratio > 0.25:
        risk += 0.20
        reasons.append(f"Sharp high-frequency attenuation above 4 kHz (ratio {hf_ratio:.4f}), common in TTS vocoders.")
    elif hf_ratio > 0.35:
        risk += 0.14
        reasons.append(f"Elevated high-frequency spectral energy (ratio {hf_ratio:.2f}) suggesting synthetic hiss/artifacts.")

    if flatness > 0.22:
        risk += 0.18
        reasons.append(f"Elevated spectral flatness ({flatness:.3f}) indicating synthetic or heavily filtered texture.")
    elif flatness < 0.006 and speech_ratio > 0.3:
        risk += 0.12
        reasons.append(f"Unusually tonal/low-flatness spectrum ({flatness:.4f}) consistent with neural synthesis smoothing.")

    if pitch_hz > 0.0 and pitch_std < 9.0:
        risk += 0.16
        reasons.append(f"Monotone pitch variance (F0 std {pitch_std:.1f} Hz), frequently observed in cloned/TTS speech.")

    if dyn_db < 8.0 and speech_ratio > 0.4:
        risk += 0.12
        reasons.append(f"Compressed dynamic range ({dyn_db:.1f} dB) suggesting uniform synthetic loudness.")

    if zcr_std < 0.015 and speech_ratio > 0.35:
        risk += 0.10
        reasons.append(f"Unusually uniform zero-crossing variance ({zcr_std:.4f}) across speech frames.")

    if noise_jump > 0.60:
        risk += 0.15
        reasons.append(f"Abrupt noise-floor discontinuity ({noise_jump:.2f}) consistent with audio splicing or editing.")

    if not reasons:
        reasons.append("Acoustic and spectral indicators appear within natural human speech ranges.")

    return round(_clamp(risk, 0.05, 0.95), 4), reasons


def build_sliding_windows(
    audio: PreprocessedAudio,
    window_sec: float = 4.0,
    stride_sec: float = 2.0,
    max_windows: int = MAX_WINDOWS,
) -> list[AudioWindow]:
    """Slice normalized audio into overlapping fixed-duration windows with acoustic scores."""
    sr = audio.sample_rate
    total_len = len(audio.samples)
    if total_len == 0:
        return []

    win_len = int(round(window_sec * sr))
    stride_len = max(1, int(round(stride_sec * sr)))

    starts: list[int]
    if total_len <= win_len:
        starts = [0]
    else:
        starts = list(range(0, total_len - win_len + 1, stride_len))
        # Ensure tail coverage if the last segment isn't completely covered
        if starts[-1] + win_len < total_len:
            starts.append(total_len - win_len)
        if len(starts) > max_windows:
            step = (len(starts) - 1) / float(max_windows - 1)
            starts = [starts[int(round(i * step))] for i in range(max_windows)]

    windows: list[AudioWindow] = []
    for idx, start in enumerate(starts):
        end = min(total_len, start + win_len)
        seg_samples = audio.samples[start:end]
        rms_frames, _ = _frame_rms_and_zcr(seg_samples, sr)
        noise_floor = max(1e-5, _percentile(rms_frames, 0.15)) if rms_frames else 1e-5
        speech_thresh = max(0.015, noise_floor * 2.8)
        speech_ratio = (
            sum(1 for r in rms_frames if r >= speech_thresh) / float(len(rms_frames))
            if rms_frames
            else 0.0
        )
        feats = extract_acoustic_features(seg_samples, sr)
        acoustic_score, acoustic_reasons = score_acoustic_anomalies(feats, speech_ratio)
        windows.append(
            AudioWindow(
                index=idx,
                start_sec=round(start / float(sr), 2),
                end_sec=round(end / float(sr), 2),
                samples=seg_samples,
                speech_ratio=round(speech_ratio, 3),
                acoustic_score=acoustic_score,
                acoustic_reasons=acoustic_reasons,
                metrics={
                    k: float(v)
                    for k, v in feats.items()
                    if isinstance(v, (int, float))
                },
            )
        )
    return windows
