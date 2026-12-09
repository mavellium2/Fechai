import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { noSensitiveConsole } from "./scripts/eslint/no-sensitive-console.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    files: [
      "src/app/(admin)/**/*.{ts,tsx}",
      "src/app/**/{agenda,agentes,campanhas,contatos,conversas,crm,disparos,integracoes,relatorios}/**/*.{ts,tsx}",
      "src/app/api/{admin,conversation-audio,integrations,sandbox,webhooks,widget}/**/*.ts",
      "src/lib/{bunny,login-throttle,mail,rate-limit,redis}.ts",
      "src/modules/{account,admin,agent-engine,agent-mcp,ai,auth,bitrix,broadcasts,campaign-override,campaign-reports,campaigns,crm,follow-up,knowledge-base,knowledge-gaps,lead-insights,opportunities,privacy,reports,satisfaction,scheduling,service-queue,voice,whatsapp}/**/*.ts",
      "workers/**/*.ts",
    ],
    plugins: { privacy: { rules: { "no-sensitive-console": noSensitiveConsole } } },
    rules: { "privacy/no-sensitive-console": "error" },
  },
  {
    // Scripts que rodam soltos dentro do container, fora do bundle do Next:
    // são CommonJS por necessidade (o healthcheck é executado por `node` puro,
    // sem transpilação), então `require` aqui é o formato certo, não um deslize.
    files: ["docker/**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
