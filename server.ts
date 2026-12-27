import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { CORE_REGULATIONS } from './src/data/regulations.ts';
import type {
  RegulationItem,
  OcrClause,
  KnowledgeGraph,
  RagRetrievalResult,
} from './src/types/compliance.ts';

const app = express();

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const matched = process.argv.find((arg) => arg.startsWith(prefix));
  return matched ? matched.slice(prefix.length) : undefined;
}

const cliPort = getArgValue('--port');
const cliHost = getArgValue('--host');
const PORT = Number(cliPort || (process.env.NODE_ENV === 'production' ? process.env.PORT : undefined) || 3000);
const HOST = cliHost || '0.0.0.0';

app.use(express.json({ limit: '25mb' }));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('未检测到 GEMINI_API_KEY 环境变量，请在 Settings > Secrets 中配置密钥后重试。');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// In-memory custom regulations appended by user (synced with client localStorage)
const customRegulations = new Map<string, RegulationItem>();
// Cache regulation embeddings by id -> vector
const regulationEmbeddingCache = new Map<string, number[]>();

function getAllRegulations(extraRegs?: RegulationItem[]): RegulationItem[] {
  const merged = new Map<string, RegulationItem>();
  for (const r of CORE_REGULATIONS) merged.set(r.id, r);
  for (const r of customRegulations.values()) merged.set(r.id, r);
  if (Array.isArray(extraRegs)) {
    for (const r of extraRegs) {
      if (r && r.id && r.content) merged.set(r.id, r);
    }
  }
  return Array.from(merged.values());
}

