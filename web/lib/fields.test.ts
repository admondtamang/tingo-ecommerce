/** Run with: node --test lib/fields.test.ts */
import assert from "node:assert/strict";
import { test } from "node:test";

// `as string`: TypeScript refuses the ".ts" that Node needs.
const { dayText, presetDays, presetOf, rangeText, toDate, toIso } = (await import("./days.ts" as string)) as typeof import("./days");
const { caretAt, movePhone, openPhone, typePhone } = (await import("./phone.ts" as string)) as typeof import("./phone");

test("days stay the same day, and what is not a day is none", () => {
  for (const day of ["2026-01-01", "2024-02-29", "2026-03-08", "2026-12-31"]) assert.equal(toIso(toDate(day)!), day);
  for (const bad of ["", "2026-02-30", "2026-8-1", "yesterday"]) assert.equal(toDate(bad), undefined);
  assert.equal(dayText("2026-08-12"), "Aug 12, 2026");
});

test("ranges read the way people write them", () => {
  const text = (from: string, to: string) => rangeText({ from, to });
  assert.equal(text("2026-08-09", "2026-08-15"), "Aug 9–15, 2026");
  assert.equal(text("2026-08-28", "2026-09-03"), "Aug 28 – Sep 3, 2026");
  assert.equal(text("2026-12-28", "2027-01-03"), "Dec 28, 2026 – Jan 3, 2027");
  assert.equal(text("2028-02-01", "2028-02-29"), "Feb 2028");
  assert.equal(text("2026-08-12", "2026-08-12"), "Aug 12, 2026");
  assert.equal(text("2026-08-12", ""), "From Aug 12, 2026");
  assert.equal(text("", "2026-08-12"), "Until Aug 12, 2026");
  assert.equal(text("", ""), "");
});

test("presets at the ends of months and years", () => {
  const days = (preset: Parameters<typeof presetDays>[0], y: number, m: number, d: number) => Object.values(presetDays(preset, new Date(y, m - 1, d, 23, 59))).join(" ");
  assert.equal(days("today", 2026, 12, 31), "2026-12-31 2026-12-31");
  assert.equal(days("last7", 2026, 3, 3), "2026-02-25 2026-03-03");
  assert.equal(days("last30", 2026, 1, 1), "2025-12-03 2026-01-01");
  assert.equal(days("month", 2028, 2, 29), "2028-02-01 2028-02-29");
  assert.equal(days("lastMonth", 2026, 3, 31), "2026-02-01 2026-02-28"); // not March 3
  assert.equal(days("lastMonth", 2026, 1, 15), "2025-12-01 2025-12-31");
  assert.equal(presetOf({ from: "2026-02-01", to: "2026-02-28" }, new Date(2026, 2, 31)), "lastMonth");
  assert.equal(presetOf({ from: "2026-02-01", to: "" }, new Date(2026, 2, 31)), undefined);
});

test("an older free-text number is shown and kept as it is", () => {
  for (const old of ["(555) 010-2030", "98-1234 5678", "+1 (555) 234-5678 x9", "+1234", ""]) {
    const { value, text } = openPhone(old);
    assert.deepEqual([value, text], [old, old]);
  }
});

test("a saved number opens as country and number, and typing it gives the same value", () => {
  for (const [value, country, text] of [["+16145550123", "US", "(614) 555-0123"], ["+14165550123", "CA", "(416) 555-0123"], ["+9779812345678", "NP", "981-2345678"], ["+61412345678", "AU", "412 345 678"]] as const) {
    assert.deepEqual(openPhone(value), { value, text, country });
    let typed = openPhone("");
    for (const key of text) typed = typePhone(typed.text + key, country);
    assert.deepEqual(typed, { value, text, country });
  }
});

test("typing: short numbers are saved as typed, a pasted one brings its country", () => {
  assert.deepEqual(typePhone("98412", "NP"), { value: "984-12", text: "984-12", country: "NP" });
  assert.deepEqual(typePhone("", "NP"), { value: "", text: "", country: "NP" });
  assert.deepEqual(typePhone("+977 984 123 4567", "US"), { value: "+9779841234567", text: "984-1234567", country: "NP" });
  assert.equal(typePhone("(614)", "US").text, "(614"); // so Backspace takes a digit
});

test("another country clears a complete number, and reads an older one again", () => {
  assert.deepEqual(movePhone(openPhone("+16145550123"), "NP"), { value: "", text: "", country: "NP" });
  assert.equal(movePhone(openPhone("98-1234 5678"), "NP").value, "+9779812345678");
});

test("the cursor stays behind its digit", () => {
  assert.equal(caretAt("(614) 555-0123", 0), 14);
  assert.equal(caretAt("(614) 555-0123", 7), 4);
  assert.equal(caretAt("(614) 555-0123", 4), 9);
});
