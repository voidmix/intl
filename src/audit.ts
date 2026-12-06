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

// @formatjs/icu-messageformat-parser TYPE enum values
const AST_TYPE = {
  argument: 1,
  number: 2,
  date: 3,
  time: 4,
  select: 5,
  plural: 6,
  tag: 8,
} as const;

type AstParamKind = "argument" | "number" | "date" | "time" | "select" | "plural";

interface AstNode {
  readonly type: number;
  readonly value?: string;
  readonly children?: readonly AstNode[];
  readonly options?: Readonly<Record<string, { readonly value: readonly AstNode[] }>>;
}

interface ParsedMessageSignature {
  readonly params: Map<string, AstParamKind>;
  readonly tags: Set<string>;
}

function flattenCatalog(tree: MessageTree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(fullKey, value);
    } else if (value && typeof value === "object") {
      for (const [childKey, childLeaf] of flattenCatalog(value as MessageTree, fullKey)) {
        out.set(childKey, childLeaf);
      }
    }
  }
  return out;
}

function paramKindForType(type: number): AstParamKind | undefined {
  switch (type) {
    case AST_TYPE.argument:
      return "argument";
    case AST_TYPE.number:
      return "number";
    case AST_TYPE.date:
      return "date";
    case AST_TYPE.time:
      return "time";
    case AST_TYPE.select:
      return "select";
    case AST_TYPE.plural:
      return "plural";
    default:
      return undefined;
  }
}

function isCompatibleParamKind(base: AstParamKind, target: AstParamKind): boolean {
  if (base === target) return true;
  // Languages without plural inflection (e.g. zh/ja) may express a base `plural` using `{count, number}` or `{count}`.
  if (base === "plural" && (target === "number" || target === "argument")) return true;
  if (base === "number" && target === "plural") return true;
  return false;
}

function walkAst(nodes: readonly AstNode[], sig: ParsedMessageSignature) {
  for (const node of nodes) {
    if (node.type === AST_TYPE.tag && node.value) {
      sig.tags.add(node.value);
      if (node.children) walkAst(node.children, sig);
      continue;
    }

    const kind = paramKindForType(node.type);
    if (kind && node.value) {
      // Keep the most specific param kind (e.g. `plural` / `number` / `date` over generic `argument`)
      const prev = sig.params.get(node.value);
      if (!prev || prev === "argument") {
        sig.params.set(node.value, kind);
      }
    }

    if (node.options) {
      for (const option of Object.values(node.options)) {
        walkAst(option.value, sig);
      }
    }
  }
}

