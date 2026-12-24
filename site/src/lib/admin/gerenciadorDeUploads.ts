/**
 * O envio de várias fotos de uma casa (UC-A03), sem tela: cada foto é um item independente com o
 * seu estado, e uma que falha nunca derruba as outras (E8, a regra mais importante do UC).
 *
 *   preparando → enviando → aguardando-descricao → registrando → (sai da lista)
 *                      ↘ falhou (com "tentar novamente" só naquela foto)
 *
 * Por que "aguardando-descricao": o servidor exige o texto alternativo para registrar a foto (RN5),
 * então a foto só entra na galeria quando o admin a descreve. Até lá o arquivo já está no S3, e
 * descrever é tudo o que falta.
 *
 * Concorrência 2 no preparo e no envio (A1): processar 15 fotos de uma vez esgota a memória do
 * celular. O registro vai pela `FilaSerial` (as gravações disputam a versão da casa).
 */
import type { Foto } from "@recanto/shared";

import { codigoDoErro, ErroAdmin, mensagemDoErro, type ClienteAdmin } from "./apiAdmin";
import { enviarParaS3, ErroDeEnvio, type PresignedPost } from "./envioS3";
import type { FilaSerial } from "./filaSerial";
import {
  mensagemDoErroDeImagem,
  prepararImagem,
  validarArquivoDeImagem,
  type ImagemPreparada,
  type MotorDeImagem,
} from "./imagem";

export const CONCORRENCIA_DE_UPLOADS = 2;

export type EstadoDoUpload = "na-fila" | "preparando" | "enviando" | "aguardando-descricao" | "registrando" | "falhou";

export interface ItemDeUpload {
  id: string;
  nome: string;
  estado: EstadoDoUpload;
  /** 0 a 100, só enquanto envia. */
  progresso: number;
  /** Pré-visualização da imagem já reduzida; `undefined` até ela existir. */
  miniatura: string | undefined;
  /** O que aconteceu, quando falhou ou foi recusado. */
  mensagem: string | undefined;
  /** Falhou de um jeito que repetir não resolve (arquivo não é imagem): só dá para remover. */
  definitivo: boolean;
}

interface Interno extends ItemDeUpload {
  arquivo: File | undefined;
  preparada: ImagemPreparada | undefined;
  chave: string | undefined;
}

export interface DependenciasDoGerenciador {
  cliente: Pick<ClienteAdmin, "solicitarUploadDeFoto" | "registrarFoto">;
  casaId: string;
  fila: FilaSerial;
  motor: MotorDeImagem;
  /** Quantas fotos a casa já tem: o limite é 40 contando as que estão chegando. */
  quantasJaTem: () => number;
  limite: number;
  aoRegistrar: (foto: Foto) => void;
  enviar?: typeof enviarParaS3;
  criarUrl?: (blob: Blob) => string;
  revogarUrl?: (url: string) => void;
}

export class GerenciadorDeUploads {
  private itensInternos: Interno[] = [];
  private ouvintes = new Set<() => void>();
  private emAndamento = 0;
  private proximoId = 1;
  private readonly enviar: typeof enviarParaS3;
  private readonly criarUrl: (blob: Blob) => string;
  private readonly revogarUrl: (url: string) => void;

  constructor(private readonly deps: DependenciasDoGerenciador) {
    this.enviar = deps.enviar ?? enviarParaS3;
    this.criarUrl = deps.criarUrl ?? ((blob) => URL.createObjectURL(blob));
    this.revogarUrl = deps.revogarUrl ?? ((url) => URL.revokeObjectURL(url));
  }

  // ---- Leitura (para a tela) ----

  itens(): ItemDeUpload[] {
    return this.itensInternos.map(({ arquivo: _a, preparada: _p, chave: _c, ...publico }) => publico);
  }

  assinar(ouvinte: () => void): () => void {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  }

  /** Libera as pré-visualizações: chamado quando a tela sai. */
  encerrar(): void {
    for (const item of this.itensInternos) this.soltarMiniatura(item);
    this.ouvintes.clear();
  }

  // ---- Ações ----

  /** Devolve uma mensagem para o admin quando parte das fotos não coube no limite; senão `undefined`. */
  adicionar(arquivos: File[]): string | undefined {
    let recusadasPorLimite = 0;
    for (const arquivo of arquivos) {
      if (this.deps.quantasJaTem() + this.itensInternos.length >= this.deps.limite) {
        recusadasPorLimite += 1;
        continue;
      }
      const validacao = validarArquivoDeImagem(arquivo);
      const item: Interno = {
        id: `envio-${String(this.proximoId++)}`,
        nome: arquivo.name,
        estado: validacao.ok ? "na-fila" : "falhou",
        progresso: 0,
        miniatura: undefined,
        mensagem: validacao.ok ? undefined : validacao.mensagem,
        definitivo: !validacao.ok,
        arquivo: validacao.ok ? arquivo : undefined,
        preparada: undefined,
        chave: undefined,
      };
      this.itensInternos.push(item);
    }
    this.avisar();
    this.andar();
    return recusadasPorLimite === 0
      ? undefined
      : `Limite de ${String(this.deps.limite)} fotos por casa: ${String(recusadasPorLimite)} não ${recusadasPorLimite === 1 ? "foi adicionada" : "foram adicionadas"}.`;
  }

