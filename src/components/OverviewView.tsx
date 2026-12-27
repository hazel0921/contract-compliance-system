import { useMemo, useState } from 'react';
import {
  ArrowRight,
  FileSearch,
  Network,
  BookOpenCheck,
  Search,
  Trash2,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Clock,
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
import type { ActiveTab, ContractDocument } from '../types/compliance.ts';
import { RISK_META, getScoreColor, formatPercent } from './shared.ts';

interface OverviewViewProps {
  contracts: ContractDocument[];
  selectedContractId: string;
  regulationCount: number;
  onSelectContract: (id: string, targetTab?: ActiveTab) => void;
  onDeleteContract: (id: string) => void;
  onOpenUpload: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
}

export function OverviewView({
  contracts,
  selectedContractId,
  regulationCount,
  onSelectContract,
  onDeleteContract,
  onOpenUpload,
  onNavigateTab,
}: OverviewViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'全部' | '需整改' | '待复核' | '已完成'>('全部');

  const stats = useMemo(() => {
    const total = contracts.length;
    const highIssues = contracts.reduce(
      (sum, c) =>
        sum + c.complianceReport.findings.filter((f) => f.severity === 'high').length,
      0
    );
    const mediumIssues = contracts.reduce(
      (sum, c) =>
        sum + c.complianceReport.findings.filter((f) => f.severity === 'medium').length,
      0
    );
    const avgScore =
      total > 0
        ? Math.round(
            contracts.reduce((sum, c) => sum + c.complianceReport.overallScore, 0) / total
          )
        : 0;
    const avgOcr =
      total > 0
        ? contracts.reduce((sum, c) => sum + c.ocrAvgConfidence, 0) / total
        : 0;
    const totalTriples = contracts.reduce(
      (sum, c) => sum + c.knowledgeGraph.edges.length,
      0
    );
    return { total, highIssues, mediumIssues, avgScore, avgOcr, totalTriples };
  }, [contracts]);

  const categoryDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of contracts) {
      for (const f of c.complianceReport.findings) {
        if (f.severity === 'high' || f.severity === 'medium') {
          counts.set(f.category, (counts.get(f.category) || 0) + 1);
        }
      }
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [contracts]);

  const scoreChartData = useMemo(
    () =>
      contracts.map((c) => ({
        name: c.title.length > 10 ? `${c.title.slice(0, 10)}…` : c.title,
        score: c.complianceReport.overallScore,
        riskLevel: c.complianceReport.riskLevel,
      })),
    [contracts]
  );

  const filteredContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contracts.filter((c) => {
      if (statusFilter !== '全部' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.contractCode.toLowerCase().includes(q) ||
        c.counterparty.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [contracts, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Intro & Primary Action Strip */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            合规审查总览
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            整合多模态 OCR 版面解析、金融知识图谱风险传导推理与混合 RAG 法规检索，提供全链路可溯源审查结论。
          </p>
        </div>
        <button
          onClick={onOpenUpload}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          上传合同并审查
        </button>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white border border-[#E2E8F0] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#64748B]">在审金融合同</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-[#0F172A]">
              {stats.total}
            </span>
            <span className="text-xs text-[#64748B]">份</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            OCR 平均置信度 <span className="font-mono tabular-nums text-[#0F172A]">{formatPercent(stats.avgOcr)}</span>
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#64748B]">检出重大合规风险</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-[#B91C1C]">
              {stats.highIssues}
            </span>
            <span className="text-xs text-[#64748B]">项高风险</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            另有 <span className="font-mono tabular-nums text-[#B45309]">{stats.mediumIssues}</span> 项中风险待修订
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#64748B]">平均合规审查评分</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className="text-3xl font-semibold font-mono tabular-nums"
              style={{ color: getScoreColor(stats.avgScore) }}
            >
              {stats.avgScore}
            </span>
            <span className="text-xs text-[#64748B]">/ 100</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            基于法规阈值与风险权重计算
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#64748B]">知识图谱与法规库</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-[#0F172A]">
              {stats.totalTriples}
            </span>
            <span className="text-xs text-[#64748B]">条关系三元组</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            RAG 挂载 <span className="font-mono tabular-nums text-[#0F172A]">{regulationCount}</span> 条核心监管法规
          </p>
        </div>
      </div>

      {/* Pipeline Navigation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => onNavigateTab('ocr')}
          className="text-left p-5 bg-white border border-[#E2E8F0] hover:border-[#1B3B6F] rounded-lg transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#64748B] tabular-nums">01</span>
            <FileSearch className="w-4 h-4 text-[#1B3B6F]" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#0F172A]">OCR 版面与条款解析</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
            支持扫描件图片与 PDF 多模态识别，输出带归一化边界框的条款列表与关键金额、利率实体。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#1B3B6F]">
            进入解析视图
            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          </div>
        </button>

        <button
          onClick={() => onNavigateTab('kg')}
          className="text-left p-5 bg-white border border-[#E2E8F0] hover:border-[#1B3B6F] rounded-lg transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#64748B] tabular-nums">02</span>
            <Network className="w-4 h-4 text-[#1B3B6F]" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#0F172A]">知识图谱风险推理</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
            抽取主体、担保资产、费率与法规实体关系三元组，交互式高亮违规风险传导路径。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#1B3B6F]">
            打开交互图谱
            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          </div>
        </button>

        <button
          onClick={() => onNavigateTab('rag')}
          className="text-left p-5 bg-white border border-[#E2E8F0] hover:border-[#1B3B6F] rounded-lg transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#64748B] tabular-nums">03</span>
            <BookOpenCheck className="w-4 h-4 text-[#1B3B6F]" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#0F172A]">混合 RAG 法规检索</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
            结合语义向量检索与法律关键词权重计算，精准召回条款依据并支持合规问答溯源。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#1B3B6F]">
            发起法规检索
            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          </div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 bg-white border border-[#E2E8F0] rounded-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A]">高/中风险条款类别分布</h2>
            <span className="text-xs text-[#64748B]">累计命中次数</span>
          </div>
          <div className="h-[220px]">
            {categoryDistribution.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryDistribution} layout="vertical" margin={{ left: 12, right: 16, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis type="category" dataKey="name" width={108} tick={{ fontSize: 12, fill: '#334155' }} />
                  <Tooltip
                    formatter={(val) => [`${val} 项`, '问题数量']}
                    contentStyle={{ borderColor: '#E2E8F0', fontSize: 12, borderRadius: 6 }}
                  />
                  <Bar dataKey="count" fill="#1B3B6F" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-[#64748B]">
                暂无风险统计数据
              </div>
            )}
          </div>
        </div>

        <div className="p-5 bg-white border border-[#E2E8F0] rounded-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A]">各合同合规评分对比</h2>
            <span className="text-xs text-[#64748B]">满分 100 分</span>
          </div>
          <div className="h-[220px]">
            {scoreChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scoreChartData} margin={{ left: -8, right: 12, top: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} interval={0} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(val) => [`${val} 分`, '合规评分']}
                    contentStyle={{ borderColor: '#E2E8F0', fontSize: 12, borderRadius: 6 }}
                  />
                  <Bar dataKey="score" radius={[4, 4, 0, 0]} barSize={32}>
                    {scoreChartData.map((entry, idx) => (
                      <Cell key={idx} fill={getScoreColor(entry.score)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-[#64748B]">
                暂无评分数据
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Contract Queue Data Table */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-[#0F172A] whitespace-nowrap shrink-0">
              合同审查台账
            </h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-md">
              {(['全部', '需整改', '待复核', '已完成'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === status
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索合同名称、编号或相对方"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#1B3B6F]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="py-2.5 px-4">合同名称 / 编号</th>
                <th className="py-2.5 px-3">类型</th>
                <th className="py-2.5 px-3 text-right">涉及金额</th>
                <th className="py-2.5 px-3 text-right">合规评分</th>
                <th className="py-2.5 px-3">风险等级</th>
                <th className="py-2.5 px-3">状态</th>
                <th className="py-2.5 px-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {filteredContracts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[#64748B]">
                    未找到匹配的合同记录，请调整筛选条件或上传新合同。
                  </td>
                </tr>
              ) : (
                filteredContracts.map((contract) => {
                  const risk = RISK_META[contract.complianceReport.riskLevel];
                  const isActive = contract.id === selectedContractId;
                  return (
                    <tr
                      key={contract.id}
                      onClick={() => onSelectContract(contract.id, 'report')}
                      className={`hover:bg-[#F8FAFC] transition-colors cursor-pointer ${
                        isActive ? 'bg-[#F3F6FB]' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0F172A] text-sm">
                          {contract.title}
                        </div>
                        <div className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                          {contract.contractCode} · {contract.counterparty}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-[#334155] whitespace-nowrap">
                        {contract.category}
                      </td>
                      <td className="py-3 px-3 text-xs font-mono tabular-nums text-[#0F172A] text-right whitespace-nowrap">
                        {contract.principalAmount}
                      </td>
                      <td className="py-3 px-3 text-sm font-mono font-semibold tabular-nums text-right whitespace-nowrap">
                        <span style={{ color: getScoreColor(contract.complianceReport.overallScore) }}>
                          {contract.complianceReport.overallScore}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className="inline-flex items-center gap-1 text-xs font-medium"
                          style={{ color: risk.color }}
                        >
                          {contract.complianceReport.riskLevel === 'high' ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : contract.complianceReport.riskLevel === 'compliant' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {risk.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-[#334155] whitespace-nowrap">
                        {contract.status}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-3">
                          <button
                            onClick={() => onSelectContract(contract.id, 'ocr')}
                            className="text-xs font-medium text-[#1B3B6F] hover:underline cursor-pointer"
                          >
                            OCR
                          </button>
                          <button
                            onClick={() => onSelectContract(contract.id, 'kg')}
                            className="text-xs font-medium text-[#1B3B6F] hover:underline cursor-pointer"
                          >
                            图谱
                          </button>
                          <button
                            onClick={() => onSelectContract(contract.id, 'report')}
                            className="text-xs font-medium text-[#1B3B6F] hover:underline cursor-pointer"
                          >
                            报告
                          </button>
                          {contract.isUserUploaded && (
                            <button
                              onClick={() => onDeleteContract(contract.id)}
                              aria-label="删除合同"
                              className="text-[#94A3B8] hover:text-[#B91C1C] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
