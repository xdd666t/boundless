import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  FolderPlus,
  Loader2,
  QrCode,
  Save,
  ScanLine,
  Wand2,
} from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, extractErrorMessage, formatBytes } from '../../../shared/utils';
import {
  computeContrastRatio,
  mapQrErrorToFriendlyMessage,
} from '../services/paletteCardService';
import { decodeQrFromImageUrl, generateQrPng } from '../services/paletteQrService';
import type { QrErrorLevel } from '../types';

export interface QrStudioViewProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('加载中心 Logo 失败'));
    img.src = url;
  });
}

const QrScanCard: React.FC<{
  hasAsset: boolean;
  scanBusy: boolean;
  decodedQr: string | null;
  onScan: () => void;
  onCopy: (text: string) => void;
  onApplyToGenerator: (text: string) => void;
}> = ({ hasAsset, scanBusy, decodedQr, onScan, onCopy, onApplyToGenerator }) => (
  <div className="space-y-2 rounded-xl border border-line/80 bg-canvas/65 p-2.5">
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-1.5 text-2xs font-bold text-ink">
        <ScanLine className="h-3.5 w-3.5 text-accent-ink" />
        识别图片二维码
      </span>
      <button
        type="button"
        disabled={!hasAsset || scanBusy}
        onClick={onScan}
        className="upm-btn-secondary px-2 py-0.5 text-3xs"
      >
        {scanBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ScanLine className="h-3 w-3" />}
        扫描当前图
      </button>
    </div>
    {decodedQr && (
      <div className="space-y-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2 text-2xs">
        <div className="break-all font-mono text-ink">{decodedQr}</div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onCopy(decodedQr)} className="upm-btn-secondary px-2 py-0.5 text-3xs">
            <Copy className="h-3 w-3" />
            复制文本
          </button>
          <button type="button" onClick={() => onApplyToGenerator(decodedQr)} className="upm-btn-primary px-2 py-0.5 text-3xs">
            <Wand2 className="h-3 w-3" />
            转为美化码
          </button>
        </div>
      </div>
    )}
  </div>
);

