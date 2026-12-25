import React, { useEffect, useMemo, useState } from "react";
import { Clock, Copy, KeyRound, Regex as RegexIcon, ShieldAlert, ShieldCheck } from "lucide-react";
import { SignJWT, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import { Cron } from "croner";
import cronstrue from "cronstrue/i18n";
import { useAppEnvironment, useTraceState, useTraceString } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import {
  MoteBadge,
  MoteButton,
  MoteInput,
  MoteSegmentedTabs,
  MoteSelect,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { CodeMirrorEditor } from "./CodeMirrorEditor";

const REGEX_PRESETS = [
  { label: "中国手机号", pattern: "1[3-9]\\d{9}" },
  { label: "电子邮箱", pattern: "[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}" },
  { label: "IPv4 地址", pattern: "\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b" },
  { label: "URL 链接", pattern: "https?:\\/\\/[^\\s]+" },
  { label: "ReDoS 危险示例", pattern: "(a+)+$" },
];

const normalizeJwtSub = (raw: string): "jwt" | "regex" | "cron" =>
  raw === "regex" || raw === "cron" ? raw : "jwt";

const normalizeJwtAlg = (raw: string): "HS256" | "HS384" | "HS512" =>
  raw === "HS384" || raw === "HS512" ? raw : "HS256";

function readQuantifierKind(pattern: string, start: number): { kind: "none" | "optional" | "bounded-repeat" | "unbounded"; end: number } {
  const ch = pattern[start];
  if (ch === "+" || ch === "*") {
    const lazyEnd = pattern[start + 1] === "?" ? start + 2 : start + 1;
    return { kind: "unbounded", end: lazyEnd };
  }
  if (ch === "?") {
    const lazyEnd = pattern[start + 1] === "?" ? start + 2 : start + 1;
    return { kind: "optional", end: lazyEnd };
  }
  if (ch === "{") {
    const close = pattern.indexOf("}", start + 1);
    if (close > start + 1) {
      const body = pattern.slice(start + 1, close);
      const m = /^(\d+)(?:,(\d*))?$/.exec(body);
      if (m) {
        const lazyEnd = pattern[close + 1] === "?" ? close + 2 : close + 1;
        if (m[2] === "") return { kind: "unbounded", end: lazyEnd };
        if (m[2] !== undefined) {
          const lo = Number(m[1]);
          const hi = Number(m[2]);
          if (hi > lo && hi > 1) return { kind: "bounded-repeat", end: lazyEnd };
        }
        return { kind: "none", end: lazyEnd };
      }
    }
  }
  return { kind: "none", end: start };
}

function hasAmbiguousAlternation(groupContent: string): boolean {
  let depth = 0;
  let inClass = false;
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < groupContent.length; i++) {
    const c = groupContent[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (!inClass) {
      if (c === "(") depth++;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (c === "|" && depth === 0) {
        parts.push(groupContent.slice(start, i));
        start = i + 1;
      }
    }
  }
  if (parts.length === 0) return false;
  parts.push(groupContent.slice(start));
  const clean = parts.map((p) => p.replace(/[?*+]|\{\d+,\d*\}/g, "")).filter(Boolean);
  for (let i = 0; i < clean.length; i++) {
    for (let j = i + 1; j < clean.length; j++) {
      const a = clean[i]!;
      const b = clean[j]!;
      if (a.startsWith(b) || b.startsWith(a)) return true;
    }
  }
  return false;
}

/**
 * 确定性检测指数级回溯（ReDoS）风险：
 * 仅拦截外层带重复量词且内部含无界/嵌套量词或重叠分支的结构（如 (a+)+、(.+)+、(\w*)*、(a|a?)+、([^x]+)+），
 * 不误杀邮箱、IPv4、手机号、URL 等常规线性正则。
 */
export function detectExponentialRedos(pattern: string): { safe: boolean; detail: string } {
  interface GroupFrame {
    start: number;
    hasQuantifier: boolean;
  }
  const stack: GroupFrame[] = [];
  let inClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "\\") {
      i++;
      const q = readQuantifierKind(pattern, i + 1);
      if (q.kind !== "none" && stack.length > 0 && q.kind !== "optional") {
        stack[stack.length - 1]!.hasQuantifier = true;
      }
      if (q.end > i + 1) i = q.end - 1;
      continue;
    }
    if (inClass) {
      if (ch === "]") {
        inClass = false;
        const q = readQuantifierKind(pattern, i + 1);
        if (q.kind !== "none" && stack.length > 0 && q.kind !== "optional") {
          stack[stack.length - 1]!.hasQuantifier = true;
        }
        if (q.end > i + 1) i = q.end - 1;
      }
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "(") {
      const isNonCap = pattern[i + 1] === "?" && (pattern[i + 2] === ":" || pattern[i + 2] === "=" || pattern[i + 2] === "!");
      stack.push({ start: isNonCap ? i + 3 : i + 1, hasQuantifier: false });
      continue;
    }
    if (ch === ")") {
      const frame = stack.pop();
      const q = readQuantifierKind(pattern, i + 1);
      if (frame) {
        const inner = pattern.slice(frame.start, i);
        const outerRepeats = q.kind === "unbounded" || q.kind === "bounded-repeat";
        if (outerRepeats && (frame.hasQuantifier || hasAmbiguousAlternation(inner))) {
          return { safe: false, detail: "警告：存在 ReDoS 指数回溯风险！" };
        }
        if (stack.length > 0 && (frame.hasQuantifier || outerRepeats)) {
          stack[stack.length - 1]!.hasQuantifier = true;
        }
      }
      if (q.end > i + 1) i = q.end - 1;
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "{") {
      const q = readQuantifierKind(pattern, i);
      if ((q.kind === "unbounded" || q.kind === "bounded-repeat") && stack.length > 0) {
        stack[stack.length - 1]!.hasQuantifier = true;
      }
      if (q.end > i) i = q.end - 1;
    }
  }
  return { safe: true, detail: "安全（未检出嵌套量词）" };
}

