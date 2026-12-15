export type UserRole = "user" | "admin";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export type DetectionMode = "audio" | "video" | "multimodal";

export interface AnalysisSegment {
  id: string;
  modality: string;
  start_sec: number;
  end_sec: number;
  fake_score: number;
  label: string;
  reason: string;
  artifact_path?: string | null;
}

export interface AnalysisJobSummary {
  id: string;
  user_id: string;
  mode: DetectionMode;
  status: string;
  verdict?: string | null;
  confidence_score?: number | null;
  fake_probability?: number | null;
  original_filename: string;
  file_size_bytes: number;
  duration_seconds?: number | null;
  processing_time_ms?: number | null;
  created_at: string;
  completed_at?: string | null;
}

export interface AnalysisJobDetail extends AnalysisJobSummary {
  audio_score?: number | null;
  video_score?: number | null;
  sync_score?: number | null;
  mime_type: string;
  summary_reasons_json: string[];
  technical_indicators_json: Record<string, unknown>;
  model_versions_json: Record<string, unknown>;
  error_message?: string | null;
  file_deleted_at?: string | null;
  segments: AnalysisSegment[];
}

export interface ModelConfig {
  id: string;
  name: string;
  modality: string;
  provider: "hf_api" | "local_gpu" | "heuristic";
  model_id: string;
  version: string;
  is_active: boolean;
  inconclusive_low: number;
  inconclusive_high: number;
  metrics_json: Record<string, unknown>;
  updated_at: string;
}

export interface MonitoringOverview {
  total_jobs: number;
  by_mode: Record<string, number>;
  by_status: Record<string, number>;
  by_verdict: Record<string, number>;
  avg_processing_time_ms?: number | null;
}

export interface StorageStatus {
  total_files: number;
  total_bytes: number;
  retention_days: number;
  active_media_jobs: number;
}

export interface AuditLog {
  id: string;
  actor_user_id?: string | null;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  details_json: Record<string, unknown>;
  ip_address?: string | null;
  created_at: string;
}
