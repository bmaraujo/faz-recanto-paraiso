/**
 * Prepara a foto no navegador antes de enviar (UC-A03): confere tipo e tamanho, aplica a rotação do
 * EXIF, reduz para no máximo 1600 px e converte para WebP (ou JPEG, se o navegador não souber WebP).
 *
 * Redesenhar a imagem num canvas **descarta todos os metadados**, inclusive o GPS das fotos de
 * celular: é o que impede publicar a localização exata da fazenda (RN11 de UC-A02). Por isso a
 * imagem é sempre redesenhada, mesmo quando já é um WebP pequeno (o doc previa pular esse caso).
 *
 * O trabalho de decodificar e codificar fica atrás de `MotorDeImagem`: o navegador é a
 * implementação real, e os testes usam um motor falso (não existe canvas fora do navegador).
 */

export const MAXIMO_DO_LADO_MAIOR = 1600;
export const QUALIDADE_WEBP = 0.82;
export const QUALIDADE_JPEG = 0.85;
/** Segunda tentativa quando a primeira passou de 3 MB (E3). */
export const QUALIDADE_REDUZIDA = 0.65;
/** E2: acima disto nem se tenta decodificar (esgota a memória do celular). */
export const TAMANHO_MAXIMO_ORIGINAL_BYTES = 20 * 1024 * 1024;
/** RN3: o mesmo teto que a policy do S3 impõe. */
export const TAMANHO_MAXIMO_ENVIADO_BYTES = 3 * 1024 * 1024;

const TIPOS_DE_ENTRADA = ["image/jpeg", "image/png", "image/webp"] as const;

export type TipoEnviado = "image/webp" | "image/jpeg";

export type ResultadoDaValidacao = { ok: true } | { ok: false; mensagem: string };

/** E1 e E2: o que se pode barrar antes de gastar memória e rede. SVG é recusado (RN2): é XML executável. */
export function validarArquivoDeImagem(arquivo: { type: string; size: number }): ResultadoDaValidacao {
  if (!(TIPOS_DE_ENTRADA as readonly string[]).includes(arquivo.type)) {
    return { ok: false, mensagem: "Este arquivo não é uma foto aceita. Use JPEG, PNG ou WebP." };
  }
  if (arquivo.size > TAMANHO_MAXIMO_ORIGINAL_BYTES) {
    return { ok: false, mensagem: "Esta imagem é muito grande. Tente outra." };
  }
  return { ok: true };
}

/** Reduz mantendo a proporção; nunca amplia. */
export function calcularTamanho(largura: number, altura: number): { largura: number; altura: number } {
  const escala = Math.min(1, MAXIMO_DO_LADO_MAIOR / Math.max(largura, altura));
  return { largura: Math.max(1, Math.round(largura * escala)), altura: Math.max(1, Math.round(altura * escala)) };
}

export interface ImagemDecodificada {
  largura: number;
  altura: number;
  /** Libera a memória: sem isto o Safari do iPhone trava com várias fotos grandes. */
  liberar: () => void;
}

export interface MotorDeImagem {
  /** Já com a rotação do EXIF aplicada (A8). Rejeita se o arquivo não for uma imagem legível. */
  decodificar: (arquivo: Blob) => Promise<ImagemDecodificada>;
  /** `undefined` quando o navegador não sabe gerar o tipo pedido (E12). */
  codificar: (
    imagem: ImagemDecodificada,
    largura: number,
    altura: number,
    tipo: TipoEnviado,
    qualidade: number,
  ) => Promise<Blob | undefined>;
}

export interface ImagemPreparada {
  blob: Blob;
  contentType: TipoEnviado;
  largura: number;
  altura: number;
}

export type TipoErroDeImagem = "ILEGIVEL" | "GRANDE_DEMAIS";

export class ErroDeImagem extends Error {
  readonly tipo: TipoErroDeImagem;
  constructor(tipo: TipoErroDeImagem) {
    super(`Falha ao preparar a imagem: ${tipo}`);
    this.name = "ErroDeImagem";
    this.tipo = tipo;
  }
}

export function mensagemDoErroDeImagem(erro: unknown): string {
  if (erro instanceof ErroDeImagem && erro.tipo === "ILEGIVEL") return "Não conseguimos abrir esta imagem. Tente outra.";
  return "Não conseguimos processar esta imagem. Tente outra.";
}

async function codificarComFallback(
  motor: MotorDeImagem,
  imagem: ImagemDecodificada,
  largura: number,
  altura: number,
  qualidadeWebp: number,
  qualidadeJpeg: number,
): Promise<{ blob: Blob; tipo: TipoEnviado }> {
  const webp = await motor.codificar(imagem, largura, altura, "image/webp", qualidadeWebp);
  // O canvas devolve PNG quando não sabe WebP: só vale se o tipo veio como pedido.
  if (webp !== undefined && webp.type === "image/webp") return { blob: webp, tipo: "image/webp" };
  const jpeg = await motor.codificar(imagem, largura, altura, "image/jpeg", qualidadeJpeg);
  if (jpeg === undefined || jpeg.type !== "image/jpeg") throw new ErroDeImagem("ILEGIVEL");
  return { blob: jpeg, tipo: "image/jpeg" };
}

export async function prepararImagem(arquivo: Blob, motor: MotorDeImagem): Promise<ImagemPreparada> {
  let imagem: ImagemDecodificada;
  try {
    imagem = await motor.decodificar(arquivo);
  } catch {
    throw new ErroDeImagem("ILEGIVEL");
  }

  try {
    const { largura, altura } = calcularTamanho(imagem.largura, imagem.altura);
    let resultado = await codificarComFallback(motor, imagem, largura, altura, QUALIDADE_WEBP, QUALIDADE_JPEG);
    if (resultado.blob.size > TAMANHO_MAXIMO_ENVIADO_BYTES) {
      resultado = await codificarComFallback(motor, imagem, largura, altura, QUALIDADE_REDUZIDA, QUALIDADE_REDUZIDA);
    }
    if (resultado.blob.size > TAMANHO_MAXIMO_ENVIADO_BYTES) throw new ErroDeImagem("GRANDE_DEMAIS");
    return { blob: resultado.blob, contentType: resultado.tipo, largura, altura };
  } finally {
    imagem.liberar();
  }
}

/** O motor real, do navegador. Sem teste automatizado: depende de canvas e codecs de verdade. */
export function criarMotorDoNavegador(): MotorDeImagem {
  return {
    async decodificar(arquivo) {
      // `from-image` aplica o EXIF: sem isto, as fotos em retrato saem deitadas (A8).
      const bitmap = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
      return Object.assign(
        { largura: bitmap.width, altura: bitmap.height, liberar: () => bitmap.close() },
        { bitmap },
      );
    },
    async codificar(imagem, largura, altura, tipo, qualidade) {
      const bitmap = (imagem as ImagemDecodificada & { bitmap: ImageBitmap }).bitmap;
      if (typeof OffscreenCanvas !== "undefined") {
        const tela = new OffscreenCanvas(largura, altura);
        tela.getContext("2d")?.drawImage(bitmap, 0, 0, largura, altura);
        return tela.convertToBlob({ type: tipo, quality: qualidade });
      }
      const tela = document.createElement("canvas");
      tela.width = largura;
      tela.height = altura;
      tela.getContext("2d")?.drawImage(bitmap, 0, 0, largura, altura);
      return new Promise<Blob | undefined>((resolver) => tela.toBlob((blob) => resolver(blob ?? undefined), tipo, qualidade));
    },
  };
}
