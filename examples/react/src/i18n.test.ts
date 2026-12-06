import { assertCatalogsMatch } from "@voidmix/intl/audit";
import { test } from "bun:test";
import { i18n } from "./i18n";

test("all locale catalogs pass ICU AST parity audit", async () => {
  await assertCatalogsMatch(i18n);
});
