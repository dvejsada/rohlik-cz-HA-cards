/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { CARD_LANGUAGES, type Dict } from "../src/core/localize";

/**
 * Every dictionary must speak every card language: same keys, same
 * placeholders. Dictionaries are found by their `: Dict = {` declaration, so
 * a new card (or a dictionary that isn't exported) can't slip past this test.
 */
const sources = import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true });
const modules = import.meta.glob<Record<string, unknown>>("../src/**/*.ts");

const declared = Object.entries(sources).flatMap(([file, code]) =>
  [...code.matchAll(/^(?:export )?const (\w+): Dict = \{/gm)].map((m) => ({ file, name: m[1] })),
);

/** Plural forms per language: one|few|other in Czech, one|other elsewhere. */
const PLURAL_FORMS: Record<string, number> = { cs: 3, en: 2, de: 2 };

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)(?::[^{}]+)?\}/g)].map((m) => m[1]))].sort();
}

function pluralFormCounts(text: string): number[] {
  return [...text.matchAll(/\{\w+:([^{}]+)\}/g)].map((m) => m[1].split("|").length);
}

describe("dictionaries", () => {
  it("finds the core, card, badge and editor dictionaries", () => {
    const names = declared.map((d) => `${d.file.replace("../src/", "")}#${d.name}`);
    expect(names).toContain("core/localize.ts#coreStrings");
    expect(names).toContain("core/editor.ts#BASE_LABELS");
    expect(names).toContain("cards/delivery-card/strings.ts#strings");
    expect(names).toContain("badges/delivery-badge/strings.ts#badgeLabels");
    expect(names.length).toBeGreaterThanOrEqual(18);
  });

  describe.each(declared)("$file $name", ({ file, name }) => {
    const load = async (): Promise<Dict> => {
      const dict = (await modules[file]())[name];
      expect(dict, `${name} must be exported so this test can read it`).toBeDefined();
      return dict as Dict;
    };

    it("has exactly the card languages", async () => {
      expect(Object.keys(await load()).sort()).toEqual([...CARD_LANGUAGES].sort());
    });

    it("has the same keys in every language", async () => {
      const dict = await load();
      const keys = Object.keys(dict.en).sort();
      for (const lang of CARD_LANGUAGES) expect(Object.keys(dict[lang]).sort(), lang).toEqual(keys);
    });

    it("has the same placeholders and the right number of plural forms", async () => {
      const dict = await load();
      for (const lang of CARD_LANGUAGES) {
        for (const [key, text] of Object.entries(dict[lang])) {
          expect(text.trim(), `${lang}.${key}`).not.toBe("");
          expect(placeholders(text), `${lang}.${key}`).toEqual(placeholders(dict.en[key] ?? ""));
          for (const forms of pluralFormCounts(text)) expect(forms, `${lang}.${key}`).toBe(PLURAL_FORMS[lang]);
        }
      }
    });
  });
});
