/**
 * O formulário de casa (UC-A02) sem tela: o que o admin digita (tudo texto), a conversão para o
 * corpo da API e a validação.
 *
 * A validação é a do servidor: o mesmo `casaEntradaSchema` do `shared` roda aqui, então não há
 * duas listas de regras para ficarem diferentes. O que muda é só o texto: os avisos do zod vêm em
 * inglês, e quem lê é o dono da fazenda — `mensagemDoProblema` traduz.
 */
import type { Casa, Cama, ComodidadeCodigo, Distancia, TipoCama } from "@recanto/shared";
import { casaEntradaSchema, type CasaEntrada } from "@recanto/shared/casa-schema";

export interface CamaDoFormulario {
  tipo: TipoCama;
  quantidade: string;
  ambiente: string;
}

export interface DistanciaDoFormulario {
  referencia: string;
  km: string;
}

/** Todo campo numérico é texto aqui: é o que um `<input>` entrega, e "" precisa ser distinguível de 0. */
export interface FormularioCasa {
  nome: string;
  slug: string;
  resumo: string;
  descricao: string;
  ordem: string;
  destaque: boolean;
  capacidadeMaxima: string;
  hospedesInclusos: string;
  quartos: string;
  banheiros: string;
  camas: CamaDoFormulario[];
  comodidades: ComodidadeCodigo[];
  regras: string;
  enderecoPublico: string;
  enderecoCompleto: string;
  lat: string;
  lng: string;
  mapaEmbedUrl: string;
  comoChegar: string;
  distancias: DistanciaDoFormulario[];
}

/** Chave = caminho do campo no corpo da API (`localizacao.mapaEmbedUrl`, `camas.0.quantidade`). */
export type ErrosDoFormulario = Record<string, string>;

export type ResultadoDaValidacao =
  | { ok: true; entrada: CasaEntrada }
  | { ok: false; erros: ErrosDoFormulario };

export function formularioVazio(): FormularioCasa {
  return {
    nome: "",
    slug: "",
    resumo: "",
    descricao: "",
    ordem: "0",
    destaque: false,
    capacidadeMaxima: "",
    hospedesInclusos: "",
    quartos: "",
    banheiros: "",
    camas: [],
    comodidades: [],
    regras: "",
    enderecoPublico: "",
    enderecoCompleto: "",
    lat: "",
    lng: "",
    mapaEmbedUrl: "",
    comoChegar: "",
    distancias: [],
  };
}

const texto = (valor: number | undefined): string => (valor === undefined ? "" : String(valor));

export function formularioDaCasa(casa: Casa): FormularioCasa {
  const local = casa.localizacao;
  return {
    nome: casa.nome,
    slug: casa.slug,
    resumo: casa.resumo,
    descricao: casa.descricao,
    ordem: texto(casa.ordem),
    destaque: casa.destaque,
    capacidadeMaxima: texto(casa.capacidadeMaxima),
    hospedesInclusos: texto(casa.hospedesInclusos),
    quartos: texto(casa.quartos),
    banheiros: texto(casa.banheiros),
    camas: casa.camas.map((cama: Cama) => ({
      tipo: cama.tipo,
      quantidade: texto(cama.quantidade),
      ambiente: cama.ambiente,
    })),
    comodidades: [...casa.comodidades],
    regras: casa.regras ?? "",
    enderecoPublico: local.enderecoPublico,
    enderecoCompleto: local.enderecoCompleto ?? "",
    lat: texto(local.lat),
    lng: texto(local.lng),
    mapaEmbedUrl: local.mapaEmbedUrl ?? "",
    comoChegar: local.comoChegar ?? "",
    distancias: (local.distancias ?? []).map((distancia: Distancia) => ({
      referencia: distancia.referencia,
      km: texto(distancia.km),
    })),
  };
}