const QrSettingsSection: React.FC<{
  qrText: string;
  genError: string | null;
  qrSize: number;
  effectiveEc: QrErrorLevel;
  qrFg: string;
  qrBg: string;
  lowContrast: boolean;
  contrastRatio: number;
  embedLogo: boolean;
  assets: readonly ImageAsset[];
  logoAssetId: string;
  onChangeText: (v: string) => void;
  onChangeSize: (v: number) => void;
  onChangeEc: (v: QrErrorLevel) => void;
  onChangeFg: (v: string) => void;
  onChangeBg: (v: string) => void;
  onToggleLogo: (v: boolean) => void;
  onChangeLogoAsset: (id: string) => void;
}> = (s) => (
  <>
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-2xs">
        <span className="font-bold text-ink">二维码内容</span>
        <span className="font-mono text-3xs text-ink-subtle tabular-nums">{s.qrText.length} 字符</span>
      </div>
      <textarea
        rows={3}
        value={s.qrText}
        onChange={(e) => s.onChangeText(e.target.value)}
        placeholder="输入网址、纯文本、Wi-Fi 或名片内容…"
        className={cn(
          'w-full rounded-lg border bg-canvas p-2 text-xs text-ink outline-none focus:border-accent',
          s.genError ? 'border-danger' : 'border-line'
        )}
      />
      {s.genError && (
        <div data-testid="qr-error-msg" className="rounded-lg border border-danger/35 bg-danger/10 px-2.5 py-1.5 text-3xs font-medium text-danger">
          {s.genError}
        </div>
      )}
    </div>

    <div className="space-y-2.5 rounded-xl border border-line/80 bg-canvas/65 p-2.5 text-3xs text-ink-muted">
      <label className="block space-y-1">
        <div className="flex justify-between"><span>导出尺寸</span><span className="font-mono text-ink">{s.qrSize} px</span></div>
        <input type="range" min={160} max={768} step={32} value={s.qrSize} onChange={(e) => s.onChangeSize(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
      </label>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span>容错等级</span>
          {s.embedLogo && <span className="text-[10px] font-medium text-accent-ink">嵌 Logo 已锁定 H</span>}
        </div>
        <div className="grid grid-cols-4 gap-1">
          {(['L', 'M', 'Q', 'H'] as const).map((lv) => (
            <button
              key={lv}
              type="button"
              disabled={s.embedLogo && lv !== 'H'}
              onClick={() => s.onChangeEc(lv)}
              className={cn(
                'rounded border py-1 font-mono text-3xs transition disabled:cursor-not-allowed disabled:opacity-40',
                s.effectiveEc === lv
                  ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                  : 'border-line bg-surface text-ink-muted'
              )}
            >
              {lv}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex items-center justify-between rounded-lg border border-line bg-surface px-2 py-1">
          <span>前景色</span>
          <input type="color" aria-label="二维码前景色" value={s.qrFg} onChange={(e) => s.onChangeFg(e.target.value)} className="h-5 w-7 cursor-pointer" />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-line bg-surface px-2 py-1">
          <span>背景色</span>
          <input type="color" aria-label="二维码背景色" value={s.qrBg} onChange={(e) => s.onChangeBg(e.target.value)} className="h-5 w-7 cursor-pointer" />
        </label>
      </div>

      {s.lowContrast && (
        <div data-testid="qr-contrast-warning" className="flex items-start gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-2 py-1.5 text-3xs font-medium text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>前景与背景对比度偏低（{s.contrastRatio}:1），可能难以扫码识别</span>
        </div>
      )}

      <div className="space-y-1.5 border-t border-line/70 pt-2">
        <label className="flex cursor-pointer items-center justify-between text-2xs text-ink">
          <span>嵌入中心 Logo</span>
          <input type="checkbox" disabled={s.assets.length === 0} checked={s.embedLogo} onChange={(e) => s.onToggleLogo(e.target.checked)} className="h-3.5 w-3.5 accent-accent" />
        </label>
        {s.embedLogo && s.assets.length > 0 && (
          <select
            aria-label="选择中心 Logo 图片"
            value={s.logoAssetId}
            onChange={(e) => s.onChangeLogoAsset(e.target.value)}
            className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
          >
            {s.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>
    </div>
  </>
);

export const QrStudioView: React.FC<QrStudioViewProps> = (p) => {
  const [qrText, setQrText] = useState('https://github.com/xdd666t/mote');
  const [qrSize, setQrSize] = useState(320);
  const [qrFg, setQrFg] = useState('#0f172a');
  const [qrBg, setQrBg] = useState('#ffffff');
  const [qrEc, setQrEc] = useState<QrErrorLevel>('M');
  const [embedLogo, setEmbedLogo] = useState(false);
  const [logoAssetId, setLogoAssetId] = useState<string>(p.activeAsset?.id ?? p.assets[0]?.id ?? '');
  const [qrResult, setQrResult] = useState<{ bytes: Uint8Array; blobUrl: string; size: number } | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [decodedQr, setDecodedQr] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);

  const reqSeqRef = useRef(0);
  const resultUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!p.assets.some((a) => a.id === logoAssetId)) {
      setLogoAssetId(p.activeAsset?.id ?? p.assets[0]?.id ?? '');
    }
    if (p.assets.length === 0) setEmbedLogo(false);
  }, [p.assets, p.activeAsset?.id, logoAssetId]);

  useEffect(() => {
    setDecodedQr(null);
  }, [p.activeAsset?.id]);

  useEffect(() => {
    return () => {
      if (resultUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  const logoAsset = useMemo(
    () => p.assets.find((a) => a.id === logoAssetId) ?? p.activeAsset ?? null,
    [p.assets, logoAssetId, p.activeAsset]
  );
  const effectiveEc: QrErrorLevel = embedLogo ? 'H' : qrEc;
  const contrastRatio = useMemo(() => computeContrastRatio(qrFg, qrBg), [qrFg, qrBg]);
  const lowContrast = contrastRatio < 2.5;

  useEffect(() => {
    const trimmed = qrText.trim();
    const seq = ++reqSeqRef.current;
    if (!trimmed) {
      setGenError('请输入要生成二维码的文本或网址');
      return;
    }
    const timer = window.setTimeout(() => {
      setGenBusy(true);
      void (async () => {
        try {
          const logoImg =
            embedLogo && logoAsset?.originalUrl ? await loadImageElement(logoAsset.originalUrl) : null;
          const res = await generateQrPng({
            text: trimmed,
            size: qrSize,
            fgColor: qrFg,
            bgColor: qrBg,
            errorCorrectionLevel: effectiveEc,
            logoImage: logoImg,
          });
          if (seq !== reqSeqRef.current) {
            if (res.blobUrl.startsWith('blob:')) URL.revokeObjectURL(res.blobUrl);
            return;
          }
          if (resultUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(resultUrlRef.current);
          resultUrlRef.current = res.blobUrl;
          setQrResult(res);
          setGenError(null);
        } catch (err) {
          if (seq === reqSeqRef.current) {
            setGenError(mapQrErrorToFriendlyMessage(err));
          }
        } finally {
          if (seq === reqSeqRef.current) setGenBusy(false);
        }
      })();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [qrText, qrSize, qrFg, qrBg, effectiveEc, embedLogo, logoAsset?.id, logoAsset?.originalUrl]);

  const handleScanQr = async () => {
    if (!p.activeAsset?.originalUrl || scanBusy) return;
    setScanBusy(true);
    try {
      const text = await decodeQrFromImageUrl(p.activeAsset.originalUrl);
      setDecodedQr(text);
      p.onPushToast('二维码识别成功', 'success');
    } catch {
      setDecodedQr(null);
      p.onPushToast('当前图片中未识别到有效二维码', 'warning');
    } finally {
      setScanBusy(false);
    }
  };

  const handleEnqueueQr = async () => {
    if (!qrResult || importing) return;
    setImporting(true);
    try {
      const added = await p.onImportGeneratedBytes(
        qrResult.bytes,
        `qrcode_${qrResult.size}x${qrResult.size}_${Date.now()}.png`,
        'image/png'
      );
      if (added) p.onPushToast('二维码已加入处理队列', 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '二维码入队失败'), 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 md:flex-row">
      {/* Left live QR stage */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <div className="upm-checkerboard relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-line/80 p-5">
          {genBusy && (
            <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-surface/90 px-2 py-0.5 text-3xs text-ink-muted shadow-soft">
              <Loader2 className="h-3 w-3 animate-spin text-accent-ink" />
              实时生成中…
            </span>
          )}
          {qrResult ? (
            <img
              src={qrResult.blobUrl}
              alt="实时二维码预览"
              className="max-h-full max-w-full rounded-xl border border-line bg-white object-contain shadow-soft"
            />
          ) : (
            <div className="text-center text-xs text-ink-muted">
              <QrCode className="mx-auto mb-2 h-8 w-8 text-ink-subtle" />
              <p>输入文本或网址即刻实时预览高清二维码</p>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface/85 px-3 py-2 text-2xs">
          <span className="font-mono text-ink-muted tabular-nums">
            {qrResult
              ? `${qrResult.size}×${qrResult.size} px · ${formatBytes(qrResult.bytes.byteLength)} · 容错 ${effectiveEc}`
              : '等待输入内容'}
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={!qrResult || Boolean(genError) || importing} onClick={() => void handleEnqueueQr()} className="upm-btn-secondary px-2.5 py-1 text-3xs">
              {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderPlus className="h-3 w-3" />}
              入队
            </button>
            <button type="button" disabled={!qrResult || Boolean(genError)} onClick={() => qrResult && void p.onCopyBytes(qrResult.bytes, 'image/png')} className="upm-btn-secondary px-2.5 py-1 text-3xs">
              <Copy className="h-3 w-3" />
              复制
            </button>
            <button type="button" disabled={!qrResult || Boolean(genError)} onClick={() => qrResult && void p.onSaveBytes(qrResult.bytes, `qrcode_${qrResult.size}.png`, 'png')} className="upm-btn-primary px-2.5 py-1 text-3xs">
              <Save className="h-3 w-3" />
              另存
            </button>
          </div>
        </div>
      </div>

      {/* Right controls + QR scan */}
      {!p.inspectorCollapsed && (
      <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface/80 md:w-[244px] lg:w-[264px]">
        <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <QrSettingsSection
            qrText={qrText}
            genError={genError}
            qrSize={qrSize}
            effectiveEc={effectiveEc}
            qrFg={qrFg}
            qrBg={qrBg}
            lowContrast={lowContrast}
            contrastRatio={contrastRatio}
            embedLogo={embedLogo}
            assets={p.assets}
            logoAssetId={logoAsset?.id ?? ''}
            onChangeText={setQrText}
            onChangeSize={setQrSize}
            onChangeEc={setQrEc}
            onChangeFg={setQrFg}
            onChangeBg={setQrBg}
            onToggleLogo={setEmbedLogo}
            onChangeLogoAsset={setLogoAssetId}
          />

          <QrScanCard
            hasAsset={Boolean(p.activeAsset)}
            scanBusy={scanBusy}
            decodedQr={decodedQr}
            onScan={() => void handleScanQr()}
            onCopy={(txt) => void p.onCopyText(txt).then(() => p.onPushToast('已复制识别结果', 'info'))}
            onApplyToGenerator={(txt) => {
              setQrText(txt);
              p.onPushToast('已填入美化码内容，正在实时生成', 'success');
            }}
          />
        </div>
      </aside>
      )}
    </div>
  );
};
