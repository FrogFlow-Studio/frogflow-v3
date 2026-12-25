import type { SupabaseClient } from "@supabase/supabase-js";
import type { Db } from "@/core/db/client.server";
import type { Row, Vars } from "./engine";

/**
 * Типы схемы builder (migrations/27-1-builder.sql). Описаны руками: сгенерированные
 * core/db-types.ts знают только public.
 */
type TableOf<R, I = Partial<R>> = {
  Row: R;
  Insert: I;
  Update: Partial<R>;
  Relationships: [];
};

export type BuilderDatabase = {
  builder: {
    Tables: {
      versions: TableOf<{
        bot_id: string;
        version: number;
        spec: unknown;
        created_at: string;
        created_by: string | null;
      }>;
      conversations: TableOf<{
        bot_id: string;
        chat_id: string;
        lang: string;
        waiting: string | null;
        mode: "bot" | "operator";
        vars: Vars;
        rev: number;
        updated_at: string;
      }>;
      records: TableOf<{
        id: number;
        bot_id: string;
        table_key: string;
        data: Row;
        ref: string | null;
        created_at: string;
      }>;
      claims: TableOf<{ bot_id: string; key: string; owner: string; created_at: string }>;
      seqs: TableOf<{ bot_id: string; name: string; value: number }>;
      jobs: TableOf<{ bot_id: string; key: string; chat_id: string; step: string; at: string }>;
    };
    Views: Record<string, never>;
    Functions: {
      commit_event: {
        Args: {
          p_chat: string;
          p_expected: number | null;
          p_conv: unknown;
          p_rows: unknown;
          p_updates: unknown;
          p_jobs: unknown;
        };
        Returns: boolean;
      };
      claim_key: { Args: { p_key: string; p_owner: string }; Returns: string };
      claimed_keys: { Args: { p_prefix: string }; Returns: string[] };
      next_seq: { Args: { p_name: string }; Returns: number };
      publish: { Args: { p_bot: string; p_spec: unknown; p_by: string | null }; Returns: number };
    };
  };
};

/** Та же связь с базой, но в схеме конструктора. Права и RLS остаются от переданного ключа. */
export function builderDb(db: Db) {
  return (db as unknown as SupabaseClient<BuilderDatabase, "builder">).schema("builder");
}
