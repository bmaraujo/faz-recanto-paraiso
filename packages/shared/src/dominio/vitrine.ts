/**
 * Projeção pública das casas — o que `GET /api/casas` e `GET /api/casas/{slug}`
 * (UC-P01) devolvem, e **só** isso.
 *
 * Funções puras: recebem a casa e os preços já lidos e devolvem o JSON público.
 * É aqui que se decide o que **nunca** sai para o visitante — por construção, e não
 * por "lembrar de apagar o campo": a resposta é montada campo a campo (allowlist),
 * nunca copiando a `Casa` e removendo o que é interno. Um campo novo na `Casa`
 * continua privado até alguém decidir expô-lo aqui.
 *
 * Fora da resposta, de propósito:
 * - `enderecoCompleto` (RN8: endereço exato de uma casa que fica vazia parte do ano
 *   não deve estar indexado) e `lat`/`lng` (coordenadas são o mesmo endereço, só que
 *   em outro formato);
 * - `tokenIcal`, `atualizadoPor`, `publicacaoPendente`, `versao` e `status`;
 * - o `id` e o tipo (feriado/temporada) dos períodos de preço.
 *
 * `descricao`, `regras` e `comoChegar` chegam aqui **já convertidos em HTML
 * sanitizado**: Markdown→HTML é uma biblioteca (`backend/src/lib/markdown.ts`), não
 * regra de negócio, e este módulo continua sem dependência de I/O.
 */

import type { ComodidadeCodigo } from "../comodidades";
import type { Cama, Casa, Distancia, Foto } from "./casas";
import type { ConfigPrecos, PeriodoPreco } from "./precos";

/** Quantas comodidades aparecem no card da listagem. */
export const LIMITE_COMODIDADES_DESTAQUE = 4;

export interface FotoPublicaResumo {
  url: string;
  textoAlternativo: string;
  largura: number;
  altura: number;
}

export interface FotoPublica extends FotoPublicaResumo {
  legenda: string;
}

/** Item de `GET /api/casas`. */
export interface CasaPublicaResumo {
  casaId: string;
  slug: string;
  nome: string;
  resumo: string;
  capacidadeMaxima: number;
  quartos: number;
  banheiros: number;
  /** "A partir de R$ X" (RN3): menor diária configurada, sem taxa de limpeza. */
  diariaMinimaCentavos: number;
  comodidadesDestaque: ComodidadeCodigo[];
  fotoPrincipal: FotoPublicaResumo;
  destaque: boolean;
}

/**
 * Período de preço como o visitante o vê: feriado e temporada na mesma lista.
 *
 * `tipo` é exposto porque o navegador recalcula a cotação com a MESMA função do
 * servidor (UC-P03) e a precedência depende dele: feriado vence temporada mesmo com
 * diária menor. Sem o tipo, o valor local divergiria do oficial numa estadia que
 * cruza os dois. Não é dado sensível.
 */
export interface PeriodoEspecialPublico {
  tipo: "FERIADO" | "TEMPORADA";
  nome: string;
  inicio: string;
  fim: string;
  diariaCentavos: number;
  minNoites: number;
}

export interface PrecosPublicos {
  diariaBaseCentavos: number;
  diariaFimDeSemanaCentavos: number;
  diasFimDeSemana: ConfigPrecos["diasFimDeSemana"];
  taxaLimpezaCentavos: number;
  hospedesInclusos: number;
  valorHospedeExtraPorNoiteCentavos: number;
  minNoitesPadrao: number;
  maxNoites: number;
  periodosEspeciais: PeriodoEspecialPublico[];
}

export interface LocalizacaoPublica {
  enderecoPublico: string;
  mapaEmbedUrl?: string;
  comoChegarHtml?: string;
  distancias: Distancia[];
}

/** Corpo de `GET /api/casas/{slug}`. */
export interface CasaPublicaDetalhe {
  casaId: string;
  slug: string;
  nome: string;
  resumo: string;
  descricaoHtml: string;
  capacidadeMaxima: number;
  quartos: number;
  banheiros: number;
  camas: Cama[];
  comodidades: ComodidadeCodigo[];
  regrasHtml?: string;
  localizacao: LocalizacaoPublica;
  fotos: FotoPublica[];
  precos: PrecosPublicos;
  horarioCheckin: string;
  horarioCheckout: string;
}

/** O que o detalhe precisa do HTML já renderizado e sanitizado. */
export interface HtmlRenderizadoDaCasa {
  descricaoHtml: string;
  regrasHtml?: string;
  comoChegarHtml?: string;
}

/** O que o detalhe precisa da configuração geral. */
export interface HorariosPublicos {
  horarioCheckin: string;
  horarioCheckout: string;
}

/**
 * Ordem da vitrine (UC-P01, RN2): `ordem` crescente; empate resolvido por `nome`.
 * O índice do banco ordena por `ordem` e depois por `casaId` (um ULID, que ordena por
 * data de criação) — não por nome, então o desempate é feito aqui. Não altera a lista
 * recebida.
 */
export function ordenarCasasParaVitrine<T extends { ordem: number; nome: string }>(casas: T[]): T[] {
  return [...casas].sort(
    (a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }),
  );
}

/**
 * "A partir de" (UC-P01, RN3): a menor diária que alguma noite pode custar.
 *
 * A diária de fim de semana só entra se há algum dia configurado como fim de semana —
 * com `diasFimDeSemana` vazio ela nunca é cobrada (ver `calcularCotacao`), então
 * contá-la faria o "a partir de" prometer um preço que nenhuma noite tem. Taxa de
 * limpeza e hóspede extra ficam de fora: não são diária.
 */
