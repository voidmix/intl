import { IntlMessageFormat } from "intl-messageformat";
import type { MessageTree, LocaleMessages } from "./types";

export interface PseudoOptions {
  expansion?: number;
  accents?: boolean;
  brackets?: boolean;
  rtl?: boolean;
}

const latin = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const accented = "áƀçđëƒğĥïĵķľɱñöþɋŕšţüṽŵẋÿžÁƁÇĐËƑĞĤÏĴĶĽṀÑÖÞɊŔŠŢÜṼŴẊŸŽ";

function pseudoMessage(template: string, options: PseudoOptions) {
  const ast = new IntlMessageFormat(template, "en", undefined, { captureLocation: true }).getAst();
  let result = "";
  let start = 0;
  function walk(nodes: typeof ast) {
    for (const node of nodes) {
      if (node.type === 0 && node.location) {
        const { start: from, end } = node.location;
        const literal = template.slice(from.offset, end.offset);
        // FormatJS exposes a self-closing tag as a literal node.
        if (/^<[a-z][\w.-]*\s*\/>$/i.test(literal)) continue;
        const text =
          options.accents === false
            ? literal
            : literal.replace(/[a-z]/gi, (c) => accented[latin.indexOf(c)]!);
        result +=
          template.slice(start, from.offset) +
          text +
          "~".repeat(Math.ceil(node.value.trim().length * (options.expansion ?? 0.3)));
        start = end.offset;
      } else if ("children" in node) walk(node.children);
      else if ("options" in node) {
        for (const part of Object.values(node.options).sort(
          (a, b) => a.location!.start.offset - b.location!.start.offset,
        ))
          walk(part.value);
      }
    }
  }
  walk(ast);
  result += template.slice(start);
  if (options.brackets !== false) result = "⟦" + result + "⟧";
  return options.rtl ? "\u202e" + result + "\u202c" : result;
}

export function pseudoLocalize<T extends MessageTree>(
  tree: T,
  options: PseudoOptions = {},
): LocaleMessages<T> {
  const expansion = options.expansion ?? 0.3;
  if (!Number.isFinite(expansion) || expansion < 0 || expansion > 10)
    throw new RangeError("expansion must be between 0 and 10");
  return Object.fromEntries(
    Object.entries(tree).map(([key, value]) => [
      key,
      typeof value === "string" ? pseudoMessage(value, options) : pseudoLocalize(value, options),
    ]),
  ) as LocaleMessages<T>;
}
