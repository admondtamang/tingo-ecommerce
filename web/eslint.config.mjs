import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/*
 * The design system (docs/system/design.md): screens are built from components/ds, with its colours.
 * If a screen really needs an exception, disable the rule on that line and say why.
 */
const native = {
  selector: "JSXOpeningElement[name.name=/^(button|input|select|textarea|table|dialog|details|progress|meter)$/]",
  message: "Use the component from components/ds (docs/system/design.md).",
};
const palette = "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const oneOffColour = `/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$|\\[(#|rgb|hsl|oklch)|(^|[\\s:!])(bg|text|border|ring|outline|fill|stroke|from|via|to|divide|shadow|accent|caret|decoration|placeholder)-(white|black|(${palette})-[0-9]+)/i`;
const colours = ["Literal[value=", "TemplateElement[value.raw="].map((s) => ({
  selector: `${s}${oneOffColour}]`,
  message: "Use a colour name from styles/oa.css, such as bg-surface-raised (docs/system/design.md).",
}));

const libraries = {
  group: ["@base-ui/react", "@base-ui/react/*", "react-day-picker", "iconsax-reactjs", "libphonenumber-js", "libphonenumber-js/*"],
  message: "Only components/ds uses this library. Import from components/ds.",
};
const vendorThemes = { group: ["**/vendor-themes/*", "**/vendor-themes/**"], message: "Vendor themes are only for vendor shops (app/(vendor))." };
const tingoOnly = {
  group: ["@/components/admin/*", "@/components/admin/**", "@/components/account/*", "@/components/storefront", "@/components/vendor-page", "@/components/vendor-shop", "@/components/product-details", "@/components/product-purchase", "@/components/site-header", "**/admin/*"],
  message: "Vendor shops share only ds, cart, checkout and order with TINGO.",
};
const imports = (...patterns) => ["error", { patterns }];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: {
      "no-alert": "error",
      "no-restricted-syntax": ["error", native, ...colours],
      "no-restricted-imports": imports(libraries, vendorThemes),
    },
  },
  {
    files: ["app/(vendor)/**/*.{ts,tsx}", "components/vendor-themes/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": imports(libraries, tingoOnly) },
  },
  {
    files: ["components/ds/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...colours], "no-restricted-imports": imports(vendorThemes, tingoOnly) },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
