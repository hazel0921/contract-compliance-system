import type { EntityType, RiskLevel } from '../types/compliance.ts';

export const RISK_META: Record<
  RiskLevel,
  { label: string; color: string; bg: string; border: string }
> = {
  high: {
    label: '高风险',
    color: '#B91C1C',
    bg: '#FEF2F2',
    border: '#FECACA',
  },
  medium: {
    label: '中风险',
    color: '#B45309',
    bg: '#FFFBEB',
    border: '#FDE68A',
  },
  low: {
    label: '低风险提示',
    color: '#1D4ED8',
    bg: '#EFF6FF',
    border: '#BFDBFE',
  },
  compliant: {
    label: '合规',
    color: '#15803D',
    bg: '#F0FDF4',
    border: '#BBF7D0',
  },
};

export const ENTITY_META: Record<
  EntityType,
  { label: string; color: string; fill: string; stroke: string }
> = {
  PARTY: {
    label: '签约主体',
    color: '#1B3B6F',
    fill: '#EEF2F8',
    stroke: '#1B3B6F',
  },
  ASSET: {
    label: '担保资产',
    color: '#0F766E',
    fill: '#F0FDFA',
    stroke: '#0F766E',
  },
  CLAUSE: {
    label: '合同条款',
    color: '#475569',
    fill: '#F1F5F9',
    stroke: '#64748B',
  },
  AMOUNT: {
    label: '金额/费率',
    color: '#6D28D9',
    fill: '#F5F3FF',
    stroke: '#6D28D9',
  },
  DATE: {
    label: '期限/日期',
    color: '#0369A1',
    fill: '#F0F9FF',
    stroke: '#0369A1',
  },
  OBLIGATION: {
    label: '权利义务',
    color: '#9A3412',
    fill: '#FFF7ED',
    stroke: '#C2410C',
  },
  REGULATION: {
    label: '法律法规',
    color: '#1E40AF',
    fill: '#EFF6FF',
    stroke: '#1D4ED8',
  },
  RISK: {
    label: '风险节点',
    color: '#B91C1C',
    fill: '#FEF2F2',
    stroke: '#DC2626',
  },
};

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function getScoreColor(score: number): string {
  if (score >= 80) return '#15803D';
  if (score >= 60) return '#B45309';
  return '#B91C1C';
}