/**
 * "" vira `undefined` (campo ausente), texto que não é número vira `NaN` (o zod recusa os dois).
 * Aceita vírgula decimal: é como se digita no Brasil ("-21,123456").
 */
function paraNumero(valor: string): number | undefined {
  const limpo = valor.trim().replace(",", ".");
  if (limpo === "") return undefined;
  return Number(limpo);
}

/** Campo opcional de texto: vazio some do corpo, em vez de ir como "" (o servidor guardaria o vazio). */
function opcional(valor: string): string | undefined {
  const limpo = valor.trim();
  return limpo === "" ? undefined : limpo;
}

/** O corpo da API a partir do que foi digitado. Ainda não validado: é entrada do `safeParse`. */
export function montarCorpo(form: FormularioCasa): Record<string, unknown> {
  const distancias = form.distancias.map((distancia) => ({
    referencia: distancia.referencia.trim(),
    km: paraNumero(distancia.km),
  }));

  return {
    nome: form.nome.trim(),
    slug: form.slug.trim(),
    resumo: form.resumo.trim(),
    descricao: form.descricao.trim(),
    // O servidor ignora o status na criação e não o muda na edição (só `POST .../status` muda).
    status: "RASCUNHO",
    ordem: paraNumero(form.ordem),
    destaque: form.destaque,
    capacidadeMaxima: paraNumero(form.capacidadeMaxima),
    hospedesInclusos: paraNumero(form.hospedesInclusos),
    quartos: paraNumero(form.quartos),
    banheiros: paraNumero(form.banheiros),
    camas: form.camas.map((cama) => ({
      tipo: cama.tipo,
      quantidade: paraNumero(cama.quantidade),
      ambiente: cama.ambiente.trim(),
    })),
    comodidades: form.comodidades,
    regras: opcional(form.regras),
    localizacao: {
      enderecoPublico: form.enderecoPublico.trim(),
      enderecoCompleto: opcional(form.enderecoCompleto),
      lat: paraNumero(form.lat),
      lng: paraNumero(form.lng),
      mapaEmbedUrl: opcional(form.mapaEmbedUrl),
      comoChegar: opcional(form.comoChegar),
      distancias: distancias.length === 0 ? undefined : distancias,
    },
  };
}

// ---- Mensagens em português para os problemas do zod ----

interface ProblemaDoZod {
  code: string;
  path: PropertyKey[];
  message: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  /** `false` quando o limite não vale (ex.: `positive()` = "maior que 0", não "pelo menos 0"). */
  inclusive?: boolean;
  expected?: string;
  format?: string;
  input?: unknown;
}

/** O zod escreve em inglês quando o schema não define texto; o texto do schema (já em português) vale mais. */
const MENSAGEM_PADRAO_DO_ZOD = /^(Invalid|Too (small|big)|Unrecognized|Input )/;

export function mensagemDoProblema(problema: ProblemaDoZod): string {
  if (!MENSAGEM_PADRAO_DO_ZOD.test(problema.message)) return problema.message;

  switch (problema.code) {
    case "too_small":
      if (problema.origin === "string") {
        return problema.minimum === 1 ? "Preencha este campo." : `Use pelo menos ${String(problema.minimum)} caracteres.`;
      }
      if (problema.origin === "array") return "Escolha ao menos uma opção.";
      return problema.inclusive === false
        ? `O valor precisa ser maior que ${String(problema.minimum)}.`
        : `O valor mínimo é ${String(problema.minimum)}.`;
    case "too_big":
      if (problema.origin === "string") return `Use no máximo ${String(problema.maximum)} caracteres.`;
      return `O valor máximo é ${String(problema.maximum)}.`;
    case "invalid_type":
      if (problema.expected === "int") return "Use um número inteiro, sem casas decimais.";
      if (problema.expected === "number") return "Informe um número.";
      return "Preencha este campo.";
    case "invalid_format":
      return problema.format === "url" ? "Informe o endereço completo, começando por https://." : "O formato não é válido.";
    case "invalid_value":
      return "Escolha uma das opções.";
    default:
      return "Confira este campo.";
  }
}

