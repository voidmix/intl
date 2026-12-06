import type { MarkupNode } from "./types";

const TAG_REGEX = /<(\/?)([A-Za-z][\w-]*)\s*(\/?)>/g;

export interface ParseMarkupResult {
  readonly nodes: MarkupNode[];
  readonly tags: string[];
  readonly malformed: boolean;
}

export function parseMarkupDetailed(text: string): ParseMarkupResult {
  const root: MarkupNode[] = [];
  const stack: Array<{ name: string; children: MarkupNode[]; start: number }> = [];
  const tags = new Set<string>();
  const current = () => stack.at(-1)?.children ?? root;
  let offset = 0;
  let malformed = false;

  for (const match of text.matchAll(TAG_REGEX)) {
    const [token, closing, name, selfClosing] = match;
    const index = match.index;
    if (index > offset) {
      current().push({ type: "text", value: text.slice(offset, index) });
    }
    offset = index + token.length;

    if (closing) {
      if (stack.at(-1)?.name !== name || selfClosing) {
        malformed = true;
        current().push({ type: "text", value: token });
      } else {
        const frame = stack.pop()!;
        tags.add(frame.name);
        current().push({ type: "tag", name: frame.name, children: frame.children });
      }
    } else if (selfClosing) {
      tags.add(name!);
      current().push({ type: "tag", name: name!, children: [] });
    } else {
      stack.push({ name: name!, children: [], start: index });
    }
  }

  if (stack.length > 0) {
    malformed = true;
    root.push({ type: "text", value: text.slice(stack[0]!.start) });
  } else if (offset < text.length) {
    root.push({ type: "text", value: text.slice(offset) });
  }

  return {
    nodes: root,
    tags: Array.from(tags),
    malformed,
  };
}

export function parseMarkup(text: string): MarkupNode[] {
  return parseMarkupDetailed(text).nodes;
}

export function stripMarkup(text: string): string {
  function flatten(nodes: readonly MarkupNode[]): string {
    let out = "";
    for (const node of nodes) {
      out += node.type === "text" ? node.value : flatten(node.children);
    }
    return out;
  }
  return flatten(parseMarkup(text));
}
