/** Erro cuja mensagem pode ser mostrada ao cliente. */
export class SourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceError";
  }
}
