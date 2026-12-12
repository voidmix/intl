import { IntlMessageFormat } from "intl-messageformat";
import type { I18nInstance } from "./core";
import type { MessageTree } from "./types";

export type CatalogAuditIssueKind =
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

export interface CatalogAuditReport {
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
type AstParamKind = (typeof PARAM_KINDS)[keyof typeof PARAM_KINDS];

interface ParsedMessageSignature {
  readonly params: Map<string, AstParamKind>;
  readonly tags: Set<string>;
  readonly selects: Map<string, Set<string>>;
}

function flattenCatalog(tree: MessageTree, prefix = "", out = new Map<string, string>()) {
  for (const [key, value] of Object.entries(tree)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(fullKey, value);
    } else if (value && typeof value === "object") {
      flattenCatalog(value, fullKey, out);
    }
  }
  return out;
}

function isCompatibleParamKind(base: AstParamKind, target: AstParamKind): boolean {
  if (base === target) return true;
  // Languages without plural inflection (e.g. zh/ja) may express a base `plural` using `{count, number}` or `{count}`.
  if (base === "plural" && (target === "number" || target === "argument")) return true;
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

    const kind = PARAM_KINDS[node.type];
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
    const sig: ParsedMessageSignature = { params: new Map(), tags: new Set(), selects: new Map() };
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
>(i18n: I18nInstance<Locale, Schemas>): Promise<CatalogAuditReport> {
  const issues: CatalogAuditIssue[] = [];
  let totalKeys = 0;

  const basePayload = await i18n.load(i18n.defaultLocale, i18n.namespaceNames);

  for (const namespace of i18n.namespaceNames) {
    const baseTree = basePayload.messages[namespace];
    if (!baseTree) continue;
    const base = inspectBase(baseTree, i18n.defaultLocale, namespace, issues);
    totalKeys += base.baseFlat.size;
    for (const locale of i18n.locales) {
      if (locale === i18n.defaultLocale) continue;
      const payload = await i18n.load(locale, [namespace]);
      const targetTree = payload.messages[namespace];
      if (targetTree) compareTarget(base, targetTree, locale, issues);
    }
  }

  return {
    ok: issues.length === 0,
    checkedLocales: i18n.locales,
    checkedNamespaces: i18n.namespaceNames,
    totalKeys,
    issues,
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
  const baseFlat = flattenCatalog(baseTree);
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
  const targetFlat = flattenCatalog(targetTree);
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
>(i18n: I18nInstance<Locale, Schemas>): Promise<CatalogAuditReport> {
  const report = await auditCatalogs(i18n);
  if (!report.ok) {
    const formatted = formatIssues(report.issues, true);
    throw new Error(
      `@voidmix/intl: catalog parity check failed with ${report.issues.length} issue(s):\n${formatted}`,
    );
  }
  return report;
}
