/**
 * Supabase sxema turlari (supabase/migrations/0001_init.sql ga mos).
 * Keyingi bosqichlarda avtomatik yangilanadi:
 *   npx supabase gen types typescript --project-id <id> > lib/supabase/database.types.ts
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = "admin" | "teacher" | "student";
export type AuditStatus = "success" | "denied" | "error";

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          role: AppRole;
          full_name: string;
          is_active: boolean;
          must_change_password: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          role?: AppRole;
          full_name?: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          role?: AppRole;
          full_name?: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: number;
          created_at: string;
          actor_id: string | null;
          actor_role: AppRole | null;
          action: string;
          status: AuditStatus;
          entity_type: string | null;
          entity_id: string | null;
          metadata: Json;
          ip: string | null;
          user_agent: string | null;
          request_id: string | null;
        };
        Insert: {
          id?: never;
          created_at?: string;
          actor_id?: string | null;
          actor_role?: AppRole | null;
          action: string;
          status: AuditStatus;
          entity_type?: string | null;
          entity_id?: string | null;
          metadata?: Json;
          ip?: string | null;
          user_agent?: string | null;
          request_id?: string | null;
        };
        Update: {
          id?: never;
          created_at?: string;
          actor_id?: string | null;
          actor_role?: AppRole | null;
          action?: string;
          status?: AuditStatus;
          entity_type?: string | null;
          entity_id?: string | null;
          metadata?: Json;
          ip?: string | null;
          user_agent?: string | null;
          request_id?: string | null;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      auth_role: { Args: Record<PropertyKey, never>; Returns: AppRole | null };
    };
    Enums: {
      app_role: AppRole;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