function inspectIcuMessage(
  locale: string,
  template: string,
): { ok: true; sig: ParsedMessageSignature } | { ok: false; error: string } {
  try {
    const imf = new IntlMessageFormat(template, locale, undefined, { ignoreTag: false });
    const ast = imf.getAst() as unknown as readonly AstNode[];
    const sig: ParsedMessageSignature = { params: new Map(), tags: new Set() };
    walkAst(ast, sig);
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
    const baseFlat = flattenCatalog(baseTree);
    totalKeys += baseFlat.size;

    const baseSignatures = new Map<string, ParsedMessageSignature>();
    for (const [key, baseTemplate] of baseFlat) {
      const parsed = inspectIcuMessage(i18n.defaultLocale, baseTemplate);
      if (!parsed.ok) {
        issues.push({
          locale: i18n.defaultLocale,
          namespace,
          key,
          kind: "invalid_icu",
          detail: `Invalid ICU message syntax in base locale "${i18n.defaultLocale}": ${parsed.error}`,
        });
      } else {
        baseSignatures.set(key, parsed.sig);
      }
    }

    for (const locale of i18n.locales) {
      if (locale === i18n.defaultLocale) continue;
      const payload = await i18n.load(locale, [namespace]);
      const targetTree = payload.messages[namespace];
      if (!targetTree) continue;
      const targetFlat = flattenCatalog(targetTree);

      for (const [key] of baseFlat) {
        const targetTemplate = targetFlat.get(key);
        if (targetTemplate === undefined) {
          issues.push({
            locale,
            namespace,
            key,
            kind: "missing_key",
            detail: `Missing key "${key}" in locale "${locale}"`,
          });
          continue;
        }

        const parsedTarget = inspectIcuMessage(locale, targetTemplate);
        if (!parsedTarget.ok) {
          issues.push({
            locale,
            namespace,
            key,
            kind: "invalid_icu",
            detail: `Invalid ICU message syntax in "${key}": ${parsedTarget.error}`,
          });
          continue;
        }

        const baseSig = baseSignatures.get(key);
        if (!baseSig) continue;

        for (const [param, baseKind] of baseSig.params) {
          const targetKind = parsedTarget.sig.params.get(param);
          if (!targetKind) {
            issues.push({
              locale,
              namespace,
              key,
              kind: "missing_param",
              detail: `Missing ICU argument "{${param}}" in "${key}"`,
            });
          } else if (!isCompatibleParamKind(baseKind, targetKind)) {
            issues.push({
              locale,
              namespace,
              key,
              kind: "param_type_mismatch",
              detail: `Argument "{${param}}" has type "${targetKind}" in "${locale}", expected "${baseKind}"`,
            });
          }
        }

        for (const param of parsedTarget.sig.params.keys()) {
          if (!baseSig.params.has(param)) {
            issues.push({
              locale,
              namespace,
              key,
              kind: "extra_param",
              detail: `Unexpected ICU argument "{${param}}" not in base locale "${i18n.defaultLocale}"`,
            });
          }
        }

        for (const tag of baseSig.tags) {
          if (!parsedTarget.sig.tags.has(tag)) {
            issues.push({
              locale,
              namespace,
              key,
              kind: "missing_tag",
              detail: `Missing rich tag "<${tag}>" in "${key}"`,
            });
          }
        }

        for (const tag of parsedTarget.sig.tags) {
          if (!baseSig.tags.has(tag)) {
            issues.push({
              locale,
              namespace,
              key,
              kind: "extra_tag",
              detail: `Unexpected rich tag "<${tag}>" not in base locale "${i18n.defaultLocale}"`,
            });
          }
        }
      }

      for (const key of targetFlat.keys()) {
        if (!baseFlat.has(key)) {
          issues.push({
            locale,
            namespace,
            key,
            kind: "extra_key",
            detail: `Extra key "${key}" not present in base locale "${i18n.defaultLocale}"`,
          });
        }
      }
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
  const baseFlat = flattenCatalog(baseTree);
  const targetFlat = flattenCatalog(targetTree);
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

  for (const [key] of baseFlat) {
    const targetTemplate = targetFlat.get(key);
    if (targetTemplate === undefined) {
      issues.push({
        locale: targetLocale,
        namespace,
        key,
        kind: "missing_key",
        detail: `Missing key "${key}" in locale "${targetLocale}"`,
      });
      continue;
    }

    const parsedTarget = inspectIcuMessage(targetLocale, targetTemplate);
    if (!parsedTarget.ok) {
      issues.push({
        locale: targetLocale,
        namespace,
        key,
        kind: "invalid_icu",
        detail: `Invalid ICU message syntax in "${key}": ${parsedTarget.error}`,
      });
      continue;
    }

    const baseSig = baseSignatures.get(key);
    if (!baseSig) continue;

    for (const [param, baseKind] of baseSig.params) {
      const targetKind = parsedTarget.sig.params.get(param);
      if (!targetKind) {
        issues.push({
          locale: targetLocale,
          namespace,
          key,
          kind: "missing_param",
          detail: `Missing ICU argument "{${param}}" in "${key}"`,
        });
      } else if (!isCompatibleParamKind(baseKind, targetKind)) {
        issues.push({
          locale: targetLocale,
          namespace,
          key,
          kind: "param_type_mismatch",
          detail: `Argument "{${param}}" has type "${targetKind}" in "${targetLocale}", expected "${baseKind}"`,
        });
      }
    }

    for (const param of parsedTarget.sig.params.keys()) {
      if (!baseSig.params.has(param)) {
        issues.push({
          locale: targetLocale,
          namespace,
          key,
          kind: "extra_param",
          detail: `Unexpected ICU argument "{${param}}" not in base locale "${baseLocale}"`,
        });
      }
    }

    for (const tag of baseSig.tags) {
      if (!parsedTarget.sig.tags.has(tag)) {
        issues.push({
          locale: targetLocale,
          namespace,
          key,
          kind: "missing_tag",
          detail: `Missing rich tag "<${tag}>" in "${key}"`,
        });
      }
    }

    for (const tag of parsedTarget.sig.tags) {
      if (!baseSig.tags.has(tag)) {
        issues.push({
          locale: targetLocale,
          namespace,
          key,
          kind: "extra_tag",
          detail: `Unexpected rich tag "<${tag}>" not in base locale "${baseLocale}"`,
        });
      }
    }
  }

  for (const key of targetFlat.keys()) {
    if (!baseFlat.has(key)) {
      issues.push({
        locale: targetLocale,
        namespace,
        key,
        kind: "extra_key",
        detail: `Extra key "${key}" not present in base locale "${baseLocale}"`,
      });
    }
  }

  return issues;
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
    const formatted = issues
      .map((issue) => `- [${issue.locale}] ${issue.key} (${issue.kind}): ${issue.detail}`)
      .join("\n");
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
    const formatted = report.issues
      .map(
        (issue) => `- [${issue.locale}/${issue.namespace}] ${issue.key} (${issue.kind}): ${issue.detail}`,
      )
      .join("\n");
    throw new Error(
      `@voidmix/intl: catalog parity check failed with ${report.issues.length} issue(s):\n${formatted}`,
    );
  }
  return report;
}
