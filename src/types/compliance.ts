export type RiskLevel = 'high' | 'medium' | 'low' | 'compliant';

export type ContractCategory =
  | '借款担保'
  | '银团贷款'
  | '资产管理'
  | '融资租赁'
  | '保理授信'
  | '其他金融合同';

export type EntityType =
  | 'PARTY'
  | 'ASSET'
  | 'CLAUSE'
  | 'AMOUNT'
  | 'DATE'
  | 'OBLIGATION'
  | 'REGULATION'
  | 'RISK';

export interface NormalizedBBox {
  x: number; // 0..100 percent
  y: number; // 0..100 percent
  w: number; // 0..100 percent
  h: number; // 0..100 percent
}

export interface OcrClause {
  id: string;
  clauseNumber: string;
  title: string;
  clauseType: string;
  page: number;
  bbox: NormalizedBBox;
  text: string;
  confidence: number; // 0..1
  extractedAmounts?: string[];
  extractedRates?: string[];
  extractedDates?: string[];
}

export interface KgNode {
  id: string;
  label: string;
  type: EntityType;
  properties?: Record<string, string>;
  clauseId?: string;
  riskLevel?: RiskLevel;
  // Optional client layout coordinates
  x?: number;
  y?: number;
}

export interface KgEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  evidenceClauseId?: string;
  riskLevel?: RiskLevel;
}

export interface KnowledgeGraph {
  nodes: KgNode[];
  edges: KgEdge[];
  summary?: string;
}

export interface RegulationItem {
  id: string;
  lawName: string;
  shortName: string;
  article: string;
  authority: string;
  effectiveDate: string;
  category: string;
  keywords: string[];
  content: string;
  thresholdRule: string;
  remediationGuide: string;
  riskWeight: RiskLevel;
  isCustom?: boolean;
}

export interface RagRetrievalResult {
  regulation: RegulationItem;
  vectorScore: number;
  lexicalScore: number;
  hybridScore: number;
  matchedTerms: string[];
  modeUsed: 'hybrid' | 'lexical';
}

export interface ComplianceFinding {
  id: string;
  clauseId: string;
  clauseNumber: string;
  issueTitle: string;
  severity: RiskLevel;
  category: string;
  originalText: string;
  regulationId: string;
  regulationCitation: string;
  evidenceExcerpt: string;
  kgPath: string[];
  analysis: string;
  suggestedRevision: string;
  confidence: number;
}

export interface MissingClauseItem {
  id: string;
  title: string;
  severity: RiskLevel;
  regulationCitation: string;
  reason: string;
  recommendedText: string;
}

export interface ComplianceReport {
  overallScore: number;
  riskLevel: RiskLevel;
  executiveSummary: string;
  reviewedAt: string;
  findings: ComplianceFinding[];
  missingClauses: MissingClauseItem[];
  categoryScores: Array<{
    category: string;
    score: number;
    issueCount: number;
  }>;
  ragReferencesCount: number;
  kgNodesCount: number;
  kgEdgesCount: number;
}

export interface ContractDocument {
  id: string;
  title: string;
  contractCode: string;
  category: ContractCategory;
  counterparty: string;
  principalAmount: string;
  uploadedAt: string;
  sourceType: 'sample' | 'image' | 'pdf' | 'text';
  fileName: string;
  pageCount: number;
  imageDataUrl?: string; // Data URL for uploaded image or PDF preview
  rawMimeType?: string;
  rawText?: string;
  ocrStatus: 'pending' | 'processing' | 'done' | 'error';
  ocrAvgConfidence: number;
  clauses: OcrClause[];
  knowledgeGraph: KnowledgeGraph;
  complianceReport: ComplianceReport;
  status: '已完成' | '待复核' | '需整改' | '解析中';
  isUserUploaded?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Array<{
    regulationCitation: string;
    clauseRef?: string;
  }>;
  timestamp: string;
}

export type ActiveTab =
  | 'overview'
  | 'ocr'
  | 'kg'
  | 'rag'
  | 'report'
  | 'kb';
