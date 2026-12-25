import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("preserves the open picker's visibility rule when parsing the stylesheet", () => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(readFileSync(join(import.meta.dirname, "styles.css"), "utf8"));
  const picker = [...sheet.cssRules]
    .filter((rule) => rule instanceof CSSSupportsRule)
    .flatMap((rule) => [...rule.cssRules])
    .filter((rule) => rule instanceof CSSStyleRule)
    .find((rule) => rule.selectorText === "select:open::picker(select)");
  expect(picker?.style.opacity).toBe("1");
});
