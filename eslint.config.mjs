import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "tools/**/*.mjs", "vitest.config.ts"],
    extends: [tseslint.configs.strict],
  },
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?:\\.{1,2}/)+(?:bench|store|cli|web|mcp|tools|tests)(?:/|$)",
              message: "Core can import other core modules and pure parsing libraries.",
            },
            {
              regex: "^(?!\\.{1,2}/|(?:fast-xml-parser|zod)$)",
              message: "Keep I/O and runtime adapters outside core.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/patient.ts"],
    // Ratchet the pre-existing mention and timeline traversal complexity.
    rules: { complexity: ["error", 25] },
  },
  {
    files: ["src/core/patient-scope.ts"],
    rules: { complexity: ["error", 12] },
  },
  {
    files: ["src/store/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?:\\.{1,2}/)+(?:bench|cli|web|mcp|tools|tests)(?:/|$)",
              message: "Store can depend on core and Relate adapters.",
            },
          ],
        },
      ],
    },
  },
);
