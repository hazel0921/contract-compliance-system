/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileSearch,
  Network,
  BookOpenCheck,
  FileCheck2,
  Library,
  Upload,
  Menu,
  X,
} from 'lucide-react';
import { SAMPLE_CONTRACTS } from './data/sampleContracts.ts';
import { CORE_REGULATIONS } from './data/regulations.ts';
import type {
  ActiveTab,
  ContractDocument,
  OcrClause,
  RegulationItem,
} from './types/compliance.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { OcrView } from './components/OcrView.tsx';
import { KnowledgeGraphView } from './components/KnowledgeGraphView.tsx';
import { RagView } from './components/RagView.tsx';
import { ReportView } from './components/ReportView.tsx';
import { KnowledgeBaseView } from './components/KnowledgeBaseView.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import { RISK_META } from './components/shared.ts';

const STORAGE_KEY_CONTRACTS = 'qishentong_user_contracts_v1';
const STORAGE_KEY_REGS = 'qishentong_custom_regs_v1';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: '审查总览', icon: LayoutDashboard },
  { id: 'ocr', label: '文档与 OCR', icon: FileSearch },
  { id: 'kg', label: '知识图谱', icon: Network },
  { id: 'rag', label: 'RAG 检索', icon: BookOpenCheck },
  { id: 'report', label: '合规报告', icon: FileCheck2 },
  { id: 'kb', label: '法规知识库', icon: Library },
];

