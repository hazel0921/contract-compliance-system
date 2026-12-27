import { useRef, useState } from 'react';
import { X, Upload, FileText, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import type { ContractDocument, RegulationItem } from '../types/compliance.ts';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  extraRegulations: RegulationItem[];
  onComplete: (newContract: ContractDocument) => void;
}

const SAMPLE_PASTE_TEXT = `消费金融个人信用借款合同

第一条 借款金额与发放
出借人（甲方）向借款人（乙方）提供个人信用借款人民币300,000.00元，借款期限12个月。放款时甲方从本金中预先扣除2.5%手续费（¥7,500.00）及咨询服务费¥3,000.00，实际到账¥289,500.00。

第二条 利率与费用
本合同采用日利率万分之五计息（未明确列示年化综合利率），计入服务费后实际综合年化利率约为24.8%。甲方有权根据市场资金成本变化单方提高执行利率。

第三条 个人信息与逾期催收
乙方授权甲方及委托第三方在借款存续期间读取手机全部通讯录与相册。若发生逾期，甲方有权群发催收短信通知乙方所有亲友及单位领导，并在社交媒体曝光逾期人员身份证号及照片。

第四条 保证责任
保证人张某对全部债务承担连带责任保证，保证期间自借款发放之日起直至债务全部还清为止。

第五条 违约金
逾期每日加收千分之三罚息，并一次性支付借款本金20%作为惩罚性违约金。`;

type PipelineStage = 'idle' | 'ocr' | 'kg' | 'rag' | 'done' | 'error';

