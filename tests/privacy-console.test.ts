import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const ruleId = "privacy/no-sensitive-console";
const eslint = new ESLint();

describe("guarda de dados sensíveis no lint", () => {
  it.each(["src/modules/whatsapp/teste-log.ts", "workers/follow-up-worker/teste-log.ts"])(
    "aplica a regra a %s",
    async (filePath) => {
      const [result] = await eslint.lintText([
        'console.log(phone);',
        'console.warn(`Mensagem: ${message.content}`);',
        'globalThis.console["error"]({ value: data["patientName"] });',
        'console.error(await response.text());',
        'console.error(error.message);',
        'console.info("processados", { count: result.count, httpStatus: response.status });',
      ].join("\n"), { filePath });
      expect(result.messages.filter((message) => message.ruleId === ruleId).map((message) => message.line))
        .toEqual([1, 2, 3, 4, 5]);
    },
    30_000,
  );
});