function loadSavedUserContracts(): ContractDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONTRACTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedCustomRegulations(): RegulationItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_REGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const [contracts, setContracts] = useState<ContractDocument[]>(() => {
    const userSaved = loadSavedUserContracts();
    return [...userSaved, ...SAMPLE_CONTRACTS];
  });
  const [selectedContractId, setSelectedContractId] = useState<string>(
    () => loadSavedUserContracts()[0]?.id || SAMPLE_CONTRACTS[0].id
  );
  const [highlightedClauseId, setHighlightedClauseId] = useState<string | null>(null);
  const [pendingRagQuery, setPendingRagQuery] = useState<string | null>(null);

  const [customRegulations, setCustomRegulations] = useState<RegulationItem[]>(() =>
    loadSavedCustomRegulations()
  );

  // Sync user-uploaded contracts safely to localStorage (skip oversized base64 images if quota hits)
  useEffect(() => {
    const userOnly = contracts.filter((c) => c.isUserUploaded);
    try {
      localStorage.setItem(STORAGE_KEY_CONTRACTS, JSON.stringify(userOnly));
    } catch {
      try {
        const lightweight = userOnly.map((c) => ({ ...c, imageDataUrl: undefined }));
        localStorage.setItem(STORAGE_KEY_CONTRACTS, JSON.stringify(lightweight));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [contracts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_REGS, JSON.stringify(customRegulations));
    } catch {
      // ignore storage errors
    }
  }, [customRegulations]);

  const allRegulations = useMemo(
    () => [...customRegulations, ...CORE_REGULATIONS],
    [customRegulations]
  );

  const selectedContract = useMemo(
    () => contracts.find((c) => c.id === selectedContractId) || contracts[0],
    [contracts, selectedContractId]
  );

  const handleSelectContract = (id: string, targetTab?: ActiveTab) => {
    setSelectedContractId(id);
    setHighlightedClauseId(null);
    if (targetTab) setActiveTab(targetTab);
    setMobileMenuOpen(false);
  };

  const handleUpdateContract = (updated: ContractDocument) => {
    setContracts((prev) =>
      prev.map((c) => (c.id === updated.id ? { ...updated, isUserUploaded: c.isUserUploaded } : c))
    );
  };

  const handleAddUploadedContract = (newContract: ContractDocument) => {
    setContracts((prev) => [newContract, ...prev]);
    setSelectedContractId(newContract.id);
    setHighlightedClauseId(null);
    setActiveTab('report');
  };

  const handleDeleteContract = (id: string) => {
    setContracts((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (selectedContractId === id && next[0]) {
        setSelectedContractId(next[0].id);
      }
      return next;
    });
  };

  const handleJumpToClause = (clauseId: string, tab: ActiveTab) => {
    setHighlightedClauseId(clauseId);
    setActiveTab(tab);
  };

  const handleQueryRagWithClause = (clause: OcrClause) => {
    setPendingRagQuery(`${clause.title}：${clause.text}`);
    setActiveTab('rag');
  };

  const handleAddRegulation = async (item: RegulationItem) => {
    const res = await fetch('/api/regulations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || '新增合规规则失败');
    }
    const saved: RegulationItem = json.regulation || item;
    setCustomRegulations((prev) => [saved, ...prev]);
  };

  const activeNavLabel =
    NAV_ITEMS.find((n) => n.id === activeTab)?.label || '审查总览';

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] text-[#0F172A]">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0F172A]/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[248px] bg-[#0F172A] text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 print:hidden ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Zone */}
        <div className="h-14 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
          <button
            onClick={() => {
              setActiveTab('overview');
              setMobileMenuOpen(false);
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            契审通
          </button>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-white/70 hover:text-white cursor-pointer"
            aria-label="关闭侧边栏"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Primary Nav */}
        <nav className="p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#1B3B6F] text-white'
                    : 'text-[#CBD5E1] hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Active Contract Switcher */}
        <div className="mt-2 pt-3 border-t border-white/10 flex-1 overflow-y-auto px-3 pb-4">
          <p className="px-3 mb-2 text-[11px] font-medium text-[#94A3B8]">
            当前在审合同（{contracts.length}）
          </p>
          <div className="space-y-1">
            {contracts.map((c) => {
              const isSelected = c.id === selectedContract.id;
              const risk = RISK_META[c.complianceReport.riskLevel];
              return (
                <button
                  key={c.id}
                  onClick={() => handleSelectContract(c.id)}
                  className={`w-full text-left px-3 py-2 rounded-md transition-colors cursor-pointer ${
                    isSelected ? 'bg-white/10 text-white' : 'text-[#94A3B8] hover:bg-white/5 hover:text-[#E2E8F0]'
                  }`}
                >
                  <p className="text-xs font-medium truncate">{c.title}</p>
                  <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#94A3B8] truncate">
                    {c.complianceReport.overallScore}分 ·{' '}
                    <span
                      style={{
                        color:
                          c.complianceReport.riskLevel === 'high'
                            ? '#FCA5A5'
                            : c.complianceReport.riskLevel === 'medium'
                            ? '#FCD34D'
                            : '#86EFAC',
                      }}
                    >
                      {risk.label}
                    </span>
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left + 1 Primary Action on Right */}
        <header className="h-14 px-4 sm:px-6 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-4 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden text-[#334155] hover:text-[#0F172A] cursor-pointer shrink-0"
              aria-label="打开菜单"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] whitespace-nowrap shrink-0">工作台</span>
              <span className="text-[#CBD5E1]">/</span>
              <span className="font-semibold text-[#0F172A] whitespace-nowrap shrink-0">
                {activeNavLabel}
              </span>
              {activeTab !== 'overview' && activeTab !== 'kb' && (
                <>
                  <span className="text-[#CBD5E1] hidden sm:inline">/</span>
                  <span className="text-[#475569] truncate max-w-[320px] hidden sm:inline">
                    {selectedContract.title}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            新建审查
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              contracts={contracts}
              selectedContractId={selectedContract.id}
              regulationCount={allRegulations.length}
              onSelectContract={handleSelectContract}
              onDeleteContract={handleDeleteContract}
              onOpenUpload={() => setUploadOpen(true)}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'ocr' && (
            <OcrView
              contract={selectedContract}
              highlightedClauseId={highlightedClauseId}
              onSelectClause={setHighlightedClauseId}
              onUpdateContract={handleUpdateContract}
              onNavigateTab={setActiveTab}
              onQueryRagWithClause={handleQueryRagWithClause}
            />
          )}

          {activeTab === 'kg' && (
            <KnowledgeGraphView
              contract={selectedContract}
              onUpdateContract={handleUpdateContract}
              onJumpToClause={handleJumpToClause}
            />
          )}

          {activeTab === 'rag' && (
            <RagView
              contract={selectedContract}
              extraRegulations={customRegulations}
              pendingQuery={pendingRagQuery}
              onConsumePendingQuery={() => setPendingRagQuery(null)}
            />
          )}

          {activeTab === 'report' && (
            <ReportView
              contract={selectedContract}
              extraRegulations={customRegulations}
              onUpdateContract={handleUpdateContract}
              onJumpToClause={handleJumpToClause}
            />
          )}

          {activeTab === 'kb' && (
            <KnowledgeBaseView
              regulations={allRegulations}
              onAddRegulation={handleAddRegulation}
            />
          )}
        </main>
      </div>

      {/* Upload & 3-Stage Pipeline Modal */}
      <UploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        extraRegulations={customRegulations}
        onComplete={handleAddUploadedContract}
      />
    </div>
  );
}
