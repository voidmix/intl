import { IntlMessageFormat } from "intl-messageformat";
import type { I18nInstance } from "./core";
import type { MessageTree } from "./types";

export type CatalogAuditIssueKind =
  | "key_collision"
  | "empty_message"
  | "missing_plural_value"
  | "extra_plural_value"
  | "missing_key"
  | "extra_key"
  | "invalid_icu"
  | "missing_param"
  | "extra_param"
  | "param_type_mismatch"
  | "missing_select_option"
  | "extra_select_option"
  | "missing_tag"
  | "extra_tag";

export interface CatalogAuditIssue {
  readonly locale: string;
  readonly namespace: string;
  readonly key: string;
  readonly kind: CatalogAuditIssueKind;
  readonly detail: string;
}

export interface AuditOptions {
  /** Maximum concurrent catalog loads. */
  concurrency?: number;
  /** Suppress untranslated warnings for known brand names and other shared strings. */
  ignoreUntranslated?: (locale: string, namespace: string, key: string) => boolean;
}
export interface CatalogCoverage {
  locale: string;
  namespace: string;
  total: number;
  missing: number;
  empty: number;
  unchanged: number;
  translated: number;
}

export interface CatalogAuditReport {
  readonly coverage: readonly CatalogCoverage[];
  readonly warnings: readonly {
    locale: string;
    namespace: string;
    key: string;
    kind: "unchanged";
  }[];
  readonly ok: boolean;
  readonly checkedLocales: readonly string[];
  readonly checkedNamespaces: readonly string[];
  readonly totalKeys: number;
  readonly issues: readonly CatalogAuditIssue[];
}

// FormatJS TYPE values. Literals, pound signs and tags are not parameters.
const PARAM_KINDS = {
  1: "argument",
  2: "number",
  3: "date",
  4: "time",
  5: "select",
  6: "plural",
} as const;
type AstParamKind = "ordinal" | (typeof PARAM_KINDS)[keyof typeof PARAM_KINDS];

interface ParsedMessageSignature {
  readonly params: Map<string, AstParamKind>;
  readonly tags: Set<string>;
  readonly exacts: Map<string, Set<string>>;
  readonly selects: Map<string, Set<string>>;
}

export function flattenCatalog(tree: MessageTree, collision?: (key: string) => void) {
  const out = new Map<string, string>();
  function visit(node: MessageTree, prefix: string) {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? prefix + "." + key : key;
      if (typeof value === "string") {
        if (out.has(path)) collision?.(path);
        out.set(path, value);
      } else if (value && typeof value === "object") visit(value, path);
    }
  }
  visit(tree, "");
  return out;
}

function inspectKeys(
  tree: MessageTree,
  locale: string,
  namespace: string,
  issues: CatalogAuditIssue[],
) {
  const flat = flattenCatalog(tree, (key) =>
    issues.push({
      locale,
      namespace,
      key,
      kind: "key_collision",
      detail: "Multiple messages resolve to " + key,
    }),
  );
  for (const [key, text] of flat) {
    if (!text.trim())
      issues.push({ locale, namespace, key, kind: "empty_message", detail: "Empty message" });
  }
  return flat;
}

function isCompatibleParamKind(base: AstParamKind, target: AstParamKind): boolean {
  if (base === target) return true;
  // Languages without plural inflection (e.g. zh/ja) may express a base `plural` using `{count, number}` or `{count}`.
  if ((base === "plural" || base === "ordinal") && (target === "number" || target === "argument"))
    return true;
  if (base === "number" && target === "plural") return true;
  return false;
}

function walkAst(nodes: ReturnType<IntlMessageFormat["getAst"]>, sig: ParsedMessageSignature) {
  for (const node of nodes) {
    if ("children" in node) {
      sig.tags.add(node.value);
      walkAst(node.children, sig);
      continue;
    }
    if (node.type === 0 || !("value" in node)) continue;

    const kind =
      node.type === 6 && node.pluralType === "ordinal" ? "ordinal" : PARAM_KINDS[node.type];
    if (node.type === 6) {
      const values = sig.exacts.get(node.value) ?? new Set<string>();
      for (const key of Object.keys(node.options)) if (key.startsWith("=")) values.add(key);
      sig.exacts.set(node.value, values);
    }
    const prev = sig.params.get(node.value);
    if (!prev || prev === "argument") sig.params.set(node.value, kind);

    if ("options" in node) {
      if (kind === "select") {
        const choices = sig.selects.get(node.value) ?? new Set<string>();
        for (const choice of Object.keys(node.options)) choices.add(choice);
        sig.selects.set(node.value, choices);
      }
      for (const option of Object.values(node.options)) walkAst(option.value, sig);
    }
  }
}

