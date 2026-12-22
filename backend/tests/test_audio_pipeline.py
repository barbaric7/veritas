import math
import struct
import wave
from pathlib import Path

from app.workers.analysis_worker import _classify_verdict
from ml.audio_pipeline import (
    build_sliding_windows,
    compute_vad_and_quality,
    compute_waveform_peaks,
    extract_acoustic_features,
    preprocess_audio,
)
from ml.inference_router import InferenceRouter


def _write_test_wav(path: Path, duration_sec: float, freq_hz: float = 220.0, amp: float = 0.6, sr: int = 16000) -> None:
    n_samples = int(duration_sec * sr)
    frames = []
    for i in range(n_samples):
        t = i / float(sr)
        # Modulate slightly to mimic speech-like energy envelope
        envelope = 0.5 + 0.5 * math.sin(2.0 * math.pi * 2.5 * t)
        val = amp * envelope * math.sin(2.0 * math.pi * freq_hz * t)
        frames.append(max(-32768, min(32767, int(val * 32767))))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(struct.pack(f"<{len(frames)}h", *frames))


def test_short_audio_triggers_inconclusive_quality_gate(tmp_path: Path):
    short_wav = tmp_path / "short.wav"
    _write_test_wav(short_wav, duration_sec=0.5)

    audio = preprocess_audio(short_wav)
    quality = compute_vad_and_quality(audio)

    assert quality.quality_insufficient is True
    assert "too_short" in quality.quality_flags


def test_sliding_windows_and_waveform_peaks(tmp_path: Path):
    wav_path = tmp_path / "sample_6s.wav"
    _write_test_wav(wav_path, duration_sec=6.0)

    audio = preprocess_audio(wav_path)
    assert audio.sample_rate == 16000
    assert 5.8 <= audio.duration_seconds <= 6.2

    peaks = compute_waveform_peaks(audio.samples, num_bars=60)
    assert len(peaks) == 60
    assert max(peaks) == 1.0

    feats = extract_acoustic_features(audio.samples, audio.sample_rate)
    assert feats["spectral_centroid_hz"] > 0.0

    windows = build_sliding_windows(audio, window_sec=4.0, stride_sec=2.0)
    assert len(windows) >= 2
    assert windows[0].start_sec == 0.0
    assert windows[0].end_sec == 4.0


def test_inference_router_audio_signal_fallback(tmp_path: Path):
    wav_path = tmp_path / "speech_like.wav"
    _write_test_wav(wav_path, duration_sec=5.0)

    router = InferenceRouter(hf_token="", global_mode="heuristic")
    res = router.analyze_audio(
        wav_path,
        model_id="MelodyMachine/Deepfake-audio-detection-V2",
        provider="hf_api",
    )

    assert res.provider_used == "signal_acoustic"
    assert len(res.segments) >= 2
    assert len(res.indicators["waveform_peaks"]) > 0
    assert res.indicators["quality"]["quality_insufficient"] is False


def test_inference_router_audio_hf_api_mocked(tmp_path: Path, monkeypatch):
    wav_path = tmp_path / "speech_hf.wav"
    _write_test_wav(wav_path, duration_sec=4.5)

    router = InferenceRouter(hf_token="hf_test_token", global_mode="hf_api")
    monkeypatch.setattr(
        router,
        "call_hf_audio_bytes",
        lambda _model_id, _wav_bytes: [{"label": "fake", "score": 0.91}, {"label": "real", "score": 0.09}],
    )

    res = router.analyze_audio(
        wav_path,
        model_id="MelodyMachine/Deepfake-audio-detection-V2",
        provider="hf_api",
    )

    assert res.provider_used == "hf_api"
    assert res.indicators["deep_model_windows_scored"] == len(res.segments)
    assert res.fake_probability >= 0.75


def test_bimodal_splicing_classified_as_manipulated():
    # Average is 0.50 (inside [0.40, 0.60]), but extreme spread signals splicing
    status_val, verdict_val, _conf = _classify_verdict(
        fake_prob=0.50,
        low_thresh=0.40,
        high_thresh=0.60,
        segment_scores=[0.12, 0.88],
        quality_insufficient=False,
    )
    assert status_val == "completed"
    assert verdict_val == "likely_manipulated"
