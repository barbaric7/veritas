# Veritas — Multi-Stage Audio & Video Deepfake Detection

Veritas is a modular, forensic-oriented web platform for detecting synthetic and manipulated audio, video, and lip-sync deepfakes using **pretrained models**, **API-first inference**, and **4GB-VRAM-friendly local fallbacks**.

## Scope & Architecture
- **Two Logins (RBAC):**
  - **User:** Audio Detection, Video Detection, Combined Audio-Video Verification, Explainable Results & PDF Reports (Phase 4), Analysis History.
  - **Administrator:** User Management, Model & Version Management, Analysis Job Monitoring, Performance Dashboard, Security Audit Logs & File Retention.
- **Hardware-Efficient AI Design (RTX 3050 4GB + API-First):**
  - `hf_api`: Calls Hugging Face Inference Router (`router.huggingface.co`) with zero local GPU usage when `HF_API_TOKEN` is configured.
  - `local_gpu`: Loads lightweight pretrained models sequentially in FP16 with `torch.cuda.empty_cache()` between stages to fit within 4GB VRAM.
  - `heuristic`: Lightweight signal/fallback analyzer so the full app works immediately out of the box during development.

## Quick Start (Local Development)

### 1. Backend (FastAPI + SQLite)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```
API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
App URL: `http://localhost:5173`

### 3. Default Development Accounts (Seeded Automatically)
> **Change these in `.env` before any non-local deployment.**
- **Admin:** `admin@veritas.com` / `Admin@12345`
- **User:** `user@veritas.com` / `User@12345`

### 4. Run Backend Tests
```powershell
cd backend
pytest
```

### 5. Phase 2 Audio Pipeline Modes
- **Signal-Only Fallback (works immediately with zero extra installs):** PCM `.wav` decoding via stdlib `wave`, VAD/SNR quality gate, spectral/pitch/splicing feature analysis, and interactive waveform peaks.
- **Universal Audio Formats (`.mp3`, `.m4a`, `.flac`, `.webm` mic recordings):** Install `FFmpeg` on PATH (recommended) or `pip install -r backend/requirements-ml.txt`.
- **Cloud Pretrained Wav2Vec2 (`0 GB VRAM`):** Set `HF_API_TOKEN=hf_...` in `backend/.env` and keep the Audio model provider set to `hf_api` in the Admin Console.
- **Local RTX 3050 4GB FP16 Wav2Vec2:** Install PyTorch CUDA + `transformers` (`requirements-ml.txt`) and switch the Audio model provider to `local_gpu`.