function inspectIcuMessage(
  locale: string,
  template: string,
): { ok: true; sig: ParsedMessageSignature } | { ok: false; error: string } {
  try {
    const imf = new IntlMessageFormat(template, locale, undefined, { ignoreTag: false });
    const sig: ParsedMessageSignature = {
      params: new Map(),
      exacts: new Map(),
      tags: new Set(),
      selects: new Map(),
    };
    walkAst(imf.getAst(), sig);
    return { ok: true, sig };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Loads all configured `(locale, namespace)` catalogs and validates them against the real
 * ICU MessageFormat AST:
 * - Valid ICU MessageFormat syntax in every locale (including base locale)
 * - Missing or extra keys relative to `defaultLocale`
 * - Missing or unknown `{param}` arguments
 * - Argument type mismatches (e.g. `date` vs `number`)
 * - Missing or unknown `<tag>` rich-text tags (even nested inside `plural` / `select`)
 */
export async function auditCatalogs<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(i18n: I18nInstance<Locale, Schemas>, options: AuditOptions = {}): Promise<CatalogAuditReport> {
  const concurrency = options.concurrency ?? 4;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1)
    throw new RangeError("Invalid concurrency");
  const results: {
    issues: CatalogAuditIssue[];
    coverage: CatalogCoverage;
    warnings: CatalogAuditReport["warnings"];
  }[] = [];
  let totalKeys = 0;
  for (const namespace of i18n.namespaceNames) {
    const load = async (locale: Locale) => {
      const tree = (await i18n.load(locale, [namespace])).messages[namespace];
      if (!tree) throw new Error(`Missing ${locale}/${namespace} catalog`);
      return tree;
    };
    const baseTree = await load(i18n.defaultLocale);
    const baseIssues: CatalogAuditIssue[] = [];
    const base = inspectBase(baseTree, i18n.defaultLocale, namespace, baseIssues);
    const total = base.baseFlat.size;
    totalKeys += total;
    const start = results.length;
    let next = 0;
    async function worker() {
      while (next < i18n.locales.length) {
        const index = next++;
        const locale = i18n.locales[index]!;
        const original = locale === i18n.defaultLocale;
        const issues = original ? baseIssues : [];
        const flat = original
          ? base.baseFlat
          : compareTarget(base, await load(locale), locale, issues);
        const warnings: Array<CatalogAuditReport["warnings"][number]> = [];
        let missing = 0,
          empty = 0;
        for (const [key, source] of base.baseFlat) {
          const text = flat.get(key);
          if (text === undefined) missing++;
          else if (!text.trim()) empty++;
          else if (
            !original &&
            source === text &&
            !options.ignoreUntranslated?.(locale, namespace, key)
          )
            warnings.push({ locale, namespace, key, kind: "unchanged" });
        }
        const unchanged = warnings.length;
        results[start + index] = {
          issues,
          warnings,
          coverage: {
            locale,
            namespace,
            total,
            missing,
            empty,
            unchanged,
            translated: total - missing - empty - unchanged,
          },
        };
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, i18n.locales.length) }, worker));
  }
  const issues = results.flatMap((r) => r.issues);
  return {
    ok: issues.length === 0,
    checkedLocales: i18n.locales,
    checkedNamespaces: i18n.namespaceNames,
    totalKeys,
    issues,
    warnings: results.flatMap((r) => r.warnings),
    coverage: results.map((r) => r.coverage),
  };
}

/**
 * Compares two plain catalog trees directly using the real FormatJS ICU MessageFormat AST
 * without needing to construct an `I18nInstance`.
 */
export function compareMessageCatalogs(
  baseTree: MessageTree,
  targetTree: MessageTree,
  baseLocale = "en",
  targetLocale = "target",
  namespace = "default",
): CatalogAuditIssue[] {
  const issues: CatalogAuditIssue[] = [];
  const base = inspectBase(baseTree, baseLocale, namespace, issues);
  compareTarget(base, targetTree, targetLocale, issues);
  return issues;
}

function inspectBase(
  baseTree: MessageTree,
  baseLocale: string,
  namespace: string,
  issues: CatalogAuditIssue[],
) {
  const baseFlat = inspectKeys(baseTree, baseLocale, namespace, issues);
  const baseSignatures = new Map<string, ParsedMessageSignature>();

  for (const [key, baseTemplate] of baseFlat) {
    const parsed = inspectIcuMessage(baseLocale, baseTemplate);
    if (!parsed.ok) {
      issues.push({
        locale: baseLocale,
        namespace,
        key,
        kind: "invalid_icu",
        detail: `Invalid ICU message syntax in base locale "${baseLocale}": ${parsed.error}`,
      });
    } else {
      baseSignatures.set(key, parsed.sig);
    }
  }

  return { baseFlat, baseSignatures, baseLocale, namespace };
}