export function formatJwtVerifyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (/signature verification failed/i.test(raw)) {
    return "签名无效：内容或密钥不匹配";
  }
  if (/"exp" claim timestamp check failed|expired/i.test(raw)) {
    return "令牌已过期";
  }
  if (/compact jws|malformed|invalid token|must have/i.test(raw)) {
    return "令牌格式无效，请检查三段式结构";
  }
  return raw || "验签失败";
}

function formatLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const JwtRegexCronStudio: React.FC<{
  readonly initialSub?: "jwt" | "regex" | "cron";
  readonly initialText?: string;
  readonly relaySeq?: number;
}> = ({ initialSub, initialText, relaySeq }) => {
  const env = useAppEnvironment();
  const [sub, setSub] = useTraceState<"jwt" | "regex" | "cron">(
    SysGeekTraceKeys.sysgeekDevJwtSub,
    normalizeJwtSub,
  );

  // JWT
  const [jwtToken, setJwtToken] = useState(initialSub === "jwt" && initialText ? initialText : "");
  const [jwtSecret, setJwtSecret] = useState("example-local-dev-secret");
  const [jwtAlg, setJwtAlg] = useTraceState<"HS256" | "HS384" | "HS512">(
    SysGeekTraceKeys.sysgeekDevJwtAlg,
    normalizeJwtAlg,
  );
  const [jwtPayloadDraft, setJwtPayloadDraft] = useState(
    `{\n  "sub": "user_1001",\n  "role": "admin",\n  "scope": ["read", "write"]\n}`,
  );
  const [jwtVerifyStatus, setJwtVerifyStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Regex
  const [regexPat, setRegexPat] = useState("[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}");
  const [regexFlags, setRegexFlags] = useTraceString(SysGeekTraceKeys.sysgeekDevRegexFlags);
  const [regexText, setRegexText] = useState("联系邮箱：alice@example.com 或 dev.ops@demo.local，手机 13800138000");

  // Cron & Timestamp
  const [cronExpr, setCronExpr] = useTraceString(SysGeekTraceKeys.sysgeekDevCronExpr);
  const [tsInput, setTsInput] = useState(String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => formatLocalDateTimeInput(new Date()));

  useEffect(() => {
    if (initialSub) setSub(initialSub);
    if (initialSub === "cron" && initialText) {
      const trimmed = initialText.trim();
      if (/^-?\d{9,13}$/.test(trimmed)) {
        setTsInput(trimmed);
      } else {
        setCronExpr(trimmed);
      }
    }
    if (initialSub === "jwt" && initialText) {
      setJwtToken(initialText);
      setJwtVerifyStatus(null);
    }
  }, [initialSub, initialText, relaySeq, setSub, setCronExpr]);

  const jwtDecoded = useMemo(() => {
    if (!jwtToken.trim()) return null;
    try {
      const header = decodeProtectedHeader(jwtToken.trim());
      const payload = decodeJwt(jwtToken.trim());
      const nowSec = Math.floor(Date.now() / 1000);
      const expired = typeof payload.exp === "number" ? payload.exp < nowSec : null;
      return { ok: true as const, header, payload, expired };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : "无效 JWT" };
    }
  }, [jwtToken]);

  const handleSignJwt = async () => {
    if (!jwtSecret.trim()) {
      showMoteToast("请先输入非空的 HMAC 密钥");
      return;
    }
    try {
      const parsed = JSON.parse(jwtPayloadDraft) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        showMoteToast("Payload 必须是 JSON 对象（如 {\"sub\": \"1001\"}）");
        return;
      }
      const secretBytes = new TextEncoder().encode(jwtSecret);
      const token = await new SignJWT(parsed as Record<string, unknown>)
        .setProtectedHeader({ alg: jwtAlg, typ: "JWT" })
        .setIssuedAt()
        .setExpirationTime("2h")
        .sign(secretBytes);
      setJwtToken(token);
      setJwtVerifyStatus({ ok: true, msg: `已使用 ${jwtAlg} 签发新 JWT（2 小时有效）` });
      let copied = false;
      try {
        await env.backend.call("host.writeClipboard", { text: token });
        copied = true;
      } catch {
        if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
          try {
            await navigator.clipboard.writeText(token);
            copied = true;
          } catch {
            copied = false;
          }
        }
      }
      if (copied) {
        showMoteToast("JWT 已签发并复制到剪贴板", { tone: "success" });
      } else {
        showMoteToast("JWT 已签发，但复制剪贴板失败，请手动复制", { tone: "warning" });
      }
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "JWT 签发失败");
    }
  };

  const handleVerifyJwt = async () => {
    if (!jwtToken.trim()) return;
    if (!jwtSecret.trim()) {
      setJwtVerifyStatus({ ok: false, msg: "请输入 HMAC 密钥后再验签" });
      return;
    }
    try {
      const secretBytes = new TextEncoder().encode(jwtSecret);
      await jwtVerify(jwtToken.trim(), secretBytes);
      setJwtVerifyStatus({ ok: true, msg: "HMAC 签名校验通过 · 未过期" });
    } catch (err) {
      setJwtVerifyStatus({ ok: false, msg: formatJwtVerifyError(err) });
    }
  };

  const regexEval = useMemo(() => {
    if (!regexPat) {
      return { ok: true as const, matches: [] as RegExpExecArray[], redosSafe: true, redosDetail: "安全", blocked: false };
    }
    let re: RegExp;
    try {
      const flags = regexFlags.includes("g") ? regexFlags : regexFlags + "g";
      re = new RegExp(regexPat, flags);
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "无效正则",
        redosSafe: false,
        redosDetail: "正则语法无效",
        blocked: false,
      };
    }

    const check = detectExponentialRedos(regexPat);
    const redosSafe = check.safe;
    const redosDetail = check.detail;

    // 检测到高危 ReDoS 且测试文本较长时主动熔断执行，避免卡死桌面端主线程
    if (!redosSafe && regexText.length > 25) {
      return {
        ok: true as const,
        matches: [] as RegExpExecArray[],
        redosSafe,
        redosDetail,
        blocked: true,
      };
    }

    const matches: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = re.exec(regexText)) !== null && guard < 100) {
      matches.push(m);
      if (m[0].length === 0) re.lastIndex++;
      guard++;
    }
    return { ok: true as const, matches, redosSafe, redosDetail, blocked: false };
  }, [regexPat, regexFlags, regexText]);

  const cronEval = useMemo(() => {
    const expr = cronExpr.trim();
    if (!expr) {
      return { ok: false as const, error: "请输入 5 段或 6 段 Cron 表达式", nextRuns: [] as string[] };
    }
    try {
      const desc = cronstrue.toString(expr, { locale: "zh_CN", use24HourTimeFormat: true });
      const job = new Cron(expr);
      const nextRuns = job.nextRuns(10).map((d) => d.toLocaleString("zh-CN", { hour12: false }));
      return { ok: true as const, desc, nextRuns };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : "Cron 表达式无效", nextRuns: [] as string[] };
    }
  }, [cronExpr]);

  const parsedTs = useMemo(() => {
    const raw = tsInput.trim();
    const num = Number(raw);
    if (!Number.isFinite(num) || raw === "") return null;
    const ms = Math.abs(num) < 1e11 ? Math.round(num * 1000) : Math.round(num);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return {
      local: d.toLocaleString("zh-CN", { hour12: false }),
      iso: d.toISOString(),
      sec: Math.floor(ms / 1000),
      ms,
    };
  }, [tsInput]);

  const parsedDateToTs = useMemo(() => {
    const raw = dateInput.trim();
    if (!raw) return null;
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw) ? raw.replace(" ", "T") : raw;
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return null;
    return {
      sec: Math.floor(d.getTime() / 1000),
      ms: d.getTime(),
      iso: d.toISOString(),
    };
  }, [dateInput]);

  const copyVal = (text: string) => {
    void env.backend
      .call("host.writeClipboard", { text })
      .then(() => showMoteToast("已复制到剪贴板"))
      .catch(() => showMoteToast("复制失败"));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      <MoteSegmentedTabs
        variant="subtle"
        className="w-fit self-start"
        value={sub}
        onChange={setSub}
        items={[
          { id: "jwt", label: "JWT 验签", icon: <KeyRound size={12} /> },
          { id: "regex", label: "正则测试", icon: <RegexIcon size={12} /> },
          { id: "cron", label: "Cron 与时间戳", icon: <Clock size={12} /> },
        ]}
      />

      {sub === "jwt" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="flex flex-col gap-2.5 rounded-[12px] p-3.5" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <span className="text-xs font-semibold">JWT Token（粘贴即可解码，或由下方载荷签发）</span>
            <textarea
              value={jwtToken}
              onChange={(e) => {
                setJwtToken(e.target.value);
                setJwtVerifyStatus(null);
              }}
              rows={4}
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              className="rounded-[9px] p-2.5 font-mono text-[11px] outline-none"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                border: "1px solid var(--mote-border)",
                color: "var(--mote-text-primary)",
              }}
            />
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium" style={{ color: "var(--mote-text-secondary)" }}>
                  签名密钥
                </span>
                <MoteInput
                  value={jwtSecret}
                  onChange={(e) => {
                    setJwtSecret(e.target.value);
                    setJwtVerifyStatus(null);
                  }}
                  placeholder="请输入 HMAC 密钥"
                  className="h-8 w-full min-w-[220px] font-mono text-xs"
                />
              </label>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium" style={{ color: "var(--mote-text-secondary)" }}>
                    签名算法
                  </span>
                  <MoteSelect
                    compact
                    aria-label="签名算法"
                    className="h-8 w-[108px] shrink-0"
                    value={jwtAlg}
                    onChange={(e) => setJwtAlg(e.target.value as typeof jwtAlg)}
                  >
                    <option value="HS256">HS256</option>
                    <option value="HS384">HS384</option>
                    <option value="HS512">HS512</option>
                  </MoteSelect>
                </label>
                <div className="flex items-center gap-2">
                  <MoteButton size="sm" variant="secondary" className="h-8" disabled={!jwtToken.trim()} onClick={() => void handleVerifyJwt()}>
                    验签
                  </MoteButton>
                  <MoteButton size="sm" variant="primary" className="h-8" onClick={() => void handleSignJwt()}>
                    签发
                  </MoteButton>
                </div>
              </div>
            </div>
            {jwtVerifyStatus && (
              <MoteBadge tone={jwtVerifyStatus.ok ? "success" : "danger"}>{jwtVerifyStatus.msg}</MoteBadge>
            )}
            <span className="text-[11px] font-medium" style={{ color: "var(--mote-text-tertiary)" }}>待签发 Payload JSON</span>
            <CodeMirrorEditor value={jwtPayloadDraft} onChange={setJwtPayloadDraft} language="json" className="h-[160px]" />
          </div>

          <div className="flex flex-col gap-2.5 rounded-[12px] p-3.5" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">实时解码 Header & Payload</span>
              {jwtDecoded?.ok && jwtVerifyStatus && !jwtVerifyStatus.ok ? (
                <MoteBadge tone="danger">签名无效（载荷仅供参考）</MoteBadge>
              ) : jwtDecoded?.ok && jwtDecoded.expired !== null ? (
                <MoteBadge tone={jwtDecoded.expired ? "danger" : "success"}>
                  {jwtDecoded.expired ? "Token 已过期" : "有效期内"} · 过期于{" "}
                  {new Date((jwtDecoded.payload.exp as number) * 1000).toLocaleString("zh-CN", { hour12: false })}
                </MoteBadge>
              ) : null}
            </div>
            {jwtDecoded?.ok ? (
              <>
                <CodeMirrorEditor value={JSON.stringify(jwtDecoded.header, null, 2)} readOnly language="json" className="h-[110px]" />
                <CodeMirrorEditor value={JSON.stringify(jwtDecoded.payload, null, 2)} readOnly language="json" className="h-[220px]" />
              </>
            ) : (
              <div className="py-16 text-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
                {jwtDecoded ? jwtDecoded.error : "粘贴 JWT Token 或点击「签发」即时生成并验签"}
              </div>
            )}
          </div>
        </div>
      )}

      {sub === "regex" && (
        <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <MoteInput value={regexPat} onChange={(e) => setRegexPat(e.target.value)} placeholder="正则表达式..." className="min-w-[240px] flex-1 font-mono text-xs" />
            <MoteInput value={regexFlags} onChange={(e) => setRegexFlags(e.target.value)} placeholder="flags (gi)" className="w-20 font-mono text-xs" />
            <MoteBadge tone={regexEval.redosSafe ? "success" : "danger"} dot>
              {regexEval.redosSafe ? <ShieldCheck size={11} className="mr-1 inline" /> : <ShieldAlert size={11} className="mr-1 inline" />}
              {regexEval.redosDetail}
            </MoteBadge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REGEX_PRESETS.map((p) => (
              <MoteButton key={p.label} size="sm" variant="soft" onClick={() => setRegexPat(p.pattern)}>
                {p.label}
              </MoteButton>
            ))}
          </div>
          <textarea
            value={regexText}
            onChange={(e) => setRegexText(e.target.value)}
            rows={4}
            className="rounded-[10px] p-3 font-mono text-xs leading-6 outline-none"
            style={{
              backgroundColor: "var(--mote-surface-subtle)",
              border: "1px solid var(--mote-border)",
              color: "var(--mote-text-primary)",
            }}
          />
          {regexEval.ok ? (
            regexEval.blocked ? (
              <MoteBadge tone="danger">
                已拦截执行：当前正则存在 ReDoS 指数级回溯风险且待测文本超过 25 字符，已主动熔断以防页面卡死
              </MoteBadge>
            ) : (
              <div className="flex flex-col gap-1.5 text-xs">
                <span className="font-semibold">命中结果 ({regexEval.matches.length} 处)</span>
                <div className="flex flex-wrap gap-1.5">
                  {regexEval.matches.map((m, i) => {
                    const groups = m.slice(1).filter((g) => g !== undefined);
                    return (
                      <MoteBadge key={i} tone="accent">
                        #{i + 1} [{m.index}] {m[0]}
                        {groups.length > 0 ? ` (${groups.map((g, gi) => `$${gi + 1}=${g}`).join(", ")})` : ""}
                      </MoteBadge>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            <MoteBadge tone="danger">{regexEval.error}</MoteBadge>
          )}
        </div>
      )}

      {sub === "cron" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <span className="text-xs font-semibold">Cron 计划解析与未来 10 次触发时间</span>
            <MoteInput value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} className="font-mono text-xs" />
            <div className="flex flex-wrap gap-1.5">
              {["*/5 * * * *", "0 9 * * 1-5", "0 0 1 * *", "30 23 * * 0"].map((ex) => (
                <MoteButton key={ex} size="sm" variant="soft" onClick={() => setCronExpr(ex)}>
                  {ex}
                </MoteButton>
              ))}
            </div>
            {cronEval.ok ? (
              <>
                <div className="rounded-[9px] px-3 py-2 text-xs font-medium" style={{ backgroundColor: "var(--mote-accent-soft)", color: "var(--mote-accent-text)" }}>
                  {cronEval.desc}
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {cronEval.nextRuns.map((r, i) => (
                    <div key={i} className="rounded-[7px] px-2.5 py-1.5" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                      #{i + 1} {r}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <MoteBadge tone="danger">{cronEval.error}</MoteBadge>
            )}
          </div>

          <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <span className="text-xs font-semibold">Unix 时间戳双向转换</span>
            <div className="flex gap-2">
              <MoteInput value={tsInput} onChange={(e) => setTsInput(e.target.value)} placeholder="输入秒/毫秒时间戳..." className="flex-1 font-mono text-xs" />
              <MoteButton size="sm" variant="secondary" onClick={() => setTsInput(String(Math.floor(Date.now() / 1000)))}>
                当前秒
              </MoteButton>
              <MoteButton size="sm" variant="secondary" onClick={() => setTsInput(String(Date.now()))}>
                当前毫秒
              </MoteButton>
            </div>
            {parsedTs ? (
              <div className="flex flex-col gap-1.5 rounded-[10px] p-3 font-mono text-xs" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                <div>本地时间：{parsedTs.local}</div>
                <div>ISO 8601：{parsedTs.iso}</div>
                <div>秒级时间戳：{parsedTs.sec}</div>
                <div>毫秒时间戳：{parsedTs.ms}</div>
              </div>
            ) : (
              <MoteBadge tone="warning">请输入有效的 Unix 时间戳数字</MoteBadge>
            )}

            <div style={{ borderTop: "1px solid var(--mote-border)" }} />
            <span className="text-[11px] font-semibold" style={{ color: "var(--mote-text-secondary)" }}>
              日期时间 → Unix 时间戳
            </span>
            <div className="flex gap-2">
              <MoteInput
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                placeholder="YYYY-MM-DD HH:mm:ss 或 ISO 8601"
                className="flex-1 font-mono text-xs"
              />
              <MoteButton size="sm" variant="secondary" onClick={() => setDateInput(formatLocalDateTimeInput(new Date()))}>
                当前时间
              </MoteButton>
            </div>
            {parsedDateToTs ? (
              <div className="flex flex-wrap items-center gap-2 rounded-[10px] p-3 font-mono text-xs" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                <span>秒：{parsedDateToTs.sec}</span>
                <MoteButton size="sm" variant="ghost" icon={<Copy size={11} />} onClick={() => copyVal(String(parsedDateToTs.sec))} />
                <span className="ml-2">毫秒：{parsedDateToTs.ms}</span>
                <MoteButton size="sm" variant="ghost" icon={<Copy size={11} />} onClick={() => copyVal(String(parsedDateToTs.ms))} />
              </div>
            ) : (
              <MoteBadge tone="warning">日期格式无法解析，示例：2026-12-06 08:30:00</MoteBadge>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
