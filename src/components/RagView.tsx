import { useEffect, useState } from 'react';
import {
  Search,
  Send,
  Loader2,
  BookOpenCheck,
  AlertCircle,
} from 'lucide-react';
import type {
  ChatMessage,
  ContractDocument,
  RagRetrievalResult,
  RegulationItem,
} from '../types/compliance.ts';
import { RISK_META } from './shared.ts';

interface RagViewProps {
  contract: ContractDocument;
  extraRegulations: RegulationItem[];
  pendingQuery: string | null;
  onConsumePendingQuery: () => void;
}

export function RagView({
  contract,
  extraRegulations,
  pendingQuery,
  onConsumePendingQuery,
}: RagViewProps) {
  const [query, setQuery] = useState(
    '借款综合年化利率23.6%且放款时预先扣除服务费，是否违反监管规定？'
  );
  const [mode, setMode] = useState<'hybrid' | 'lexical'>('hybrid');
  const [results, setResults] = useState<RagRetrievalResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  // Grounded Legal Q&A state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'assistant',
      content:
        '您好，您可以结合左侧 RAG 检索命中的法规依据，针对当前合同条款发起合规问询。系统将严格引用具体法律条文与合同编号作出解答。',
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatting, setIsChatting] = useState(false);
  const [chatError, setChatError] = useState('');

  const runRetrieval = async (targetQuery: string, targetMode: 'hybrid' | 'lexical') => {
    const trimmed = targetQuery.trim();
    if (!trimmed) return;
    setIsSearching(true);
    setSearchError('');
    setHasSearched(true);
    try {
      const res = await fetch('/api/rag/retrieve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          topK: 6,
          mode: targetMode,
          extraRegulations,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '法规检索失败');
      setResults(json.results || []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '检索接口异常');
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    if (pendingQuery) {
      setQuery(pendingQuery);
      void runRetrieval(pendingQuery, mode);
      onConsumePendingQuery();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuery]);

  // Run an initial fast lexical preview so the view is immediately populated on first visit
  useEffect(() => {
    if (!hasSearched && !pendingQuery) {
      void runRetrieval(query, 'lexical');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendQuestion = async () => {
    const q = chatInput.trim();
    if (!q || isChatting) return;
    setChatError('');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setIsChatting(true);
    try {
      const res = await fetch('/api/rag/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          contractTitle: contract.title,
          clauses: contract.clauses,
          extraRegulations,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '合规问答调用失败');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: json.answer,
          citations: json.citations,
          timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '问答请求失败');
    } finally {
      setIsChatting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left: Hybrid RAG Retrieval Lab */}
      <div className="xl:col-span-7 space-y-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">RAG 法规依据检索</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                融合向量语义检索（68% 权重）与法律关键词匹配（32% 权重）对法规库进行重排召回
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-md shrink-0 w-fit">
              <button
                onClick={() => setMode('hybrid')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'hybrid' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                混合向量检索
              </button>
              <button
                onClick={() => setMode('lexical')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'lexical' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                关键词检索
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runRetrieval(query, mode);
                }}
                placeholder="输入合同条款原文或合规检索问题..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAFC] border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
              />
            </div>
            <button
              onClick={() => void runRetrieval(query, mode)}
              disabled={isSearching}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              检索法规
            </button>
          </div>

          {/* Quick Clause Selectors */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] text-[#64748B]">从当前合同带入条款：</span>
            {contract.clauses.slice(0, 4).map((clause) => (
              <button
                key={clause.id}
                onClick={() => {
                  const q = `${clause.title}：${clause.text}`;
                  setQuery(q);
                  void runRetrieval(q, mode);
                }}
                className="text-[11px] font-medium text-[#1B3B6F] hover:underline cursor-pointer"
              >
                {clause.clauseNumber} {clause.title}
              </button>
            ))}
          </div>
        </div>

        {searchError && (
          <div className="flex items-start gap-2 p-3 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Retrieval Results */}
        <div className="space-y-3">
          {isSearching ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="p-5 bg-white border border-[#E2E8F0] rounded-lg animate-pulse space-y-2.5"
              >
                <div className="h-4 bg-[#E2E8F0] rounded w-1/3" />
                <div className="h-3 bg-[#F1F5F9] rounded w-full" />
                <div className="h-3 bg-[#F1F5F9] rounded w-5/6" />
              </div>
            ))
          ) : results.length === 0 ? (
            <div className="p-10 bg-white border border-[#E2E8F0] rounded-lg text-center text-sm text-[#64748B]">
              请输入条款内容或问题点击检索，查看命中的法规条款与相关性得分。
            </div>
          ) : (
            results.map((item, index) => (
              <div
                key={item.regulation.id}
                className="p-4 bg-white border border-[#E2E8F0] rounded-lg space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#64748B]">
                      <span className="font-mono font-semibold text-[#1B3B6F]">
                        #{index + 1}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.regulation.category}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className="font-medium"
                        style={{ color: RISK_META[item.regulation.riskWeight].color }}
                      >
                        {RISK_META[item.regulation.riskWeight].label}权重
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.modeUsed === 'hybrid' ? '混合召回' : '关键词召回'}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[#0F172A]">
                      《{item.regulation.shortName}》{item.regulation.article}
                    </h3>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono font-semibold tabular-nums text-[#1B3B6F]">
                      {(item.hybridScore * 100).toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-[#64748B]">综合相关度</div>
                  </div>
                </div>

                {/* Score Bars */}
                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px] text-[#64748B] mb-1">
                      <span>语义向量得分</span>
                      <span className="font-mono tabular-nums text-[#0F172A]">
                        {item.modeUsed === 'hybrid'
                          ? (item.vectorScore * 100).toFixed(1) + '%'
                          : '未启用'}
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#F1F5F9] rounded overflow-hidden">
                      <div
                        className="h-full bg-[#1B3B6F]"
                        style={{
                          width: `${item.modeUsed === 'hybrid' ? item.vectorScore * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#64748B] mb-1">
                      <span>关键词匹配度</span>
                      <span className="font-mono tabular-nums text-[#0F172A]">
                        {(item.lexicalScore * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#F1F5F9] rounded overflow-hidden">
                      <div
                        className="h-full bg-[#0F766E]"
                        style={{ width: `${item.lexicalScore * 100}%` }}
                      />
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#334155] pt-1">
                  {item.regulation.content}
                </p>

                <div className="pt-2 border-t border-[#F1F5F9] text-xs text-[#475569]">
                  <strong className="font-medium text-[#0F172A]">合规红线：</strong>
                  {item.regulation.thresholdRule}
                </div>

                {item.matchedTerms.length > 0 && (
                  <p className="text-[11px] text-[#64748B]">
                    命中特征词：{item.matchedTerms.join(' / ')}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: Grounded Legal Q&A Panel */}
      <div className="xl:col-span-5 bg-white border border-[#E2E8F0] rounded-lg flex flex-col h-[700px]">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center gap-2">
          <BookOpenCheck className="w-4 h-4 text-[#1B3B6F]" />
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">合规问询与法规溯源</h2>
            <p className="text-[11px] text-[#64748B] truncate max-w-[340px]">
              当前上下文：{contract.title}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-[#1B3B6F] text-white'
                    : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A]'
                }`}
              >
                {msg.content}
              </div>
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-1.5 text-[11px] text-[#64748B] max-w-[92%]">
                  引用依据：{msg.citations.map((c) => c.regulationCitation).join(' · ')}
                </div>
              )}
              <span className="mt-1 text-[10px] font-mono tabular-nums text-[#94A3B8]">
                {msg.timestamp}
              </span>
            </div>
          ))}

          {isChatting && (
            <div className="flex items-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B3B6F]" />
              正在检索法规库并生成溯源答复...
            </div>
          )}

          {chatError && (
            <div className="p-2.5 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded">
              {chatError}
            </div>
          )}
        </div>

        <div className="p-3 border-t border-[#E2E8F0] bg-[#FAFBFD] space-y-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#1B3B6F]">
            <button
              onClick={() => setChatInput('本合同中哪些条款最可能导致司法无效？')}
              className="hover:underline cursor-pointer"
            >
              哪些条款可能无效？
            </button>
            <button
              onClick={() => setChatInput('请给出利率与收费条款的合规修改建议。')}
              className="hover:underline cursor-pointer"
            >
              利率合规修改建议
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendQuestion();
                }
              }}
              placeholder="针对当前合同提出合规疑问..."
              className="flex-1 px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
            />
            <button
              onClick={() => void handleSendQuestion()}
              disabled={isChatting || !chatInput.trim()}
              className="px-3 py-2 text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-50 cursor-pointer"
              aria-label="发送问题"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
