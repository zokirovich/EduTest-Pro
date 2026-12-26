/**
 * Supabase sxema turlari — supabase/migrations dan AVTOMATIK generatsiya qilingan.
 * Qo'lda tahrirlamang. Yangilash: npx supabase gen types typescript --project-id <id> > lib/supabase/database.types.ts
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      attempt_events: {
        Row: {
          id: string;
          attempt_id: string;
          type: string;
          idempotency_key: string | null;
          client_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          attempt_id: string;
          type: string;
          idempotency_key?: string | null;
          client_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          attempt_id?: string;
          type?: string;
          idempotency_key?: string | null;
          client_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attempt_events_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "exam_attempts";
            referencedColumns: ["id"];
          },
        ];
      };
      attempt_questions: {
        Row: {
          id: string;
          attempt_id: string;
          question_id: string;
          position: number;
          points: number;
          snapshot: Json;
          created_at: string;
          updated_at: string;
          time_spent_seconds: number;
        };
        Insert: {
          id?: string;
          attempt_id: string;
          question_id: string;
          position: number;
          points: number;
          snapshot: Json;
          created_at?: string;
          updated_at?: string;
          time_spent_seconds?: number;
        };
        Update: {
          id?: string;
          attempt_id?: string;
          question_id?: string;
          position?: number;
          points?: number;
          snapshot?: Json;
          created_at?: string;
          updated_at?: string;
          time_spent_seconds?: number;
        };
        Relationships: [
          {
            foreignKeyName: "attempt_questions_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "exam_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attempt_questions_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          organization_id: string | null;
          actor_id: string | null;
          actor_role: Database["public"]["Enums"]["user_role"] | null;
          action: string;
          status: string;
          entity_type: string | null;
          entity_id: string | null;
          metadata: Json;
          ip: string | null;
          user_agent: string | null;
          request_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string | null;
          actor_id?: string | null;
          actor_role?: Database["public"]["Enums"]["user_role"] | null;
          action: string;
          status: string;
          entity_type?: string | null;
          entity_id?: string | null;
          metadata?: Json;
          ip?: string | null;
          user_agent?: string | null;
          request_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string | null;
          actor_id?: string | null;
          actor_role?: Database["public"]["Enums"]["user_role"] | null;
          action?: string;
          status?: string;
          entity_type?: string | null;
          entity_id?: string | null;
          metadata?: Json;
          ip?: string | null;
          user_agent?: string | null;
          request_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      auth_throttle: {
        Row: {
          id: string;
          key: string;
          failures: number;
          window_started_at: string;
          locked_until: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          key: string;
          failures?: number;
          window_started_at?: string;
          locked_until?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          failures?: number;
          window_started_at?: string;
          locked_until?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      class_students: {
        Row: {
          id: string;
          class_id: string;
          student_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          student_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          class_id?: string;
          student_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_students_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "class_students_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      classes: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          grade: number | null;
          academic_year: string;
          teacher_id: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          grade?: number | null;
          academic_year: string;
          teacher_id?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          grade?: number | null;
          academic_year?: string;
          teacher_id?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "classes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "classes_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_assignments: {
        Row: {
          id: string;
          exam_id: string;
          class_id: string | null;
          student_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          exam_id: string;
          class_id?: string | null;
          student_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          exam_id?: string;
          class_id?: string | null;
          student_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exam_assignments_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_assignments_exam_id_fkey";
            columns: ["exam_id"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_assignments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_attempts: {
        Row: {
          id: string;
          organization_id: string;
          exam_id: string;
          student_id: string;
          attempt_no: number;
          status: Database["public"]["Enums"]["attempt_status"];
          started_at: string;
          deadline_at: string;
          submitted_at: string | null;
          score: number | null;
          max_score: number | null;
          created_at: string;
          updated_at: string;
          active_session: string | null;
          session_seen_at: string | null;
          other_session_at: string | null;
          last_heartbeat_at: string | null;
          focus_lost_count: number;
          auto_submitted: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          exam_id: string;
          student_id: string;
          attempt_no?: number;
          status?: Database["public"]["Enums"]["attempt_status"];
          started_at?: string;
          deadline_at: string;
          submitted_at?: string | null;
          score?: number | null;
          max_score?: number | null;
          created_at?: string;
          updated_at?: string;
          active_session?: string | null;
          session_seen_at?: string | null;
          other_session_at?: string | null;
          last_heartbeat_at?: string | null;
          focus_lost_count?: number;
          auto_submitted?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          exam_id?: string;
          student_id?: string;
          attempt_no?: number;
          status?: Database["public"]["Enums"]["attempt_status"];
          started_at?: string;
          deadline_at?: string;
          submitted_at?: string | null;
          score?: number | null;
          max_score?: number | null;
          created_at?: string;
          updated_at?: string;
          active_session?: string | null;
          session_seen_at?: string | null;
          other_session_at?: string | null;
          last_heartbeat_at?: string | null;
          focus_lost_count?: number;
          auto_submitted?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "exam_attempts_exam_fk";
            columns: ["exam_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "exam_attempts_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_question_usage: {
        Row: {
          exam_id: string;
          question_id: string;
          used_count: number;
          updated_at: string;
        };
        Insert: {
          exam_id: string;
          question_id: string;
          used_count?: number;
          updated_at?: string;
        };
        Update: {
          exam_id?: string;
          question_id?: string;
          used_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exam_question_usage_exam_id_fkey";
            columns: ["exam_id"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_question_usage_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_results: {
        Row: {
          id: string;
          organization_id: string;
          attempt_id: string;
          exam_id: string;
          student_id: string;
          score: number;
          max_score: number;
          percent: number;
          correct_count: number;
          wrong_count: number;
          unanswered_count: number;
          passed: boolean;
          graded_at: string;
          created_at: string;
          updated_at: string;
          total_count: number;
          time_spent_seconds: number;
          submitted_at: string;
          auto_submitted: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          attempt_id: string;
          exam_id: string;
          student_id: string;
          score: number;
          max_score: number;
          percent: number;
          correct_count: number;
          wrong_count: number;
          unanswered_count: number;
          passed: boolean;
          graded_at?: string;
          created_at?: string;
          updated_at?: string;
          total_count: number;
          time_spent_seconds: number;
          submitted_at: string;
          auto_submitted?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          attempt_id?: string;
          exam_id?: string;
          student_id?: string;
          score?: number;
          max_score?: number;
          percent?: number;
          correct_count?: number;
          wrong_count?: number;
          unanswered_count?: number;
          passed?: boolean;
          graded_at?: string;
          created_at?: string;
          updated_at?: string;
          total_count?: number;
          time_spent_seconds?: number;
          submitted_at?: string;
          auto_submitted?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "exam_results_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: true;
            referencedRelation: "exam_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_results_exam_id_fkey";
            columns: ["exam_id"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_results_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_results_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exams: {
        Row: {
          id: string;
          organization_id: string;
          bank_id: string;
          subject_id: string | null;
          created_by: string;
          title: string;
          description: string | null;
          status: Database["public"]["Enums"]["exam_status"];
          duration_minutes: number;
          start_at: string | null;
          end_at: string | null;
          question_count: number;
          max_attempts: number;
          shuffle_questions: boolean;
          shuffle_options: boolean;
          pass_percent: number;
          show_results: string;
          selection_rules: Json;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          question_points: number;
          total_points: number | null;
          result_visibility: string;
          answers_visibility: string;
          copied_from: string | null;
          anti_cheat: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          bank_id: string;
          subject_id?: string | null;
          created_by: string;
          title: string;
          description?: string | null;
          status?: Database["public"]["Enums"]["exam_status"];
          duration_minutes: number;
          start_at?: string | null;
          end_at?: string | null;
          question_count: number;
          max_attempts?: number;
          shuffle_questions?: boolean;
          shuffle_options?: boolean;
          pass_percent?: number;
          show_results?: string;
          selection_rules?: Json;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          question_points?: number;
          total_points?: number | null;
          result_visibility?: string;
          answers_visibility?: string;
          copied_from?: string | null;
          anti_cheat?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          bank_id?: string;
          subject_id?: string | null;
          created_by?: string;
          title?: string;
          description?: string | null;
          status?: Database["public"]["Enums"]["exam_status"];
          duration_minutes?: number;
          start_at?: string | null;
          end_at?: string | null;
          question_count?: number;
          max_attempts?: number;
          shuffle_questions?: boolean;
          shuffle_options?: boolean;
          pass_percent?: number;
          show_results?: string;
          selection_rules?: Json;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          question_points?: number;
          total_points?: number | null;
          result_visibility?: string;
          answers_visibility?: string;
          copied_from?: string | null;
          anti_cheat?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "exams_bank_fk";
            columns: ["bank_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "question_banks";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "exams_copied_from_fkey";
            columns: ["copied_from"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exams_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exams_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exams_subject_fk";
            columns: ["subject_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      import_job_items: {
        Row: {
          id: string;
          job_id: string;
          row_no: number;
          payload: Json;
          status: Database["public"]["Enums"]["import_item_status"];
          error: string | null;
          question_id: string | null;
          created_at: string;
          updated_at: string;
          severity: string;
          issues: Json;
          source: string | null;
          text_hash: string | null;
        };
        Insert: {
          id?: string;
          job_id: string;
          row_no: number;
          payload?: Json;
          status?: Database["public"]["Enums"]["import_item_status"];
          error?: string | null;
          question_id?: string | null;
          created_at?: string;
          updated_at?: string;
          severity?: string;
          issues?: Json;
          source?: string | null;
          text_hash?: string | null;
        };
        Update: {
          id?: string;
          job_id?: string;
          row_no?: number;
          payload?: Json;
          status?: Database["public"]["Enums"]["import_item_status"];
          error?: string | null;
          question_id?: string | null;
          created_at?: string;
          updated_at?: string;
          severity?: string;
          issues?: Json;
          source?: string | null;
          text_hash?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "import_job_items_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "import_jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "import_job_items_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      import_jobs: {
        Row: {
          id: string;
          organization_id: string;
          bank_id: string;
          created_by: string;
          source_filename: string;
          storage_path: string | null;
          status: Database["public"]["Enums"]["import_status"];
          total_items: number;
          imported_items: number;
          failed_items: number;
          error: string | null;
          started_at: string | null;
          finished_at: string | null;
          created_at: string;
          updated_at: string;
          phase: string;
          file_kind: string | null;
          file_size: number | null;
          defaults: Json;
          meta: Json;
          ocr_progress: number | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          bank_id: string;
          created_by: string;
          source_filename: string;
          storage_path?: string | null;
          status?: Database["public"]["Enums"]["import_status"];
          total_items?: number;
          imported_items?: number;
          failed_items?: number;
          error?: string | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
          updated_at?: string;
          phase?: string;
          file_kind?: string | null;
          file_size?: number | null;
          defaults?: Json;
          meta?: Json;
          ocr_progress?: number | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          bank_id?: string;
          created_by?: string;
          source_filename?: string;
          storage_path?: string | null;
          status?: Database["public"]["Enums"]["import_status"];
          total_items?: number;
          imported_items?: number;
          failed_items?: number;
          error?: string | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
          updated_at?: string;
          phase?: string;
          file_kind?: string | null;
          file_size?: number | null;
          defaults?: Json;
          meta?: Json;
          ocr_progress?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "import_jobs_bank_fk";
            columns: ["bank_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "question_banks";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "import_jobs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "import_jobs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          type: string;
          title: string;
          body: string | null;
          data: Json;
          read_at: string | null;
          created_at: string;
          updated_at: string;
          link: string | null;
          dedupe_key: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          type: string;
          title: string;
          body?: string | null;
          data?: Json;
          read_at?: string | null;
          created_at?: string;
          updated_at?: string;
          link?: string | null;
          dedupe_key?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          type?: string;
          title?: string;
          body?: string | null;
          data?: Json;
          read_at?: string | null;
          created_at?: string;
          updated_at?: string;
          link?: string | null;
          dedupe_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_members: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["user_role"];
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["user_role"];
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          role?: Database["public"]["Enums"]["user_role"];
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          timezone: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          timezone?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          timezone?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          organization_id: string;
          login: string;
          full_name: string;
          is_active: boolean;
          must_change_password: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          first_name: string | null;
          last_name: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          login: string;
          full_name: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          first_name?: string | null;
          last_name?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          login?: string;
          full_name?: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          first_name?: string | null;
          last_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      question_answer_keys: {
        Row: {
          id: string;
          question_id: string;
          correct_option_id: string;
          explanation: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          question_id: string;
          correct_option_id: string;
          explanation?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          question_id?: string;
          correct_option_id?: string;
          explanation?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "question_answer_keys_option_fk";
            columns: ["question_id", "correct_option_id"];
            isOneToOne: false;
            referencedRelation: "question_options";
            referencedColumns: ["question_id", "id"];
          },
          {
            foreignKeyName: "question_answer_keys_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: true;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      question_banks: {
        Row: {
          id: string;
          organization_id: string;
          owner_id: string;
          subject_id: string | null;
          title: string;
          description: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          owner_id: string;
          subject_id?: string | null;
          title: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          owner_id?: string;
          subject_id?: string | null;
          title?: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "question_banks_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "question_banks_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "question_banks_subject_fk";
            columns: ["subject_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      question_options: {
        Row: {
          id: string;
          question_id: string;
          position: number;
          text: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          question_id: string;
          position: number;
          text: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          question_id?: string;
          position?: number;
          text?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "question_options_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      questions: {
        Row: {
          id: string;
          bank_id: string;
          type: Database["public"]["Enums"]["question_type"];
          difficulty: Database["public"]["Enums"]["difficulty"];
          text: string;
          topic: string | null;
          points: number;
          media_path: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          subject: string | null;
          text_hash: string;
        };
        Insert: {
          id?: string;
          bank_id: string;
          type?: Database["public"]["Enums"]["question_type"];
          difficulty?: Database["public"]["Enums"]["difficulty"];
          text: string;
          topic?: string | null;
          points?: number;
          media_path?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          subject?: string | null;
          text_hash?: string;
        };
        Update: {
          id?: string;
          bank_id?: string;
          type?: Database["public"]["Enums"]["question_type"];
          difficulty?: Database["public"]["Enums"]["difficulty"];
          text?: string;
          topic?: string | null;
          points?: number;
          media_path?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          subject?: string | null;
          text_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "questions_bank_id_fkey";
            columns: ["bank_id"];
            isOneToOne: false;
            referencedRelation: "question_banks";
            referencedColumns: ["id"];
          },
        ];
      };
      student_answers: {
        Row: {
          id: string;
          attempt_id: string;
          attempt_question_id: string;
          selected_option_id: string | null;
          answered_at: string;
          is_correct: boolean | null;
          awarded_points: number | null;
          created_at: string;
          updated_at: string;
          client_seq: number;
          idempotency_key: string | null;
        };
        Insert: {
          id?: string;
          attempt_id: string;
          attempt_question_id: string;
          selected_option_id?: string | null;
          answered_at?: string;
          is_correct?: boolean | null;
          awarded_points?: number | null;
          created_at?: string;
          updated_at?: string;
          client_seq?: number;
          idempotency_key?: string | null;
        };
        Update: {
          id?: string;
          attempt_id?: string;
          attempt_question_id?: string;
          selected_option_id?: string | null;
          answered_at?: string;
          is_correct?: boolean | null;
          awarded_points?: number | null;
          created_at?: string;
          updated_at?: string;
          client_seq?: number;
          idempotency_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "student_answers_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "exam_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_answers_attempt_question_id_fkey";
            columns: ["attempt_question_id"];
            isOneToOne: true;
            referencedRelation: "attempt_questions";
            referencedColumns: ["id"];
          },
        ];
      };
      student_import_batches: {
        Row: {
          id: string;
          organization_id: string;
          created_by: string;
          status: string;
          total: number;
          created: number;
          error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          organization_id: string;
          created_by: string;
          status?: string;
          total?: number;
          created?: number;
          error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          created_by?: string;
          status?: string;
          total?: number;
          created?: number;
          error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_import_batches_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_import_batches_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      subjects: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "subjects_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      attempt_heartbeat: {
        Args: { p_attempt: string; p_session: string; p_dwell?: Json };
        Returns: Json;
      };
      auth_throttle_hit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number; p_lock_seconds: number };
        Returns: string | null;
      };
      auth_throttle_reset: {
        Args: { p_key: string };
        Returns: undefined;
      };
      auth_throttle_status: {
        Args: { p_keys: string[] };
        Returns: string | null;
      };
      bulk_update_questions: {
        Args: { p_bank: string; p_ids: string[]; p_action: string; p_value?: string };
        Returns: number;
      };
      commit_import_job: {
        Args: { p_job: string };
        Returns: Json;
      };
      copy_exam: {
        Args: { p_exam: string };
        Returns: string;
      };
      create_students: {
        Args: { p_actor: string; p_org: string; p_rows: Json };
        Returns: number;
      };
      dashboard_student: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      dashboard_teacher: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      ensure_subject: {
        Args: { p_org: string; p_name: string };
        Returns: string;
      };
      exam_form_options: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      exam_item_analysis: {
        Args: { p_exam: string };
        Returns: Json;
      };
      expire_overdue_attempts: {
        Args: { p_exam?: string };
        Returns: number;
      };
      get_attempt_review: {
        Args: { p_attempt: string };
        Returns: Json;
      };
      get_attempt_state: {
        Args: { p_attempt: string };
        Returns: Json;
      };
      get_exam: {
        Args: { p_exam: string };
        Returns: Json;
      };
      grade_attempt: {
        Args: { p_attempt_id: string };
        Returns: Database["public"]["Tables"]["exam_results"]["Row"];
      };
      list_banks: {
        Args: { p_search?: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      list_classes: {
        Args: { p_search?: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      list_exams: {
        Args: { p_status?: string; p_search?: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      list_questions: {
        Args: {
          p_bank: string;
          p_search?: string;
          p_type?: string;
          p_difficulty?: string;
          p_topic?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      list_students: {
        Args: {
          p_search?: string;
          p_class?: string;
          p_status?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      log_attempt_event: {
        Args: {
          p_attempt: string;
          p_type: string;
          p_idempotency_key: string;
          p_client_at?: string;
        };
        Returns: Json;
      };
      mark_notifications_read: {
        Args: { p_ids?: string[] };
        Returns: number;
      };
      question_in_use: {
        Args: { p_question: string };
        Returns: boolean;
      };
      register_organization: {
        Args: {
          p_user_id: string;
          p_org_name: string;
          p_org_slug: string;
          p_full_name: string;
          p_login: string;
        };
        Returns: string;
      };
      resolve_login_email: {
        Args: { p_org_slug: string; p_login: string };
        Returns: string | null;
      };
      save_answer: {
        Args: {
          p_attempt_question: string;
          p_option: string;
          p_client_seq: unknown;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      save_exam: {
        Args: { p_payload: Json; p_exam?: string };
        Returns: string;
      };
      save_question: {
        Args: { p_bank: string; p_payload: Json; p_question?: string };
        Returns: string;
      };
      set_exam_status: {
        Args: { p_exam: string; p_action: string };
        Returns: string;
      };
      set_student_active: {
        Args: { p_actor: string; p_student: string; p_active: boolean };
        Returns: boolean;
      };
      soft_delete_bank: {
        Args: { p_bank: string };
        Returns: boolean;
      };
      soft_delete_class: {
        Args: { p_actor: string; p_class: string };
        Returns: boolean;
      };
      soft_delete_exam: {
        Args: { p_exam: string };
        Returns: boolean;
      };
      soft_delete_student: {
        Args: { p_actor: string; p_student: string };
        Returns: boolean;
      };
      start_exam_attempt: {
        Args: { p_exam: string };
        Returns: Json;
      };
      submit_attempt: {
        Args: { p_attempt: string };
        Returns: Json;
      };
      sync_exam_statuses: {
        Args: { p_exam?: string };
        Returns: number;
      };
      taken_logins: {
        Args: { p_org: string; p_logins: string[] };
        Returns: string[];
      };
      teacher_attempt_detail: {
        Args: { p_attempt: string };
        Returns: Json;
      };
      teacher_audit_log: {
        Args: { p_params?: Json };
        Returns: Json;
      };
      teacher_results: {
        Args: { p_params?: Json };
        Returns: Json;
      };
      teacher_results_filters: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      update_student: {
        Args: {
          p_actor: string;
          p_student: string;
          p_first_name: string;
          p_last_name: string;
          p_class: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      attempt_status: "in_progress" | "submitted" | "expired" | "graded";
      difficulty: "easy" | "medium" | "hard";
      exam_status: "draft" | "scheduled" | "active" | "completed" | "archived";
      import_item_status: "pending" | "imported" | "failed" | "skipped";
      import_status: "pending" | "processing" | "completed" | "failed";
      question_type: "mcq" | "true_false";
      user_role: "owner" | "admin" | "teacher" | "student";
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];

export type UserRole = Enums<"user_role">;
export type ExamStatus = Enums<"exam_status">;
export type AttemptStatus = Enums<"attempt_status">;
export type QuestionType = Enums<"question_type">;
export type Difficulty = Enums<"difficulty">;
export type AuditStatus = "success" | "denied" | "error";
