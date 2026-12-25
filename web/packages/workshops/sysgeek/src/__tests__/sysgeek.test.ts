import { describe, expect, it } from "vitest";
import { evaluateJsonPath, generateGoStruct, generateTypeScript, sortJsonDeep } from "../dev/JsonStudioPro";
import { parseData, stringifyData } from "../dev/FormatConvertStudio";
import { runPipeOp } from "../dev/DiffPipelineStudio";
import { detectExponentialRedos, formatJwtVerifyError } from "../dev/JwtRegexCronStudio";
import { sysgeekFeatureManifest } from "../manifest";

describe("sysgeek-ui JsonStudioPro helpers", () => {
  it("sanitizes hyphenated/numeric keys and deduplicates nested interface & struct names", () => {
    const sample = {
      "user-info": { meta: { id: 1 } },
      "123group": { meta: { tag: "a" } },
    };
    const ts = generateTypeScript(sample);
    expect(ts).toContain("export interface UserInfo");
    expect(ts).toContain("export interface Field123group");
    expect(ts).toContain("export interface Meta");
    expect(ts).toContain("export interface Meta2");
    expect(ts).not.toContain("interface User-info");
    expect(ts).not.toContain("interface 123group");

    const go = generateGoStruct(sample);
    expect(go).toContain("type UserInfo struct");
    expect(go).toContain("type Field123group struct");
    expect(go).toContain("type Meta struct");
    expect(go).toContain("type Meta2 struct");
  });

  it("handles top-level arrays and arrays with leading null elements", () => {
    const arr = [null, { id: 1, score: 9.5 }];
    const ts = generateTypeScript(arr);
    expect(ts).toContain("export type RootObject = (RootObjectItem | null)[];");
    expect(ts).toContain("export interface RootObjectItem");

    const go = generateGoStruct(arr);
    expect(go).toContain("type RootObject []RootObjectItem");
    expect(go).toContain("Score float64");
  });

  it("recursively sorts object keys alphabetically", () => {
    const sorted = sortJsonDeep({ z: 1, a: { d: 2, b: 3 } });
    expect(JSON.stringify(sorted)).toBe('{"a":{"b":3,"d":2},"z":1}');
  });

  it("evaluates JSONPath queries to plain value arrays instead of Iterator {}", () => {
    const sample = {
      engines: [
        { id: "ffmpeg", ready: true },
        { id: "ripgrep", ready: true },
      ],
    };
    const res = evaluateJsonPath(sample, "$.engines[*].id");
    expect(res).toEqual(["ffmpeg", "ripgrep"]);
    expect(JSON.stringify(res)).toBe('["ffmpeg","ripgrep"]');
  });
});

describe("sysgeek-ui FormatConvertStudio helpers", () => {
  it("validates broken XML and converts JSON <-> YAML / TOML / XML / CSV safely", () => {
    expect(() => parseData("<a><b></a>", "xml")).toThrow(/XML 语法错误/);
    expect(() => parseData("   ", "json")).toThrow(/输入内容为空/);

    const data = { app: "boundless", nullable: null, nested: { ok: true } };
    const toml = stringifyData(data, "toml");
    expect(toml).toContain('app = "boundless"');
    expect(toml).not.toContain("null");

    const csv = stringifyData([data], "csv");
    expect(csv).toContain("boundless");
    expect(csv).not.toContain("[object Object]");

    const xml = stringifyData([{ a: 1 }, { a: 2 }], "xml");
    expect(xml).toContain("<root>");
    expect(xml).toContain("<item>");
  });
});

describe("sysgeek-ui DiffPipelineStudio runPipeOp", () => {
  it("supports UTF-8 & URL-safe Base64 and strictly rejects invalid hex", () => {
    const text = "中文+测试/数据==";
    const b64 = runPipeOp(text, "base64_enc");
    expect(runPipeOp(b64, "base64_dec")).toBe(text);

    // URL-safe base64 without padding
    const urlSafe = b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(runPipeOp(urlSafe, "base64_dec")).toBe(text);

    const hex = runPipeOp("boundless中文", "hex_enc");
    expect(runPipeOp(hex, "hex_dec")).toBe("boundless中文");
    expect(() => runPipeOp("zzzz", "hex_dec")).toThrow(/无效的十六进制/);
    expect(() => runPipeOp("abc", "hex_dec")).toThrow(/无效的十六进制/);
  });
});

describe("sysgeek-ui JwtRegexCronStudio helpers", () => {
  it("allows default email/phone/ipv4/url regexes while blocking true exponential ReDoS", () => {
    expect(detectExponentialRedos("[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}").safe).toBe(true);
    expect(detectExponentialRedos("1[3-9]\\d{9}").safe).toBe(true);
    expect(detectExponentialRedos("\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b").safe).toBe(true);
    expect(detectExponentialRedos("https?:\\/\\/[^\\s]+").safe).toBe(true);

    expect(detectExponentialRedos("(a+)+$").safe).toBe(false);
    expect(detectExponentialRedos("(.+)+").safe).toBe(false);
    expect(detectExponentialRedos("(\\w*)*").safe).toBe(false);
    expect(detectExponentialRedos("(a|a?)+").safe).toBe(false);
    expect(detectExponentialRedos("([^x]+)+").safe).toBe(false);
  });

  it("maps english JWT verify errors to concise Chinese messages", () => {
    expect(formatJwtVerifyError(new Error("signature verification failed"))).toBe(
      "签名无效：内容或密钥不匹配",
    );
    expect(formatJwtVerifyError(new Error('"exp" claim timestamp check failed'))).toBe(
      "令牌已过期",
    );
  });
});

describe("sysgeek-ui manifest smart sniff rules", () => {
  it("routes color to devtools:crypto and base64 to devtools:pipeline", () => {
    const rules = sysgeekFeatureManifest.smartSniffRules ?? [];
    const colorRule = rules.find((r) => r.id === "sniff-color");
    const b64Rule = rules.find((r) => r.id === "sniff-base64");
    expect(colorRule?.match("#2563eb")?.targetSubTab).toBe("devtools:crypto");
    const sampleB64 = btoa("hello boundless pipeline!");
    expect(b64Rule?.match(sampleB64)?.targetSubTab).toBe("devtools:pipeline");
  });
});
