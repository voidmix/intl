import type { GetICUArgs } from "@schummar/icu-type-parser";
import type { Formats } from "intl-messageformat";

export type { Formats };

export type MessageLeaf = string;

export interface MessageTree {
  readonly [key: string]: MessageLeaf | MessageTree;
}

export type Direction = "ltr" | "rtl";

export type MessageKey<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : T[K] extends MessageTree
      ? `${K}.${MessageKey<T[K]>}`
      : never;
}[keyof T & string];

export type LookupMessage<T, K extends string> = K extends keyof T
  ? T[K]
  : K extends `${infer Head}.${infer Tail}`
    ? Head extends keyof T
      ? LookupMessage<T[Head], Tail>
      : never
    : never;

export type MessagePrefix<T> = {
  [K in keyof T & string]: T[K] extends string
    ? never
    : T[K] extends MessageTree
      ? K | `${K}.${MessagePrefix<T[K]>}`
      : never;
}[keyof T & string];

export type LookupSubtree<T, P extends string> = P extends keyof T
  ? T[P] extends MessageTree
    ? T[P]
    : never
  : P extends `${infer Head}.${infer Tail}`
    ? Head extends keyof T
      ? LookupSubtree<T[Head], Tail>
      : never
    : never;

export type MessageParamValue = string | number | Date;

interface BetterIntlICUOptions {
  ICUNumberArgument: number;
  ICUDateArgument: Date | number;
  ICUArgument: string | number;
}

export type ExtractMessageParamsObject<V> = V extends string
  ? GetICUArgs<V, BetterIntlICUOptions>
  : never;

export type MessageParams<V> = [keyof ExtractMessageParamsObject<V>] extends [never]
  ? never
  : ExtractMessageParamsObject<V>;

type StripIcuEscapedQuotes<S extends string> = S extends `${infer Head}''${infer Tail}`
  ? `${Head}${StripIcuEscapedQuotes<Tail>}`
  : S extends `${infer Head}'<${string}'${infer Tail}`
    ? `${Head}${StripIcuEscapedQuotes<Tail>}`
    : S;

type ExtractRawTags<S extends string> = S extends `${string}<${infer Tag}>${infer Rest}`
  ? Tag extends `/${string}`
    ? ExtractRawTags<Rest>
    : Tag extends `${infer Name}/`
      ? Name extends `${infer Clean} `
        ? Clean | ExtractRawTags<Rest>
        : Name | ExtractRawTags<Rest>
      : Tag | ExtractRawTags<Rest>
  : never;

export type ExtractMessageTags<V> = V extends string
  ? ExtractRawTags<StripIcuEscapedQuotes<V>>
  : never;

export type LocaleMessages<Base extends MessageTree> = {
  readonly [K in keyof Base]: Base[K] extends string
    ? string
    : Base[K] extends MessageTree
      ? LocaleMessages<Base[K]>
      : never;
};

export interface LoaderContext {
  readonly locale: string;
  readonly namespace: string;
  readonly signal: AbortSignal;
  readonly attempt: number;
}

export type MessageLoader<T = MessageTree> = T | ((context: LoaderContext) => T | Promise<T>);

export type CatalogOverrides<T extends MessageTree> = {
  readonly [K in keyof T]?: T[K] extends MessageTree ? CatalogOverrides<T[K]> : string;
};
export type MessageOverrides<S extends Record<string, MessageTree>> = {
  readonly [NS in keyof S]?: CatalogOverrides<S[NS]>;
};

export type UnwrapMessageLoader<L> = L extends (context: LoaderContext) => infer R
  ? Awaited<R> extends MessageTree
    ? Awaited<R>
    : never
  : L extends MessageTree
    ? L
    : never;

export type NamespaceLoaders<Locale extends string> = Readonly<
  Record<Locale, MessageLoader<MessageTree>>
>;

export type NamespacesConfig<Locale extends string> = Readonly<
  Record<string, NamespaceLoaders<Locale>>
>;

export type NamespaceSchemas<
  Locale extends string,
  DefaultLocale extends Locale,
  Namespaces extends Readonly<Record<string, Readonly<Record<Locale, unknown>>>>,
> = {
  [NS in keyof Namespaces]: UnwrapMessageLoader<Namespaces[NS][DefaultLocale]>;
};

export type LoadedNamespaces<Schemas extends Record<string, MessageTree>> = Partial<{
  [NS in keyof Schemas]: MessageTree;
}>;

export type MarkupNode =
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "tag"; readonly name: string; readonly children: readonly MarkupNode[] };

export type RichRenderer<Node> = (children: Node) => Node;

export type RichRenderers<V, Node> = [ExtractMessageTags<V>] extends [never]
  ? Readonly<Record<string, RichRenderer<Node>>>
  : Readonly<Record<ExtractMessageTags<V>, RichRenderer<Node>>>;

export type TranslatorArgs<V> = [MessageParams<V>] extends [never]
  ? []
  : [params: MessageParams<V>];

export interface Translator<Catalog extends MessageTree> {
  <K extends MessageKey<Catalog>>(
    key: K,
    ...args: TranslatorArgs<LookupMessage<Catalog, K>>
  ): string;
  has(key: string): boolean;
  raw(key: string): MessageLeaf | undefined;
  /** The matching template and its source locale, including fallbacks. */
  resolve(key: string): { locale: string; template: MessageLeaf } | undefined;
}
