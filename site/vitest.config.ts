import { defineConfig } from "vitest/config";

export default defineConfig({
  // As ilhas são .tsx com Preact; sem isto o teste que as renderiza não entende o JSX.
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
