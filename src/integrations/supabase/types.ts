export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      ai_results: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          kind: string
          lang: string
          model: string | null
          paper_id: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          kind: string
          lang?: string
          model?: string | null
          paper_id: string
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          kind?: string
          lang?: string
          model?: string | null
          paper_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_results_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["paper_id"]
          },
        ]
      }
      papers: {
        Row: {
          abstract: string | null
          abstract_source: string | null
          citation_count: number
          doi: string | null
          fetched_at: string
          fields_of_study: string[] | null
          is_sample: boolean
          paper_id: string
          source: string
          title: string
          url: string | null
          venue: string | null
          year: number | null
        }
        ComputedFields: never
        Insert: {
          abstract?: string | null
          abstract_source?: string | null
          citation_count?: number
          doi?: string | null
          fetched_at?: string
          fields_of_study?: string[] | null
          is_sample?: boolean
          paper_id: string
          source?: string
          title: string
          url?: string | null
          venue?: string | null
          year?: number | null
        }
        Update: {
          abstract?: string | null
          abstract_source?: string | null
          citation_count?: number
          doi?: string | null
          fetched_at?: string
          fields_of_study?: string[] | null
          is_sample?: boolean
          paper_id?: string
          source?: string
          title?: string
          url?: string | null
          venue?: string | null
          year?: number | null
        }
        Relationships: []
      }
      patents: {
        Row: {
          application_date: string | null
          application_no: string | null
          author_id: string
          created_at: string
          id: number
          is_sample: boolean
          kipris_url: string | null
          source: string
          status: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          application_date?: string | null
          application_no?: string | null
          author_id: string
          created_at?: string
          id?: never
          is_sample?: boolean
          kipris_url?: string | null
          source?: string
          status?: string | null
          title: string
        }
        Update: {
          application_date?: string | null
          application_no?: string | null
          author_id?: string
          created_at?: string
          id?: never
          is_sample?: boolean
          kipris_url?: string | null
          source?: string
          status?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "patents_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "professors"
            referencedColumns: ["author_id"]
          },
        ]
      }
      professor_papers: {
        Row: {
          author_id: string
          paper_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          paper_id: string
        }
        Update: {
          author_id?: string
          paper_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professor_papers_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "professors"
            referencedColumns: ["author_id"]
          },
          {
            foreignKeyName: "professor_papers_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["paper_id"]
          },
        ]
      }
      professors: {
        Row: {
          affiliation: string | null
          author_id: string
          citation_count: number
          created_at: string
          fetched_at: string
          h_index: number
          homepage_url: string | null
          is_sample: boolean
          name: string
          name_ko: string | null
          paper_count: number
          source: string
        }
        ComputedFields: never
        Insert: {
          affiliation?: string | null
          author_id: string
          citation_count?: number
          created_at?: string
          fetched_at?: string
          h_index?: number
          homepage_url?: string | null
          is_sample?: boolean
          name: string
          name_ko?: string | null
          paper_count?: number
          source?: string
        }
        Update: {
          affiliation?: string | null
          author_id?: string
          citation_count?: number
          created_at?: string
          fetched_at?: string
          h_index?: number
          homepage_url?: string | null
          is_sample?: boolean
          name?: string
          name_ko?: string | null
          paper_count?: number
          source?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          agency: string | null
          author_id: string
          budget_krw: number | null
          created_at: string
          end_date: string
          id: number
          is_sample: boolean
          ntis_url: string | null
          project_type: string
          source: string
          start_date: string
          title: string
        }
        ComputedFields: never
        Insert: {
          agency?: string | null
          author_id: string
          budget_krw?: number | null
          created_at?: string
          end_date: string
          id?: never
          is_sample?: boolean
          ntis_url?: string | null
          project_type: string
          source?: string
          start_date: string
          title: string
        }
        Update: {
          agency?: string | null
          author_id?: string
          budget_krw?: number | null
          created_at?: string
          end_date?: string
          id?: never
          is_sample?: boolean
          ntis_url?: string | null
          project_type?: string
          source?: string
          start_date?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "professors"
            referencedColumns: ["author_id"]
          },
        ]
      }
    }
    Views: {
      professor_papers_by_year: {
        Row: {
          author_id: string | null
          paper_count: number | null
          year: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "professor_papers_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "professors"
            referencedColumns: ["author_id"]
          },
        ]
      }
    }
    Functions: {
      professor_stats: {
        Args: { p_author_ids: string[]; p_from_year: number; p_to_year: number }
        Returns: {
          active_project_count: number
          author_id: string
          citation_sum: number
          latest_project_end: number
          paper_count: number
          patent_count: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
