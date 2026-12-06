export type UserRole = 'student' | 'admin';
export type SubscriptionTier = 'free' | 'pro' | 'vip';
export type GradeLevel = '9' | '10' | '11' | '12' | 'exam_prep';
export type StudyStream = 'natural' | 'social' | 'general';
export type AppLanguage = 'en' | 'am';

export interface Profile {
  id: string;
  email: string;
  nickname: string;
  full_name: string | null;
  phone?: string | null;
  role: UserRole;
  tier: SubscriptionTier;
  tier_expires_at: string | null;
  grade: GradeLevel | null;
  stream: StudyStream | null;
  study_track: string | null;
  selected_subjects: string[];
  language: AppLanguage;
  daily_goal_minutes: number;
  championship_opt_in: boolean;
  points: number;
  deletion_requested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanConfig {
  tier: SubscriptionTier;
  price: number;
  period: string;
  ai: number;
  live: number;
}

export interface AppSettings {
  id: string;
  daily_ai_budget: number;
  max_pdf_pages: number;
  pro_price_etb?: number;
  basic_daily_ai_limit?: number;
  pro_daily_ai_limit?: number;
  telebirr_account?: string;
  cbe_account?: string;
  plans: PlanConfig[];
  payment_instructions: Record<string, { label: string; account: string }>;
  updated_at: string;
}

export interface LearningContent {
  id: string;
  subject: string;
  grade: GradeLevel;
  topic: string;
  kind: 'material' | 'video';
  title: string;
  body: string;
  source: string | null;
  storage_path: string | null;
  video_url: string | null;
  review_status: 'draft' | 'reviewed' | 'archived';
  updated_at: string;
  deleted_at: string | null;
}

export interface VideoTutorial {
  id: string;
  subject: string;
  grade: GradeLevel;
  title: string;
  youtube_url: string;
  youtube_video_id: string;
  is_pro: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface PracticeQuestion {
  id: string;
  subject: string;
  grade: GradeLevel;
  topic: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  is_exam_question: boolean;
  review_status: 'draft' | 'reviewed' | 'archived';
  updated_at: string;
  deleted_at: string | null;
}

export interface StudyTask {
  id: string;
  user_id: string;
  title: string;
  subject: string | null;
  scheduled_date: string; // YYYY-MM-DD
  duration_minutes: number;
  source: 'manual' | 'ai_suggested' | 'wrong_answer';
  completed: boolean;
  completed_at: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface StudyNote {
  id: string;
  user_id: string;
  subject: string | null;
  grade: string | null;
  title: string;
  content: string;
  ai_job_id: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface Flashcard {
  id: string;
  user_id: string;
  subject: string | null;
  front: string;
  back: string;
  page_ref: number | null;
  source_job_id: string | null;
  due_at: string;
  interval_days: number;
  ease_factor: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface FocusSession {
  id: string;
  user_id: string;
  mode: 'focus' | 'short_break' | 'long_break';
  planned_seconds: number;
  actual_seconds: number;
  subject: string | null;
  task_id: string | null;
  ambient_sound: string;
  started_at: string;
  ended_at: string | null;
  completed: boolean;
  updated_at: string;
  deleted_at: string | null;
}

export interface PaymentRecord {
  id: string;
  user_id: string;
  requested_tier: 'pro' | 'vip';
  amount_etb: number;
  payment_method: string;
  transaction_ref: string;
  payment_date: string;
  receipt_path: string | null;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface LiveKitJoinPayload {
  token: string;
  wsUrl: string;
  roomCode: string;
  title: string;
  subject: string;
  defaults: {
    audioEnabled: boolean;
    videoEnabled: boolean;
  };
}

export interface StudyAvailability {
  user_id: string;
  full_name: string | null;
  grade: GradeLevel | string | null;
  subject: string | null;
  is_available: boolean;
  updated_at?: string;
}

export interface StudyInvite {
  id: string;
  sender_id: string;
  receiver_id: string;
  room_code: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at?: string;
}

export type StudyMaterialCategory =
  | 'Past Exam'
  | 'Study Notes'
  | 'Formula Sheet'
  | 'Practice Worksheet';

export interface StudyMaterial {
  id: string;
  grade: GradeLevel;
  subject: string;
  category: StudyMaterialCategory | string;
  title: string;
  exam_year: number | null;
  storage_path: string;
  is_pro: boolean;
  created_by?: string | null;
  created_at?: string;
  deleted_at?: string | null;
}