export function calcularDiariaMinima(config: ConfigPrecos): number {
  const diarias = [config.diariaBaseCentavos];
  if (config.diasFimDeSemana.length > 0) diarias.push(config.diariaFimDeSemanaCentavos);
  for (const periodo of [...config.temporadas, ...config.feriados]) {
    diarias.push(periodo.diariaCentavos);
  }
  return Math.min(...diarias);
}

/**
 * URL pública de uma foto. A chave do S3 (`midia/casas/<id>/<arquivo>`) é o caminho
 * que o CloudFront serve em `/midia/*`, então a URL é a chave com uma barra na frente.
 */
export function urlPublicaDaFoto(chave: string): string {
  return `/${chave}`;
}

/** Fotos na ordem de exibição (RN5: a `principal` abre a galeria). */
function ordenarFotos(fotos: Foto[]): Foto[] {
  return [...fotos].sort((a, b) => {
    if (a.principal !== b.principal) return a.principal ? -1 : 1;
    return a.ordem - b.ordem;
  });
}

function paraFotoPublica(foto: Foto): FotoPublica {
  return {
    url: urlPublicaDaFoto(foto.chave),
    legenda: foto.legenda,
    textoAlternativo: foto.textoAlternativo,
    largura: foto.largura,
    altura: foto.altura,
  };
}

/**
 * Item da listagem. `undefined` quando a casa não tem nenhuma foto — o que RN6
 * (UC-P01) já impede para uma casa `ATIVA`; devolver `undefined` em vez de lançar
 * deixa a rota omitir a casa defeituosa em vez de derrubar a vitrine inteira.
 */
export function projetarCasaResumo(casa: Casa, precos: ConfigPrecos): CasaPublicaResumo | undefined {
  const principal = ordenarFotos(casa.fotos)[0];
  if (principal === undefined) return undefined;

  const { legenda: _legenda, ...fotoPrincipal } = paraFotoPublica(principal);
  return {
    casaId: casa.casaId,
    slug: casa.slug,
    nome: casa.nome,
    resumo: casa.resumo,
    capacidadeMaxima: casa.capacidadeMaxima,
    quartos: casa.quartos,
    banheiros: casa.banheiros,
    diariaMinimaCentavos: calcularDiariaMinima(precos),
    comodidadesDestaque: casa.comodidades.slice(0, LIMITE_COMODIDADES_DESTAQUE),
    fotoPrincipal,
    destaque: casa.destaque,
  };
}

/** Feriados e temporadas numa lista só, por data de início, sem `id` nem tipo. */
function unificarPeriodos(config: ConfigPrecos): PeriodoEspecialPublico[] {
  const paraPublico =
    (tipo: PeriodoEspecialPublico["tipo"]) =>
    ({ nome, inicio, fim, diariaCentavos, minNoites }: PeriodoPreco): PeriodoEspecialPublico => ({
      tipo,
      nome,
      inicio,
      fim,
      diariaCentavos,
      minNoites,
    });
  return [...config.feriados.map(paraPublico("FERIADO")), ...config.temporadas.map(paraPublico("TEMPORADA"))]
    .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim));
}

/** Detalhe da casa. Mesma regra de `projetarCasaResumo` para casa sem foto. */
export function projetarCasaDetalhe(
  casa: Casa,
  precos: ConfigPrecos,
  horarios: HorariosPublicos,
  html: HtmlRenderizadoDaCasa,
): CasaPublicaDetalhe | undefined {
  if (casa.fotos.length === 0) return undefined;

  const { localizacao } = casa;
  return {
    casaId: casa.casaId,
    slug: casa.slug,
    nome: casa.nome,
    resumo: casa.resumo,
    descricaoHtml: html.descricaoHtml,
    capacidadeMaxima: casa.capacidadeMaxima,
    quartos: casa.quartos,
    banheiros: casa.banheiros,
    camas: casa.camas,
    comodidades: casa.comodidades,
    ...(html.regrasHtml !== undefined && { regrasHtml: html.regrasHtml }),
    localizacao: {
      enderecoPublico: localizacao.enderecoPublico,
      ...(localizacao.mapaEmbedUrl !== undefined && { mapaEmbedUrl: localizacao.mapaEmbedUrl }),
      ...(html.comoChegarHtml !== undefined && { comoChegarHtml: html.comoChegarHtml }),
      distancias: localizacao.distancias ?? [],
    },
    fotos: ordenarFotos(casa.fotos).map(paraFotoPublica),
    precos: {
      diariaBaseCentavos: precos.diariaBaseCentavos,
      diariaFimDeSemanaCentavos: precos.diariaFimDeSemanaCentavos,
      diasFimDeSemana: precos.diasFimDeSemana,
      taxaLimpezaCentavos: precos.taxaLimpezaCentavos,
      hospedesInclusos: precos.hospedesInclusos,
      valorHospedeExtraPorNoiteCentavos: precos.valorHospedeExtraPorNoiteCentavos,
      minNoitesPadrao: precos.minNoitesPadrao,
      maxNoites: precos.maxNoites,
      periodosEspeciais: unificarPeriodos(precos),
    },
    horarioCheckin: horarios.horarioCheckin,
    horarioCheckout: horarios.horarioCheckout,
  };
}
