import React, { useRef, useState } from 'react';
import { ClipboardPaste, Eraser, Eye, FilePlus2, Sparkles } from 'lucide-react';
import { createOfficeFileFromBytes, FileDropZone, formatRejectedFilesNotice, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { cn, sanitizeFileName, stripFileExtension } from '../../../shared/utils';
import {
  countReadableMarkdownWords,
  extractFirstH1Title,
  isLikelyHtmlInput,
} from '../services/wordMarkdownHelpers';
import { buildDocxFromMarkdown, convertHtmlToMarkdown } from '../services/wordStudioEngine';
import type { WordStylePreset } from '../types';
import { MdPresetPreviewPane } from './MdPresetPreviewPane';

const PRESETS: Array<{ id: WordStylePreset; title: string; desc: string }> = [
  { id: 'modern', title: '现代简约', desc: '微软雅黑 · 商务蓝标题 · 清爽表格' },
  { id: 'official', title: '公文标准', desc: '仿宋首行缩进 · 红头下划线 · 黑框灰表' },
  { id: 'academic', title: '学术报告', desc: '宋体首行缩进 · 居中标题 · 经典三线表' },
];

const SAMPLE_MD = `# 季度项目进展汇报\n\n## 一、核心亮点\n\n本季度团队完成了 **100% 本地离线办公引擎** 升级，彻底消除云端数据外泄风险。\n\n- [x] 支持 ***粗斜体***、~~删除线~~ 与 [安全超链接](https://www.u.tools)\n  - 嵌套子项缩进自动对齐\n- [ ] 下一阶段推进自动化模板市场\n\n---\n\n> 所有文档排版均在本机内存中瞬间完成。\n\n| 模块 | 状态 | 备注 |\n| --- | --- | --- |\n| PDF 工坊 | 已上线 | 8 大高频工具 |\n| Word 工坊 | 已上线 | 国标公文与学术三线表 |\n`;

export interface MdToWordTabProps {
  initialText?: string;
  initialName?: string;
  preset?: WordStylePreset;
  onChangePreset?: (next: WordStylePreset) => void;
  trayFiles: readonly OfficeFileItem[];
  onPreviewDocx?: (file: OfficeFileItem) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const MdToWordTab: React.FC<MdToWordTabProps> = ({
  initialText,
  initialName,
  preset: controlledPreset,
  onChangePreset,
  trayFiles,
  onPreviewDocx,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const initialContent = initialText ?? '';
  const [content, setContent] = useState(initialContent);
  const [docTitle, setDocTitle] = useState(
    initialName ? stripFileExtension(initialName) : extractFirstH1Title(initialContent) ?? '排版文档'
  );
  const userEditedTitleRef = useRef(Boolean(initialName));
  const [localPreset, setLocalPreset] = useState<WordStylePreset>('modern');
  const preset = controlledPreset ?? localPreset;
  const setPreset = onChangePreset ?? setLocalPreset;
  const [editorMode, setEditorMode] = useState<'edit' | 'preview'>('edit');
  const [building, setBuilding] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);

  const updateContent = (nextText: string) => {
    setContent(nextText);
    setOutputFile(null);
    if (!userEditedTitleRef.current) {
      const h1 = extractFirstH1Title(nextText);
      if (h1) setDocTitle(h1);
    }
  };

  const handleLoadTextFiles = async (files: readonly OfficeFileItem[]) => {
    const first = files[0];
    if (!first) return;
    const raw = new TextDecoder('utf-8').decode(first.bytes);
    const md = first.extension === 'html' || first.extension === 'htm' ? await convertHtmlToMarkdown(raw) : raw;
    userEditedTitleRef.current = true;
    setContent(md);
    setDocTitle(stripFileExtension(first.name));
    setOutputFile(null);
    onToast(`已载入 ${first.name}`, 'info');
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('no-clipboard');
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onToast('剪贴板暂无可粘贴的文本内容', 'info');
        return;
      }
      updateContent(text);
      onToast('已从剪贴板粘贴 Markdown 内容', 'success');
    } catch {
      onToast('浏览器限制读取剪贴板，请直接点击下方编辑框按 Ctrl+V 粘贴', 'warning');
    }
  };

  const handleGenerate = async () => {
    if (!content.trim() || building) return;
    setBuilding(true);
    setOutputFile(null);
    try {
      const md = isLikelyHtmlInput(content) ? await convertHtmlToMarkdown(content) : content;
      const trimmedTitle = docTitle.trim();
      const safeTitle = trimmedTitle ? sanitizeFileName(trimmedTitle, '排版文档') : '排版文档';
      const bytes = await buildDocxFromMarkdown(md, preset, safeTitle);
      const out = createOfficeFileFromBytes({ name: `${safeTitle}.docx`, bytes, sourceLabel: 'Word 工坊' });
      setOutputFile(out);
      onRecordHistory({
        toolId: 'word-studio',
        toolName: 'Word 文档工坊',
        inputNames: [`${safeTitle}.md`],
        outputNames: [out.name],
        summary: `Markdown/HTML 转 Word（${PRESETS.find((p) => p.id === preset)?.title}）`,
        status: 'success',
      });
      onToast(`已生成规范排版的 ${out.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成 Word 失败', 'error');
    } finally {
      setBuilding(false);
    }
  };

  const readableWords = countReadableMarkdownWords(content);

  return (
    <div className="space-y-3">
      <FileDropZone
        compact
        acceptedExtensions={['md', 'markdown', 'html', 'htm', 'txt']}
        multiple={false}
        trayFiles={trayFiles}
        onFilesSelected={(f) => void handleLoadTextFiles(f)}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('MD/HTML/TXT', names), 'warning')}
        title="拖入 .md / .html 文件，或直接粘贴 DeepSeek / ChatGPT / 豆包 Markdown"
        subtitle="支持 H1-H4、粗斜体/删除线/安全超链接、嵌套与任务清单、分隔线及国标公文/学术三线表"
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={building}
            onClick={() => { setPreset(item.id); setOutputFile(null); }}
            className={cn(
              'rounded-xl border px-3 py-2 text-left transition disabled:opacity-55',
              preset === item.id ? 'border-accent-ink/55 bg-accent-soft/60' : 'border-line bg-surface hover:border-accent-ink/40'
            )}
          >
            <div className="text-xs font-bold text-ink">{item.title}</div>
            <div className={cn('mt-0.5 text-3xs', preset === item.id ? 'text-ink-muted' : 'text-ink-subtle')}>{item.desc}</div>
          </button>
        ))}
      </div>

      <div className="space-y-2 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              aria-label="输出文档名称"
              disabled={building}
              value={docTitle}
              onChange={(e) => {
                userEditedTitleRef.current = e.target.value.trim().length > 0;
                setDocTitle(e.target.value);
                setOutputFile(null);
              }}
              placeholder="输出文档名称（自动提取首个一级标题）"
              className="om-input max-w-[220px] py-1 text-xs"
            />
            <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">
              约 {readableWords} 字
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-line bg-sidebar/60 p-0.5 text-3xs">
              {([
                { id: 'edit', label: '编辑' },
                { id: 'preview', label: '效果预览' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setEditorMode(m.id)}
                  className={cn(
                    'whitespace-nowrap rounded-md px-2 py-0.5 font-semibold transition',
                    editorMode === m.id ? 'bg-accent text-accent-contrast' : 'text-ink-muted hover:text-ink'
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <button type="button" disabled={building} onClick={() => void handlePasteClipboard()} className="om-btn-secondary px-2 py-1 text-3xs">
              <ClipboardPaste className="h-3 w-3 text-accent-ink" />
              粘贴剪贴板
            </button>
            <button type="button" disabled={building} onClick={() => { userEditedTitleRef.current = false; updateContent(SAMPLE_MD); }} className="om-btn-secondary px-2 py-1 text-3xs">
              <Sparkles className="h-3 w-3 text-accent-ink" />
              载入示例
            </button>
            <button type="button" disabled={building || !content} onClick={() => { userEditedTitleRef.current = false; setContent(''); setDocTitle('排版文档'); setOutputFile(null); }} className="om-btn-secondary px-2 py-1 text-3xs">
              <Eraser className="h-3 w-3" />
              清空
            </button>
          </div>
        </div>

        {editorMode === 'edit' ? (
          <textarea
            value={content}
            disabled={building}
            onChange={(e) => updateContent(e.target.value)}
            placeholder="直接粘贴 DeepSeek / ChatGPT / 豆包复制的 Markdown 内容，或点击右上角「载入示例」一键体验…"
            className="h-56 w-full resize-y rounded-xl border border-line bg-sidebar/40 p-3 font-mono text-xs leading-relaxed text-ink focus:border-accent focus:outline-none disabled:opacity-55"
          />
        ) : (
          <MdPresetPreviewPane markdown={content} preset={preset} />
        )}

        <div className="flex justify-end">
          <button type="button" disabled={!content.trim() || building} onClick={() => void handleGenerate()} className="om-btn-primary px-5 py-2 text-xs">
            <FilePlus2 className="h-3.5 w-3.5" />
            {building ? '正在排版生成 .docx...' : '生成规范排版 Word (.docx)'}
          </button>
        </div>
      </div>

      {outputFile && (
        <div className="flex flex-wrap items-center gap-2">
          <OutputActionBar
            outputs={[outputFile]}
            currentToolId="word-studio"
            onSaveToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onSaved={(msg) => onToast(msg, 'success')}
            className="flex-1"
          />
          {onPreviewDocx && (
            <button
              type="button"
              onClick={() => onPreviewDocx(outputFile)}
              className="om-btn-secondary shrink-0 px-3 py-2 text-xs"
            >
              <Eye className="h-3.5 w-3.5 text-accent-ink" />
              立即纸张预览
            </button>
          )}
        </div>
      )}
    </div>
  );
};
