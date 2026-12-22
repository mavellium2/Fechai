const sensitiveWords = new Set([
  "phone", "telefone", "content", "conteudo", "text", "texto", "email", "jid",
  "transcript", "transcription", "prompt", "body", "payload", "json", "err", "error", "exception",
  "url", "referrer", "stack", "cause", "password", "senha", "token",
]);

function containsSensitiveWord(name) {
  if (/^(?:(?:patient|lead|contact|paciente|contato|clinic|clinica|display|full)_?name|nomePaciente|nomeContato)$/i.test(name)) return true;
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase().split(/[^a-z0-9]+/).some((word) => sensitiveWords.has(word));
}

function memberName(node) {
  if (node?.type !== "MemberExpression") return undefined;
  if (!node.computed) return node.property.name;
  if (node.property.type === "Literal" && typeof node.property.value === "string") return node.property.value;
}

function isConsole(node) {
  return node.type === "Identifier" && node.name === "console"
    || memberName(node) === "console" && ["globalThis", "window", "global"].includes(node.object.name);
}

export const noSensitiveConsole = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      sensitive: "O log inclui dados ou erros potencialmente sensíveis. Registre um rótulo fixo, um status HTTP ou contagens.",
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;

    function hasSensitiveValue(node) {
      if (node.type === "Identifier") return containsSensitiveWord(node.name);
      const member = memberName(node);
      if (member && (containsSensitiveWord(member) || ["name", "nome", "message"].includes(member))) return true;
      // As chaves de um objeto literal são rótulos. Somente os valores e
      // chaves calculadas são avaliados e podem carregar dados da operação.
      if (node.type === "Property") {
        return (node.computed && hasSensitiveValue(node.key)) || hasSensitiveValue(node.value);
      }
      return (visitorKeys[node.type] ?? []).some((key) => {
        const child = node[key];
        return Array.isArray(child)
          ? child.some((item) => item && hasSensitiveValue(item))
          : child && hasSensitiveValue(child);
      });
    }

    return {
      CallExpression(node) {
        const consoleCall = node.callee.type === "MemberExpression" && isConsole(node.callee.object);
        const protectedCall = node.callee.type === "Identifier" && node.callee.name === "logProtectedFailure";
        if ((consoleCall || protectedCall) && node.arguments.some(hasSensitiveValue)) {
          context.report({ node, messageId: "sensitive" });
        }
      },
    };
  },
};
