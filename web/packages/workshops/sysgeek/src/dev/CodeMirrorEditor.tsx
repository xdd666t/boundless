import React, { useEffect, useRef } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection, placeholder as cmPlaceholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, defaultHighlightStyle, syntaxHighlighting, bracketMatching, foldGutter } from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { xml } from "@codemirror/lang-xml";
import { sql } from "@codemirror/lang-sql";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";

export type CodeLang = "json" | "yaml" | "xml" | "sql" | "javascript" | "markdown" | "plain";

function langExtension(lang: CodeLang): Extension[] {
  switch (lang) {
    case "json":
      return [json()];
    case "yaml":
      return [yaml()];
    case "xml":
      return [xml()];
    case "sql":
      return [sql()];
    case "javascript":
      return [javascript({ typescript: true })];
    case "markdown":
      return [markdown()];
    default:
      return [];
  }
}

const TOKEN_COLOR_MAP: Record<string, string> = {
  "#404740": "var(--mote-text-tertiary)",
  "#708": "var(--mote-purple)",
  "#219": "var(--mote-accent)",
  "#164": "var(--mote-success)",
  "#a11": "var(--mote-danger)",
  "#e40": "var(--mote-warning)",
  "#00f": "var(--mote-accent)",
  "#30a": "var(--mote-purple)",
  "#085": "var(--mote-success)",
  "#167": "var(--mote-success)",
  "#256": "var(--mote-warning)",
  "#00c": "var(--mote-accent)",
  "#940": "var(--mote-text-tertiary)",
  "#f00": "var(--mote-danger)",
};

export const moteHighlightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => {
    const mapped = typeof spec.color === "string" ? TOKEN_COLOR_MAP[spec.color] : undefined;
    return mapped ? { ...spec, color: mapped } : spec;
  }),
);

export const moteSyntaxHighlighting = syntaxHighlighting(moteHighlightStyle, { fallback: true });

export const moteEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "12px",
    fontFamily: "var(--mote-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
    backgroundColor: "var(--mote-surface)",
    color: "var(--mote-text-primary)",
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.6",
  },
  ".cm-gutters": {
    backgroundColor: "var(--mote-surface-subtle)",
    color: "var(--mote-text-tertiary)",
    borderRight: "1px solid var(--mote-border)",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--mote-surface-subtle)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--mote-surface-hover)",
    color: "var(--mote-text-primary)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--mote-accent)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--mote-accent-soft-strong)",
  },
  ".cm-panels": {
    backgroundColor: "var(--mote-surface-subtle)",
    color: "var(--mote-text-primary)",
    borderColor: "var(--mote-border)",
  },
  ".cm-panels input, .cm-panels button": {
    backgroundColor: "var(--mote-surface)",
    color: "var(--mote-text-primary)",
    borderColor: "var(--mote-border)",
  },
  ".cm-placeholder": {
    color: "var(--mote-text-tertiary)",
  },
  ".cm-changedLine": {
    backgroundColor: "var(--mote-accent-soft)",
  },
  ".cm-changedText": {
    backgroundColor: "var(--mote-accent-soft-strong)",
  },
  ".cm-deletedChunk": {
    backgroundColor: "color-mix(in srgb, var(--mote-danger) 20%, transparent)",
    boxShadow: "inset 3px 0 0 var(--mote-danger)",
  },
  ".cm-merge-b .cm-changedLine": {
    backgroundColor: "color-mix(in srgb, var(--mote-success) 20%, transparent)",
    boxShadow: "inset 3px 0 0 var(--mote-success)",
  },
  ".cm-merge-a .cm-changedLine": {
    backgroundColor: "color-mix(in srgb, var(--mote-danger) 20%, transparent)",
    boxShadow: "inset 3px 0 0 var(--mote-danger)",
  },
});

export const CodeMirrorEditor: React.FC<{
  readonly value: string;
  readonly onChange?: (next: string) => void;
  readonly language?: CodeLang;
  readonly readOnly?: boolean;
  readonly placeholder?: string;
  readonly className?: string;
}> = ({ value, onChange, language = "plain", readOnly = false, placeholder = "", className = "h-[280px]" }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const extensions: Extension[] = [
      lineNumbers(),
      foldGutter(),
      drawSelection(),
      highlightActiveLine(),
      bracketMatching(),
      highlightSelectionMatches(),
      history(),
      moteSyntaxHighlighting,
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      moteEditorTheme,
      ...langExtension(language),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.lineWrapping,
      EditorView.updateListener.of((u) => {
        if (u.docChanged && onChangeRef.current) {
          onChangeRef.current(u.state.doc.toString());
        }
      }),
    ];
    if (placeholder) {
      extensions.push(cmPlaceholder(placeholder));
    }

    const view = new EditorView({
      state: EditorState.create({ doc: value, extensions }),
      parent: el,
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [language, readOnly, placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={hostRef}
      className={`overflow-hidden rounded-[10px] ${className}`}
      style={{ border: "1px solid var(--mote-border)" }}
    />
  );
};
