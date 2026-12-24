/**
 * Envio da foto direto ao S3 com o presigned POST (UC-A03). `XMLHttpRequest` e não `fetch` porque só
 * ele informa o progresso do envio. A policy do S3 é quem impõe tipo, tamanho e chave: o que o
 * navegador manda além disso é recusado.
 */

export interface PresignedPost {
  chave: string;
  url: string;
  campos: Record<string, string>;
  expiraEm: string;
}

export type TipoErroDeEnvio = "SEM_CONEXAO" | "TIMEOUT" | "RECUSADO";

export class ErroDeEnvio extends Error {
  readonly tipo: TipoErroDeEnvio;
  readonly status: number | undefined;
  constructor(tipo: TipoErroDeEnvio, status?: number) {
    super(`Falha ao enviar a foto: ${tipo}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "ErroDeEnvio";
    this.tipo = tipo;
    this.status = status;
  }
}

/** Uma foto de 3 MB em sinal ruim demora; passou disso, o envio é dado como falho e pode ser repetido. */
const TIMEOUT_DO_ENVIO_MS = 120_000;

export function enviarParaS3(
  presigned: PresignedPost,
  arquivo: Blob,
  aoProgredir: (porcentagem: number) => void,
): Promise<void> {
  return new Promise((resolver, rejeitar) => {
    const formulario = new FormData();
    // O S3 exige que o arquivo seja o ÚLTIMO campo: o que vem depois dele é ignorado.
    for (const [nome, valor] of Object.entries(presigned.campos)) formulario.append(nome, valor);
    formulario.append("file", arquivo);

    const requisicao = new XMLHttpRequest();
    requisicao.open("POST", presigned.url);
    requisicao.timeout = TIMEOUT_DO_ENVIO_MS;
    requisicao.upload.onprogress = (evento) => {
      if (evento.lengthComputable && evento.total > 0) aoProgredir(Math.round((evento.loaded / evento.total) * 100));
    };
    requisicao.onload = () => {
      if (requisicao.status >= 200 && requisicao.status < 300) {
        aoProgredir(100);
        resolver();
      } else {
        // 403 costuma ser o presigned vencido (> 5 min) ou a policy recusando o arquivo.
        rejeitar(new ErroDeEnvio("RECUSADO", requisicao.status));
      }
    };
    requisicao.onerror = () => rejeitar(new ErroDeEnvio("SEM_CONEXAO"));
    requisicao.ontimeout = () => rejeitar(new ErroDeEnvio("TIMEOUT"));
    requisicao.send(formulario);
  });
}
