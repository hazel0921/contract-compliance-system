import { useMemo, useState } from 'react';
import {
  Download,
  Printer,
  RefreshCw,
  Loader2,
  Copy,
  Check,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowRight,
  FileSearch,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import type {
  ActiveTab,
  ContractDocument,
  RegulationItem,
  RiskLevel,
} from '../types/compliance.ts';
import { RISK_META, getScoreColor, formatPercent } from './shared.ts';

interface ReportViewProps {
  contract: ContractDocument;
  extraRegulations: RegulationItem[];
  onUpdateContract: (updated: ContractDocument) => void;
  onJumpToClause: (clauseId: string, tab: ActiveTab) => void;
}

export function ReportView({
  contract,
  extraRegulations,
  onUpdateContract,
  onJumpToClause,
}: ReportViewProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | RiskLevel>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { complianceReport: report } = contract;
  const riskMeta = RISK_META[report.riskLevel];

  const filteredFindings = useMemo(() => {
    if (severityFilter === 'all') return report.findings;
    return report.findings.filter((f) => f.severity === severityFilter);
  }, [report.findings, severityFilter]);

  const counts = useMemo(
    () => ({
      high: report.findings.filter((f) => f.severity === 'high').length,
      medium: report.findings.filter((f) => f.severity === 'medium').length,
      low: report.findings.filter((f) => f.severity === 'low').length,
    }),
    [report.findings]
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const handleRerunReview = async () => {
    setIsReviewing(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/compliance/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: contract.title,
          clauses: contract.clauses,
          knowledgeGraph: contract.knowledgeGraph,
          extraRegulations,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '重新生成审查报告失败');

      const nextReport = json.complianceReport;
      onUpdateContract({
        ...contract,
        complianceReport: nextReport,
        status:
          nextReport.riskLevel === 'high'
            ? '需整改'
            : nextReport.riskLevel === 'medium'
            ? '待复核'
            : '已完成',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '合规审查调用失败');
    } finally {
      setIsReviewing(false);
    }
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [
      `# 金融合同合规审查报告：${contract.title}`,
      '',
      `- 合同编号：${contract.contractCode}`,
      `- 合同类型：${contract.category}`,
      `- 相对方：${contract.counterparty}`,
      `- 涉及金额：${contract.principalAmount}`,
      `- 审查时间：${report.reviewedAt}`,
      `- 综合合规评分：${report.overallScore} / 100（${RISK_META[report.riskLevel].label}）`,
      `- 溯源依据：OCR ${contract.clauses.length} 段 · 知识图谱 ${report.kgNodesCount} 节点 / ${report.kgEdgesCount} 关系 · RAG 法规 ${report.ragReferencesCount} 条`,
      '',
      '## 一、审查结论摘要',
      report.executiveSummary,
      '',
      '## 二、具体风险发现与红线修订建议',
      ...report.findings.flatMap((f, idx) => [
        `### ${idx + 1}. [${RISK_META[f.severity].label}] ${f.issueTitle}（${f.clauseNumber}）`,
        `- **合规类别**：${f.category}`,
        `- **引用法规**：${f.regulationCitation}`,
        `- **图谱路径**：${f.kgPath.join(' → ')}`,
        `- **合同原文**：${f.originalText}`,
        `- **风险分析**：${f.analysis}`,
        `- **建议修订**：${f.suggestedRevision}`,
        '',
      ]),
      '## 三、缺失法定/必备条款',
      ...report.missingClauses.map(
        (m, idx) =>
          `${idx + 1}. **${m.title}**（${RISK_META[m.severity].label} · ${m.regulationCitation}）\n   - 原因：${m.reason}\n   - 推荐补充：${m.recommendedText}`
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${contract.contractCode}_合规审查报告.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header Action Bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
            <span className="font-mono">{contract.contractCode}</span>
            <span aria-hidden="true">·</span>
            <span>{contract.category}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{contract.principalAmount}</span>
            <span aria-hidden="true">·</span>
            <span>审查于 {report.reviewedAt}</span>
          </div>
          <h1 className="text-xl font-semibold text-[#0F172A]">{contract.title}</h1>
          <p className="text-sm leading-relaxed text-[#334155]">{report.executiveSummary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            onClick={handleRerunReview}
            disabled={isReviewing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#E2E8F0] rounded-md text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isReviewing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            重新生成审查
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#E2E8F0] rounded-md text-[#334155] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            打印 / PDF
          </button>
          <button
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            导出报告 (.md)
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
          {errorMsg}
        </div>
      )}

      {/* Score & Dimension Breakdown Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-[#64748B]">综合合规审查评分</p>
            <div className="mt-3 flex items-baseline gap-2.5">
              <span
                className="text-5xl font-semibold font-mono tabular-nums"
                style={{ color: getScoreColor(report.overallScore) }}
              >
                {report.overallScore}
              </span>
              <span className="text-sm text-[#64748B]">/ 100</span>
            </div>
            <div
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium"
              style={{ color: riskMeta.color }}
            >
              {report.riskLevel === 'high' ? (
                <AlertTriangle className="w-4 h-4" />
              ) : report.riskLevel === 'compliant' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Clock className="w-4 h-4" />
              )}
              整体判定：{riskMeta.label}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#E2E8F0] grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-lg font-mono font-semibold tabular-nums text-[#B91C1C]">
                {counts.high}
              </p>
              <p className="text-[11px] text-[#64748B]">高风险</p>
            </div>
            <div>
              <p className="text-lg font-mono font-semibold tabular-nums text-[#B45309]">
                {counts.medium}
              </p>
              <p className="text-[11px] text-[#64748B]">中风险</p>
            </div>
            <div>
              <p className="text-lg font-mono font-semibold tabular-nums text-[#1D4ED8]">
                {report.missingClauses.length}
              </p>
              <p className="text-[11px] text-[#64748B]">缺失条款</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">各合规维度评分</h2>
            <span className="text-xs text-[#64748B]">
              关联 RAG 法规 <span className="font-mono tabular-nums text-[#0F172A]">{report.ragReferencesCount}</span> 条 · 图谱关系 <span className="font-mono tabular-nums text-[#0F172A]">{report.kgEdgesCount}</span> 条
            </span>
          </div>
          <div className="h-[195px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.categoryScores} margin={{ left: -12, right: 12, top: 8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 11.5, fill: '#334155' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(val) => [`${val} 分`, '维度评分']}
                  contentStyle={{ borderColor: '#E2E8F0', fontSize: 12, borderRadius: 6 }}
                />
                <Bar dataKey="score" radius={[4, 4, 0, 0]} barSize={36}>
                  {report.categoryScores.map((c, idx) => (
                    <Cell key={idx} fill={getScoreColor(c.score)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Findings Section */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-base font-semibold text-[#0F172A]">
            风险发现与红线修订（{filteredFindings.length}）
          </h2>
          <div className="flex items-center gap-1 p-0.5 bg-[#E2E8F0]/70 rounded-md w-fit">
            {(
              [
                { key: 'all', label: '全部' },
                { key: 'high', label: `高风险 (${counts.high})` },
                { key: 'medium', label: `中风险 (${counts.medium})` },
                { key: 'low', label: `低风险 (${counts.low})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setSeverityFilter(tab.key)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  severityFilter === tab.key
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredFindings.map((finding, idx) => {
          const meta = RISK_META[finding.severity];
          return (
            <div
              key={finding.id}
              className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#FAFBFD] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-xs font-mono text-[#64748B] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-xs font-semibold"
                    style={{ color: meta.color }}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {meta.label}
                  </span>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    {finding.issueTitle}
                  </h3>
                </div>

                <div className="flex items-center gap-3 text-xs text-[#64748B] shrink-0">
                  <span>{finding.clauseNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    置信度 {formatPercent(finding.confidence, 0)}
                  </span>
                  <button
                    onClick={() => onJumpToClause(finding.clauseId, 'ocr')}
                    className="inline-flex items-center gap-1 font-medium text-[#1B3B6F] hover:underline cursor-pointer print:hidden"
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    定位原文
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                {/* Regulation Citation & KG Path */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                    <p className="font-medium text-[#1B3B6F]">
                      RAG 法规依据：{finding.regulationCitation}
                    </p>
                    <p className="mt-1 text-[#475569] leading-relaxed">
                      “{finding.evidenceExcerpt}”
                    </p>
                  </div>
                  <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                    <p className="font-medium text-[#0F172A]">知识图谱风险传导路径</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[#334155]">
                      {finding.kgPath.map((step, sIdx) => (
                        <span key={sIdx} className="inline-flex items-center gap-1.5">
                          <span className="font-medium">{step}</span>
                          {sIdx < finding.kgPath.length - 1 && (
                            <ArrowRight className="w-3 h-3 text-[#94A3B8]" />
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Analysis */}
                <p className="text-xs leading-relaxed text-[#334155]">
                  <strong className="font-semibold text-[#0F172A]">合规分析：</strong>
                  {finding.analysis}
                </p>

                {/* Before / After Redline Comparison */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 bg-[#FEF2F2]/60 border border-[#FECACA] rounded-md">
                    <p className="font-medium text-[#B91C1C] mb-1.5">合同原文（存在风险）</p>
                    <p className="leading-relaxed text-[#334155]">{finding.originalText}</p>
                  </div>

                  <div className="p-3.5 bg-[#F0FDF4]/70 border border-[#BBF7D0] rounded-md flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <p className="font-medium text-[#15803D]">建议合规修订表述</p>
                        <button
                          onClick={() => void handleCopy(finding.id, finding.suggestedRevision)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] hover:underline cursor-pointer print:hidden"
                        >
                          {copiedId === finding.id ? (
                            <>
                              <Check className="w-3 h-3" />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              复制修订
                            </>
                          )}
                        </button>
                      </div>
                      <p className="leading-relaxed text-[#1E293B]">{finding.suggestedRevision}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Missing Mandatory Clauses */}
      {report.missingClauses.length > 0 && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#FAFBFD]">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              建议补齐的缺失条款（{report.missingClauses.length}）
            </h2>
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {report.missingClauses.map((mc) => (
              <div key={mc.id} className="p-5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="font-medium"
                      style={{ color: RISK_META[mc.severity].color }}
                    >
                      {RISK_META[mc.severity].label}
                    </span>
                    <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                    <h3 className="text-sm font-semibold text-[#0F172A]">{mc.title}</h3>
                  </div>
                  <span className="text-[#1B3B6F] font-medium">{mc.regulationCitation}</span>
                </div>
                <p className="text-[#475569]">{mc.reason}</p>
                <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded flex items-start justify-between gap-3">
                  <p className="text-[#0F172A] leading-relaxed">{mc.recommendedText}</p>
                  <button
                    onClick={() => void handleCopy(mc.id, mc.recommendedText)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B3B6F] shrink-0 hover:underline cursor-pointer print:hidden"
                  >
                    {copiedId === mc.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedId === mc.id ? '已复制' : '复制'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
