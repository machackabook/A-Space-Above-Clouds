export type KnowledgeCardEvidenceLevel = 'E0' | 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6';

export interface KnowledgeCardSource {
  repository: string;
  path: string;
  record_index: number;
  filename: string;
  sha256: string;
  sha256_scope: 'raw_bytes' | 'extracted_text';
}

export interface KnowledgeCard {
  schema: 'GAIA-KNOWLEDGE-CARD/1';
  card_id: string;
  title: string;
  summary: string;
  card_type: 'archive_source' | 'architecture' | 'implementation' | 'verification_receipt' | 'research' | 'task';
  tags: string[];
  source: KnowledgeCardSource;
  evidence: { level: KnowledgeCardEvidenceLevel; status: string; source_ref: string };
  privacy: 'PRIVATE' | 'INTERNAL' | 'PUBLIC_REDACTED';
  actions: string[];
  executable: false;
  generated_summary: boolean;
}

export interface KnowledgeCardIndex {
  schema: 'GAIA-KNOWLEDGE-CARD-INDEX/1';
  generated_at_utc: string;
  visibility: 'PRIVATE';
  count: number;
  sourceRepository?: string;
  sourceRef?: string;
  sourcePath?: string;
  sourceBlobSha?: string | null;
  cards: KnowledgeCard[];
}
