import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertCircle,
  Copy,
  Eye,
  EyeOff,
  Files,
  FolderOpen,
  Lock,
  Radio,
  RotateCcw,
  Search,
  Square,
  Unlock,
  Wand2,
} from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceNumber, useTraceState, useTraceString } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "./generated/traceKeys";
import { formatBytes } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteCard,
  MoteFilterPills,
  MoteInput,
  MoteSegmentedTabs,
  MoteSelect,
  MoteSwitch,
  showMoteToast,
} from "@boundless/workshop-sdk";

type FileSubTab = "lan" | "age" | "rename" | "dedup";

interface LANStatus {
  running: boolean;
  shareDir: string;
  url: string;
  pinCode: string;
  allowUpload: boolean;
  fileCount: number;
  sharedText?: string;
}

interface RenameItem {
  oldPath: string;
  oldName: string;
  newName: string;
  changed: boolean;
  conflict: boolean;
  reason?: string;
}

interface DedupResult {
  rootDir: string;
  scannedFiles: number;
  duplicateGroups: Array<{ hash: string; sizeBytes: number; paths: string[] }>;
  reclaimableBytes: number;
  elapsedMs: number;
}

const normalizeFileSubTab = (raw: string): FileSubTab =>
  raw === "age" || raw === "rename" || raw === "dedup" ? raw : "lan";

const normalizeCaseMode = (raw: string): "keep" | "lower" | "upper" =>
  raw === "lower" || raw === "upper" ? raw : "keep";

