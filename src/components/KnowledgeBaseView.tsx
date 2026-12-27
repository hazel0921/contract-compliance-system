import { useMemo, useState } from 'react';
import { Search, Plus, X, ChevronDown, ChevronUp } from 'lucide-react';
import { REGULATION_CATEGORIES } from '../data/regulations.ts';
import type { RegulationItem, RiskLevel } from '../types/compliance.ts';
import { RISK_META } from './shared.ts';

interface KnowledgeBaseViewProps {
  regulations: RegulationItem[];
  onAddRegulation: (item: RegulationItem) => Promise<void>;
}

export function KnowledgeBaseView({
  regulations,
  onAddRegulation,
}: KnowledgeBaseViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState('全部');
  const [expandedId, setExpandedId] = useState<string | null>(regulations[0]?.id || null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add custom rule form state
  const [lawName, setLawName] = useState('');
  const [article, setArticle] = useState('');
  const [ruleCategory, setRuleCategory] = useState('利率与收费');
  const [keywordsStr, setKeywordsStr] = useState('');
  const [content, setContent] = useState('');
  const [thresholdRule, setThresholdRule] = useState('');
  const [riskWeight, setRiskWeight] = useState<RiskLevel>('medium');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return regulations.filter((r) => {
      if (category !== '全部' && r.category !== category) return false;
      if (!q) return true;
      return (
        r.lawName.toLowerCase().includes(q) ||
        r.shortName.toLowerCase().includes(q) ||
        r.article.toLowerCase().includes(q) ||
        r.content.toLowerCase().includes(q) ||
        r.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [regulations, searchQuery, category]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!lawName.trim() || !article.trim() || !content.trim()) {
      setFormError('请填写法规/制度名称、条款编号与正文内容。');
      return;
    }
    setIsSaving(true);
    try {
      const keywords = keywordsStr
        .split(/[,，、\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const newItem: RegulationItem = {
        id: `REG-CUSTOM-${Date.now()}`,
        lawName: lawName.trim(),
        shortName: lawName.trim().slice(0, 12),
        article: article.trim(),
        authority: '机构内部合规制度',
        effectiveDate: new Date().toISOString().slice(0, 10),
        category: ruleCategory,
        keywords: keywords.length ? keywords : [ruleCategory],
        content: content.trim(),
        thresholdRule: thresholdRule.trim() || content.trim(),
        remediationGuide: '请对照本条内部合规标准执行条款修订。',
        riskWeight,
        isCustom: true,
      };
      await onAddRegulation(newItem);
      setLawName('');
      setArticle('');
      setKeywordsStr('');
      setContent('');
      setThresholdRule('');
      setShowAddForm(false);
      setExpandedId(newItem.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">法规与内部制度知识库</h1>
          <p className="text-sm text-[#64748B] mt-1">
            共收录 <span className="font-mono tabular-nums text-[#0F172A]">{regulations.length}</span> 条权威法规与司法解释，直接驱动 RAG 混合检索与合规判定。
          </p>
        </div>
        <button
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showAddForm ? '收起表单' : '新增内部合规规则'}
        </button>
      </div>

      {/* Add Custom Regulation Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#1B3B6F]/30 rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#0F172A]">录入自定义监管/内控规则</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={lawName}
              onChange={(e) => setLawName(e.target.value)}
              placeholder="法规或内控制度名称"
              className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
            />
            <input
              type="text"
              value={article}
              onChange={(e) => setArticle(e.target.value)}
              placeholder="条款编号（如 第12条）"
              className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
            />
            <div className="flex gap-2">
              <select
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
                className="flex-1 px-3 py-2 text-xs border border-[#E2E8F0] rounded-md bg-white focus:outline-none focus:border-[#1B3B6F]"
              >
                {REGULATION_CATEGORIES.filter((c) => c !== '全部').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={riskWeight}
                onChange={(e) => setRiskWeight(e.target.value as RiskLevel)}
                className="w-24 px-2 py-2 text-xs border border-[#E2E8F0] rounded-md bg-white focus:outline-none focus:border-[#1B3B6F]"
              >
                <option value="high">高风险</option>
                <option value="medium">中风险</option>
                <option value="low">低风险</option>
              </select>
            </div>
          </div>

          <input
            type="text"
            value={keywordsStr}
            onChange={(e) => setKeywordsStr(e.target.value)}
            placeholder="检索关键词（用空格或逗号分隔，例如：交叉违约 提前到期 宽限期）"
            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
          />

          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="法规或内控规则正文内容..."
            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
          />

          <input
            type="text"
            value={thresholdRule}
            onChange={(e) => setThresholdRule(e.target.value)}
            placeholder="量化判定阈值（可选，例如：单笔授信超5000万须附加董事会决议）"
            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
          />

          {formError && <p className="text-xs text-[#B91C1C]">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs border border-[#E2E8F0] rounded-md text-[#334155] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-60 cursor-pointer"
            >
              {isSaving ? '保存中...' : '保存并纳入 RAG 索引'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {REGULATION_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                category === cat
                  ? 'bg-[#1B3B6F] text-white'
                  : 'text-[#475569] hover:bg-[#F1F5F9]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索法规名称、条款或关键词"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
          />
        </div>
      </div>

      {/* Regulation Accordion List */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg divide-y divide-[#E2E8F0]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            没有找到匹配的法规条目。
          </div>
        ) : (
          filtered.map((reg) => {
            const isOpen = expandedId === reg.id;
            const risk = RISK_META[reg.riskWeight];
            return (
              <div key={reg.id}>
                <button
                  onClick={() => setExpandedId(isOpen ? null : reg.id)}
                  className="w-full px-5 py-3.5 text-left hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B]">
                      <span className="font-mono">{reg.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{reg.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium" style={{ color: risk.color }}>
                        {risk.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>生效日期 {reg.effectiveDate}</span>
                      {reg.isCustom && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1B3B6F] font-medium">自定义规则</span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[#0F172A] truncate">
                      {reg.lawName} · {reg.article}
                    </h3>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="px-5 pb-4 pt-1 bg-[#FAFBFD] border-t border-[#F1F5F9] space-y-2.5 text-xs leading-relaxed">
                    <p className="text-[#0F172A]">
                      <strong className="font-semibold">法条原文：</strong>
                      {reg.content}
                    </p>
                    <p className="text-[#B45309]">
                      <strong className="font-semibold text-[#92400E]">审查阈值：</strong>
                      {reg.thresholdRule}
                    </p>
                    <p className="text-[#15803D]">
                      <strong className="font-semibold text-[#166534]">修订指引：</strong>
                      {reg.remediationGuide}
                    </p>
                    <p className="text-[#64748B]">
                      发布机关：{reg.authority} · 特征关键词：{reg.keywords.join(' / ')}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
