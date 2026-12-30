/**
 * `GET /api/admin/painel` (UC-A18): o resumo que abre o backoffice. `api-admin.ts` autentica e
 * roteia para cá. Só leitura; as regras estão em `domain/painel.ts`.
 *
 * Cada bloco é montado com `allSettled`: um que falha volta com `erro` e os outros chegam.
 */
import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import {
  avaliarCompletudeParaAtivar,
  hojeEmSaoPaulo,
  somarDias,
  somarMeses,
  validarConfigPrecos,
  type Bloco,
  type CasaHoje,
  type DataISO,
  type LocacaoResumida,
  type MesAtual,
  type Painel,
  type Pendencias,
  type PeriodoMovimentado,
  type ProcuraPorCasa,
} from "@recanto/shared";

import * as regras from "../domain/painel";
import type { Reserva } from "../domain/reservas";
import { consultarOcupacoesDetalhadas, listarBloqueiosDaCasa } from "../lib/bloqueios";
import { listarCasas, obterConfigPrecos } from "../lib/db";
import { listarProcura } from "../lib/demanda";
import { listarFilaDaCasa } from "../lib/fila";
import { respostaJson } from "../lib/http";
import { listarReservas } from "../lib/reservas";

/** Executa uma vez só, mesmo que vários blocos peçam. */
function umaVez<T>(carregar: () => Promise<T>): () => Promise<T> {
  let emAndamento: Promise<T> | undefined;
  return () => (emAndamento ??= carregar());
}

function resumir(reserva: Reserva): LocacaoResumida {
  return {
    reservaId: reserva.reservaId,
    casaNome: reserva.casaNome,
    checkin: reserva.checkin,
    checkout: reserva.checkout,
    noites: reserva.noites.length,
    hospedeNome: reserva.hospede.nome,
    totalCentavos: reserva.valores.totalCentavos,
  };
}

function fontes(hoje: DataISO, agora: Date) {
  const casas = umaVez(listarCasas);
  // Uma estadia tem no máximo 60 noites: quem toca o mês atual fez check-in depois deste corte.
  const reservas = umaVez(() => listarReservas({ de: somarDias(`${hoje.slice(0, 7)}-01`, -60) }));
  const precos = umaVez(async () =>
    Promise.all((await casas()).map(async (casa) => ({ casa, precos: await obterConfigPrecos(casa.casaId) }))),
  );
  const fila = umaVez(async () => {
    const porCasa = await Promise.all((await casas()).map((casa) => listarFilaDaCasa(casa.casaId)));
    return porCasa.flat().filter((entrada) => new Date(entrada.expiraEm) > agora);
  });
  const procura = umaVez(() => listarProcura(somarDias(somarMeses(hoje, -regras.MESES_DE_HISTORICO), -60)));
  return { casas, reservas, precos, fila, procura };
}

type Fontes = ReturnType<typeof fontes>;

async function montarPeriodos(f: Fontes, hoje: DataISO, agora: Date): Promise<PeriodoMovimentado[]> {
  const comPrecos = await f.precos();
  const configurados = comPrecos.flatMap(({ precos }) => [...(precos?.temporadas ?? []), ...(precos?.feriados ?? [])]);
  const periodos = regras.periodosProximos(configurados, regras.mesesMovimentados(await f.procura(), hoje), hoje);
  if (periodos.length === 0) return [];

  const ate = periodos.map((p) => p.fim).sort().at(-1) as DataISO;
  const ocupadas = await Promise.all(
    comPrecos.map(async ({ casa }) => {
      const noites = await consultarOcupacoesDetalhadas(casa.casaId, hoje, ate);
      const validas = noites.filter((n) => !(n.pendente === true && n.expiraEm !== undefined && new Date(n.expiraEm) <= agora));
      return { casa, datas: new Set(validas.map((n) => n.data)) };
    }),
  );
  return periodos.map((periodo) => ({
    ...periodo,
    casas: ocupadas.map(({ casa, datas }) => ({
      casaId: casa.casaId,
      casaNome: casa.nome,
      noitesLivres: regras.noitesLivresNoPeriodo(periodo, datas, hoje),
    })),
  }));
}

