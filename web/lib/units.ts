/**
 * Product weight and size units. The API stores grams and millimetres; the vendor types oz/kg and mm/cm.
 * Parsers return null for an empty field and NaN for something that isn't a positive number.
 */
import type { DimUnit, WeightUnit } from "./types";

export const G_PER_OZ = 28.349523125;

const trim = (n: number, places: number) => String(Number(n.toFixed(places)));

export function weightToInput(g: number | null, unit: WeightUnit): string {
  if (g === null) return "";
  return unit === "kg" ? trim(g / 1000, 3) : trim(g / G_PER_OZ, 1); // 1 decimal: 16 oz → 454 g → "16"
}

export function parseWeight(s: string, unit: WeightUnit): number | null {
  const n = parsePositive(s);
  if (n === null || Number.isNaN(n)) return n;
  return Math.max(1, Math.round(unit === "kg" ? n * 1000 : n * G_PER_OZ));
}

export function dimToInput(mm: number | null, unit: DimUnit): string {
  if (mm === null) return "";
  return unit === "cm" ? trim(mm / 10, 1) : String(mm);
}

export function parseDim(s: string, unit: DimUnit): number | null {
  const n = parsePositive(s);
  if (n === null || Number.isNaN(n)) return n;
  return Math.max(1, Math.round(unit === "cm" ? n * 10 : n));
}

function parsePositive(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  if (!/^\d+(\.\d+)?$/.test(t) || Number(t) <= 0) return NaN;
  return Number(t);
}
