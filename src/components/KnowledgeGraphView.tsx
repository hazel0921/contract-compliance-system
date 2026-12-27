import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RefreshCw,
  Loader2,
  ArrowRight,
  FileSearch,
} from 'lucide-react';
import type {
  ActiveTab,
  ContractDocument,
  EntityType,
  KgNode,
} from '../types/compliance.ts';
import { ENTITY_META, RISK_META } from './shared.ts';

interface KnowledgeGraphViewProps {
  contract: ContractDocument;
  onUpdateContract: (updated: ContractDocument) => void;
  onJumpToClause: (clauseId: string, tab: ActiveTab) => void;
}

const LAYER_ORDER: Record<EntityType, number> = {
  PARTY: 0,
  AMOUNT: 1,
  ASSET: 1,
  DATE: 1,
  CLAUSE: 2,
  OBLIGATION: 2,
  RISK: 3,
  REGULATION: 4,
};

function computeInitialPositions(nodes: KgNode[]): Record<string, { x: number; y: number }> {
  const pos: Record<string, { x: number; y: number }> = {};
  const needLayout = nodes.some((n) => typeof n.x !== 'number' || typeof n.y !== 'number');

  if (!needLayout) {
    for (const n of nodes) {
      pos[n.id] = { x: n.x ?? 480, y: n.y ?? 280 };
    }
    return pos;
  }

  // Group by layer for clean deterministic left-to-right / top-to-bottom architecture
  const groups: Record<number, KgNode[]> = { 0: [], 1: [], 2: [], 3: [], 4: [] };
  for (const n of nodes) {
    const l = LAYER_ORDER[n.type] ?? 2;
    groups[l].push(n);
  }

  const width = 980;
  const height = 560;
  for (let layer = 0; layer <= 4; layer++) {
    const arr = groups[layer];
    if (!arr.length) continue;
    const y = 78 + layer * ((height - 140) / 4);
    const step = width / (arr.length + 1);
    arr.forEach((node, idx) => {
      pos[node.id] = {
        x: Math.round(step * (idx + 1)),
        y: Math.round(y),
      };
    });
  }
  return pos;
}