function regulationToText(reg: RegulationItem): string {
  return `${reg.lawName} ${reg.shortName} ${reg.article} ${reg.category} ${reg.keywords.join(' ')} ${reg.content} ${reg.thresholdRule}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function tokenizeChineseAndTerms(text: string): string[] {
  const lower = text.toLowerCase();
  const words = lower.match(/[a-z0-9.]+|[\u4e00-\u9fa5]{2,}/g) || [];
  const bigrams: string[] = [];
  const hanOnly = lower.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let i = 0; i < hanOnly.length - 1; i++) {
    bigrams.push(hanOnly.slice(i, i + 2));
  }
  return [...words, ...bigrams];
}

function computeLexicalScore(query: string, reg: RegulationItem): { score: number; matched: string[] } {
  const qLower = query.toLowerCase();
  const matched = new Set<string>();
  let raw = 0;

  // Direct keyword hits carry strong weight
  for (const kw of reg.keywords) {
    if (qLower.includes(kw.toLowerCase())) {
      raw += 2.6;
      matched.add(kw);
    } else {
      // Partial Chinese overlap inside keyword
      const kwChars = kw.match(/[\u4e00-\u9fa5]{2}/g) || [];
      for (const bi of kwChars) {
        if (qLower.includes(bi)) {
          raw += 0.55;
          matched.add(kw);
        }
      }
    }
  }

  if (qLower.includes(reg.shortName.toLowerCase()) || qLower.includes(reg.article.toLowerCase())) {
    raw += 3.0;
    matched.add(reg.shortName);
  }
  if (qLower.includes(reg.category.toLowerCase())) {
    raw += 1.2;
    matched.add(reg.category);
  }

  // Bigram overlap against regulation text
  const qTokens = new Set(tokenizeChineseAndTerms(query));
  const regTextLower = regulationToText(reg).toLowerCase();
  let bigramHits = 0;
  for (const tok of qTokens) {
    if (tok.length >= 2 && regTextLower.includes(tok)) {
      bigramHits += 1;
      if (tok.length >= 2 && /[\u4e00-\u9fa5]/.test(tok) && matched.size < 6) {
        matched.add(tok);
      }
    }
  }
  raw += Math.min(bigramHits * 0.25, 3.0);

  // Squash to [0, 1]
  const score = Math.min(1, raw / 7.5);
  return { score: Number(score.toFixed(4)), matched: Array.from(matched).slice(0, 6) };
}

async function performHybridRetrieval(
  query: string,
  topK: number,
  mode: 'hybrid' | 'lexical',
  regulations: RegulationItem[]
): Promise<{ results: RagRetrievalResult[]; effectiveMode: 'hybrid' | 'lexical'; embeddingNote?: string }> {
  const safeTopK = Math.max(1, Math.min(topK || 6, 15));
  let queryVec: number[] | null = null;
  let effectiveMode: 'hybrid' | 'lexical' = mode;
  let embeddingNote: string | undefined;

  if (mode === 'hybrid') {
    const ai = getAiClient();
    const missingRegs = regulations.filter((r) => !regulationEmbeddingCache.has(r.id));

    if (missingRegs.length > 0) {
      const regTexts = missingRegs.map((r) => regulationToText(r));
      const regEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: regTexts,
      });
      const embeddings = regEmbedRes.embeddings ?? [];
      missingRegs.forEach((reg, idx) => {
        const vals = embeddings[idx]?.values;
        if (Array.isArray(vals) && vals.length > 0) {
          regulationEmbeddingCache.set(reg.id, vals);
        }
      });
    }

    const qEmbedRes = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: [query],
    });
    const qVals = qEmbedRes.embeddings?.[0]?.values;
    if (Array.isArray(qVals) && qVals.length > 0) {
      queryVec = qVals;
    } else {
      throw new Error('语义向量接口未返回有效 Embedding 数据。');
    }
  }

  const scored: RagRetrievalResult[] = regulations.map((reg) => {
    const lex = computeLexicalScore(query, reg);
    let vecScore = 0;
    if (effectiveMode === 'hybrid' && queryVec) {
      const regVec = regulationEmbeddingCache.get(reg.id);
      if (regVec) {
        const rawCos = cosineSimilarity(queryVec, regVec);
        // Normalize typical cosine range cleanly for UI readability
        vecScore = Math.max(0, Math.min(1, Number(rawCos.toFixed(4))));
      }
    }
    const hybridScore =
      effectiveMode === 'hybrid'
        ? Number((0.68 * vecScore + 0.32 * lex.score).toFixed(4))
        : lex.score;

    return {
      regulation: reg,
      vectorScore: vecScore,
      lexicalScore: lex.score,
      hybridScore,
      matchedTerms: lex.matched,
      modeUsed: effectiveMode,
    };
  });

  scored.sort((a, b) => b.hybridScore - a.hybridScore);
  return {
    results: scored.slice(0, safeTopK),
    effectiveMode,
    embeddingNote,
  };
}

function parseJsonResponse<T>(rawText: string | undefined, fallbackMsg: string): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error(fallbackMsg);
  }
  return JSON.parse(cleaned) as T;
}

function extractApiError(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string };
  const msg = e?.message || String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || e?.status === 403) {
    return {
      status: 403,
      message: 'API 密钥无效或权限不足，请在 Settings > Secrets 中检查您的 GEMINI_API_KEY 配置。',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || e?.status === 429) {
    return {
      status: 429,
      message: '当前调用频次或额度已达上限，请稍后再试或在 Settings > Secrets 中切换已开通计费的密钥。',
    };
  }
  return {
    status: e?.status && e.status >= 400 && e.status < 600 ? e.status : 500,
    message: msg,
  };
}

// ---------- Health & Regulations ----------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    regulationCount: getAllRegulations().length,
  });
});

app.get('/api/regulations', (_req, res) => {
  res.json({ regulations: getAllRegulations() });
});

app.post('/api/regulations', (req, res) => {
  const item = req.body as RegulationItem;
  if (!item?.lawName || !item?.article || !item?.content) {
    res.status(400).json({ error: '法规名称、条款编号与正文内容均为必填项。' });
    return;
  }
  const id = item.id || `REG-CUSTOM-${Date.now()}`;
  const saved: RegulationItem = {
    ...item,
    id,
    shortName: item.shortName || item.lawName.slice(0, 12),
    authority: item.authority || '内部合规制度',
    effectiveDate: item.effectiveDate || new Date().toISOString().slice(0, 10),
    category: item.category || '其他',
    keywords: Array.isArray(item.keywords) && item.keywords.length > 0 ? item.keywords : [item.category || '合规'],
    thresholdRule: item.thresholdRule || '遵循条款正文要求',
    remediationGuide: item.remediationGuide || '请参照条款内容修订合同',
    riskWeight: item.riskWeight || 'medium',
    isCustom: true,
  };
  customRegulations.set(id, saved);
  regulationEmbeddingCache.delete(id);
  res.json({ regulation: saved });
});

// ---------- 1. Multimodal OCR & Layout Clause Extraction ----------
app.post('/api/ocr/extract', async (req, res) => {
  try {
    const { base64Data, mimeType, rawText, fileName } = req.body as {
      base64Data?: string;
      mimeType?: string;
      rawText?: string;
      fileName?: string;
    };

    if (!base64Data && !rawText?.trim()) {
      res.status(400).json({ error: '请上传合同图片/PDF扫描件或粘贴合同文本。' });
      return;
    }

    const ai = getAiClient();
    const systemInstruction = `你是金融法律文档 OCR 版面解析专家。请精准识别并拆分金融合同中的每一个独立条款，抽取合同标题、编号、类别、相对方、总金额及关键实体（金额、利率/费率、期限/日期），并为每个条款估算在页面中的归一化边界框 bbox (x, y, w, h 均为 0-100 的数字)。所有文字必须忠实于原文，不得编造或遗漏关键风险表述。`;

    const promptText = `请对以下金融合同（文件名：${fileName || '未命名合同'}）执行版面识别与结构化条款解析，返回严格 JSON 对象。若为多条款文本，请按第一条、第二条……顺序切分并合理估算垂直分布的 bbox 坐标（确保互不重叠且在 0-100 范围内）。`;

    const inputContent: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    if (base64Data && mimeType) {
      const pureBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      if (mimeType === 'application/pdf') {
        inputContent.push({
          type: 'document',
          mime_type: 'application/pdf',
          data: pureBase64,
        });
      } else {
        inputContent.push({
          type: 'image',
          mime_type: mimeType,
          data: pureBase64,
        });
      }
      inputContent.push({ type: 'text', text: promptText });
    } else {
      inputContent.push({
        type: 'text',
        text: `${promptText}\n\n合同原文：\n${rawText}`,
      });
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: inputContent,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '合同完整标题' },
            contractCode: { type: 'string', description: '合同编号，无则留空' },
            category: {
              type: 'string',
              enum: ['借款担保', '银团贷款', '资产管理', '融资租赁', '保理授信', '其他金融合同'],
            },
            counterparty: { type: 'string', description: '主要借款人/管理人/相对方名称' },
            principalAmount: { type: 'string', description: '合同本金或总金额，如 ¥2,000,000.00' },
            pageCount: { type: 'integer', description: '识别页数，至少为 1' },
            clauses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  clauseNumber: { type: 'string', description: '如 第一条' },
                  title: { type: 'string', description: '条款简称' },
                  clauseType: { type: 'string', description: '如 利率与收费、担保条款、隐私与催收' },
                  page: { type: 'integer' },
                  bbox: {
                    type: 'object',
                    properties: {
                      x: { type: 'number' },
                      y: { type: 'number' },
                      w: { type: 'number' },
                      h: { type: 'number' },
                    },
                    required: ['x', 'y', 'w', 'h'],
                  },
                  text: { type: 'string', description: '逐字识别出的条款原文' },
                  confidence: { type: 'number', description: '0 到 1 之间置信度' },
                  extractedAmounts: { type: 'array', items: { type: 'string' } },
                  extractedRates: { type: 'array', items: { type: 'string' } },
                  extractedDates: { type: 'array', items: { type: 'string' } },
                },
                required: ['id', 'clauseNumber', 'title', 'clauseType', 'page', 'bbox', 'text', 'confidence'],
              },
            },
          },
          required: ['title', 'category', 'counterparty', 'principalAmount', 'pageCount', 'clauses'],
        },
      },
    });

    const parsed = parseJsonResponse<{
      title: string;
      contractCode?: string;
      category: string;
      counterparty: string;
      principalAmount: string;
      pageCount: number;
      clauses: OcrClause[];
    }>(interaction.output_text, 'OCR 解析未返回有效结构化结果。');

    const avgConfidence =
      parsed.clauses.length > 0
        ? parsed.clauses.reduce((acc, c) => acc + (c.confidence || 0.94), 0) / parsed.clauses.length
        : 0;

    res.json({
      ...parsed,
      contractCode: parsed.contractCode || `DOC-${Date.now().toString().slice(-6)}`,
      ocrAvgConfidence: Number(avgConfidence.toFixed(3)),
    });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// ---------- 2. Knowledge Graph Extraction ----------
app.post('/api/kg/extract', async (req, res) => {
  try {
    const { title, clauses } = req.body as {
      title: string;
      clauses: OcrClause[];
    };

    if (!Array.isArray(clauses) || clauses.length === 0) {
      res.status(400).json({ error: '缺少可供图谱抽取的合同条款内容。' });
      return;
    }

    const ai = getAiClient();
    const clauseDigest = clauses
      .map((c) => `[${c.id}] ${c.clauseNumber} ${c.title}：${c.text}`)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        '你是金融法律知识图谱构建专家。请从给定合同条款中抽取关键实体节点（PARTY/ASSET/CLAUSE/AMOUNT/DATE/OBLIGATION/REGULATION/RISK）与有向语义关系三元组（edges）。节点控制在 8-16 个之间，确保关系链能清晰揭示主体、金额/利率、担保物、潜在风险节点与相关法律法规之间的合规传导路径。',
      input: `合同标题：${title}\n\n条款内容：\n${clauseDigest}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: '一句简明的知识图谱结构与核心风险路径概括' },
            nodes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string', description: '简短清晰的中文实体名称，不超过16字' },
                  type: {
                    type: 'string',
                    enum: ['PARTY', 'ASSET', 'CLAUSE', 'AMOUNT', 'DATE', 'OBLIGATION', 'REGULATION', 'RISK'],
                  },
                  clauseId: { type: 'string', description: '对应来源条款 id' },
                  riskLevel: { type: 'string', enum: ['high', 'medium', 'low', 'compliant'] },
                },
                required: ['id', 'label', 'type'],
              },
            },
            edges: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  source: { type: 'string' },
                  target: { type: 'string' },
                  label: { type: 'string', description: '简短中文谓语关系，如 授信、提供抵押、触发上限、违反法规' },
                  evidenceClauseId: { type: 'string' },
                  riskLevel: { type: 'string', enum: ['high', 'medium', 'low', 'compliant'] },
                },
                required: ['id', 'source', 'target', 'label'],
              },
            },
          },
          required: ['summary', 'nodes', 'edges'],
        },
      },
    });

    const graph = parseJsonResponse<KnowledgeGraph>(
      interaction.output_text,
      '知识图谱抽取未返回有效 JSON 结果。'
    );

    // Filter out dangling edges referencing non-existent nodes
    const validIds = new Set(graph.nodes.map((n) => n.id));
    graph.edges = graph.edges.filter((e) => validIds.has(e.source) && validIds.has(e.target));

    res.json({ knowledgeGraph: graph });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// ---------- 3. Hybrid RAG Regulatory Retrieval ----------
