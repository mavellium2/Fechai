/** Use um rótulo fixo da operação. Mensagens de erro e respostas de provedores podem conter dados do paciente. */
export function logProtectedFailure(operation: string, httpStatus?: number): void {
  if (httpStatus !== undefined && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) {
    console.error(operation, { httpStatus });
    return;
  }
  console.error(operation);
}