function compareTarget(
  base: ReturnType<typeof inspectBase>,
  targetTree: MessageTree,
  targetLocale: string,
  issues: CatalogAuditIssue[],
) {
  const { baseFlat, baseSignatures, baseLocale, namespace } = base;
  const targetFlat = inspectKeys(targetTree, targetLocale, namespace, issues);
  function report(key: string, kind: CatalogAuditIssueKind, detail: string) {
    issues.push({ locale: targetLocale, namespace, key, kind, detail });
  }

  for (const key of baseFlat.keys()) {
    const targetTemplate = targetFlat.get(key);
    if (targetTemplate === undefined) {
      report(key, "missing_key", `Missing key "${key}" in locale "${targetLocale}"`);
      continue;
    }

    const parsedTarget = inspectIcuMessage(targetLocale, targetTemplate);
    if (!parsedTarget.ok) {
      report(key, "invalid_icu", `Invalid ICU message syntax in "${key}": ${parsedTarget.error}`);
      continue;
    }

    const target = parsedTarget.sig;
    const baseSig = baseSignatures.get(key);
    if (!baseSig) continue;

    for (const [param, baseKind] of baseSig.params) {
      const targetKind = target.params.get(param);
      if (!targetKind) {
        report(key, "missing_param", `Missing ICU argument "{${param}}" in "${key}"`);
      } else if (!isCompatibleParamKind(baseKind, targetKind)) {
        report(
          key,
          "param_type_mismatch",
          `Argument "{${param}}" has type "${targetKind}" in "${targetLocale}", expected "${baseKind}"`,
        );
      }
    }

    for (const param of target.params.keys()) {
      if (!baseSig.params.has(param)) {
        report(
          key,
          "extra_param",
          `Unexpected ICU argument "{${param}}" not in base locale "${baseLocale}"`,
        );
      }
    }

    for (const [param, expected] of baseSig.exacts) {
      const actual = target.exacts.get(param) ?? new Set<string>();
      for (const option of expected)
        if (!actual.has(option))
          report(key, "missing_plural_value", `Missing ${option} for {${param}}`);
      for (const option of actual)
        if (!expected.has(option))
          report(key, "extra_plural_value", `Unexpected ${option} for {${param}}`);
    }

    for (const [param, expected] of baseSig.selects) {
      const actual = target.selects.get(param);
      if (!actual) continue; // Already reported as missing or incompatible.
      for (const option of expected) {
        if (!actual.has(option))
          report(
            key,
            "missing_select_option",
            `Missing select option "${option}" for "{${param}}"`,
          );
      }
      for (const option of actual) {
        if (!expected.has(option))
          report(
            key,
            "extra_select_option",
            `Unexpected select option "${option}" for "{${param}}"`,
          );
      }
    }

    for (const tag of baseSig.tags) {
      if (!target.tags.has(tag)) {
        report(key, "missing_tag", `Missing rich tag "<${tag}>" in "${key}"`);
      }
    }

    for (const tag of target.tags) {
      if (!baseSig.tags.has(tag)) {
        report(
          key,
          "extra_tag",
          `Unexpected rich tag "<${tag}>" not in base locale "${baseLocale}"`,
        );
      }
    }
  }

  for (const key of targetFlat.keys()) {
    if (!baseFlat.has(key)) {
      report(key, "extra_key", `Extra key "${key}" not present in base locale "${baseLocale}"`);
    }
  }
  return targetFlat;
}

function formatIssues(issues: readonly CatalogAuditIssue[], includeNamespace: boolean) {
  return issues
    .map(({ locale, namespace, key, kind, detail }) => {
      const scope = includeNamespace ? `${locale}/${namespace}` : locale;
      return `- [${scope}] ${key} (${kind}): ${detail}`;
    })
    .join("\n");
}

/**
 * Throws a detailed error if two plain message catalog trees diverge in keys, ICU syntax,
 * argument names/types, or rich `<tag>` names.
 */
export function assertMessageCatalogParity(
  baseTree: MessageTree,
  targetTree: MessageTree,
  baseLocale = "en",
  targetLocale = "target",
): void {
  const issues = compareMessageCatalogs(baseTree, targetTree, baseLocale, targetLocale);
  if (issues.length > 0) {
    const formatted = formatIssues(issues, false);
    throw new Error(
      `@voidmix/intl: message catalog mismatch (${issues.length} issue(s)):\n${formatted}`,
    );
  }
}

/**
 * Throws a detailed error if any locale catalog has invalid ICU syntax, missing/extra keys,
 * mismatched `{param}` names or types, or mismatched `<tag>` names.
 * Designed for a single-line CI test in consuming applications.
 */
export async function assertCatalogsMatch<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(i18n: I18nInstance<Locale, Schemas>, options?: AuditOptions): Promise<CatalogAuditReport> {
  const report = await auditCatalogs(i18n, options);
  if (!report.ok) {
    const formatted = formatIssues(report.issues, true);
    throw new Error(
      `@voidmix/intl: catalog parity check failed with ${report.issues.length} issue(s):\n${formatted}`,
    );
  }
  return report;
}
