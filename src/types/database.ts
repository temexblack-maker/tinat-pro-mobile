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
  is_pro?: boolean;
  pro_expires_at?: string | null;
  referral_code?: string | null;
  school_name?: string | null;
  grade: GradeLevel | null;
  stream: StudyStream | null;
  onboarding_completed?: boolean;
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
  id: string | number;
  daily_ai_budget?: number;
  max_pdf_pages?: number;
  pro_monthly_price_etb?: number;
  pro_yearly_price_etb?: number;
  referral_reward_etb?: number;
  pro_duration_days?: number;
  free_ai_tutor_daily_limit?: number;
  free_ai_quiz_daily_limit?: number;
  telebirr_number?: string;
  telebirr_name?: string;
  cbe_birr_number?: string;
  referrals_enabled?: boolean;
  pro_price_etb?: number;
  basic_daily_ai_limit?: number;
  pro_daily_ai_limit?: number;
  telebirr_account?: string;
  cbe_account?: string;
  plans?: PlanConfig[];
  payment_instructions?: Record<string, { label: string; account: string; name?: string }>;
  updated_at?: string;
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
  grade: GradeLevel | 'top_scorers';
  title: string;
  media_type?: 'video' | 'audio' | null;
  audio_url?: string | null;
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
  chapter?: string | null;
  exam_year?: number | null;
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
  scheduled_time?: string | null; // HH:mm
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

export type NotificationFrequency = 'chill' | 'normal' | 'duolingo';

export interface AiQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
}

export interface MistakeBankItem {
  id: string;
  user_id: string;
  subject: string;
  question: string;
  options: string[];
  correct_index: number;
  user_wrong_index: number;
  explanation: string;
  mastered: boolean;
  created_at?: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ReferralRecord {
  id: string;
  referrer_id: string;
  referred_id: string;
  status: 'pending' | 'completed' | 'verified' | 'rejected' | string;
  device_fingerprint?: string | null;
  created_at?: string;
  completed_at?: string | null;
}

export interface ReferralLedgerEntry {
  id: string;
  user_id: string;
  referral_id?: string | null;
  amount_etb: number;
  description?: string | null;
  created_at?: string;
}

export interface PaymentRequestRecord {
  id: string;
  user_id: string;
  payment_method: string;
  transaction_ref?: string | null;
  transaction_id?: string | null;
  amount_etb: number;
  screenshot_url?: string | null;
  receipt_path?: string | null;
  status: 'pending' | 'approved' | 'rejected' | string;
  admin_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface ChampionshipQuestion {
  id?: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  subject?: string;
}

export interface WeeklyChampionship {
  id: string;
  title: string;
  subject?: string | null;
  grade?: string | null;
  duration_seconds: number;
  time_limit_seconds?: number | null;
  questions: ChampionshipQuestion[];
  is_active: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  created_at: string;
}

export interface ChampionshipAttempt {
  id: string;
  championship_id: string;
  user_id: string;
  score: number;
  total_questions?: number | null;
  time_taken_seconds: number;
  school_name?: string | null;
  created_at: string;
  profiles?: {
    full_name?: string | null;
    nickname?: string | null;
    grade?: string | null;
    school_name?: string | null;
  } | null;
}

export interface StudyMessage {
  id: string;
  channel: string;
  user_id: string;
  sender_name: string;
  sender_school?: string | null;
  school_name?: string | null;
  is_pro: boolean;
  content: string;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  is_ai_reply: boolean;
  created_at: string;
}

export interface TopicMasteryItem {
  id: string;
  user_id: string;
  subject: string;
  topic: string;
  correct_count: number;
  total_count: number;
  updated_at: string;
}
