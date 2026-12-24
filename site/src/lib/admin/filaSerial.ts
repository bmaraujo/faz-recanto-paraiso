/**
 * Executa uma tarefa por vez, na ordem em que chegaram. As alterações da galeria de uma casa gravam
 * o mesmo item no banco com controle de versão: duas ao mesmo tempo (dois registros de foto, um
 * texto alternativo salvo ao sair do campo enquanto outra foto é registrada) disputariam a versão.
 * O envio dos arquivos ao S3 NÃO passa por aqui: é a parte lenta, e ela não disputa nada.
 */
export class FilaSerial {
  private ultima: Promise<unknown> = Promise.resolve();

  executar<T>(tarefa: () => Promise<T>): Promise<T> {
    const resultado = this.ultima.then(tarefa, tarefa);
    // A próxima tarefa espera esta terminar, falhando ou não; o erro chega a quem a pediu.
    this.ultima = resultado.catch(() => undefined);
    return resultado;
  }
}
