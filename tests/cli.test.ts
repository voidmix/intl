import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("CLI audits JSON, measures coverage, extracts JSX and treats dynamic keys conservatively", async () => {
  const dir = await mkdtemp(join(tmpdir(), "intl-cli-"));
  const file = join(dir, "catalog.json");
  const js = join(dir, "example.tsx");
  async function run(command: string, ...args: string[]) {
    const proc = Bun.spawn(
      ["node", join(import.meta.dir, "../bin/intl.mjs"), command, file, "--json", ...args],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [code, out, err] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    expect(err).toBe("");
    return { code, report: JSON.parse(out) };
  }
  try {
    await writeFile(
      file,
      JSON.stringify({
        defaultLocale: "en",
        messages: {
          en: { title: "Home", brand: "Test", other: "Other", nav: { link: "Here" } },
          zh: { title: "首页", brand: "Test" },
        },
      }),
    );
    const audit = await run("audit");
    expect(audit.code).toBe(1);
    expect(audit.report.issues).toHaveLength(2);
    expect(audit.report.warnings).toHaveLength(1);
    expect((await run("coverage", "--ignore", "brand")).report.warnings).toHaveLength(0);
    await writeFile(
      js,
      `function Page({key}: Props){
      const label = useTranslations("default", "nav");
      const {t}=useI18n();
      return <button title="Hello">{t("title")}{label(key)}Submit</button>;
    }`,
    );
    const extract = await run("extract", dir);
    expect(extract.code).toBe(0);
    expect(extract.report.hardcoded.map((x: { text: string }) => x.text)).toEqual([
      "Hello",
      "Submit",
    ]);
    const unused = await run("unused", js, "--ignore", "default:bra*");
    expect(unused.report.candidates).toEqual([{ namespace: "default", key: "other" }]);
    expect(unused.report.dynamic).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