const caminhoDoProblema = (caminho: PropertyKey[]): string => caminho.map(String).join(".");

/** Cada problema vira uma mensagem no seu campo; vale a primeira de cada campo (a mais básica). */
function errosDosProblemas(problemas: ProblemaDoZod[]): ErrosDoFormulario {
  const erros: ErrosDoFormulario = {};
  for (const problema of problemas) {
    const chave = caminhoDoProblema(problema.path);
    erros[chave] ??= mensagemDoProblema(problema);
  }
  return erros;
}

export function validarFormulario(form: FormularioCasa): ResultadoDaValidacao {
  const resultado = casaEntradaSchema.safeParse(montarCorpo(form));
  if (resultado.success) return { ok: true, entrada: resultado.data };

  return { ok: false, erros: errosDosProblemas(resultado.error.issues as ProblemaDoZod[]) };
}

/** Erros que o servidor devolve (`detalhes.campos`): só os caminhos, sem texto. */
export function errosDoServidor(campos: unknown): ErrosDoFormulario {
  if (!Array.isArray(campos)) return {};
  const erros: ErrosDoFormulario = {};
  for (const campo of campos) {
    if (typeof campo === "string") erros[campo] = "O servidor não aceitou este valor. Confira o campo.";
  }
  return erros;
}

// ---- Abas ----

export const ABAS = [
  { id: "identificacao", rotulo: "Identificação" },
  { id: "casa", rotulo: "A casa" },
  { id: "comodidades", rotulo: "Comodidades" },
  { id: "regras", rotulo: "Regras" },
  { id: "localizacao", rotulo: "Localização" },
  // Só existe para uma casa já criada (as fotos precisam do `casaId`); nenhum campo de formulário vive nela.
  { id: "fotos", rotulo: "Fotos" },
  // Idem: os preços têm versão e botão de salvar próprios.
  { id: "precos", rotulo: "Preços" },
] as const;

export type IdDaAba = (typeof ABAS)[number]["id"];

const ABA_POR_CAMPO: Record<string, IdDaAba> = {
  nome: "identificacao",
  slug: "identificacao",
  resumo: "identificacao",
  status: "identificacao",
  ordem: "identificacao",
  destaque: "identificacao",
  descricao: "casa",
  capacidadeMaxima: "casa",
  hospedesInclusos: "casa",
  quartos: "casa",
  banheiros: "casa",
  camas: "casa",
  comodidades: "comodidades",
  regras: "regras",
  localizacao: "localizacao",
};

/** Em qual aba mora o campo (`camas.0.quantidade` → "casa"). Campo desconhecido cai na primeira. */
export function abaDoCampo(caminho: string): IdDaAba {
  const raiz = caminho.split(".")[0] ?? "";
  return ABA_POR_CAMPO[raiz] ?? "identificacao";
}

/** As abas que têm campo com erro, na ordem em que aparecem. */
export function abasComErro(erros: ErrosDoFormulario): IdDaAba[] {
  const comErro = new Set(Object.keys(erros).map(abaDoCampo));
  return ABAS.map((aba) => aba.id).filter((id) => comErro.has(id));
}

/** `casa-do-lago` → `casa-do-lago-2`; `casa-do-lago-2` → `casa-do-lago-3` (E1). Respeita o limite do slug. */
export function sugerirSlugLivre(slug: string, limite = 60): string {
  const correspondencia = /^(.*?)-(\d+)$/.exec(slug);
  const base = correspondencia?.[1] ?? slug;
  const proximo = correspondencia === null || correspondencia[2] === undefined ? 2 : Number(correspondencia[2]) + 1;
  const sufixo = `-${String(proximo)}`;
  return `${base.slice(0, limite - sufixo.length).replace(/-+$/, "")}${sufixo}`;
}