export const FilesAndLanTab: React.FC<{
  readonly initialSub?: FileSubTab;
  readonly initialAgePath?: string;
  readonly relaySeq?: number;
  readonly nativeAvailable?: boolean;
}> = ({ initialSub, initialAgePath, relaySeq, nativeAvailable }) => {
  const env = useAppEnvironment();
  const isNative =
    nativeAvailable ??
    (typeof env.backend.isNativeBackendAvailable === "function"
      ? env.backend.isNativeBackendAvailable()
      : true);
  const [sub, setSub] = useTraceState<FileSubTab>(SysGeekTraceKeys.sysgeekFilesSubtab, normalizeFileSubTab);

  const [lanDir, setLanDir] = useTraceString(SysGeekTraceKeys.sysgeekLanDir);
  const [lanPort, setLanPort] = useTraceNumber(SysGeekTraceKeys.sysgeekLanPort, 1024, 65535);
  const [lanPortDraft, setLanPortDraft] = useState(String(lanPort));
  const [lanAllowUp, setLanAllowUp] = useTraceBool(SysGeekTraceKeys.sysgeekLanAllowUp);
  const [lanStatus, setLanStatus] = useState<LANStatus | null>(null);
  const [lanSharedText, setLanSharedText] = useState("");
  const [lanQR, setLanQR] = useState("");
  const [busy, setBusy] = useState(false);

  const [ageMode, setAgeMode] = useState<"encrypt" | "decrypt">("encrypt");
  const [agePath, setAgePath] = useState(initialAgePath ?? "");
  const [agePass, setAgePass] = useState("");
  const [agePassConfirm, setAgePassConfirm] = useState("");
  const [showAgePass, setShowAgePass] = useState(false);
  const [ageResult, setAgeResult] = useState("");

  const [renDir, setRenDir] = useTraceString(SysGeekTraceKeys.sysgeekRenameDir);
  const [findPattern, setFindPattern] = useState("");
  const [replaceWith, setReplaceWith] = useState("");
  const [useRegex, setUseRegex] = useTraceBool(SysGeekTraceKeys.sysgeekRenameRegex);
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [addSequence, setAddSequence] = useTraceBool(SysGeekTraceKeys.sysgeekRenameSeq);
  const [caseMode, setCaseMode] = useTraceState<"keep" | "lower" | "upper">(
    SysGeekTraceKeys.sysgeekRenameCase,
    normalizeCaseMode,
  );
  const [replaceExt, setReplaceExt] = useState("");
  const [renItems, setRenItems] = useState<RenameItem[]>([]);
  const [previewedSig, setPreviewedSig] = useState<string | null>(null);

  const [dedupDir, setDedupDir] = useTraceString(SysGeekTraceKeys.sysgeekDedupDir);
  const [dedupMinKB, setDedupMinKB] = useTraceNumber(SysGeekTraceKeys.sysgeekDedupMinKb, 0);
  const [dedupMinKBDraft, setDedupMinKBDraft] = useState(String(dedupMinKB));
  const [dedupRes, setDedupRes] = useState<DedupResult | null>(null);

  useEffect(() => {
    setLanPortDraft(String(lanPort));
  }, [lanPort]);

  useEffect(() => {
    setDedupMinKBDraft(String(dedupMinKB));
  }, [dedupMinKB]);

  useEffect(() => {
    if (initialSub) setSub(initialSub);
    if (initialAgePath) {
      setAgePath(initialAgePath);
      setAgeResult("");
    }
  }, [initialSub, initialAgePath, relaySeq, setSub]);

  useEffect(() => {
    if (!isNative) return;
    void env.backend
      .call("sys.lanShareStatus", {})
      .then((res) => {
        const st = res as unknown as LANStatus;
        setLanStatus(st);
        if (typeof st.sharedText === "string") setLanSharedText(st.sharedText);
      })
      .catch(() => {});
  }, [env, isNative]);

  useEffect(() => {
    if (!lanStatus?.running || !lanStatus.url) {
      setLanQR("");
      return;
    }
    void QRCode.toDataURL(lanStatus.url, { width: 184, margin: 1 }).then(setLanQR).catch(() => {});
  }, [lanStatus]);

  const commitLanPort = (): number => {
    const parsed = Number.parseInt(lanPortDraft.trim(), 10);
    const valid = Number.isFinite(parsed) ? Math.min(65535, Math.max(1024, parsed)) : lanPort;
    setLanPort(valid);
    setLanPortDraft(String(valid));
    return valid;
  };

  const commitDedupMinKB = (): number => {
    const parsed = Number.parseInt(dedupMinKBDraft.trim(), 10);
    const valid = Number.isFinite(parsed) && parsed >= 0 ? parsed : dedupMinKB;
    setDedupMinKB(valid);
    setDedupMinKBDraft(String(valid));
    return valid;
  };

  const startLan = async () => {
    if (!lanDir.trim()) {
      showMoteToast("请先选择要共享的文件夹");
      return;
    }
    const targetPort = commitLanPort();
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.lanShareStart", {
        shareDir: lanDir.trim(),
        port: targetPort,
        allowUpload: lanAllowUp,
      })) as unknown as LANStatus;
      setLanStatus(res);
      showMoteToast(`局域网快传已启动，PIN：${res.pinCode}`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const stopLan = async () => {
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.lanShareStop", {})) as unknown as LANStatus;
      setLanStatus(res);
      showMoteToast("局域网快传已关闭");
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "关闭服务失败");
    } finally {
      setBusy(false);
    }
  };

  const ageMismatch = ageMode === "encrypt" && agePassConfirm.length > 0 && agePass !== agePassConfirm;
  const ageSubmitDisabled =
    !isNative ||
    busy ||
    !agePass ||
    (ageMode === "encrypt" && agePass !== agePassConfirm);

  const runAge = async (mode: "encrypt" | "decrypt") => {
    if (!isNative) {
      showMoteToast("未连接本地引擎，无法执行本地加解密");
      return;
    }
    if (!agePath.trim() || !agePass) {
      showMoteToast("请选择目标文件并输入口令");
      return;
    }
    if (mode === "encrypt" && agePass !== agePassConfirm) {
      showMoteToast("两次口令不一致，请重新核对");
      return;
    }
    setBusy(true);
    try {
      const method = mode === "encrypt" ? "sys.ageEncrypt" : "sys.ageDecrypt";
      const res = (await env.backend.call(method, {
        inputPath: agePath.trim(),
        passphrase: agePass,
      })) as unknown as { outputPath: string; afterBytes: number };
      setAgeResult(res.outputPath);
      showMoteToast(`${mode === "encrypt" ? "加密" : "解密"}完成：${formatBytes(res.afterBytes)}`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const renameReq = {
    dirPath: renDir.trim(),
    findPattern,
    replaceWith,
    useRegex,
    prefix,
    suffix,
    addSequence,
    caseMode,
    replaceExt,
  };
  const currentRenameSig = JSON.stringify(renameReq);
  const renamePreviewStale = previewedSig !== null && previewedSig !== currentRenameSig;
  const renameConflictCount = renItems.filter((it) => it.conflict).length;
  const renameChangedCount = renItems.filter((it) => it.changed).length;

  const previewRename = async () => {
    if (!renDir.trim()) {
      showMoteToast("请先选择目录");
      return;
    }
    try {
      const res = await env.backend.call("sys.previewRename", renameReq);
      setRenItems((res.items ?? []) as RenameItem[]);
      setPreviewedSig(currentRenameSig);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    }
  };

  const executeRename = async () => {
    if (renamePreviewStale) {
      showMoteToast("重命名规则已修改，请先点击「预览」核对新结果");
      return;
    }
    if (renameConflictCount > 0) {
      showMoteToast("存在文件名冲突或非法字符，请先调整规则");
      return;
    }
    setBusy(true);
    try {
      const res = await env.backend.call("sys.executeRename", renameReq);
      showMoteToast(`已成功重命名 ${res.renamed} 个文件（支持一键撤销）`);
      await previewRename();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const undoRename = async () => {
    setBusy(true);
    try {
      const res = await env.backend.call("sys.undoRename", {});
      showMoteToast(`已回滚恢复 ${res.restored} 个文件名`);
      if (renDir.trim()) await previewRename();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const scanDuplicates = async () => {
    if (!dedupDir.trim()) {
      showMoteToast("请先选择待扫描目录");
      return;
    }
    const minKB = commitDedupMinKB();
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.scanDuplicates", {
        rootDir: dedupDir.trim(),
        minSizeBytes: minKB > 0 ? minKB * 1024 : 1,
      })) as unknown as DedupResult;
      setDedupRes(res);
      showMoteToast(`扫描完成：${res.scannedFiles} 个文件，发现 ${res.duplicateGroups?.length ?? 0} 组重复`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const pickDirectory = async (title: string, onPicked: (path: string) => void) => {
    try {
      const res = await env.backend.call("host.pickDirectory", { title });
      if (res.path) onPicked(res.path);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "打开目录选择器失败");
    }
  };

  const showInFolder = (path: string) => {
    void env.backend.call("host.showInFolder", { path }).catch((err) => {
      showMoteToast(err instanceof Error ? err.message : "定位文件失败");
    });
  };

  return (
    <div className="flex flex-col gap-3.5">
      {!isNative && (
        <div
          data-testid="files-lan-native-unavailable"
          className="flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs"
          style={{
            backgroundColor: "var(--mote-warning-soft)",
            color: "var(--mote-text-primary)",
            border: "1px solid var(--mote-border)",
          }}
        >
          <AlertCircle size={14} className="shrink-0" />
          <span>未连接本地引擎，快传、流式加密、批量重命名与 SHA-256 查重需连接本地引擎后使用。</span>
        </div>
      )}
      <div>
        <MoteFilterPills
          value={sub}
          onChange={setSub}
          items={[
            { id: "lan", label: "局域网快传", icon: <Radio size={12} /> },
            { id: "age", label: "age 流式加密", icon: <Lock size={12} /> },
            { id: "rename", label: "批量重命名", icon: <Wand2 size={12} /> },
            { id: "dedup", label: "SHA-256 查重", icon: <Files size={12} /> },
          ]}
        />
      </div>

      {sub === "lan" && (
        <MoteCard className="grid grid-cols-1 gap-4 p-5 md:grid-cols-3">
          <div className="flex flex-col gap-3.5 md:col-span-2">
            <div className="text-[13px] font-semibold">局域网扫码互传（6 位动态 PIN 保护）</div>
            <div className="flex gap-2">
              <MoteInput value={lanDir} onChange={(e) => setLanDir(e.target.value)} placeholder="选择共享给手机/平板的本地目录..." />
              <MoteButton
                variant="secondary"
                disabled={!isNative}
                icon={<FolderOpen size={14} />}
                onClick={() => void pickDirectory("选择共享目录", setLanDir)}
              >
                选目录
              </MoteButton>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span style={{ color: "var(--mote-text-secondary)" }}>服务端口 (1024-65535)</span>
                <MoteInput
                  type="number"
                  min={1024}
                  max={65535}
                  value={lanPortDraft}
                  onChange={(e) => setLanPortDraft(e.target.value)}
                  onBlur={() => commitLanPort()}
                />
              </label>
              <div className="flex flex-col gap-1 text-xs">
                <span style={{ color: "var(--mote-text-secondary)" }}>上传权限</span>
                <div
                  className="box-border flex h-9 w-full items-center justify-between rounded-[10px] px-3 text-xs"
                  style={{
                    backgroundColor: "var(--mote-surface-subtle)",
                    border: "1px solid var(--mote-border)",
                  }}
                >
                  <span style={{ color: "var(--mote-text-primary)" }}>允许扫码上传到此目录</span>
                  <MoteSwitch checked={lanAllowUp} onChange={setLanAllowUp} ariaLabel="允许反向上传" />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {lanStatus?.running ? (
                <MoteButton variant="danger" icon={<Square size={12} />} disabled={!isNative || busy} onClick={() => void stopLan()}>
                  停止服务
                </MoteButton>
              ) : (
                <MoteButton variant="primary" icon={<Radio size={14} />} disabled={!isNative || busy} onClick={() => void startLan()}>
                  开启扫码快传
                </MoteButton>
              )}
              <span className="text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                局域网内设备凭 PIN 可访问/上传
              </span>
              {lanStatus?.running && (
                <MoteButton
                  variant="secondary"
                  icon={<Copy size={13} />}
                  onClick={() =>
                    void env.backend
                      .call("host.writeClipboard", { text: lanStatus.url })
                      .then(() => showMoteToast("已复制访问链接"))
                      .catch((err) => showMoteToast(err instanceof Error ? err.message : "复制失败"))
                  }
                >
                  复制链接
                </MoteButton>
              )}
            </div>
            {lanStatus?.running && (
              <div
                className="flex flex-col gap-2 rounded-[11px] p-3 text-xs"
                style={{ backgroundColor: "var(--mote-surface-subtle)" }}
              >
                <div>访问地址：<code className="font-mono font-semibold">{lanStatus.url}</code></div>
                <div>
                  PIN：<strong className="font-mono text-sm" style={{ color: "var(--mote-accent-text)" }}>{lanStatus.pinCode}</strong> · 共享 {lanStatus.fileCount} 项
                </div>
                <div className="mt-1 flex gap-2">
                  <MoteInput
                    value={lanSharedText}
                    onChange={(e) => setLanSharedText(e.target.value)}
                    placeholder="电脑 ↔ 手机双向文本/链接快传..."
                    className="h-8 flex-1 text-xs"
                  />
                  <MoteButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const next = (await env.backend.call("sys.lanShareSetText", { text: lanSharedText })) as unknown as LANStatus;
                        setLanStatus(next);
                        showMoteToast("已同步文本到手机端页面");
                      } catch (err) {
                        showMoteToast(err instanceof Error ? err.message : "推送文本失败");
                      }
                    }}
                  >
                    推送到手机
                  </MoteButton>
                  <MoteButton
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      try {
                        const next = (await env.backend.call("sys.lanShareStatus", {})) as unknown as LANStatus;
                        setLanStatus(next);
                        setLanSharedText(next.sharedText ?? "");
                        showMoteToast("已拉取手机最新发送的文本");
                      } catch (err) {
                        showMoteToast(err instanceof Error ? err.message : "拉取文本失败");
                      }
                    }}
                  >
                    拉取
                  </MoteButton>
                </div>
              </div>
            )}
          </div>
          <div
            className="flex flex-col items-center justify-center rounded-[14px] p-4"
            style={{
              backgroundColor: "var(--mote-surface-subtle)",
              border: lanQR ? "1px solid var(--mote-border)" : "1px dashed var(--mote-border-strong)",
            }}
          >
            {lanQR ? (
              <img src={lanQR} alt="局域网扫码快传二维码" className="h-[172px] w-[172px] rounded-[12px] bg-white p-2 shadow-sm" />
            ) : (
              <span className="text-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
                启动后展示扫码访问二维码
              </span>
            )}
          </div>
        </MoteCard>
      )}

      {sub === "age" && (
        <MoteCard className="flex flex-col gap-3.5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-semibold">age 零信任流式加解密（开源标准）</div>
            <MoteSegmentedTabs
              variant="subtle"
              value={ageMode}
              onChange={(m) => {
                setAgeMode(m);
                setAgePassConfirm("");
                setAgeResult("");
              }}
              items={[
                { id: "encrypt", label: "加密模式" },
                { id: "decrypt", label: "解密模式" },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex gap-2">
              <MoteInput
                value={agePath}
                onChange={(e) => {
                  setAgePath(e.target.value);
                  setAgeResult("");
                }}
                placeholder={ageMode === "encrypt" ? "选择待加密文件..." : "选择待解密 .age 密文..."}
              />
              <MoteButton
                variant="secondary"
                disabled={!isNative}
                icon={<FolderOpen size={14} />}
                aria-label="选择目标文件"
                onClick={async () => {
                  try {
                    const res = await env.backend.call("host.pickFile", { title: "选择文件" });
                    if (res.path) {
                      setAgePath(res.path);
                      setAgeResult("");
                    }
                  } catch (err) {
                    showMoteToast(err instanceof Error ? err.message : "打开文件选择器失败");
                  }
                }}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <MoteInput
                type={showAgePass ? "text" : "password"}
                value={agePass}
                onChange={(e) => setAgePass(e.target.value)}
                placeholder={ageMode === "encrypt" ? "输入加密强口令..." : "输入解密口令..."}
                aria-label="age 口令"
                autoComplete={ageMode === "encrypt" ? "new-password" : "current-password"}
              />
              <MoteButton
                size="sm"
                variant="ghost"
                aria-label={showAgePass ? "隐藏口令" : "显示口令"}
                title={showAgePass ? "隐藏口令" : "显示口令"}
                onClick={() => setShowAgePass((v) => !v)}
              >
                {showAgePass ? <EyeOff size={14} /> : <Eye size={14} />}
              </MoteButton>
            </div>
          </div>
          {ageMode === "encrypt" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="hidden sm:block" />
              <div className="flex flex-col gap-1">
                <MoteInput
                  type={showAgePass ? "text" : "password"}
                  value={agePassConfirm}
                  onChange={(e) => setAgePassConfirm(e.target.value)}
                  placeholder="确认加密口令..."
                  aria-label="确认口令"
                  autoComplete="new-password"
                />
                {ageMismatch && (
                  <span
                    data-testid="age-pass-mismatch"
                    className="text-[11px] font-medium"
                    style={{ color: "var(--mote-danger)" }}
                  >
                    两次口令不一致
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            {ageMode === "encrypt" ? (
              <MoteButton
                variant="primary"
                icon={<Lock size={13} />}
                disabled={ageSubmitDisabled}
                onClick={() => void runAge("encrypt")}
              >
                加密为 .age
              </MoteButton>
            ) : (
              <MoteButton
                variant="primary"
                icon={<Unlock size={13} />}
                disabled={ageSubmitDisabled}
                onClick={() => void runAge("decrypt")}
              >
                解密 .age
              </MoteButton>
            )}
          </div>
          {ageResult && (
            <div
              className="flex items-center justify-between gap-2 rounded-[9px] px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--mote-success-soft)", color: "var(--mote-success)" }}
            >
              <span className="truncate font-mono">{ageResult}</span>
              <MoteButton size="sm" variant="secondary" icon={<FolderOpen size={12} />} onClick={() => showInFolder(ageResult)}>
                定位产物
              </MoteButton>
            </div>
          )}
        </MoteCard>
      )}

      {sub === "rename" && (
        <MoteCard className="flex flex-col gap-3.5 p-5">
          <div className="flex flex-wrap gap-2">
            <div className="min-w-[240px] flex-1">
              <MoteInput value={renDir} onChange={(e) => setRenDir(e.target.value)} placeholder="选择批量重命名目标目录..." />
            </div>
            <MoteButton
              variant="secondary"
              disabled={!isNative}
              icon={<FolderOpen size={13} />}
              onClick={() => void pickDirectory("选择目录", setRenDir)}
            >
              选目录
            </MoteButton>
            <MoteButton variant="secondary" disabled={!isNative} onClick={() => void previewRename()}>预览</MoteButton>
            <MoteButton
              variant="primary"
              disabled={!isNative || busy || renItems.length === 0 || renameChangedCount === 0 || renameConflictCount > 0 || renamePreviewStale}
              onClick={() => void executeRename()}
            >
              执行
            </MoteButton>
            <MoteButton variant="secondary" icon={<RotateCcw size={13} />} disabled={!isNative || busy} onClick={() => void undoRename()}>
              撤销
            </MoteButton>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MoteInput value={findPattern} onChange={(e) => setFindPattern(e.target.value)} placeholder="查找文本或正则" />
            <MoteInput value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder="替换为..." />
            <MoteInput value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="统一前缀" />
            <MoteInput value={suffix} onChange={(e) => setSuffix(e.target.value)} placeholder="统一后缀" />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: "var(--mote-text-secondary)" }}>
            <div className="flex items-center gap-2">
              <MoteSwitch checked={useRegex} onChange={setUseRegex} ariaLabel="使用正则表达式" />
              <span>正则表达式</span>
            </div>
            <div className="flex items-center gap-2">
              <MoteSwitch checked={addSequence} onChange={setAddSequence} ariaLabel="追加递增序号" />
              <span>追加 _001 序号</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span>大小写:</span>
              <MoteSelect
                compact
                aria-label="文件名大小写转换"
                value={caseMode}
                onValueChange={(v) => setCaseMode(v as "keep" | "lower" | "upper")}
                options={[
                  { value: "keep", label: "保持" },
                  { value: "lower", label: "全小写" },
                  { value: "upper", label: "全大写" },
                ]}
              />
            </div>
            <MoteInput value={replaceExt} onChange={(e) => setReplaceExt(e.target.value)} placeholder="改扩展名 (.jpg)" className="h-7 w-32 text-xs font-mono" />
          </div>
          {renItems.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--mote-text-secondary)" }}>
                <span>
                  共 {renItems.length} 项 · 待变更 {renameChangedCount} 项
                  {renItems.length > 80 ? "（表格仅展示前 80 项）" : ""}
                </span>
                <div className="flex items-center gap-1.5">
                  {renamePreviewStale && <MoteBadge tone="warning">规则已改，请重新预览</MoteBadge>}
                  {renameConflictCount > 0 && <MoteBadge tone="danger">存在 {renameConflictCount} 处冲突</MoteBadge>}
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto rounded-[11px]" style={{ border: "1px solid var(--mote-border)" }}>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ backgroundColor: "var(--mote-surface-subtle)", borderBottom: "1px solid var(--mote-border)", color: "var(--mote-text-tertiary)" }}>
                      <th className="px-3.5 py-2 font-medium">原文件名</th>
                      <th className="px-3.5 py-2 font-medium">新文件名</th>
                      <th className="px-3.5 py-2 font-medium">状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renItems.slice(0, 80).map((it) => (
                      <tr key={it.oldPath} style={{ borderBottom: "1px solid var(--mote-border)" }}>
                        <td className="px-3.5 py-1.5 font-mono">{it.oldName}</td>
                        <td className="px-3.5 py-1.5 font-mono font-medium" style={{ color: it.conflict ? "var(--mote-danger)" : it.changed ? "var(--mote-accent-text)" : "var(--mote-text-tertiary)" }}>
                          {it.newName}
                        </td>
                        <td className="px-3.5 py-1.5">
                          {it.conflict ? (
                            <MoteBadge tone="danger">{it.reason || "冲突"}</MoteBadge>
                          ) : it.changed ? (
                            <MoteBadge tone="success">变更</MoteBadge>
                          ) : (
                            <MoteBadge>不变</MoteBadge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </MoteCard>
      )}

      {sub === "dedup" && (
        <MoteCard className="flex flex-col gap-3.5 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[240px] flex-1">
              <MoteInput value={dedupDir} onChange={(e) => setDedupDir(e.target.value)} placeholder="选择待查重目录（先大小分组再 SHA-256）..." />
            </div>
            <div className="w-28">
              <MoteInput
                type="number"
                min={0}
                value={dedupMinKBDraft}
                onChange={(e) => setDedupMinKBDraft(e.target.value)}
                onBlur={() => commitDedupMinKB()}
                placeholder="最小 KB"
              />
            </div>
            <MoteButton
              variant="secondary"
              disabled={!isNative}
              icon={<FolderOpen size={13} />}
              onClick={() => void pickDirectory("选择查重目录", setDedupDir)}
            >
              选目录
            </MoteButton>
            <MoteButton variant="primary" icon={<Search size={13} />} disabled={!isNative || busy} onClick={() => void scanDuplicates()}>
              {busy ? "扫描中..." : "闪电查重"}
            </MoteButton>
          </div>
          {dedupRes && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs" style={{ color: "var(--mote-text-secondary)" }}>
                <span>已扫描 {dedupRes.scannedFiles} 文件 ({dedupRes.elapsedMs} ms)</span>
                <span>
                  重复组：{dedupRes.duplicateGroups?.length ?? 0}
                  {(dedupRes.duplicateGroups?.length ?? 0) > 20 ? "（展示前 20 组）" : ""}
                </span>
                <MoteBadge tone="warning">可释放 {formatBytes(dedupRes.reclaimableBytes)}</MoteBadge>
              </div>
              {(dedupRes.duplicateGroups ?? []).slice(0, 20).map((grp) => (
                <div
                  key={grp.hash}
                  className="rounded-[11px] p-3 text-xs"
                  style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                >
                  <div className="mb-1 flex items-center justify-between font-mono text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                    <span>SHA-256: {grp.hash.slice(0, 16)}...</span>
                    <span>{formatBytes(grp.sizeBytes)} × {grp.paths.length}</span>
                  </div>
                  {grp.paths.map((p) => (
                    <div key={p} className="flex items-center justify-between gap-2 py-0.5">
                      <span className="truncate font-mono">{p}</span>
                      <button
                        type="button"
                        onClick={() => showInFolder(p)}
                        className="shrink-0 text-[11px] font-semibold cursor-pointer"
                        style={{ color: "var(--mote-accent-text)" }}
                      >
                        定位
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </MoteCard>
      )}
    </div>
  );
};
