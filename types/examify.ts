export type QuestionType = 'single_choice' | 'multiple_choice' | 'short_answer';
export type OptionKey = 'A' | 'B' | 'C' | 'D' | 'E';

export interface QuestionOptions {
  A: string;
  B: string;
  C: string;
  D: string;
  E?: string;
}

export interface QuestionOptionImages {
  A?: string | null;
  B?: string | null;
  C?: string | null;
  D?: string | null;
  E?: string | null;
}

export interface PendingImageCrop {
  questionNumber: number;
  target: 'question' | OptionKey;
  page: number;
  box_2d: [number, number, number, number];
}

export interface SubQuestion {
  label: string; // e.g. 'a', 'b', 'c'
  prompt: string;
  file_answer: string | null;
  ai_answer: string;
  ai_explanation: string;
}

export interface Question {
  number: number;
  type: QuestionType;
  question_text: string;
  image_url?: string | null;
  options?: QuestionOptions | null;
  option_images?: QuestionOptionImages | null;
  sub_questions?: SubQuestion[] | null;
  file_answer: string | string[] | null;
  ai_answer: string | string[];
  ai_explanation: string;
}

export interface TryoutPayload {
  suggested_title: string;
  questions: Question[];
  pendingCrops?: PendingImageCrop[];
}

export type UserAnswer = string | string[] | Record<string, string>;

export interface SubGradedDetail {
  label: string;
  isCorrect: boolean;
  userAnswer: string | null;
  correctAnswer: string;
}

export interface GradedDetail {
  number: number;
  type: QuestionType;
  isCorrect: boolean;
  userAnswer: UserAnswer | null;
  correctAnswer: string | string[];
  subDetails?: SubGradedDetail[];
}

export interface GradeResponse {
  scorePercentage: number;
  correctCount: number;
  totalQuestions: number;
  durationSeconds?: number | null;
  attemptId: string | null;
  gradedDetails: GradedDetail[];
  questions?: Question[];
}

export interface SharedTryoutPreview {
  id: string;
  title: string;
  share_code: string;
  questionCount: number;
  max_shared_users: number;
  sharedCount: number;
  created_at: string;
  isOwner: boolean;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url?: string | null;
  credits: number;
  created_at: string;
}

export interface Tryout {
  id: string;
  user_id: string;
  title: string;
  share_code: string;
  max_shared_users: number;
  questions: Question[];
  created_at: string;
}

export interface TryoutWithMeta extends Omit<Tryout, 'questions'> {
  questionCount: number;
  sharedCount: number;
  attempts: Attempt[];
}

export type AttemptMode = 'exam' | 'practice';

export interface Attempt {
  id: string;
  tryout_id: string;
  user_id: string;
  mode?: AttemptMode;
  duration_seconds?: number | null;
  score_percentage: number;
  correct_count: number;
  total_questions: number;
  created_at: string;
}

export interface AttemptHistoryItem {
  id: string;
  tryout_id: string;
  tryout_title: string;
  share_code: string;
  question_count: number;
  is_owner: boolean;
  mode: AttemptMode;
  duration_seconds: number | null;
  score_percentage: number;
  correct_count: number;
  total_questions: number;
  created_at: string;
}

export interface Transaction {
  id: string;
  order_id: string;
  user_id: string;
  quota_amount: number;
  gross_amount: number;
  status: 'pending' | 'paid' | 'failed';
  created_at: string;
}

export type QuotaPackageType = '1_quota' | '10_quota' | '20_quota';

export interface QuotaPackage {
  id: QuotaPackageType;
  quota: number;
  amount: number;
  label: string;
  description: string;
  popular?: boolean;
}

export const QUOTA_PACKAGES: QuotaPackage[] = [
  {
    id: '1_quota',
    quota: 1,
    amount: 4000,
    label: '1 Kuota',
    description: 'Cocok untuk coba-coba',
  },
  {
    id: '10_quota',
    quota: 10,
    amount: 25000,
    label: '10 Kuota',
    description: 'Hemat Rp 15.000 • Paling populer',
    popular: true,
  },
  {
    id: '20_quota',
    quota: 20,
    amount: 40000,
    label: '20 Kuota',
    description: 'Hemat Rp 40.000 • Persiapan intensif',
  },
];