  /** E8: repete só esta foto, a partir do ponto em que parou (sem refazer o que já deu certo). */
  tentarNovamente(id: string): void {
    const item = this.achar(id);
    if (item === undefined || item.estado !== "falhou" || item.definitivo) return;
    item.mensagem = undefined;
    // Volta para a fila: o que já foi preparado (e a miniatura) é aproveitado, só o que falhou se repete.
    item.estado = "na-fila";
    this.avisar();
    this.andar();
  }

  remover(id: string): void {
    const item = this.achar(id);
    if (item === undefined) return;
    this.soltarMiniatura(item);
    this.itensInternos = this.itensInternos.filter((outro) => outro.id !== id);
    this.avisar();
  }

  /** Registra a foto já enviada, com a descrição do admin. */
  async concluir(id: string, textoAlternativo: string, legenda: string): Promise<void> {
    const item = this.achar(id);
    if (item === undefined || item.chave === undefined || item.estado === "registrando") return;
    const chave = item.chave;
    const texto = textoAlternativo.trim();
    if (texto === "") {
      item.mensagem = "Descreva a foto para concluir.";
      this.avisar();
      return;
    }

    item.estado = "registrando";
    item.mensagem = undefined;
    this.avisar();
    try {
      const foto = await this.deps.fila.executar(() =>
        this.deps.cliente.registrarFoto(this.deps.casaId, {
          chave,
          textoAlternativo: texto,
          ...(legenda.trim() === "" ? {} : { legenda: legenda.trim() }),
        }),
      );
      this.remover(id);
      this.deps.aoRegistrar(foto);
    } catch (erro) {
      this.tratarFalhaDoRegistro(item, erro);
    }
  }

  // ---- Andamento ----

  /** Põe para rodar o que está na fila, respeitando a concorrência. */
  private andar(): void {
    while (this.emAndamento < CONCORRENCIA_DE_UPLOADS) {
      const proximo = this.itensInternos.find((item) => item.estado === "na-fila");
      if (proximo === undefined) return;
      // Marca já, para o próximo laço não pegar o mesmo item.
      proximo.estado = "preparando";
      this.emAndamento += 1;
      this.avisar();
      void this.processar(proximo).finally(() => {
        this.emAndamento -= 1;
        this.andar();
      });
    }
  }

  private async processar(item: Interno): Promise<void> {
    try {
      if (item.preparada === undefined) {
        if (item.arquivo === undefined) return;
        item.estado = "preparando";
        this.avisar();
        item.preparada = await prepararImagem(item.arquivo, this.deps.motor);
        item.arquivo = undefined; // o original (grande) não é mais necessário: libera a memória
        item.miniatura = this.criarUrl(item.preparada.blob);
      }
      if (this.achar(item.id) === undefined) return; // removida enquanto preparava

      item.estado = "enviando";
      item.progresso = 0;
      this.avisar();
      item.chave = await this.enviarComUmaSegundaChance(item.preparada, item);
      if (this.achar(item.id) === undefined) return;
      item.estado = "aguardando-descricao";
      item.progresso = 100;
    } catch (erro) {
      if (this.achar(item.id) === undefined) return;
      item.estado = "falhou";
      item.mensagem = this.mensagemDaFalha(erro);
    }
    this.avisar();
  }

  /** E9: presigned vencido (S3 recusa com 403): pede outro e tenta de novo, uma vez, sozinho. */
  private async enviarComUmaSegundaChance(preparada: ImagemPreparada, item: Interno): Promise<string> {
    const aoProgredir = (porcentagem: number): void => {
      item.progresso = porcentagem;
      this.avisar();
    };
    for (let tentativa = 1; ; tentativa += 1) {
      const presigned = await this.pedirPresigned(preparada, item);
      try {
        await this.enviar(presigned, preparada.blob, aoProgredir);
        return presigned.chave;
      } catch (erro) {
        const venceu = erro instanceof ErroDeEnvio && erro.tipo === "RECUSADO";
        if (!venceu || tentativa >= 2) throw erro;
      }
    }
  }

  private pedirPresigned(preparada: ImagemPreparada, item: Interno): Promise<PresignedPost> {
    return this.deps.cliente.solicitarUploadDeFoto(this.deps.casaId, {
      contentType: preparada.contentType,
      nomeOriginal: item.nome,
      bytes: preparada.blob.size,
    });
  }

  private tratarFalhaDoRegistro(item: Interno, erro: unknown): void {
    if (this.achar(item.id) === undefined) return;
    const codigo = codigoDoErro(erro);
    if (codigo === "ARQUIVO_INVALIDO") {
      // O servidor apagou o objeto: precisa enviar de novo, e se nem é imagem de verdade, não adianta.
      item.estado = "falhou";
      item.chave = undefined;
      item.definitivo = true;
      item.mensagem = "Este arquivo não é uma imagem válida.";
    } else {
      item.estado = "aguardando-descricao";
      item.mensagem = mensagemDoErro(erro);
    }
    this.avisar();
  }

  private mensagemDaFalha(erro: unknown): string {
    if (erro instanceof ErroDeEnvio) {
      return erro.tipo === "RECUSADO"
        ? "O envio foi recusado. Tente novamente."
        : "O envio falhou por falta de conexão. Tente novamente.";
    }
    if (erro instanceof ErroAdmin) return mensagemDoErro(erro);
    return mensagemDoErroDeImagem(erro);
  }

  private achar(id: string): Interno | undefined {
    return this.itensInternos.find((item) => item.id === id);
  }

  private soltarMiniatura(item: Interno): void {
    if (item.miniatura !== undefined) this.revogarUrl(item.miniatura);
    item.miniatura = undefined;
  }

  private avisar(): void {
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