app.post('/api/rag/retrieve', async (req, res) => {
  try {
    const { query, topK = 6, mode = 'hybrid', extraRegulations } = req.body as {
      query: string;
      topK?: number;
      mode?: 'hybrid' | 'lexical';
      extraRegulations?: RegulationItem[];
    };

    if (!query?.trim()) {
      res.status(400).json({ error: '请输入需要检索的合同条款或法规查询词。' });
      return;
    }

    const allRegs = getAllRegulations(extraRegulations);
    const retrieval = await performHybridRetrieval(query, topK, mode, allRegs);
    res.json(retrieval);
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// ---------- 4. Full Compliance Review (OCR + KG + RAG) ----------
app.post('/api/compliance/review', async (req, res) => {
  try {
    const { title, clauses, knowledgeGraph, extraRegulations } = req.body as {
      title: string;
      clauses: OcrClause[];
      knowledgeGraph?: KnowledgeGraph;
      extraRegulations?: RegulationItem[];
    };

    if (!Array.isArray(clauses) || clauses.length === 0) {
      res.status(400).json({ error: '请先完成 OCR 条款提取后再启动合规审查。' });
      return;
    }

    const allRegs = getAllRegulations(extraRegulations);
    const combinedQuery = `${title} ${clauses.map((c) => `${c.title} ${c.text}`).join(' ')}`;

    // Retrieve top regulatory evidence via hybrid RAG (falls back to lexical only if explicitly unavailable? No: run real hybrid first, surface error if key missing)
    const { results: ragHits } = await performHybridRetrieval(combinedQuery, 10, 'hybrid', allRegs);

    const regContext = ragHits
      .map(
        (h) =>
          `[${h.regulation.id}] 《${h.regulation.shortName}》${h.regulation.article}（相关性 ${(
            h.hybridScore * 100
          ).toFixed(1)}%）\n条文：${h.regulation.content}\n红线阈值：${h.regulation.thresholdRule}`
      )
      .join('\n\n');

    const kgContext = knowledgeGraph?.edges?.length
      ? knowledgeGraph.edges
          .map((e) => {
            const s = knowledgeGraph.nodes.find((n) => n.id === e.source)?.label || e.source;
            const t = knowledgeGraph.nodes.find((n) => n.id === e.target)?.label || e.target;
            return `${s} --[${e.label}]--> ${t}`;
          })
          .join('\n')
      : '暂无图谱三元组';

    const clauseContext = clauses
      .map((c) => `[${c.id}] ${c.clauseNumber}《${c.title}》\n${c.text}`)
      .join('\n\n');

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      generation_config: { thinking_level: 'medium' },
      system_instruction:
        '你是资深中国金融合规审查官。你必须严格依据提供的【检索法规依据】和【知识图谱关系路径】，逐条审查【合同条款】，输出专业、审慎、可落地的合规审查报告。不得杜撰不存在的法规编号，每条风险发现必须明确引用原文片段、法规ID、法规条款、知识图谱传导路径及可直接替换使用的红线修订文本。',
      input: `合同名称：${title}

【待审查合同条款】
${clauseContext}

【知识图谱关系三元组】
${kgContext}

【RAG 检索命中的法规证据库】
${regContext}

请输出严格符合 JSON Schema 的完整合规审查报告。`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overallScore: { type: 'integer', description: '0 到 100 综合合规评分' },
            riskLevel: { type: 'string', enum: ['high', 'medium', 'low', 'compliant'] },
            executiveSummary: { type: 'string', description: '3-4句高密度合规审查总结' },
            categoryScores: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  score: { type: 'integer' },
                  issueCount: { type: 'integer' },
                },
                required: ['category', 'score', 'issueCount'],
              },
            },
            findings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  clauseId: { type: 'string' },
                  clauseNumber: { type: 'string' },
                  issueTitle: { type: 'string' },
                  severity: { type: 'string', enum: ['high', 'medium', 'low', 'compliant'] },
                  category: { type: 'string' },
                  originalText: { type: 'string' },
                  regulationId: { type: 'string' },
                  regulationCitation: { type: 'string' },
                  evidenceExcerpt: { type: 'string' },
                  kgPath: { type: 'array', items: { type: 'string' } },
                  analysis: { type: 'string' },
                  suggestedRevision: { type: 'string' },
                  confidence: { type: 'number' },
                },
                required: [
                  'id',
                  'clauseId',
                  'clauseNumber',
                  'issueTitle',
                  'severity',
                  'category',
                  'originalText',
                  'regulationId',
                  'regulationCitation',
                  'evidenceExcerpt',
                  'kgPath',
                  'analysis',
                  'suggestedRevision',
                  'confidence',
                ],
              },
            },
            missingClauses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  severity: { type: 'string', enum: ['high', 'medium', 'low', 'compliant'] },
                  regulationCitation: { type: 'string' },
                  reason: { type: 'string' },
                  recommendedText: { type: 'string' },
                },
                required: ['id', 'title', 'severity', 'regulationCitation', 'reason', 'recommendedText'],
              },
            },
          },
          required: ['overallScore', 'riskLevel', 'executiveSummary', 'categoryScores', 'findings', 'missingClauses'],
        },
      },
    });

    const report = parseJsonResponse<{
      overallScore: number;
      riskLevel: 'high' | 'medium' | 'low' | 'compliant';
      executiveSummary: string;
      categoryScores: Array<{ category: string; score: number; issueCount: number }>;
      findings: unknown[];
      missingClauses: unknown[];
    }>(interaction.output_text, '合规审查接口未返回有效报告。');

    res.json({
      complianceReport: {
        ...report,
        reviewedAt: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
        ragReferencesCount: ragHits.length,
        kgNodesCount: knowledgeGraph?.nodes?.length || 0,
        kgEdgesCount: knowledgeGraph?.edges?.length || 0,
      },
      ragHits,
    });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// ---------- 5. RAG Grounded Legal Q&A ----------