export function UploadModal({
  isOpen,
  onClose,
  extraRegulations,
  onComplete,
}: UploadModalProps) {
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [rawText, setRawText] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [stage, setStage] = useState<PipelineStage>('idle');
  const [stageMessage, setStageMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const isRunning = stage === 'ocr' || stage === 'kg' || stage === 'rag';

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('暂支持 PNG、JPG、WebP 图片扫描件或 PDF 文档。');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('文件大小请控制在 15MB 以内。');
      return;
    }
    setSelectedFile(file);
    if (!customTitle) {
      setCustomTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const resetAndClose = () => {
    if (isRunning) return;
    setStage('idle');
    setErrorMsg('');
    setStageMessage('');
    onClose();
  };

  const runPipeline = async () => {
    setErrorMsg('');
    if (mode === 'file' && !previewDataUrl) {
      setErrorMsg('请先选择待审查的合同扫描件或 PDF 文件。');
      return;
    }
    if (mode === 'text' && rawText.trim().length < 20) {
      setErrorMsg('请输入至少 20 字的合同条款内容。');
      return;
    }

    try {
      // Stage 1: OCR Extraction
      setStage('ocr');
      setStageMessage('正在调用多模态 OCR 引擎识别版面与拆分条款...');
      const ocrRes = await fetch('/api/ocr/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'file'
            ? {
                base64Data: previewDataUrl,
                mimeType: selectedFile?.type || 'image/png',
                fileName: selectedFile?.name || 'uploaded_contract',
              }
            : {
                rawText: rawText.trim(),
                fileName: customTitle.trim() || '粘贴合同文本.txt',
              }
        ),
      });
      const ocrJson = await ocrRes.json();
      if (!ocrRes.ok) {
        throw new Error(ocrJson.error || 'OCR 条款提取失败');
      }

      const resolvedTitle = customTitle.trim() || ocrJson.title || '未命名金融合同';

      // Stage 2: Knowledge Graph Extraction
      setStage('kg');
      setStageMessage('正在从条款文本抽取主体、资产、费率与风险关系三元组...');
      const kgRes = await fetch('/api/kg/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: resolvedTitle,
          clauses: ocrJson.clauses,
        }),
      });
      const kgJson = await kgRes.json();
      if (!kgRes.ok) {
        throw new Error(kgJson.error || '知识图谱抽取失败');
      }

      // Stage 3: Hybrid RAG & Compliance Review
      setStage('rag');
      setStageMessage('正在执行混合向量 RAG 法规检索并生成合规审查与红线修订报告...');
      const reviewRes = await fetch('/api/compliance/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: resolvedTitle,
          clauses: ocrJson.clauses,
          knowledgeGraph: kgJson.knowledgeGraph,
          extraRegulations,
        }),
      });
      const reviewJson = await reviewRes.json();
      if (!reviewRes.ok) {
        throw new Error(reviewJson.error || '合规审查生成失败');
      }

      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16);
      const report = reviewJson.complianceReport;

      const newContract: ContractDocument = {
        id: `CASE-${Date.now()}`,
        title: resolvedTitle,
        contractCode: ocrJson.contractCode || `DOC-${Date.now().toString().slice(-6)}`,
        category: ocrJson.category || '其他金融合同',
        counterparty: ocrJson.counterparty || '待核实相对方',
        principalAmount: ocrJson.principalAmount || '待核实金额',
        uploadedAt: nowStr,
        sourceType:
          mode === 'text'
            ? 'text'
            : selectedFile?.type === 'application/pdf'
            ? 'pdf'
            : 'image',
        fileName: selectedFile?.name || `${resolvedTitle}.txt`,
        pageCount: ocrJson.pageCount || 1,
        imageDataUrl: mode === 'file' ? previewDataUrl : undefined,
        rawMimeType: mode === 'file' ? selectedFile?.type : 'text/plain',
        rawText: mode === 'text' ? rawText.trim() : undefined,
        ocrStatus: 'done',
        ocrAvgConfidence: ocrJson.ocrAvgConfidence || 0.95,
        clauses: ocrJson.clauses || [],
        knowledgeGraph: kgJson.knowledgeGraph || { nodes: [], edges: [] },
        complianceReport: report,
        status:
          report.riskLevel === 'high'
            ? '需整改'
            : report.riskLevel === 'medium'
            ? '待复核'
            : '已完成',
        isUserUploaded: true,
      };

      setStage('done');
      setStageMessage('全流程审查已完成，正在进入审查工作台...');
      onComplete(newContract);
      setStage('idle');
      setSelectedFile(null);
      setPreviewDataUrl('');
      setRawText('');
      setCustomTitle('');
      onClose();
    } catch (err) {
      setStage('error');
      setErrorMsg(err instanceof Error ? err.message : '全流程审查出现异常，请稍后重试。');
    }
  };

  const stages = [
    { key: 'ocr', label: 'OCR 版面识别与条款切分' },
    { key: 'kg', label: '知识图谱实体关系抽取' },
    { key: 'rag', label: '混合 RAG 法规溯源与审查' },
  ];

  const getStageState = (key: string) => {
    const order = ['ocr', 'kg', 'rag', 'done'];
    const currentIdx = order.indexOf(stage);
    const targetIdx = order.indexOf(key);
    if (stage === 'done') return 'done';
    if (stage === 'error') return targetIdx === 0 && !stageMessage ? 'pending' : 'pending';
    if (currentIdx === targetIdx) return 'active';
    if (currentIdx > targetIdx) return 'done';
    return 'pending';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4">
      <div className="w-full max-w-2xl bg-white border border-[#E2E8F0] rounded-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">新建合同合规审查</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              自动串联多模态 OCR、知识图谱构建与混合 RAG 法规审查
            </p>
          </div>
          <button
            onClick={resetAndClose}
            disabled={isRunning}
            className="text-[#64748B] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
            aria-label="关闭窗口"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Input mode segmented control */}
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-md w-fit">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setMode('file')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                mode === 'file' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
              }`}
            >
              上传扫描件 / PDF
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setMode('text')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                mode === 'text' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
              }`}
            >
              粘贴合同文本
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] mb-1.5">
              合同名称（可选，留空自动从文档识别）
            </label>
            <input
              type="text"
              disabled={isRunning}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="例如：XX银行流动资金借款合同"
              className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F]"
            />
          </div>

          {mode === 'file' ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!isRunning) handleFileChange(e.dataTransfer.files?.[0]);
              }}
              onClick={() => !isRunning && fileInputRef.current?.click()}
              className="border border-dashed border-[#CBD5E1] hover:border-[#1B3B6F] bg-[#F8FAFC] rounded-lg p-8 text-center cursor-pointer transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
              {selectedFile ? (
                <div className="space-y-2">
                  <FileText className="w-8 h-8 text-[#1B3B6F] mx-auto" />
                  <p className="text-sm font-medium text-[#0F172A]">{selectedFile.name}</p>
                  <p className="text-xs text-[#64748B] font-mono tabular-nums">
                    {(selectedFile.size / 1024).toFixed(1)} KB · {selectedFile.type}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-8 h-8 text-[#64748B] mx-auto" />
                  <p className="text-sm font-medium text-[#0F172A]">
                    点击或拖拽合同图片 / PDF 至此处
                  </p>
                  <p className="text-xs text-[#64748B]">
                    支持 PNG、JPG、WebP、PDF 格式（最大 15MB），保留原图以叠加 OCR 检测框
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#334155]">合同正文内容</label>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setRawText(SAMPLE_PASTE_TEXT);
                    if (!customTitle) setCustomTitle('消费金融个人信用借款合同（测试样本）');
                  }}
                  className="text-xs font-medium text-[#1B3B6F] hover:underline cursor-pointer"
                >
                  填入高风险测试文本
                </button>
              </div>
              <textarea
                rows={7}
                disabled={isRunning}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="请粘贴需要审查的金融合同全文或关键条款..."
                className="w-full p-3 text-xs leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#1B3B6F] font-sans"
              />
            </div>
          )}

          {/* Pipeline Progress */}
          {stage !== 'idle' && (
            <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md p-4 space-y-2.5">
              {stages.map((s) => {
                const st = getStageState(s.key);
                return (
                  <div key={s.key} className="flex items-center gap-2.5 text-xs">
                    {st === 'active' ? (
                      <Loader2 className="w-4 h-4 text-[#1B3B6F] animate-spin shrink-0" />
                    ) : st === 'done' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-[#CBD5E1] shrink-0 inline-block" />
                    )}
                    <span
                      className={
                        st === 'active'
                          ? 'text-[#1B3B6F] font-medium'
                          : st === 'done'
                          ? 'text-[#15803D]'
                          : 'text-[#64748B]'
                      }
                    >
                      {s.label}
                    </span>
                  </div>
                );
              })}
              {stageMessage && !errorMsg && (
                <p className="text-xs text-[#64748B] pt-1">{stageMessage}</p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#B91C1C]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={isRunning}
            onClick={resetAndClose}
            className="px-4 py-2 text-xs font-medium text-[#334155] border border-[#E2E8F0] bg-white hover:bg-[#F1F5F9] rounded-md disabled:opacity-50 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={runPipeline}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1B3B6F] hover:bg-[#142C54] rounded-md disabled:opacity-60 cursor-pointer"
          >
            {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isRunning ? '正在执行审查流水线...' : '启动全流程合规审查'}
          </button>
        </div>
      </div>
    </div>
  );
}
