import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/.next/**",
      "**/next-env.d.ts",
      "**/test-results/**",
      "**/playwright-report/**",
      "**/dist/**",
      "**/generated/**",
      "design/**",
      "prototypes/**",
      "scripts/**",
      "**/*.config.*",
      "database/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='$queryRawUnsafe']",
          message: "Use tagged $queryRaw (parameterised).",
        },
        {
          selector: "CallExpression[callee.property.name='$executeRawUnsafe']",
          message: "Use tagged $executeRaw (parameterised).",
        },
      ],
    },
  },
  {
    // Node scripts (plain JS, ESM).
    files: ["**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly" } },
  },
);