app.post('/api/rag/chat', async (req, res) => {
  try {
    const { question, contractTitle, clauses, extraRegulations } = req.body as {
      question: string;
      contractTitle?: string;
      clauses?: OcrClause[];
      extraRegulations?: RegulationItem[];
    };

    if (!question?.trim()) {
      res.status(400).json({ error: '请输入合规咨询问题。' });
      return;
    }

    const allRegs = getAllRegulations(extraRegulations);
    const { results: ragHits } = await performHybridRetrieval(question, 5, 'hybrid', allRegs);

    const regText = ragHits
      .map(
        (h) =>
          `《${h.regulation.shortName}》${h.regulation.article}：${h.regulation.content}\n合规标准：${h.regulation.thresholdRule}`
      )
      .join('\n\n');

    const clauseText = Array.isArray(clauses)
      ? clauses.map((c) => `${c.clauseNumber}（${c.title}）：${c.text}`).join('\n')
      : '';

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        '你是金融合规审查系统中的 RAG 法规问答助手。请严格结合提供的法规检索结果与当前合同条款进行简洁、准确、条理清晰的中文解答，并在回答结尾标注所引用的核心法规名称与条款号。严禁编造不存在的法条。',
      input: `用户问题：${question}

【当前审查合同】${contractTitle || '未指定合同'}
${clauseText || '无关联条款上下文'}

【RAG 检索命中的法规依据】
${regText}`,
      store: false,
    });

    res.json({
      answer: interaction.output_text || '暂未生成有效解答，请重试。',
      citations: ragHits.slice(0, 4).map((h) => ({
        regulationCitation: `《${h.regulation.shortName}》${h.regulation.article}`,
        score: h.hybridScore,
      })),
    });
  } catch (err) {
    const info = extractApiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// ---------- Vite / Static Serving ----------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`契审通合规审查服务已启动: http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('服务启动失败:', err);
  process.exit(1);
});
