/**
 * Cliente da API de admin (`/api/admin/*`). Assim como `lib/api.ts` é o único lugar que fala
 * com a API pública, este é o único que fala com a de admin: um ponto de token, de timeout
 * e de tradução de erro. Os componentes nunca chamam `fetch`.
 *
 * Tratamento padronizado (docs/03-tecnico/11-frontend.md):
 *   401 → renova o token e repete UMA vez; se falhar, a sessão expirou
 *   403 → sem permissão     409 → conflito (a tela explica o que mudou)
 *   400/422 → campos com erro     429 → aguardar     rede/timeout → tentar novamente
 */
import type { Casa, Foto, ResumoAdminDaCasa, StatusCasa } from "@recanto/shared";
import type { CasaEntrada } from "@recanto/shared/casa-schema";

import type { AvisoDeConfig, ConfigGeralEditavel, ConfigGeralEntrada } from "@recanto/shared/config-schema";
import type { ConfigPrecos, Cotacao } from "@recanto/shared/precos";
import type { CanalDeVenda } from "@recanto/shared/reserva-manual";
import type { ReservaManualEntrada } from "@recanto/shared/reserva-manual-schema";

import type { CorpoDeErro } from "../api";

import type { PresignedPost } from "./envioS3";
import type { ResultadoToken } from "./sessao";

/** Nada de spinner infinito (doc 11): passou disso, o admin vê o erro e tenta de novo. */
const TIMEOUT_MS = 10_000;

export type TipoErroAdmin =
  | "SESSAO_EXPIRADA"
  | "SEM_PERMISSAO"
  | "SEM_CONEXAO"
  | "TIMEOUT"
  | "NAO_ENCONTRADO"
  | "CONFLITO"
  | "VALIDACAO"
  | "LIMITE"
  | "SERVIDOR";

export class ErroAdmin extends Error {
  readonly tipo: TipoErroAdmin;
  readonly status: number | undefined;
  /** Corpo `{ erro, mensagem, detalhes }` do servidor, quando houve (409, 422...). */
  readonly corpo: CorpoDeErro | undefined;