async function montarPendencias(f: Fontes, agora: Date): Promise<Pendencias> {
  const [comPrecos, reservas, fila] = await Promise.all([f.precos(), f.reservas(), f.fila()]);
  const pedidos = reservas
    .filter((r) => r.status === "SOLICITADA")
    // RN1: o prazo mais curto primeiro.
    .sort((a, b) => (a.expiraEm ?? "").localeCompare(b.expiraEm ?? ""))
    .map((r) => ({
      reservaId: r.reservaId,
      casaNome: r.casaNome,
      checkin: r.checkin,
      checkout: r.checkout,
      hospedeNome: r.hospede.nome,
      telefone: r.hospede.telefone,
      totalCentavos: r.valores.totalCentavos,
      ...(r.expiraEm === undefined ? {} : { expiraEm: r.expiraEm }),
      expirada: regras.estaExpirada(r, agora),
    }));
  const filaParaAvisar = fila
    .filter((e) => e.datasConfirmadasEm !== undefined)
    .map((e) => ({
      esperaId: e.esperaId,
      casaNome: e.casaNome,
      checkin: e.checkin,
      checkout: e.checkout,
      hospedeNome: e.hospede.nome,
      telefone: e.hospede.telefone,
    }));
  const casasIncompletas = comPrecos.flatMap(({ casa, precos }) => {
    if (casa.status === "ATIVA") return [];
    const { faltando } = avaliarCompletudeParaAtivar({
      resumo: casa.resumo,
      descricao: casa.descricao,
      fotos: casa.fotos,
      precosValidos: precos !== undefined && validarConfigPrecos(precos).erros.length === 0,
    });
    return faltando.length === 0 ? [] : [{ casaId: casa.casaId, casaNome: casa.nome, faltando }];
  });
  return { pedidos, filaParaAvisar, casasIncompletas };
}

async function montarCasasHoje(f: Fontes, hoje: DataISO, agora: Date): Promise<CasaHoje[]> {
  const [casas, reservas, fila] = await Promise.all([f.casas(), f.reservas(), f.fila()]);
  const proximas = regras.proximasLocacoes(reservas, hoje).filter((r) => r.checkin > hoje);
  return Promise.all(
    casas.map(async (casa) => {
      const daCasa = reservas.filter((r) => r.casaId === casa.casaId);
      const bloqueios = await listarBloqueiosDaCasa(casa.casaId, hoje, hoje);
      const proxima = proximas.find((r) => r.casaId === casa.casaId);
      return {
        casaId: casa.casaId,
        casaNome: casa.nome,
        ...regras.situacaoDaCasa(daCasa, bloqueios, hoje, agora),
        ...(proxima === undefined ? {} : { proxima: resumir(proxima) }),
        pedidosAConfirmar: daCasa.filter((r) => r.status === "SOLICITADA" && !regras.estaExpirada(r, agora)).length,
        naFila: fila.filter((e) => e.casaId === casa.casaId).length,
      };
    }),
  );
}

async function montarMesAtual(f: Fontes, hoje: DataISO): Promise<MesAtual> {
  const [casas, reservas] = await Promise.all([f.casas(), f.reservas()]);
  const mes = hoje.slice(0, 7);
  return {
    mes,
    casas: casas.map((casa) => ({
      casaId: casa.casaId,
      casaNome: casa.nome,
      noitesOcupadas: regras.noitesOcupadasNoMes(reservas.filter((r) => r.casaId === casa.casaId), mes),
      noitesDoMes: regras.diasDoMes(mes).length,
    })),
    totalCombinadoCentavos: reservas
      .filter((r) => regras.ehLocacao(r) && r.checkin.startsWith(mes))
      .reduce((soma, r) => soma + r.valores.totalCentavos, 0),
  };
}

async function montarProcura(f: Fontes, hoje: DataISO): Promise<ProcuraPorCasa> {
  const [casas, pedidos] = await Promise.all([f.casas(), f.procura()]);
  return {
    geral: regras.resumirProcura(pedidos, hoje),
    porCasa: Object.fromEntries(
      casas.map((casa) => [casa.casaId, regras.resumirProcura(pedidos.filter((p) => p.casaId === casa.casaId), hoje)]),
    ),
  };
}

// Sem logger no projeto ainda: a falha aparece na tela, no bloco que não carregou.
function bloco<T>(resultado: PromiseSettledResult<T>): Bloco<T> {
  if (resultado.status === "fulfilled") return { dados: resultado.value };
  return { dados: null, erro: "Não conseguimos carregar este bloco." };
}

export async function obterPainelHandler(): Promise<APIGatewayProxyStructuredResultV2> {
  const agora = new Date();
  const hoje = hojeEmSaoPaulo(agora);
  const f = fontes(hoje, agora);

  const [casas, periodos, pendencias, casasHoje, proximas, mesAtual, procura] = await Promise.allSettled([
    f.casas(),
    montarPeriodos(f, hoje, agora),
    montarPendencias(f, agora),
    montarCasasHoje(f, hoje, agora),
    f.reservas().then((reservas) => regras.proximasLocacoes(reservas, hoje).map(resumir)),
    montarMesAtual(f, hoje),
    montarProcura(f, hoje),
  ]);
  // Sem a lista de casas não há painel: é um erro de verdade, com "tentar novamente".
  if (casas.status === "rejected") throw casas.reason;

  const painel: Painel = {
    hoje,
    casas: casas.value.map((c) => ({ casaId: c.casaId, casaNome: c.nome })),
    periodos: bloco(periodos),
    pendencias: bloco(pendencias),
    casasHoje: bloco(casasHoje),
    proximas: bloco(proximas),
    mesAtual: bloco(mesAtual),
    procura: bloco(procura),
  };
  return respostaJson(200, painel, { "cache-control": "no-store" });
}
