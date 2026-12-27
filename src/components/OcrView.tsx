import { useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Network,
  BookOpenCheck,
} from 'lucide-react';
import type { ActiveTab, ContractDocument, OcrClause } from '../types/compliance.ts';
import { RISK_META, formatPercent } from './shared.ts';

interface OcrViewProps {
  contract: ContractDocument;
  highlightedClauseId: string | null;
  onSelectClause: (clauseId: string) => void;
  onUpdateContract: (updated: ContractDocument) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onQueryRagWithClause: (clause: OcrClause) => void;
}

export function OcrView({
  contract,
  highlightedClauseId,
  onSelectClause,
  onUpdateContract,
  onNavigateTab,
  onQueryRagWithClause,
}: OcrViewProps) {
  const [zoom, setZoom] = useState(100);
  const [showBoxes, setShowBoxes] = useState(true);
  const [isRerunning, setIsRerunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeClauseId =
    highlightedClauseId && contract.clauses.some((c) => c.id === highlightedClauseId)
      ? highlightedClauseId
      : contract.clauses[0]?.id || null;

  const findingByClause = new Map<string, (typeof contract.complianceReport.findings)[number]>();
  for (const f of contract.complianceReport.findings) {
    const existing = findingByClause.get(f.clauseId);
    if (!existing || f.severity === 'high') {
      findingByClause.set(f.clauseId, f);
    }
  }

  const handleRerunOcr = async () => {
    setIsRerunning(true);
    setErrorMsg('');
    try {
      const payload = contract.imageDataUrl
        ? {
            base64Data: contract.imageDataUrl,
            mimeType: contract.rawMimeType || 'image/png',
            fileName: contract.fileName,
          }
        : {
            rawText:
              contract.rawText ||
              contract.clauses.map((c) => `${c.clauseNumber} ${c.title}\n${c.text}`).join('\n\n'),
            fileName: contract.fileName,
          };

      const res = await fetch('/api/ocr/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '重新提取 OCR 失败');

      onUpdateContract({
        ...contract,
        clauses: json.clauses || contract.clauses,
        ocrAvgConfidence: json.ocrAvgConfidence ?? contract.ocrAvgConfidence,
        ocrStatus: 'done',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR 重跑失败');
    } finally {
      setIsRerunning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white border border-[#E2E8F0] rounded-lg px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="font-semibold text-[#0F172A] text-sm">{contract.fileName}</span>
          <span className="text-[#64748B]">
            识别条款 <span className="font-mono tabular-nums text-[#0F172A]">{contract.clauses.length}</span> 段
          </span>
          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
          <span className="text-[#64748B]">
            平均置信度 <span className="font-mono tabular-nums text-[#0F172A]">{formatPercent(contract.ocrAvgConfidence)}</span>
          </span>
          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
          <span className="text-[#64748B]">
            共 <span className="font-mono tabular-nums text-[#0F172A]">{contract.pageCount}</span> 页
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#E2E8F0] rounded-md text-[#334155] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
          >
            {showBoxes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {showBoxes ? '隐藏检测框' : '显示检测框'}
          </button>
          <div className="flex items-center border border-[#E2E8F0] rounded-md overflow-hidden">
            <button
              onClick={() => setZoom((z) => Math.max(80, z - 10))}
              className="p-1.5 text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
              aria-label="缩小"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-[#334155] border-x border-[#E2E8F0]">
              {zoom}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(130, z + 10))}
              className="p-1.5 text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
              aria-label="放大"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            onClick={handleRerunOcr}
            disabled={isRerunning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isRerunning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            重新执行 OCR
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
          {errorMsg}
        </div>
      )}

      {/* Split Pane: Left Document Canvas / Right Structured Clauses */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Scanned Document Viewer with BBox Overlay */}
        <div className="xl:col-span-6 bg-[#EAEEF3] border border-[#E2E8F0] rounded-lg p-4 overflow-auto max-h-[760px]">
          <div
            className="mx-auto transition-transform origin-top"
            style={{ width: `${zoom}%`, minWidth: '460px' }}
          >
            {contract.sourceType === 'image' && contract.imageDataUrl ? (
              <div className="relative bg-white shadow-sm border border-[#CBD5E1] rounded overflow-hidden">
                <img
                  src={contract.imageDataUrl}
                  alt={contract.title}
                  className="w-full h-auto block"
                />
                {showBoxes &&
                  contract.clauses.map((clause) => {
                    const isSelected = clause.id === activeClauseId;
                    const finding = findingByClause.get(clause.id);
                    const strokeColor = finding
                      ? RISK_META[finding.severity].color
                      : '#1B3B6F';
                    return (
                      <button
                        key={clause.id}
                        type="button"
                        onClick={() => onSelectClause(clause.id)}
                        title={`${clause.clauseNumber} ${clause.title}`}
                        className="absolute text-left transition-all cursor-pointer"
                        style={{
                          left: `${clause.bbox.x}%`,
                          top: `${clause.bbox.y}%`,
                          width: `${clause.bbox.w}%`,
                          height: `${clause.bbox.h}%`,
                          border: `${isSelected ? 2 : 1}px solid ${strokeColor}`,
                          backgroundColor: isSelected
                            ? `${strokeColor}1F`
                            : `${strokeColor}0A`,
                        }}
                      >
                        <span
                          className="absolute -top-4 left-0 text-[10px] font-mono px-1 text-white whitespace-nowrap"
                          style={{ backgroundColor: strokeColor }}
                        >
                          {clause.clauseNumber}
                        </span>
                      </button>
                    );
                  })}
              </div>
            ) : contract.sourceType === 'pdf' && contract.imageDataUrl ? (
              <div className="bg-white shadow-sm border border-[#CBD5E1] rounded overflow-hidden">
                <object
                  data={contract.imageDataUrl}
                  type="application/pdf"
                  className="w-full h-[640px]"
                >
                  <div className="p-8 text-center text-sm text-[#64748B]">
                    当前浏览器内嵌预览不支持该 PDF，请在右侧查看完整 OCR 提取条款。
                  </div>
                </object>
              </div>
            ) : (
              /* High-fidelity paper contract rendering with interactive OCR bbox regions */
              <div className="relative contract-paper shadow-sm border border-[#CBD5E1] px-8 py-9 min-h-[700px] text-[#0F172A]">
                {/* Document Header */}
                <div className="border-b-2 border-[#0F172A] pb-4 mb-6 text-center relative">
                  <p className="text-[11px] font-mono tracking-widest text-[#64748B] mb-1">
                    合同编号：{contract.contractCode}
                  </p>
                  <h2 className="text-xl font-bold tracking-wide text-[#0F172A]">
                    {contract.title}
                  </h2>
                  <p className="text-xs text-[#475569] mt-2">
                    相对方：{contract.counterparty} · 涉及本金：{contract.principalAmount}
                  </p>
                </div>

                {/* Clauses rendered as authentic document paragraphs with interactive OCR boxes */}
                <div className="space-y-4">
                  {contract.clauses.map((clause) => {
                    const isSelected = clause.id === activeClauseId;
                    const finding = findingByClause.get(clause.id);
                    const boxColor = finding
                      ? RISK_META[finding.severity].color
                      : '#1B3B6F';
                    return (
                      <div
                        key={clause.id}
                        onClick={() => onSelectClause(clause.id)}
                        className="relative p-3 rounded transition-all cursor-pointer"
                        style={{
                          border: showBoxes
                            ? `${isSelected ? 1.5 : 1}px ${isSelected ? 'solid' : 'dashed'} ${
                                isSelected ? boxColor : finding ? `${boxColor}99` : '#94A3B8'
                              }`
                            : '1px solid transparent',
                          backgroundColor:
                            showBoxes && isSelected
                              ? `${boxColor}10`
                              : showBoxes && finding
                              ? `${boxColor}06`
                              : 'transparent',
                        }}
                      >
                        {showBoxes && (
                          <div className="flex items-center justify-between mb-1">
                            <span
                              className="text-[10px] font-mono tabular-nums font-medium"
                              style={{ color: boxColor }}
                            >
                              {clause.clauseNumber} · 置信度 {formatPercent(clause.confidence)}
                            </span>
                            {finding && (
                              <span
                                className="text-[10px] font-medium"
                                style={{ color: RISK_META[finding.severity].color }}
                              >
                                {RISK_META[finding.severity].label}
                              </span>
                            )}
                          </div>
                        )}
                        <p className="text-[13px] leading-[1.8] text-[#1E293B]">
                          <strong className="font-semibold text-[#0F172A]">
                            {clause.clauseNumber} {clause.title}：
                          </strong>
                          {clause.text}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Official Red Seal SVG & Signature Footer */}
                <div className="mt-10 pt-6 border-t border-[#E2E8F0] grid grid-cols-2 gap-8 text-xs text-[#475569] relative">
                  <div>
                    <p>甲方（盖章）：___________________</p>
                    <p className="mt-3 font-mono">日期：{contract.uploadedAt.slice(0, 10)}</p>
                  </div>
                  <div className="text-right relative">
                    <p>乙方（签章）：___________________</p>
                    <p className="mt-3 font-mono">日期：{contract.uploadedAt.slice(0, 10)}</p>
                    <svg
                      viewBox="0 0 120 120"
                      className="w-20 h-20 absolute -top-6 right-16 opacity-65 pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      <circle cx="60" cy="60" r="52" fill="none" stroke="#B91C1C" strokeWidth="3.5" />
                      <circle cx="60" cy="60" r="46" fill="none" stroke="#B91C1C" strokeWidth="1" />
                      <polygon
                        points="60,34 66,52 85,52 70,63 76,81 60,70 44,81 50,63 35,52 54,52"
                        fill="#B91C1C"
                      />
                      <text
                        x="60"
                        y="100"
                        textAnchor="middle"
                        fill="#B91C1C"
                        fontSize="10"
                        fontWeight="600"
                      >
                        合规专用章
                      </text>
                    </svg>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Structured OCR Clause Extraction List */}
        <div className="xl:col-span-6 space-y-3 max-h-[760px] overflow-y-auto pr-1">
          {contract.clauses.map((clause) => {
            const isSelected = clause.id === activeClauseId;
            const finding = findingByClause.get(clause.id);
            const hasEntities =
              (clause.extractedAmounts?.length || 0) +
                (clause.extractedRates?.length || 0) +
                (clause.extractedDates?.length || 0) >
              0;

            return (
              <div
                key={clause.id}
                onClick={() => onSelectClause(clause.id)}
                className={`p-4 bg-white rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#1B3B6F] bg-[#FAFBFD]'
                    : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B]">
                      <span className="font-mono font-medium text-[#1B3B6F]">
                        {clause.clauseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{clause.clauseType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        置信度 {formatPercent(clause.confidence)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">P{clause.page}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[#0F172A]">
                      {clause.title}
                    </h3>
                  </div>

                  {finding ? (
                    <span
                      className="inline-flex items-center gap-1 text-xs font-medium shrink-0"
                      style={{ color: RISK_META[finding.severity].color }}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {RISK_META[finding.severity].label}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      未见异常
                    </span>
                  )}
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-[#334155]">
                  {clause.text}
                </p>

                {hasEntities && (
                  <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#64748B]">
                    {clause.extractedAmounts && clause.extractedAmounts.length > 0 && (
                      <span>
                        金额：<span className="font-mono text-[#0F172A]">{clause.extractedAmounts.join(' / ')}</span>
                      </span>
                    )}
                    {clause.extractedRates && clause.extractedRates.length > 0 && (
                      <span>
                        费率：<span className="font-mono text-[#B91C1C]">{clause.extractedRates.join(' / ')}</span>
                      </span>
                    )}
                    {clause.extractedDates && clause.extractedDates.length > 0 && (
                      <span>
                        期限：<span className="font-mono text-[#0F172A]">{clause.extractedDates.join(' / ')}</span>
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-medium">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQueryRagWithClause(clause);
                    }}
                    className="inline-flex items-center gap-1 text-[#1B3B6F] hover:underline cursor-pointer"
                  >
                    <BookOpenCheck className="w-3.5 h-3.5" />
                    RAG 检索匹配法规
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectClause(clause.id);
                      onNavigateTab('kg');
                    }}
                    className="inline-flex items-center gap-1 text-[#1B3B6F] hover:underline cursor-pointer"
                  >
                    <Network className="w-3.5 h-3.5" />
                    查看关联图谱
                  </button>
                  {finding && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClause(clause.id);
                        onNavigateTab('report');
                      }}
                      className="inline-flex items-center gap-1 text-[#B91C1C] hover:underline cursor-pointer"
                    >
                      查看修订意见
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