export function KnowledgeGraphView({
  contract,
  onUpdateContract,
  onJumpToClause,
}: KnowledgeGraphViewProps) {
  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph');
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() =>
    computeInitialPositions(contract.knowledgeGraph.nodes)
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    contract.knowledgeGraph.nodes.find((n) => n.type === 'RISK')?.id ||
      contract.knowledgeGraph.nodes[0]?.id ||
      null
  );
  const [activeTypes, setActiveTypes] = useState<Set<EntityType>>(
    () => new Set(Object.keys(ENTITY_META) as EntityType[])
  );
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setPositions(computeInitialPositions(contract.knowledgeGraph.nodes));
    setSelectedNodeId(
      contract.knowledgeGraph.nodes.find((n) => n.type === 'RISK')?.id ||
        contract.knowledgeGraph.nodes[0]?.id ||
        null
    );
    setPan({ x: 0, y: 0 });
    setScale(1);
  }, [contract.id, contract.knowledgeGraph.nodes]);

  const toggleType = (type: EntityType) => {
    setActiveTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        if (next.size > 1) next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  };

  const visibleNodes = useMemo(
    () => contract.knowledgeGraph.nodes.filter((n) => activeTypes.has(n.type)),
    [contract.knowledgeGraph.nodes, activeTypes]
  );

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      contract.knowledgeGraph.edges.filter(
        (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
      ),
    [contract.knowledgeGraph.edges, visibleNodeIds]
  );

  const selectedNode = useMemo(
    () => contract.knowledgeGraph.nodes.find((n) => n.id === selectedNodeId) || null,
    [contract.knowledgeGraph.nodes, selectedNodeId]
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNodeId) return [];
    return contract.knowledgeGraph.edges.filter(
      (e) => e.source === selectedNodeId || e.target === selectedNodeId
    );
  }, [contract.knowledgeGraph.edges, selectedNodeId]);

  const highlightedNeighborIds = useMemo(() => {
    const s = new Set<string>();
    if (!selectedNodeId) return s;
    s.add(selectedNodeId);
    for (const e of connectedEdges) {
      s.add(e.source);
      s.add(e.target);
    }
    return s;
  }, [selectedNodeId, connectedEdges]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingNodeId && dragStartRef.current) {
      const dx = (e.clientX - dragStartRef.current.x) / scale;
      const dy = (e.clientY - dragStartRef.current.y) / scale;
      setPositions((prev) => ({
        ...prev,
        [draggingNodeId]: {
          x: dragStartRef.current!.origX + dx,
          y: dragStartRef.current!.origY + dy,
        },
      }));
    } else if (isPanning && dragStartRef.current) {
      setPan({
        x: dragStartRef.current.origX + (e.clientX - dragStartRef.current.x),
        y: dragStartRef.current.origY + (e.clientY - dragStartRef.current.y),
      });
    }
  };

  const handleSvgPointerUp = () => {
    setDraggingNodeId(null);
    setIsPanning(false);
    dragStartRef.current = null;
  };

  const handleReextract = async () => {
    setIsExtracting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/kg/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: contract.title,
          clauses: contract.clauses,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '知识图谱抽取失败');

      onUpdateContract({
        ...contract,
        knowledgeGraph: json.knowledgeGraph,
        complianceReport: {
          ...contract.complianceReport,
          kgNodesCount: json.knowledgeGraph.nodes.length,
          kgEdgesCount: json.knowledgeGraph.edges.length,
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '重新抽取失败');
    } finally {
      setIsExtracting(false);
    }
  };

  const presentTypes = useMemo(() => {
    const s = new Set<EntityType>();
    for (const n of contract.knowledgeGraph.nodes) s.add(n.type);
    return Array.from(s);
  }, [contract.knowledgeGraph.nodes]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-md">
            <button
              onClick={() => setViewMode('graph')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                viewMode === 'graph' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
              }`}
            >
              图谱视图
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
              }`}
            >
              三元组明细表
            </button>
          </div>
          <span className="text-xs text-[#64748B]">
            实体节点 <span className="font-mono tabular-nums text-[#0F172A]">{contract.knowledgeGraph.nodes.length}</span>
            <span aria-hidden="true" className="mx-2 text-[#CBD5E1]">·</span>
            语义关系 <span className="font-mono tabular-nums text-[#0F172A]">{contract.knowledgeGraph.edges.length}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {viewMode === 'graph' && (
            <>
              <div className="flex items-center border border-[#E2E8F0] rounded-md overflow-hidden">
                <button
                  onClick={() => setScale((s) => Math.max(0.55, Number((s - 0.15).toFixed(2))))}
                  className="p-1.5 text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  aria-label="缩小图谱"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-mono tabular-nums text-[#334155] border-x border-[#E2E8F0]">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  onClick={() => setScale((s) => Math.min(1.6, Number((s + 0.15).toFixed(2))))}
                  className="p-1.5 text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  aria-label="放大图谱"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                onClick={() => {
                  setPositions(computeInitialPositions(contract.knowledgeGraph.nodes));
                  setPan({ x: 0, y: 0 });
                  setScale(1);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E2E8F0] rounded-md text-[#334155] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置布局
              </button>
            </>
          )}
          <button
            onClick={handleReextract}
            disabled={isExtracting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isExtracting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            重新抽取图谱
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
          {errorMsg}
        </div>
      )}

      {contract.knowledgeGraph.summary && (
        <p className="text-xs text-[#475569] px-1">{contract.knowledgeGraph.summary}</p>
      )}

      {viewMode === 'graph' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          {/* Interactive SVG Graph Canvas */}
          <div className="xl:col-span-8 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden flex flex-col">
            {/* Entity Type Filter Bar */}
            <div className="px-3 py-2 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center gap-1.5">
              {presentTypes.map((type) => {
                const meta = ENTITY_META[type];
                const isOn = activeTypes.has(type);
                return (
                  <button
                    key={type}
                    onClick={() => toggleType(type)}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-opacity cursor-pointer ${
                      isOn ? 'opacity-100 bg-white' : 'opacity-40 bg-transparent'
                    }`}
                    style={{
                      borderColor: isOn ? meta.stroke : '#CBD5E1',
                      color: meta.color,
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full inline-block"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    {meta.label}
                  </button>
                );
              })}
            </div>

            <div className="relative flex-1 min-h-[540px] bg-[#FAFBFD] select-none overflow-hidden">
              <svg
                className="w-full h-[540px] cursor-grab active:cursor-grabbing"
                viewBox="0 0 1060 600"
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) {
                    setIsPanning(true);
                    dragStartRef.current = {
                      x: e.clientX,
                      y: e.clientY,
                      origX: pan.x,
                      origY: pan.y,
                    };
                  }
                }}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerLeave={handleSvgPointerUp}
              >
                <defs>
                  <marker
                    id="arrow-default"
                    viewBox="0 0 10 10"
                    refX="22"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
                  </marker>
                  <marker
                    id="arrow-high"
                    viewBox="0 0 10 10"
                    refX="22"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#B91C1C" />
                  </marker>
                  <marker
                    id="arrow-medium"
                    viewBox="0 0 10 10"
                    refX="22"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#B45309" />
                  </marker>
                </defs>

                {/* Subtle Grid */}
                <g opacity="0.35">
                  {Array.from({ length: 14 }).map((_, i) => (
                    <line
                      key={`v-${i}`}
                      x1={i * 80}
                      y1={0}
                      x2={i * 80}
                      y2={600}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                  ))}
                  {Array.from({ length: 8 }).map((_, i) => (
                    <line
                      key={`h-${i}`}
                      x1={0}
                      y1={i * 80}
                      x2={1060}
                      y2={i * 80}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                  ))}
                </g>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${scale})`}>
                  {/* Edges */}
                  {visibleEdges.map((edge) => {
                    const s = positions[edge.source];
                    const t = positions[edge.target];
                    if (!s || !t) return null;
                    const isFocused =
                      selectedNodeId &&
                      (edge.source === selectedNodeId || edge.target === selectedNodeId);
                    const strokeColor =
                      edge.riskLevel === 'high'
                        ? '#B91C1C'
                        : edge.riskLevel === 'medium'
                        ? '#B45309'
                        : isFocused
                        ? '#1B3B6F'
                        : '#94A3B8';
                    const midX = (s.x + t.x) / 2;
                    const midY = (s.y + t.y) / 2;

                    return (
                      <g
                        key={edge.id}
                        opacity={selectedNodeId && !isFocused ? 0.28 : 1}
                      >
                        <line
                          x1={s.x}
                          y1={s.y}
                          x2={t.x}
                          y2={t.y}
                          stroke={strokeColor}
                          strokeWidth={isFocused ? 2.2 : 1.4}
                          markerEnd={
                            edge.riskLevel === 'high'
                              ? 'url(#arrow-high)'
                              : edge.riskLevel === 'medium'
                              ? 'url(#arrow-medium)'
                              : 'url(#arrow-default)'
                          }
                        />
                        <rect
                          x={midX - edge.label.length * 6 - 6}
                          y={midY - 9}
                          width={edge.label.length * 12 + 12}
                          height={18}
                          rx={3}
                          fill="#FFFFFF"
                          stroke={isFocused ? strokeColor : '#E2E8F0'}
                          strokeWidth="1"
                        />
                        <text
                          x={midX}
                          y={midY + 3.5}
                          textAnchor="middle"
                          fontSize="10.5"
                          fill={edge.riskLevel === 'high' ? '#B91C1C' : '#334155'}
                          fontWeight={isFocused ? 600 : 400}
                        >
                          {edge.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Nodes */}
                  {visibleNodes.map((node) => {
                    const p = positions[node.id];
                    if (!p) return null;
                    const meta = ENTITY_META[node.type];
                    const isSelected = node.id === selectedNodeId;
                    const isNeighbor = highlightedNeighborIds.has(node.id);
                    const boxWidth = Math.max(118, Math.min(184, node.label.length * 12.5 + 24));
                    const boxHeight = 46;

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${p.x}, ${p.y})`}
                        opacity={selectedNodeId && !isNeighbor ? 0.35 : 1}
                        className="cursor-pointer"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                          setDraggingNodeId(node.id);
                          dragStartRef.current = {
                            x: e.clientX,
                            y: e.clientY,
                            origX: p.x,
                            origY: p.y,
                          };
                        }}
                      >
                        <rect
                          x={-boxWidth / 2}
                          y={-boxHeight / 2}
                          width={boxWidth}
                          height={boxHeight}
                          rx={6}
                          fill={meta.fill}
                          stroke={isSelected ? '#0F172A' : meta.stroke}
                          strokeWidth={isSelected ? 2.4 : 1.4}
                        />
                        <text
                          x={0}
                          y={-6}
                          textAnchor="middle"
                          fontSize="9.5"
                          fill={meta.color}
                          fontWeight={600}
                        >
                          {meta.label}
                        </text>
                        <text
                          x={0}
                          y={11}
                          textAnchor="middle"
                          fontSize="11.5"
                          fill="#0F172A"
                          fontWeight={500}
                        >
                          {node.label.length > 13 ? `${node.label.slice(0, 12)}…` : node.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
              <div className="absolute bottom-2.5 left-3 text-[11px] text-[#64748B] pointer-events-none">
                可拖拽节点调整布局 · 拖动空白画布平移 · 点击节点高亮关联风险路径
              </div>
            </div>
          </div>

          {/* Right Inspector Panel */}
          <div className="xl:col-span-4 bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col max-h-[600px] overflow-y-auto">
            {selectedNode ? (
              <div className="space-y-4">
                <div>
                  <span
                    className="text-xs font-medium"
                    style={{ color: ENTITY_META[selectedNode.type].color }}
                  >
                    {ENTITY_META[selectedNode.type].label}
                    {selectedNode.riskLevel && (
                      <span
                        className="ml-2"
                        style={{ color: RISK_META[selectedNode.riskLevel].color }}
                      >
                        · {RISK_META[selectedNode.riskLevel].label}
                      </span>
                    )}
                  </span>
                  <h3 className="mt-1 text-base font-semibold text-[#0F172A]">
                    {selectedNode.label}
                  </h3>
                </div>

                {selectedNode.properties && Object.keys(selectedNode.properties).length > 0 && (
                  <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5">
                    <p className="text-xs font-medium text-[#64748B]">实体属性</p>
                    {Object.entries(selectedNode.properties).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-[#64748B]">{k}</span>
                        <span className="text-[#0F172A] font-medium text-right">{v}</span>
                      </div>
                    ))}
                  </div>
                )}

                {selectedNode.clauseId && (
                  <div className="pt-3 border-t border-[#E2E8F0]">
                    <p className="text-xs font-medium text-[#64748B] mb-1.5">关联 OCR 原文条款</p>
                    <button
                      onClick={() => onJumpToClause(selectedNode.clauseId!, 'ocr')}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B3B6F] hover:underline cursor-pointer"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      定位至对应合同条款
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <div className="pt-3 border-t border-[#E2E8F0]">
                  <p className="text-xs font-medium text-[#64748B] mb-2">
                    关联语义三元组（{connectedEdges.length}）
                  </p>
                  <div className="space-y-2">
                    {connectedEdges.map((edge) => {
                      const sourceNode = contract.knowledgeGraph.nodes.find((n) => n.id === edge.source);
                      const targetNode = contract.knowledgeGraph.nodes.find((n) => n.id === edge.target);
                      return (
                        <div
                          key={edge.id}
                          className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded text-xs leading-relaxed"
                        >
                          <button
                            onClick={() => setSelectedNodeId(edge.source)}
                            className="font-medium text-[#0F172A] hover:text-[#1B3B6F] cursor-pointer"
                          >
                            {sourceNode?.label || edge.source}
                          </button>
                          <span
                            className="mx-1.5 font-mono"
                            style={{
                              color:
                                edge.riskLevel === 'high'
                                  ? '#B91C1C'
                                  : edge.riskLevel === 'medium'
                                  ? '#B45309'
                                  : '#64748B',
                            }}
                          >
                            —[{edge.label}]→
                          </span>
                          <button
                            onClick={() => setSelectedNodeId(edge.target)}
                            className="font-medium text-[#0F172A] hover:text-[#1B3B6F] cursor-pointer"
                          >
                            {targetNode?.label || edge.target}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-[#64748B]">
                请在左侧图谱中选择任意节点以查看详情与传导路径。
              </div>
            )}
          </div>
        </div>
      ) : (
        /* SPO Triple Table View */
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-2.5 px-4">主体 (Subject)</th>
                  <th className="py-2.5 px-3">关系谓语 (Predicate)</th>
                  <th className="py-2.5 px-3">客体 (Object)</th>
                  <th className="py-2.5 px-3">风险定性</th>
                  <th className="py-2.5 px-4 text-right">溯源</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-xs">
                {contract.knowledgeGraph.edges.map((edge) => {
                  const s = contract.knowledgeGraph.nodes.find((n) => n.id === edge.source);
                  const t = contract.knowledgeGraph.nodes.find((n) => n.id === edge.target);
                  return (
                    <tr key={edge.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4">
                        <span className="font-medium text-[#0F172A]">{s?.label || edge.source}</span>
                        {s && (
                          <span className="ml-2 text-[#64748B]">{ENTITY_META[s.type].label}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[#1B3B6F]">{edge.label}</td>
                      <td className="py-3 px-3">
                        <span className="font-medium text-[#0F172A]">{t?.label || edge.target}</span>
                        {t && (
                          <span className="ml-2 text-[#64748B]">{ENTITY_META[t.type].label}</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {edge.riskLevel ? (
                          <span
                            className="font-medium"
                            style={{ color: RISK_META[edge.riskLevel].color }}
                          >
                            {RISK_META[edge.riskLevel].label}
                          </span>
                        ) : (
                          <span className="text-[#64748B]">常规关联</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {edge.evidenceClauseId ? (
                          <button
                            onClick={() => onJumpToClause(edge.evidenceClauseId!, 'ocr')}
                            className="text-[#1B3B6F] font-medium hover:underline cursor-pointer"
                          >
                            查看原文
                          </button>
                        ) : (
                          <span className="text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
