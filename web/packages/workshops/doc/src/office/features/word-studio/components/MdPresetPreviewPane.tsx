import React, { useEffect, useState } from 'react';
import { renderMarkdownPreviewHtml } from '../services/wordMarkdownHelpers';
import type { WordStylePreset } from '../types';

export interface MdPresetPreviewPaneProps {
  markdown: string;
  preset: WordStylePreset;
}

const PRESET_CSS: Record<WordStylePreset, string> = {
  modern: `
    .om-md-pv { font-family: "Microsoft YaHei", system-ui, sans-serif; font-size: 13px; line-height: 1.75; color: #1e293b; }
    .om-md-pv h1 { font-size: 20px; font-weight: 700; color: #0f172a; margin: 0 0 12px; }
    .om-md-pv h2 { font-size: 16px; font-weight: 700; color: #1d4ed8; margin: 16px 0 8px; }
    .om-md-pv h3 { font-size: 14px; font-weight: 700; color: #1d4ed8; margin: 12px 0 6px; }
    .om-md-pv p { margin: 0 0 10px; }
    .om-md-pv table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 12px; }
    .om-md-pv th { background: #eff6ff; border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; font-weight: 700; }
    .om-md-pv td { border: 1px solid #cbd5e1; padding: 6px 8px; }
    .om-md-pv blockquote { border-left: 3px solid #3b82f6; background: #f8fafc; padding: 6px 12px; margin: 10px 0; color: #475569; }
    .om-md-pv pre { background: #f1f5f9; padding: 10px; border-radius: 6px; overflow-x: auto; font-size: 12px; }
    .om-md-pv code { font-family: Consolas, monospace; color: #b91c1c; font-size: 12px; }
    .om-md-pv pre code { color: #0f172a; }
    .om-md-pv hr { border: 0; border-top: 1px solid #cbd5e1; margin: 14px 0; }
    .om-md-pv ul, .om-md-pv ol { padding-left: 22px; margin: 6px 0 10px; }
    .om-md-pv a { color: #2563eb; text-decoration: underline; }
  `,
  official: `
    .om-md-pv { font-family: "FangSong", "STFangsong", Georgia, serif; font-size: 15px; line-height: 2; color: #111827; }
    .om-md-pv h1 { font-size: 22px; font-weight: 700; color: #b91c1c; text-align: center; border-bottom: 2px solid #b91c1c; padding-bottom: 8px; margin: 0 0 16px; }
    .om-md-pv h2, .om-md-pv h3 { font-size: 16px; font-weight: 700; color: #1f2937; margin: 14px 0 8px; }
    .om-md-pv p { text-indent: 2em; margin: 0 0 10px; }
    .om-md-pv table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
    .om-md-pv th { background: #f1f5f9; border: 1px solid #1f2937; padding: 6px 8px; text-align: left; font-weight: 700; }
    .om-md-pv td { border: 1px solid #1f2937; padding: 6px 8px; }
    .om-md-pv blockquote { border-left: 3px solid #b91c1c; background: #f8fafc; padding: 6px 12px; margin: 10px 0; }
    .om-md-pv pre { background: #f1f5f9; padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; }
    .om-md-pv hr { border: 0; border-top: 1px solid #b91c1c; margin: 14px 0; }
    .om-md-pv ul, .om-md-pv ol { padding-left: 24px; margin: 6px 0 10px; }
    .om-md-pv a { color: #2563eb; text-decoration: underline; }
  `,
  academic: `
    .om-md-pv { font-family: "SimSun", "STSong", Georgia, serif; font-size: 13.5px; line-height: 1.75; color: #0f172a; }
    .om-md-pv h1 { font-size: 19px; font-weight: 700; color: #0f172a; text-align: center; margin: 0 0 14px; }
    .om-md-pv h2 { font-size: 15px; font-weight: 700; color: #1e293b; margin: 14px 0 8px; }
    .om-md-pv h3 { font-size: 14px; font-weight: 700; color: #1e293b; margin: 12px 0 6px; }
    .om-md-pv p { text-indent: 2em; margin: 0 0 10px; }
    .om-md-pv table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 12.5px; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; }
    .om-md-pv th { background: transparent; border-bottom: 1px solid #0f172a; padding: 6px 8px; text-align: left; font-weight: 700; }
    .om-md-pv td { border: 0; padding: 5px 8px; }
    .om-md-pv blockquote { border-left: 3px solid #64748b; background: #f8fafc; padding: 6px 12px; margin: 10px 0; }
    .om-md-pv pre { background: #f1f5f9; padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; }
    .om-md-pv hr { border: 0; border-top: 1px solid #94a3b8; margin: 14px 0; }
    .om-md-pv ul, .om-md-pv ol { padding-left: 24px; margin: 6px 0 10px; }
    .om-md-pv a { color: #2563eb; text-decoration: underline; }
  `,
};

export const MdPresetPreviewPane: React.FC<MdPresetPreviewPaneProps> = ({ markdown, preset }) => {
  const [html, setHtml] = useState('');

  useEffect(() => {
    let active = true;
    void renderMarkdownPreviewHtml(markdown).then((res) => {
      if (active) setHtml(res);
    });
    return () => { active = false; };
  }, [markdown]);

  if (!markdown.trim()) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-line bg-sidebar/30 text-xs text-ink-subtle">
        暂无预览内容，请先粘贴或编写 Markdown 文本
      </div>
    );
  }

  return (
    <div className="h-56 overflow-y-auto rounded-xl border border-line bg-white p-5 shadow-inner">
      <style>{PRESET_CSS[preset]}</style>
      <div className="om-md-pv" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
};
