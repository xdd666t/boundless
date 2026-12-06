import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { usePlatform } from '../../../shared/platform';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import {
  describeEncryptEffect,
  generateStrongPassword,
  hasEdgeSpaces,
  isWhitespaceOnlyPassword,
} from '../services/pdfSecurityEngine';
import type { EncryptSettings } from '../types';

export interface EncryptOptionsCardProps {
  settings: EncryptSettings;
  disabled?: boolean;
  onChange: (next: EncryptSettings) => void;
  onToast?: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const PRESETS: ReadonlyArray<{
  id: 'free-read' | 'bid-lock' | 'top-secret';
  label: string;
  desc: string;
}> = [
  { id: 'free-read', label: '免密防改防复制', desc: '免打开密码 · 允许打印 · 禁复制禁修改' },
  { id: 'bid-lock', label: '标书防打印拷贝', desc: '免打开密码 · 禁打印禁复制禁修改' },
  { id: 'top-secret', label: '绝密凭密码查阅', desc: '需输入打开密码 · 三项权限全禁' },
];

function getActivePresetId(s: EncryptSettings): 'free-read' | 'bid-lock' | 'top-secret' | null {
  if (!s.userPassword && s.allowPrint && !s.allowExtract && !s.allowModify) return 'free-read';
  if (!s.userPassword && !s.allowPrint && !s.allowExtract && !s.allowModify) return 'bid-lock';
  if (s.userPassword && !s.allowPrint && !s.allowExtract && !s.allowModify) return 'top-secret';
  return null;
}

export const EncryptOptionsCard: React.FC<EncryptOptionsCardProps> = ({
  settings,
  disabled = false,
  onChange,
  onToast,
}) => {
  const bridge = usePlatform();
  const userInputRef = useRef<HTMLInputElement | null>(null);
  const [showUserPwd, setShowUserPwd] = useState(false);
  const [showOwnerPwd, setShowOwnerPwd] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(settings.ownerPassword));

  const patch = (partial: Partial<EncryptSettings>) => onChange({ ...settings, ...partial });

  const copyPassword = async (pwd: string, label: string) => {
    if (!pwd) return;
    await bridge.copyText(pwd);
    onToast?.(`已复制${label}到剪贴板`, 'success');
  };

  const generateAndCopy = async (field: 'userPassword' | 'ownerPassword', label: string) => {
    const generated = generateStrongPassword(12);
    patch({ [field]: generated });
    if (field === 'userPassword') setShowUserPwd(true);
    else setShowOwnerPwd(true);
    await bridge.copyText(generated);
    onToast?.(`已生成强${label}并复制到剪贴板`, 'success');
  };

  const applyPreset = (id: 'free-read' | 'bid-lock' | 'top-secret') => {
    if (id === 'free-read') {
      patch({ userPassword: '', ownerPassword: '', allowPrint: true, allowExtract: false, allowModify: false });
      return;
    }
    if (id === 'bid-lock') {
      patch({ userPassword: '', ownerPassword: '', allowPrint: false, allowExtract: false, allowModify: false });
      return;
    }
    patch({ allowPrint: false, allowExtract: false, allowModify: false });
    requestAnimationFrame(() => userInputRef.current?.focus());
  };

  const activePreset = getActivePresetId(settings);
  const userWsOnly = isWhitespaceOnlyPassword(settings.userPassword);
  const ownerWsOnly = isWhitespaceOnlyPassword(settings.ownerPassword);
  const permissionOnly = !settings.userPassword && (!settings.allowPrint || !settings.allowExtract || !settings.allowModify);

