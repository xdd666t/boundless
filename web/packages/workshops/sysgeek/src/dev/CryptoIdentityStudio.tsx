import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Copy, Fingerprint, Key, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { sm2, sm3, sm4 } from "sm-crypto-v2";
import { v4 as uuidv4, v7 as uuidv7 } from "uuid";
import { ulid } from "ulid";
import { nanoid } from "nanoid";
import * as OTPAuth from "otpauth";
import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import * as zxcvbnCommon from "@zxcvbn-ts/language-common";
import { useAppEnvironment, useTraceState } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import {
  MoteBadge,
  MoteButton,
  MoteInput,
  MoteSegmentedTabs,
  MoteSelect,
  showMoteToast,
} from "@boundless/workshop-sdk";

const zxcvbnEngine = new ZxcvbnFactory({
  graphs: zxcvbnCommon.adjacencyGraphs,
  dictionary: { ...zxcvbnCommon.dictionary },
});

async function digestHex(algo: "SHA-256" | "SHA-512", input: string): Promise<string> {
  const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha256Hex(secret: string, input: string): Promise<string> {
  if (!secret) return "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const normalizeCryptoSub = (raw: string): "hash" | "sm" | "identity" =>
  raw === "sm" || raw === "identity" ? raw : "hash";

const normalizeSmAlgo = (raw: string): "sm4" | "sm2" => (raw === "sm2" ? "sm2" : "sm4");

export const CryptoIdentityStudio: React.FC = () => {
  const env = useAppEnvironment();
  const [sub, setSub] = useTraceState<"hash" | "sm" | "identity">(
    SysGeekTraceKeys.sysgeekDevCryptoSub,
    normalizeCryptoSub,
  );

  // Hash & HMAC
  const [plain, setPlain] = useState("hello boundless local");
  const [hmacKey, setHmacKey] = useState("my-secret-key");
  const [hashes, setHashes] = useState({ sha256: "", sha512: "", hmac: "", sm3: "" });

  // 国密 SM2/SM4
  const [smAlgo, setSmAlgo] = useTraceState<"sm4" | "sm2">(SysGeekTraceKeys.sysgeekDevSmAlgo, normalizeSmAlgo);
  const [sm4Key, setSm4Key] = useState("0123456789abcdeffedcba9876543210"); // 32 hex chars = 128-bit
  const [smInput, setSmInput] = useState("国密 SM4/SM2 本地离线加解密测试");
  const [smOutput, setSmOutput] = useState("");
  const [sm2Pub, setSm2Pub] = useState("");
  const [sm2Priv, setSm2Priv] = useState("");

  // Identity + TOTP + Password Strength
  const [ids, setIds] = useState<string[]>([]);
  const [totpSecret, setTotpSecret] = useState("JBSWY3DPEHPK3PXP");
  const [totpCode, setTotpCode] = useState("");
  const [totpRemain, setTotpRemain] = useState(30);
  const [pwdTest, setPwdTest] = useState("Boundless#2026!Demo");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const sm3Val = sm3(plain);
        if (typeof crypto === "undefined" || !crypto.subtle) {
          if (!cancelled) setHashes({ sha256: "需安全上下文 (localhost/HTTPS)", sha512: "需安全上下文", hmac: "", sm3: sm3Val });
          return;
        }
        const [s256, s512, hm] = await Promise.all([
          digestHex("SHA-256", plain),
          digestHex("SHA-512", plain),
          hmacKey ? hmacSha256Hex(hmacKey, plain) : Promise.resolve(""),
        ]);
        if (!cancelled) setHashes({ sha256: s256, sha512: s512, hmac: hm, sm3: sm3Val });
      } catch {
        if (!cancelled) setHashes((prev) => ({ ...prev, sm3: sm3(plain) }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [plain, hmacKey]);

  const regenerateIds = () => {
    setIds([
      `UUID v4: ${uuidv4()}`,
      `UUID v7: ${uuidv7()}`,
      `ULID:    ${ulid()}`,
      `NanoID:  ${nanoid(21)}`,
    ]);
  };

  useEffect(() => {
    regenerateIds();
  }, []);

  useEffect(() => {
    const tick = () => {
      try {
        const cleaned = totpSecret.replace(/\s+/g, "").toUpperCase();
        if (!cleaned) {
          setTotpCode("INVALID");
          return;
        }
        const totp = new OTPAuth.TOTP({
          secret: OTPAuth.Secret.fromBase32(cleaned),
          digits: 6,
          period: 30,
        });
        setTotpCode(totp.generate());
        setTotpRemain(30 - (Math.floor(Date.now() / 1000) % 30));
      } catch {
        setTotpCode("INVALID");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [totpSecret]);

  const pwdScore = useMemo(() => zxcvbnEngine.check(pwdTest), [pwdTest]);

  const toText = (v: string | Uint8Array): string =>
    typeof v === "string" ? v : new TextDecoder().decode(v);

  const generateSm2Pair = () => {
    const kp = sm2.generateKeyPairHex();
    setSm2Pub(kp.publicKey);
    setSm2Priv(kp.privateKey);
    showMoteToast("已生成新 SM2 公私钥对");
    return kp;
  };

  const runSmCrypto = (action: "enc" | "dec") => {
    if (!smInput.trim()) {
      showMoteToast(action === "enc" ? "请输入待加密明文" : "请输入待解密密文");
      return;
    }
    try {
      if (smAlgo === "sm4") {
        const hexKey = sm4Key.trim();
        if (!/^[0-9a-fA-F]{32}$/.test(hexKey)) {
          showMoteToast("SM4 密钥须为 32 位有效十六进制字符 (0-9, a-f)");
          return;
        }
        const raw = action === "enc" ? sm4.encrypt(smInput, hexKey) : sm4.decrypt(smInput.trim(), hexKey);
        const text = toText(raw as string | Uint8Array);
        if (action === "dec" && !text) {
          showMoteToast("SM4 解密失败：密文格式无效或密钥不匹配");
          return;
        }
        setSmOutput(text);
      } else {
        if (action === "enc") {
          let pub = sm2Pub.trim();
          if (!pub) {
            const kp = generateSm2Pair();
            pub = kp.publicKey;
          }
          const raw = sm2.doEncrypt(smInput, pub, 1);
          setSmOutput(toText(raw as string | Uint8Array));
        } else {
          const priv = sm2Priv.trim();
          if (!priv) {
            showMoteToast("请先粘贴或生成 SM2 私钥后再解密");
            return;
          }
          const raw = sm2.doDecrypt(smInput.trim(), priv, 1);
          const text = toText(raw as string | Uint8Array);
          if (!text) {
            showMoteToast("SM2 解密失败：请检查密文（C1C3C2 十六进制）与私钥是否匹配");
            return;
          }
          setSmOutput(text);
        }
      }
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "国密运算失败");
    }
  };

  const copyText = (val: string) => {
    if (!val || val === "INVALID") {
      showMoteToast("当前无可复制的有效内容");
      return;
    }
    void env.backend
      .call("host.writeClipboard", { text: val })
      .then(() => showMoteToast("已复制到剪贴板"))
      .catch(() => showMoteToast("复制失败"));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      <MoteSegmentedTabs
        variant="subtle"
        value={sub}
        onChange={setSub}
        items={[
          { id: "hash", label: "SHA-256 / SHA-512 / HMAC / SM3", icon: <ShieldCheck size={12} /> },
          { id: "sm", label: "国密 SM2 / SM4 加解密", icon: <Lock size={12} /> },
          { id: "identity", label: "UUID / ULID / TOTP / 密码熵", icon: <Fingerprint size={12} /> },
        ]}
      />

      {sub === "hash" && (
        <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: "var(--mote-text-secondary)" }}>
              待计算文本
            </span>
            <textarea
              value={plain}
              onChange={(e) => setPlain(e.target.value)}
              rows={3}
              placeholder="输入待计算摘要文本..."
              className="rounded-[9px] p-3 font-mono text-xs outline-none"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                border: "1px solid var(--mote-border)",
                color: "var(--mote-text-primary)",
              }}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium" style={{ color: "var(--mote-text-secondary)" }}>
              HMAC 密钥（可选）
            </span>
            <MoteInput
              value={hmacKey}
              onChange={(e) => setHmacKey(e.target.value)}
              placeholder="留空则不计算 HMAC"
              className="font-mono text-xs"
            />
          </label>
          <div className="flex flex-col gap-2 text-xs">
            {[
              { label: "SHA-256", val: hashes.sha256 },
              { label: "SHA-512", val: hashes.sha512 },
              { label: "HMAC-SHA256", val: hashes.hmac || "（请输入 HMAC 密钥）", copyable: Boolean(hashes.hmac) },
              { label: "国密 SM3", val: hashes.sm3 },
            ].map((row) => (
              <div key={row.label} className="flex items-start justify-between gap-2 rounded-[9px] px-3 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                <span className="w-28 shrink-0 pt-1 font-semibold">{row.label}</span>
                <span className="min-w-0 flex-1 break-all pt-1 font-mono text-[11px] leading-relaxed">{row.val}</span>
                <MoteButton
                  size="sm"
                  variant="ghost"
                  icon={<Copy size={11} />}
                  disabled={row.copyable === false || !row.val}
                  onClick={() => copyText(row.val)}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "sm" && (
        <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <MoteSelect value={smAlgo} onChange={(e) => setSmAlgo(e.target.value as "sm4" | "sm2")}>
              <option value="sm4">国密 SM4 对称分组加密 (ECB)</option>
              <option value="sm2">国密 SM2 非对称椭圆曲线 (C1C3C2)</option>
            </MoteSelect>
            {smAlgo === "sm4" ? (
              <MoteInput value={sm4Key} onChange={(e) => setSm4Key(e.target.value)} placeholder="32位 Hex 密钥" className="flex-1 font-mono text-xs" />
            ) : (
              <MoteButton size="sm" variant="secondary" icon={<Key size={12} />} onClick={() => generateSm2Pair()}>
                生成新 SM2 密钥对
              </MoteButton>
            )}
            <MoteButton size="sm" variant="primary" onClick={() => runSmCrypto("enc")}>加密</MoteButton>
            <MoteButton size="sm" variant="secondary" onClick={() => runSmCrypto("dec")}>解密</MoteButton>
            {smOutput && (
              <>
                <MoteButton
                  size="sm"
                  variant="soft"
                  icon={<ArrowLeftRight size={12} />}
                  onClick={() => {
                    setSmInput(smOutput);
                    setSmOutput("");
                  }}
                >
                  结果回填
                </MoteButton>
                <MoteButton size="sm" variant="ghost" icon={<Copy size={12} />} onClick={() => copyText(smOutput)}>
                  复制
                </MoteButton>
              </>
            )}
          </div>
          {smAlgo === "sm2" && (
            <div className="grid gap-2 md:grid-cols-2">
              <div className="flex items-center gap-1.5">
                <MoteInput value={sm2Pub} onChange={(e) => setSm2Pub(e.target.value)} placeholder="SM2 公钥 (Hex，加密时留空自动生成)" className="flex-1 font-mono text-[11px]" />
                <MoteButton size="sm" variant="ghost" icon={<Copy size={11} />} disabled={!sm2Pub} onClick={() => copyText(sm2Pub)} />
              </div>
              <div className="flex items-center gap-1.5">
                <MoteInput value={sm2Priv} onChange={(e) => setSm2Priv(e.target.value)} placeholder="SM2 私钥 (Hex，用于解密)" className="flex-1 font-mono text-[11px]" />
                <MoteButton size="sm" variant="ghost" icon={<Copy size={11} />} disabled={!sm2Priv} onClick={() => copyText(sm2Priv)} />
              </div>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <textarea
              value={smInput}
              onChange={(e) => setSmInput(e.target.value)}
              rows={5}
              className="rounded-[9px] p-2.5 font-mono text-xs outline-none"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                border: "1px solid var(--mote-border)",
                color: "var(--mote-text-primary)",
              }}
            />
            <textarea
              readOnly
              value={smOutput}
              rows={5}
              placeholder="运算结果..."
              className="rounded-[9px] p-2.5 font-mono text-xs outline-none"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                border: "1px solid var(--mote-border)",
                color: "var(--mote-text-primary)",
              }}
            />
          </div>
        </div>
      )}

      {sub === "identity" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2.5 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">UUID v4 / v7 · ULID · NanoID 批量生成</span>
              <MoteButton size="sm" variant="soft" icon={<RefreshCw size={12} />} onClick={regenerateIds}>刷新</MoteButton>
            </div>
            {ids.map((line) => (
              <div key={line} className="flex items-center justify-between rounded-[8px] px-3 py-2 font-mono text-xs" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                <span>{line}</span>
                <MoteButton size="sm" variant="ghost" icon={<Copy size={11} />} onClick={() => copyText(line.split(":").slice(1).join(":").trim())} />
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-3 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <span className="text-xs font-semibold">TOTP 2FA 离线验证器 & zxcvbn 密码熵评估</span>
            <div className="flex items-center gap-2">
              <MoteInput value={totpSecret} onChange={(e) => setTotpSecret(e.target.value)} placeholder="Base32 Secret..." className="flex-1 font-mono text-xs" />
              <button
                type="button"
                disabled={totpCode === "INVALID"}
                onClick={() => copyText(totpCode)}
                className="rounded-[9px] px-3 py-1.5 font-mono text-sm font-bold tabular-nums cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: totpCode === "INVALID" ? "var(--mote-danger-soft)" : "var(--mote-accent-soft)",
                  color: totpCode === "INVALID" ? "var(--mote-danger)" : "var(--mote-accent-text)",
                }}
              >
                {totpCode === "INVALID" ? "密钥无效" : `${totpCode} (${totpRemain}s)`}
              </button>
            </div>
            <div style={{ borderTop: "1px solid var(--mote-border)" }} />
            <MoteInput value={pwdTest} onChange={(e) => setPwdTest(e.target.value)} placeholder="输入密码实时测算破解熵强度..." className="font-mono text-xs" />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <MoteBadge tone={pwdScore.score >= 3 ? "success" : pwdScore.score === 2 ? "warning" : "danger"}>
                强度评分 {pwdScore.score} / 4
              </MoteBadge>
              <span style={{ color: "var(--mote-text-secondary)" }}>
                有效熵值 ≈ {Math.round(pwdScore.guessesLog10 * 3.32)} bits · 猜测量级 10^{pwdScore.guessesLog10.toFixed(1)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
