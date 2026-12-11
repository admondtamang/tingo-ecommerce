/**
 * Mock catalog used until the Go API is wired in (Milestone A, step 3).
 * Mirrors the backend seed data so screens look identical afterwards.
 */
import type { Category, ProductDetail } from "@/lib/types";

const knitlab = { id: "v-knitlab", name: "KnitLab Studio" };
const northline = { id: "v-northline", name: "Northline Apparel" };
const baseloom = { id: "v-baseloom", name: "Base Loom Co." };

export const categories: Category[] = [
  { id: "c-tops", name: "Tops", slug: "tops", parent_slug: null },
  { id: "c-hoodies", name: "Hoodies", slug: "hoodies", parent_slug: null },
  { id: "c-bottoms", name: "Bottoms", slug: "bottoms", parent_slug: null },
  { id: "c-accessories", name: "Accessories", slug: "accessories", parent_slug: null },
];

function sizes(prefix: string, stock: Record<string, number>) {
  return Object.entries(stock).map(([size, n]) => ({
    id: `${prefix}-${size.toLowerCase()}`,
    size,
    sku: `${prefix.toUpperCase()}-${size}`,
    in_stock: n > 0,
    stock: n,
  }));
}

export const products: ProductDetail[] = [
  {
    id: "p-hoodie",
    slug: "everyday-pullover-hoodie",
    title: "Everyday Pullover Hoodie",
    summary: "Heavyweight fleece, cobalt",
    description:
      "420gsm organic cotton fleece with a relaxed shoulder drop, double-lined hood, and clean rib-knit cuffs. Pre-shrunk for everyday wear.",
    color: "Cobalt",
    image_url: "/products/hoodie_cobalt.jpg",
    price: 7400,
    compare_at_price: null,
    vendor: knitlab,
    category_slugs: ["hoodies"],
    categories: [{ name: "Hoodies & Fleece", slug: "hoodies" }],
    variants: sizes("tg-hd-420-cbl", { S: 8, M: 12, L: 14, XL: 8 }),
    cod_eligible: true,
  },
  {
    id: "p-tee",
    slug: "heavyweight-boxy-tee",
    title: "Heavyweight Boxy Tee",
    summary: "Combed cotton, chalk white",
    description:
      "240gsm combed cotton jersey cut boxy through the body with a dropped shoulder and a sturdy ribbed collar that holds its shape.",
    color: "Chalk White",
    image_url: "/products/tee_chalk.jpg",
    price: 3800,
    compare_at_price: null,
    vendor: baseloom,
    category_slugs: ["tops"],
    categories: [{ name: "Tops", slug: "tops" }],
    variants: sizes("tg-tb-240-chk", { S: 30, M: 34, L: 32, XL: 0 }),
    cod_eligible: true,
  },
  {
    id: "p-overshirt",
    slug: "structured-overshirt",
    title: "Structured Overshirt",
    summary: "Brushed twill, charcoal slate",
    description:
      "Brushed cotton twill overshirt with twin flap chest pockets and a straight hem. Layers over a tee or under a coat.",
    color: "Charcoal Slate",
    image_url: "/products/overshirt_slate.jpg",
    price: 8800,
    compare_at_price: null,
    vendor: northline,
    category_slugs: ["tops"],
    categories: [{ name: "Tops", slug: "tops" }],
    variants: sizes("tg-os-twl-slt", { S: 6, M: 9, L: 9, XL: 5 }),
    cod_eligible: true,
  },
  {
    id: "p-chino",
    slug: "relaxed-chino-pant",
    title: "Relaxed Chino Pant",
    summary: "Cotton twill, deep navy",
    description:
      "Mid-rise chino with a relaxed straight leg in durable cotton twill. Washed for a soft hand from day one.",
    color: "Deep Navy",
    image_url: "/products/chino_navy.jpg",
    price: 6800,
    compare_at_price: 8000,
    vendor: northline,
    category_slugs: ["bottoms"],
    categories: [{ name: "Bottoms", slug: "bottoms" }],
    variants: sizes("tg-ch-twl-nvy", { S: 14, M: 18, L: 20, XL: 12 }),
    cod_eligible: true,
  },
  {
    id: "p-crewneck",
    slug: "french-terry-crewneck",
    title: "French Terry Crewneck",
    summary: "Loopback cotton, heather oat",
    description:
      "Midweight loopback French terry crewneck with a relaxed body and ribbed hem. The everyday sweatshirt.",
    color: "Heather Oat",
    image_url: "/products/crewneck_oat.jpg",
    price: 6400,
    compare_at_price: null,
    vendor: knitlab,
    category_slugs: ["tops"],
    categories: [{ name: "Tops", slug: "tops" }],
    variants: sizes("tg-cr-ft-oat", { S: 2, M: 1, L: 3, XL: 0 }),
    cod_eligible: true,
  },
  {
    id: "p-cap",
    slug: "washed-twill-cap",
    title: "Washed Twill Cap",
    summary: "Unstructured 6-panel, stone",
    description:
      "Unstructured six-panel cap in garment-washed cotton twill with an adjustable brass-buckle strap.",
    color: "Stone",
    image_url: "/products/cap_stone.jpg",
    price: 2800,
    compare_at_price: null,
    vendor: baseloom,
    category_slugs: ["accessories"],
    categories: [{ name: "Accessories", slug: "accessories" }],
    variants: sizes("tg-cp-twl-stn", { "One size": 25 }),
    cod_eligible: true,
  },
];

export interface MockCoupon {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  min_subtotal: number;
  expired: boolean;
  description: string;
}

export const coupons: MockCoupon[] = [
  { code: "WELCOME10", kind: "percent", value: 10, min_subtotal: 0, expired: false, description: "10% off your order" },
  { code: "WINTER20", kind: "fixed", value: 2000, min_subtotal: 10000, expired: false, description: "$20 off orders over $100" },
  { code: "FALL15", kind: "percent", value: 15, min_subtotal: 0, expired: true, description: "15% off" },
];