  constructor(tipo: TipoErroAdmin, status?: number, corpo?: CorpoDeErro) {
    super(`Falha na API de admin: ${tipo}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "ErroAdmin";
    this.tipo = tipo;
    this.status = status;
    this.corpo = corpo;
  }
}

/** O texto para o admin: o que aconteceu e o que fazer. Nunca só "erro inesperado". */
export function mensagemDoErro(erro: unknown): string {
  if (!(erro instanceof ErroAdmin)) return "Algo não saiu como esperado. Tente novamente.";
  // Nos erros de regra o servidor já escreve a mensagem para o admin (ex.: "outra aba alterou").
  if ((erro.tipo === "CONFLITO" || erro.tipo === "VALIDACAO") && erro.corpo !== undefined) return erro.corpo.mensagem;
  switch (erro.tipo) {
    case "SESSAO_EXPIRADA":
      return "Sua sessão expirou. Entre novamente para continuar.";
    case "SEM_PERMISSAO":
      return "Sua conta não tem permissão para acessar o backoffice.";
    case "SEM_CONEXAO":
      return "Não conseguimos nos conectar. Verifique sua internet e tente novamente.";
    case "TIMEOUT":
      return "A conexão está lenta e a resposta demorou demais. Tente novamente.";
    case "NAO_ENCONTRADO":
      return "Não encontramos o que você procura. Pode ter sido removido.";
    case "CONFLITO":
      return "Isto mudou enquanto você editava. Recarregue para ver o estado atual.";
    case "VALIDACAO":
      return "Alguns dados não foram aceitos. Confira os campos e tente novamente.";
    case "LIMITE":
      return "Muitas tentativas. Aguarde um instante e tente de novo.";
    case "SERVIDOR":
      return "Não conseguimos falar com o servidor agora. Tente novamente em instantes.";
  }
}

/** O código de regra do servidor (`SLUG_EM_USO`, `CONFLITO_VERSAO`...), quando o erro trouxe um. */
export function codigoDoErro(erro: unknown): string | undefined {
  return erro instanceof ErroAdmin ? erro.corpo?.erro : undefined;
}

function classificar(status: number): TipoErroAdmin {
  if (status === 403) return "SEM_PERMISSAO";
  if (status === 404) return "NAO_ENCONTRADO";
  if (status === 409) return "CONFLITO";
  if (status === 400 || status === 422) return "VALIDACAO";
  if (status === 429) return "LIMITE";
  return "SERVIDOR";
}

function ehCorpoDeErro(valor: unknown): valor is CorpoDeErro {
  return (
    typeof valor === "object" &&
    valor !== null &&
    typeof (valor as CorpoDeErro).erro === "string" &&
    typeof (valor as CorpoDeErro).mensagem === "string"
  );
}

async function lerCorpoDeErro(resposta: Response): Promise<CorpoDeErro | undefined> {
  try {
    const json: unknown = await resposta.json();
    return ehCorpoDeErro(json) ? json : undefined;
  } catch {
    return undefined;
  }
}

/** O que o cliente precisa da sessão (um subconjunto, para testar sem Cognito). */
export interface FonteDeToken {
  obterToken: () => Promise<ResultadoToken>;
  renovarAgora: () => Promise<ResultadoToken>;
}

const caminhoDaCasa = (casaId: string): string => `/api/admin/casas/${encodeURIComponent(casaId)}`;

/** Um problema de preços como o servidor devolve: `campo` é o do domínio (`feriados.<id>.diariaCentavos`). */
export interface ProblemaDePrecos {
  codigo: string;
  mensagem: string;
  campos: string[];
}

/** `GET /precos`: a configuração salva e o que o servidor calcula na hora (nunca guardado). */
export interface PrecosDaCasa extends ConfigPrecos {
  versao: number;
  valido: boolean;
  avisos: ProblemaDePrecos[];
  atualizadoEm?: string;
}

export interface SalvamentoDePrecos {
  precos: ConfigPrecos & { versao: number };
  avisos: ProblemaDePrecos[];
  reservasFuturasAfetadas: number;
  publicacaoPendente: boolean;
}

export interface SimulacaoDeEstadia {
  checkin: string;
  checkout: string;
  hospedes: number;
}

export interface ResultadoDaSimulacao {
  valido: boolean;
  cotacao: Cotacao | null;
  /** A estadia simulada não vale (antecedência, capacidade...), mesmo com a configuração válida. */
  erroCotacao: { erro: string; mensagem: string } | null;
}

/** Quem ocupa uma noite que o bloqueio pedia (`409 DATAS_INDISPONIVEIS`, `detalhes.conflitos`). */
export type ConflitoDeBloqueio =
  | { data: string; tipo: "RESERVA"; reservaId: string; status: "SOLICITADA" | "CONFIRMADA" }
  | { data: string; tipo: "EXTERNO"; canal: string }
  | { data: string; tipo: "BLOQUEIO"; bloqueioId: string };

/** Uma linha da lista de bloqueios (`GET /api/admin/bloqueios`). */
export interface ItemDeBloqueio {
  bloqueioId: string;
  casaId: string;
  casaNome: string;
  inicio: string;
  fim: string;
  totalNoites: number;
  motivo: string;
  criadoPor: string;
  criadoEm: string;
}

/** `POST /api/admin/bloqueios` (201): o que foi criado e o que ficou de fora (A6). */
export interface BloqueioCriado {
  bloqueioId: string;
  casaId: string;
  inicio: string;
  fim: string;
  motivo: string;
  noites: string[];
  totalNoites: number;
  noitesIgnoradas: string[];
  criadoEm: string;
  criadoPor: string;
  avisos: { codigo: string; mensagem: string }[];
}

export interface NovoBloqueio {
  inicio: string;
  fim: string;
  motivo: string;
  /** A6: só as noites livres, informando as ignoradas, em vez de recusar tudo. */
  ignorarNoitesBloqueadas?: boolean;
}

// ---- Reservas e fila (UC-A06..A09, UC-A17) ----

export type StatusDeReserva = "SOLICITADA" | "CONFIRMADA" | "RECUSADA" | "EXPIRADA" | "CANCELADA" | "CONCLUIDA";

/** A reserva como o admin a vê: sem o hash do token e sem chaves internas. */
export interface ReservaDoAdmin {
  reservaId: string;
  casaId: string;
  casaNome: string;
  status: StatusDeReserva;
  origem: "SITE" | "WHATSAPP" | "FILA" | "MANUAL";
  checkin: string;
  checkout: string;
  hospedes: number;
  hospede: { nome: string; email: string; telefone: string };
  observacaoHospede?: string;
  valores: { totalCentavos: number; descontoCentavos: number };
  expiraEm?: string;
  motivoInterno?: string;
  /** Só em reservas lançadas ou editadas pelo admin (UC-A11). */
  canal?: CanalDeVenda;
  cotacaoTabela?: { totalCentavos: number };
  versao?: number;
  criadoEm: string;
}

export interface ResultadoDaGravacaoDeReserva {
  reserva: ReservaDoAdmin;
  /** Quantas pessoas da fila destas datas o admin precisa avisar. */
  filaParaAvisar: number;
}

export interface EntradaDaFilaDoAdmin {
  esperaId: string;
  casaId: string;
  casaNome: string;
  status: "AGUARDANDO" | "PROMOVIDA" | "ENCERRADA" | "EXPIRADA" | "CANCELADA";
  checkin: string;
  checkout: string;
  hospedes: number;
  hospede: { nome: string; email: string; telefone: string };
  expiraEm: string;
  criadoEm: string;
  /** As datas foram confirmadas para outra pessoa e ninguém avisou esta ainda. */
  precisaAvisar: boolean;
}

/** Sem e-mail nesta fase, o servidor avisa que o hóspede precisa ser avisado à mão. */
export interface ResultadoDeAcaoNaReserva {
  reserva: ReservaDoAdmin;
  emailEnviado: boolean;
  avisoEmail: string | null;
  /** Só ao confirmar: quantas pessoas da fila o admin precisa avisar (elas NÃO foram removidas). */
  filaParaAvisar?: number;
}

export interface ConfigDoAdmin {
  config: ConfigGeralEditavel;
  versao: number;
  avisos: AvisoDeConfig[];
}

type Metodo = "GET" | "POST" | "PUT" | "DELETE";

function caminhoDaReserva(reservaId: string): string {
  return `/api/admin/reservas/${encodeURIComponent(reservaId)}`;
}

export class ClienteAdmin {
  constructor(
    private readonly sessao: FonteDeToken,
    private readonly buscar: typeof fetch = (...args) => fetch(...args),
  ) {}

  async listarCasas(): Promise<ResumoAdminDaCasa[]> {
    const dados = await this.chamar<{ casas?: unknown }>("GET", "/api/admin/casas");
    if (!Array.isArray(dados.casas)) throw new ErroAdmin("SERVIDOR");
    return dados.casas as ResumoAdminDaCasa[];
  }

  async obterCasa(casaId: string): Promise<Casa> {
    return this.chamar<Casa>("GET", caminhoDaCasa(casaId));
  }

  /** A casa nasce em RASCUNHO, qualquer que seja o corpo (RN1). */
  async criarCasa(entrada: CasaEntrada): Promise<Casa> {
    return this.chamar<Casa>("POST", "/api/admin/casas", entrada);
  }

  /** `versao` é a que o admin leu: se outra aba salvou antes, o servidor recusa com `CONFLITO_VERSAO` (E9). */
  async atualizarCasa(casaId: string, entrada: CasaEntrada, versao: number): Promise<Casa> {
    return this.chamar<Casa>("PUT", caminhoDaCasa(casaId), { ...entrada, versao });
  }

  /** Ativar valida RN7 no servidor (`CASA_INCOMPLETA`, com `detalhes.faltando`). */
  async alterarStatusDaCasa(casaId: string, status: StatusCasa): Promise<Casa> {
    return this.chamar<Casa>("POST", `${caminhoDaCasa(casaId)}/status`, { status });
  }

  async excluirCasa(casaId: string): Promise<void> {
    await this.chamar<unknown>("DELETE", caminhoDaCasa(casaId));
  }

  // ---- Fotos (UC-A03) ----

  async solicitarUploadDeFoto(
    casaId: string,
    pedido: { contentType: string; nomeOriginal: string; bytes: number },
  ): Promise<PresignedPost> {
    return this.chamar<PresignedPost>("POST", `${caminhoDaCasa(casaId)}/fotos/upload`, pedido);
  }

  /** O servidor confere o arquivo no S3 (tipo, magic number, dimensões) antes de gravar. */
  async registrarFoto(
    casaId: string,
    foto: { chave: string; textoAlternativo: string; legenda?: string; principal?: boolean },
  ): Promise<Foto> {
    return this.chamar<Foto>("POST", `${caminhoDaCasa(casaId)}/fotos`, foto);
  }

  async editarFoto(
    casaId: string,
    fotoId: string,
    alteracao: { textoAlternativo?: string; legenda?: string; principal?: boolean },
  ): Promise<Foto[]> {
    return this.fotosDaResposta(await this.chamar<{ fotos?: unknown }>("PUT", `${caminhoDaCasa(casaId)}/fotos/${encodeURIComponent(fotoId)}`, alteracao));
  }

  /** A lista COMPLETA dos `fotoId` na ordem desejada. */
  async reordenarFotos(casaId: string, ordem: string[]): Promise<Foto[]> {
    return this.fotosDaResposta(await this.chamar<{ fotos?: unknown }>("PUT", `${caminhoDaCasa(casaId)}/fotos/ordem`, { ordem }));
  }

  async excluirFoto(casaId: string, fotoId: string): Promise<Foto[]> {
    return this.fotosDaResposta(await this.chamar<{ fotos?: unknown }>("DELETE", `${caminhoDaCasa(casaId)}/fotos/${encodeURIComponent(fotoId)}`));
  }

  // ---- Preços (UC-A04) ----

  /** Casa recém-criada devolve a configuração zerada com `versao` 0. */
  async obterPrecos(casaId: string): Promise<PrecosDaCasa> {
    return this.chamar<PrecosDaCasa>("GET", `${caminhoDaCasa(casaId)}/precos`);
  }

  /** `versao` é a lida: se outra aba salvou antes, o servidor recusa com `CONFLITO_VERSAO`. */
  async salvarPrecos(casaId: string, config: ConfigPrecos, versao: number): Promise<SalvamentoDePrecos> {
    return this.chamar<SalvamentoDePrecos>("PUT", `${caminhoDaCasa(casaId)}/precos`, { ...config, versao });
  }

  /** Simula uma estadia com a configuração ainda NÃO salva; o servidor usa a antecedência e a janela reais. */
  async simularPrecos(casaId: string, config: ConfigPrecos, simulacao: SimulacaoDeEstadia): Promise<ResultadoDaSimulacao> {
    return this.chamar<ResultadoDaSimulacao>("POST", `${caminhoDaCasa(casaId)}/precos/validar`, { ...config, simulacao });
  }

  // ---- Bloqueios (UC-A05) ----

  /** Sem filtros o servidor lista de hoje a 13 meses, de todas as casas, já ordenado por data. */
  async listarBloqueios(): Promise<ItemDeBloqueio[]> {
    const dados = await this.chamar<{ bloqueios?: unknown }>("GET", "/api/admin/bloqueios");
    if (!Array.isArray(dados.bloqueios)) throw new ErroAdmin("SERVIDOR");
    return dados.bloqueios as ItemDeBloqueio[];
  }

  /** Conflito com reserva ou evento externo volta como `409` com `detalhes.conflitos` (RN4). */
  async criarBloqueio(casaId: string, bloqueio: NovoBloqueio): Promise<BloqueioCriado> {
    return this.chamar<BloqueioCriado>("POST", "/api/admin/bloqueios", { casaId, ...bloqueio });
  }

  /** Idempotente (RN9): remover de novo responde `200` com `noitesLiberadas: 0`. */
  async removerBloqueio(bloqueioId: string): Promise<{ bloqueioId: string; noitesLiberadas: number }> {
    return this.chamar("DELETE", `/api/admin/bloqueios/${encodeURIComponent(bloqueioId)}`);
  }

  async listarReservas(status: StatusDeReserva[] = []): Promise<ReservaDoAdmin[]> {
    const consulta = status.length === 0 ? "" : `?${new URLSearchParams({ status: status.join(",") }).toString()}`;
    const dados = await this.chamar<{ reservas?: unknown }>("GET", `/api/admin/reservas${consulta}`);
    if (!Array.isArray(dados.reservas)) throw new ErroAdmin("SERVIDOR");
    return dados.reservas as ReservaDoAdmin[];
  }

  async obterConfig(): Promise<ConfigDoAdmin> {
    return this.chamar("GET", "/api/admin/config");
  }

  async salvarConfig(entrada: ConfigGeralEntrada): Promise<ConfigDoAdmin> {
    return this.chamar("PUT", "/api/admin/config", entrada);
  }

  async obterReserva(reservaId: string): Promise<ReservaDoAdmin> {
    return this.chamar("GET", caminhoDaReserva(reservaId));
  }

  /** Reserva lançada pelo admin (UC-A11). Datas ocupadas voltam como `409` com `detalhes.conflitos`. */
  async criarReserva(entrada: ReservaManualEntrada): Promise<ResultadoDaGravacaoDeReserva> {
    return this.chamar("POST", "/api/admin/reservas", entrada);
  }

  async editarReserva(reservaId: string, entrada: ReservaManualEntrada & { versao: number }): Promise<ResultadoDaGravacaoDeReserva> {
    return this.chamar("PUT", caminhoDaReserva(reservaId), entrada);
  }

  /** `descontoCentavos` opcional; o servidor recusa desconto maior que as diárias (E8). */
  async confirmarReserva(
    reservaId: string,
    entrada: { descontoCentavos?: number; observacaoInterna?: string },
  ): Promise<ResultadoDeAcaoNaReserva> {
    return this.chamar("POST", `${caminhoDaReserva(reservaId)}/confirmar`, entrada);
  }

  async recusarReserva(reservaId: string, motivo: string): Promise<ResultadoDeAcaoNaReserva> {
    return this.chamar("POST", `${caminhoDaReserva(reservaId)}/recusar`, { motivo });
  }

  async cancelarReserva(reservaId: string, motivo: string, solicitadoPeloHospede: boolean): Promise<ResultadoDeAcaoNaReserva> {
    return this.chamar("POST", `${caminhoDaReserva(reservaId)}/cancelar`, { motivo, solicitadoPeloHospede });
  }

  async estenderPrazo(reservaId: string, horasAdicionais: number): Promise<ResultadoDeAcaoNaReserva> {
    return this.chamar("POST", `${caminhoDaReserva(reservaId)}/estender-prazo`, { horasAdicionais });
  }

  async listarFila(): Promise<EntradaDaFilaDoAdmin[]> {
    const dados = await this.chamar<{ fila?: unknown }>("GET", "/api/admin/fila");
    if (!Array.isArray(dados.fila)) throw new ErroAdmin("SERVIDOR");
    return dados.fila as EntradaDaFilaDoAdmin[];
  }

  /** Idempotente: remover quem já saiu responde `200`. */
  async removerDaFila(esperaId: string): Promise<void> {
    await this.chamar<unknown>("DELETE", `/api/admin/fila/${encodeURIComponent(esperaId)}`);
  }

  private fotosDaResposta(dados: { fotos?: unknown }): Foto[] {
    if (!Array.isArray(dados.fotos)) throw new ErroAdmin("SERVIDOR");
    return dados.fotos as Foto[];
  }

  async chamar<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T> {
    const primeira = this.tokenOuFalha(await this.sessao.obterToken());
    const resposta = await this.enviar(metodo, caminho, corpo, primeira);
    if (resposta.status !== 401) return this.ler<T>(resposta);

    // 401: o token pode ter vencido no meio do caminho. Renova e repete UMA vez - nunca em laço.
    const segunda = this.tokenOuFalha(await this.sessao.renovarAgora());
    const repetida = await this.enviar(metodo, caminho, corpo, segunda);
    if (repetida.status === 401) throw new ErroAdmin("SESSAO_EXPIRADA", 401);
    return this.ler<T>(repetida);
  }

  private tokenOuFalha(resultado: ResultadoToken): string {
    if (resultado.tipo === "ok") return resultado.token;
    throw new ErroAdmin(resultado.tipo === "sem-conexao" ? "SEM_CONEXAO" : "SESSAO_EXPIRADA");
  }

  private async enviar(metodo: Metodo, caminho: string, corpo: unknown, token: string): Promise<Response> {
    const temCorpo = corpo !== undefined;
    try {
      return await this.buscar(caminho, {
        method: metodo,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${token}`,
          ...(temCorpo ? { "content-type": "application/json" } : {}),
        },
        body: temCorpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (erro) {
      // `AbortSignal.timeout` rejeita com `TimeoutError`; qualquer outra falha é de rede.
      throw new ErroAdmin(erro instanceof DOMException && erro.name === "TimeoutError" ? "TIMEOUT" : "SEM_CONEXAO");
    }
  }

  private async ler<T>(resposta: Response): Promise<T> {
    if (!resposta.ok) {
      throw new ErroAdmin(classificar(resposta.status), resposta.status, await lerCorpoDeErro(resposta));
    }
    try {
      return (await resposta.json()) as T;
    } catch {
      throw new ErroAdmin("SERVIDOR", resposta.status);
    }
  }
}
