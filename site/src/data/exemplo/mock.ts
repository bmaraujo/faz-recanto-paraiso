/**
 * Dados de exemplo para trabalhar no site SEM AWS (`PUBLIC_API_MOCK=1`).
 * SÓ para desenvolvimento: o build de produção não pode conter este módulo
 * (garantido por `test/build.test.ts`, que procura o marcador abaixo no `dist/`).
 */
import type { CasaPublicaDetalhe, CasaPublicaResumo, ConfigGeralPublica } from "@recanto/shared";
import { hojeEmSaoPaulo, noitesDe, somarDias } from "@recanto/shared/datas";
import { calcularCotacao, ehErroCotacao } from "@recanto/shared/precos";
import { configPrecosDePublicos } from "@recanto/shared/precos-publicos";

import { ErroApi } from "../../lib/api";

export const MARCADOR_DE_EXEMPLO = "__DADOS_DE_EXEMPLO__";

const LATENCIA_MS = 300;

/** Foto de mentira: um SVG embutido, para o mock não depender de arquivo nem de rede. */
function fotoDeExemplo(cor: string, rotulo: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067" viewBox="0 0 1600 1067">` +
    `<rect width="1600" height="1067" fill="${cor}"/>` +
    `<text x="800" y="533" font-family="sans-serif" font-size="64" fill="#ffffff" ` +
    `text-anchor="middle" dominant-baseline="middle">${rotulo} ${MARCADOR_DE_EXEMPLO}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function foto(cor: string, rotulo: string, textoAlternativo: string) {
  return { url: fotoDeExemplo(cor, rotulo), textoAlternativo, largura: 1600, altura: 1067 };
}

const LAGO: CasaPublicaDetalhe = {
  casaId: "01HQCASA000000000000000001",
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  resumo: "Casa de madeira à beira do lago, com varanda e churrasqueira, para até 8 pessoas.",
  descricaoHtml:
    "<h2>Sobre a casa</h2><p>Uma casa de madeira <strong>espaçosa</strong>, com varanda de frente para o lago, " +
    "ideal para famílias que querem descansar longe da cidade.</p><ul><li>Café da manhã na varanda</li><li>Trilha até a cachoeira</li></ul>",
  capacidadeMaxima: 8,
  quartos: 3,
  banheiros: 2,
  camas: [
    { tipo: "CASAL", quantidade: 2, ambiente: "Suítes" },
    { tipo: "SOLTEIRO", quantidade: 3, ambiente: "Quarto das crianças" },
  ],
  comodidades: ["LAGO", "WIFI", "CHURRASQUEIRA", "VARANDA", "ACEITA_PET", "ESTACIONAMENTO"],
  regrasHtml: "<ul><li>Silêncio após as 22h</li><li>Animais de pequeno porte são bem-vindos</li></ul>",
  localizacao: {
    enderecoPublico: "Zona rural, Município X - UF",
    comoChegarHtml: "<p>Siga pela estrada principal por 12 km. O último trecho é de terra, em boas condições.</p>",
    distancias: [
      { referencia: "Centro da cidade", km: 18 },
      { referencia: "Mercado mais próximo", km: 7 },
    ],
  },
  fotos: [
    { ...foto("#2f5d3a", "Fachada", "Casa de madeira com varanda, vista do lago ao fundo"), legenda: "Fachada vista do lago" },
    { ...foto("#6b4a2f", "Sala", "Sala de estar com lareira e sofás"), legenda: "Sala de estar" },
    { ...foto("#b5532f", "Varanda", "Varanda com redes e mesa para refeições"), legenda: "" },
  ],
  precos: {
    diariaBaseCentavos: 50_000,
    diariaFimDeSemanaCentavos: 65_000,
    diasFimDeSemana: ["SEX", "SAB"],
    taxaLimpezaCentavos: 25_000,
    hospedesInclusos: 6,
    valorHospedeExtraPorNoiteCentavos: 5_000,
    minNoitesPadrao: 2,
    maxNoites: 30,
    periodosEspeciais: [
      { tipo: "FERIADO", nome: "Réveillon", inicio: "2026-12-29", fim: "2027-01-02", diariaCentavos: 120_000, minNoites: 4 },
    ],
  },
  horarioCheckin: "15:00",
  horarioCheckout: "11:00",
};

const MATA: CasaPublicaDetalhe = {
  ...LAGO,
  casaId: "01HQCASA000000000000000002",
  slug: "casa-da-mata",
  nome: "Casa da Mata",
  resumo: "Chalé aconchegante no meio da mata, com lareira e rede, para casais e pequenas famílias.",
  descricaoHtml: "<p>Um chalé <strong>silencioso</strong> cercado de mata nativa, perfeito para um fim de semana a dois.</p>",
  capacidadeMaxima: 4,
  quartos: 1,
  banheiros: 1,
  camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Quarto" }],
  comodidades: ["LAREIRA", "TRILHA", "VARANDA", "ACEITA_PET"],
  fotos: [
    { ...foto("#44624a", "Chalé", "Chalé de madeira cercado de árvores"), legenda: "" },
    { ...foto("#8a5a3b", "Quarto", "Quarto com cama de casal e janela para a mata"), legenda: "" },
  ],
  precos: { ...LAGO.precos, diariaBaseCentavos: 35_000, diariaFimDeSemanaCentavos: 42_000, periodosEspeciais: [] },
};

function resumoDe(casa: CasaPublicaDetalhe, destaque: boolean): CasaPublicaResumo {
  const principal = casa.fotos[0] as CasaPublicaDetalhe["fotos"][number];
  return {
    casaId: casa.casaId,
    slug: casa.slug,
    nome: casa.nome,
    resumo: casa.resumo,
    capacidadeMaxima: casa.capacidadeMaxima,
    quartos: casa.quartos,
    banheiros: casa.banheiros,
    diariaMinimaCentavos: Math.min(casa.precos.diariaBaseCentavos, casa.precos.diariaFimDeSemanaCentavos),
    comodidadesDestaque: casa.comodidades.slice(0, 4),
    fotoPrincipal: {
      url: principal.url,
      textoAlternativo: principal.textoAlternativo,
      largura: principal.largura,
      altura: principal.altura,
    },
    destaque,
  };
}

const CONFIG: ConfigGeralPublica = {
  nomeFazenda: "Recanto Paraíso",
  whatsapp: "+5535999999999",
  emailContato: "contato@exemplo.com.br",
  horarioCheckin: "15:00",
  horarioCheckout: "11:00",
  antecedenciaMinimaDias: 1,
  janelaReservaMeses: 12,
  faixasCancelamento: [],
  devolveTaxaLimpeza: false,
  textoCancelamento: "",
  textoPrivacidade: "",
  textoTermos: "",
  textoRegrasGerais: "",
  faq: [],
};

const CASAS_POR_SLUG = new Map([LAGO, MATA].map((casa) => [casa.slug, casa]));
const CASAS_POR_ID = new Map([LAGO, MATA].map((casa) => [casa.casaId, casa]));

/** Estadias de mentira, sempre no futuro próximo, para o calendário ter o que mostrar. */
const ESTADIAS_OCUPADAS: readonly (readonly [inicioEmDias: number, noites: number])[] = [
  [8, 3],
  [20, 5],
  [45, 2],
];

function noitesOcupadasDeExemplo(de: string, ate: string): string[] {
  const hoje = hojeEmSaoPaulo(new Date());
  return ESTADIAS_OCUPADAS.flatMap(([inicio, noites]) => noitesDe(somarDias(hoje, inicio), somarDias(hoje, inicio + noites)))
    .filter((noite) => noite >= de && noite <= ate);
}

function responderCotacao(corpo: unknown): unknown {
  const pedido = corpo as { casaId: string; checkin: string; checkout: string; hospedes: number };
  const casa = CASAS_POR_ID.get(pedido.casaId);
  if (casa === undefined) throw new ErroApi("NAO_ENCONTRADO", 404);

  const resultado = calcularCotacao(configPrecosDePublicos(casa.precos, casa.capacidadeMaxima), {
    checkin: pedido.checkin,
    checkout: pedido.checkout,
    hospedes: pedido.hospedes,
    hoje: hojeEmSaoPaulo(new Date()),
    configGeral: { antecedenciaMinimaDias: CONFIG.antecedenciaMinimaDias, janelaReservaMeses: CONFIG.janelaReservaMeses },
  });
  if (ehErroCotacao(resultado)) {
    throw new ErroApi("REGRA", 422, { erro: resultado.erro, mensagem: resultado.mensagem, detalhes: resultado.detalhes });
  }

  const ocupadas = new Set(noitesOcupadasDeExemplo(pedido.checkin, pedido.checkout));
  const indisponiveis = noitesDe(pedido.checkin, pedido.checkout).filter((noite) => ocupadas.has(noite));
  return {
    ...resultado,
    disponivel: indisponiveis.length === 0,
    noitesIndisponiveis: indisponiveis,
    estimativa: true,
    avisoEstimativa: "Valor estimado. O valor final é confirmado pelo proprietário.",
  };
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

/** Responde como a API real responderia, com a latência de uma rede móvel boa. */
export async function responderMock(caminho: string, corpo?: unknown): Promise<unknown> {
  await esperar(LATENCIA_MS);

  if (caminho === "/api/cotacao") return responderCotacao(corpo);

  const disponibilidade = /^\/api\/casas\/([^/]+)\/disponibilidade\?(.*)$/.exec(caminho);
  if (disponibilidade !== null) {
    const casaId = decodeURIComponent(disponibilidade[1] as string);
    if (!CASAS_POR_ID.has(casaId)) throw new ErroApi("NAO_ENCONTRADO", 404);
    const consulta = new URLSearchParams(disponibilidade[2]);
    const de = consulta.get("de") ?? "";
    const ate = consulta.get("ate") ?? "";
    return { casaId, de, ate, noitesOcupadas: noitesOcupadasDeExemplo(de, ate), noitesReservadas: [] };
  }

  if (caminho === "/api/casas") {
    return { casas: [resumoDe(LAGO, true), resumoDe(MATA, false)] };
  }
  if (caminho === "/api/config-publica") return CONFIG;

  const slug = /^\/api\/casas\/([^/]+)$/.exec(caminho)?.[1];
  const casa = slug === undefined ? undefined : CASAS_POR_SLUG.get(decodeURIComponent(slug));
  if (casa === undefined) throw new ErroApi("NAO_ENCONTRADO", 404);
  return casa;
}