  return (
    <div className={cn('space-y-3.5 rounded-2xl border border-line bg-surface p-4', disabled && 'opacity-70')}>
      <div className="space-y-1.5">
        <span className="block text-2xs font-semibold text-ink-muted">常用场景一键预设</span>
        <div className="grid grid-cols-3 gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              title={p.desc}
              onClick={() => applyPreset(p.id)}
              className={cn(
                'whitespace-nowrap rounded-lg border px-2 py-1.5 text-2xs font-semibold transition disabled:cursor-not-allowed',
                activePreset === p.id
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-sidebar/45 text-ink-muted hover:border-accent/45 hover:text-ink'
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="sec-open-pwd" className="text-xs font-semibold text-ink">
            打开密码（可选）
          </label>
          <div className="flex items-center gap-1">
            {settings.userPassword && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => void copyPassword(settings.userPassword, '打开密码')}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-sidebar/50 px-2 py-0.5 text-3xs font-medium text-ink-muted transition hover:text-ink disabled:opacity-40"
              >
                <Copy className="h-3 w-3" />
                复制
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => void generateAndCopy('userPassword', '打开密码')}
              className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-3xs font-medium text-accent-ink transition hover:opacity-85 disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3" />
              生成强密码
            </button>
          </div>
        </div>
        <div className="relative">
          <input
            id="sec-open-pwd"
            ref={userInputRef}
            type={showUserPwd ? 'text' : 'password'}
            autoComplete="new-password"
            disabled={disabled}
            value={settings.userPassword}
            onChange={(e) => patch({ userPassword: e.target.value })}
            placeholder="留空则直接打开，仅锁定下方权限"
            className={cn('om-input pr-9 text-xs', userWsOnly && 'border-danger focus:border-danger')}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => setShowUserPwd((v) => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
            aria-label={showUserPwd ? '隐藏打开密码' : '显示打开密码'}
          >
            {showUserPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        {userWsOnly ? (
          <p role="alert" className="mt-1 text-3xs font-medium text-danger">密码不能仅包含空格</p>
        ) : hasEdgeSpaces(settings.userPassword) ? (
          <p className="mt-1 text-3xs text-amber-700 dark:text-amber-300">提示：密码首尾包含空格，解密时需原样输入</p>
        ) : (
          <p className="mt-1 text-3xs text-ink-subtle">设置后，对方打开 PDF 时必须输入此密码（AES-256 加密）</p>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
          <KeyRound className="h-3.5 w-3.5 text-accent-ink" />
          细粒度文档权限控制
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <ToggleSwitch checked={settings.allowPrint} disabled={disabled} onChange={(allowPrint) => patch({ allowPrint })} label="允许高分辨率打印" description="关闭后禁止打印" />
          <ToggleSwitch checked={settings.allowExtract} disabled={disabled} onChange={(allowExtract) => patch({ allowExtract })} label="允许复制文本与图片" description="关闭后防选中拷贝" />
          <ToggleSwitch checked={settings.allowModify} disabled={disabled} onChange={(allowModify) => patch({ allowModify })} label="允许修改与批注" description="关闭后禁止编辑" />
        </div>
      </div>

      <div className="border-t border-line/70 pt-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
          className="inline-flex items-center gap-1 text-2xs font-medium text-ink-muted transition hover:text-ink disabled:opacity-40"
        >
          {advancedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          高级：自定义权限管理密码（留空自动生成随机强锁）
        </button>

        {advancedOpen && (
          <div className="mt-2.5 space-y-1.5 rounded-xl border border-line/80 bg-sidebar/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="sec-owner-pwd" className="text-2xs font-semibold text-ink">所有者权限密码</label>
              <div className="flex items-center gap-1">
                {settings.ownerPassword && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void copyPassword(settings.ownerPassword, '权限密码')}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-3xs font-medium text-ink-muted hover:text-ink"
                  >
                    <Copy className="h-3 w-3" />
                    复制
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void generateAndCopy('ownerPassword', '权限密码')}
                  className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-3xs font-medium text-accent-ink hover:opacity-85"
                >
                  <Sparkles className="h-3 w-3" />
                  生成强密码
                </button>
              </div>
            </div>
            <div className="relative">
              <input
                id="sec-owner-pwd"
                type={showOwnerPwd ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={disabled}
                value={settings.ownerPassword}
                onChange={(e) => patch({ ownerPassword: e.target.value })}
                placeholder="留空且开启权限锁时自动生成 16 位随机强锁"
                className={cn('om-input pr-9 text-xs', ownerWsOnly && 'border-danger focus:border-danger')}
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowOwnerPwd((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
                aria-label={showOwnerPwd ? '隐藏权限密码' : '显示权限密码'}
              >
                {showOwnerPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {ownerWsOnly && <p role="alert" className="text-3xs font-medium text-danger">权限密码不能仅包含空格</p>}
          </div>
        )}
      </div>

      <div className="space-y-1 rounded-xl border border-line/80 bg-sidebar/45 px-3 py-2 text-2xs">
        <div className="flex items-center gap-1.5 font-medium text-ink">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span>{describeEncryptEffect(settings)}</span>
        </div>
        {permissionOnly && (
          <div className="flex items-start gap-1.5 text-3xs text-ink-muted">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-ink-subtle" />
            <span>
              兼容说明：纯权限锁对 Acrobat、WPS、Office 等规范阅读器生效，不防物理截屏及部分忽略权限位的浏览器。
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
