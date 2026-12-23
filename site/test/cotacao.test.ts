import type { CasaPublicaDetalhe } from "@recanto/shared";
import { formatarValorPorNoite } from "@recanto/shared/formato";
import { ehErroCotacao } from "@recanto/shared/precos";
import { describe, expect, it } from "vitest";

import type { CotacaoDoServidor } from "../src/lib/api";
import {
  chaveDaEntrada,
  cotarLocalmente,
  limitarHospedes,
  montarVisao,
  type EstadoDoServidor,
} from "../src/lib/cotacao";
import { formatarMoeda } from "../src/lib/formato";
import { montarMensagem } from "../src/lib/whatsapp";

// A casa do exemplo do UC-P03: sex/sáb a R$ 650, demais a R$ 500, limpeza R$ 250,
// 6 hóspedes inclusos, R$ 50 por hóspede extra por noite, Réveillon com mínimo de 4.
const CASA: Pick<CasaPublicaDetalhe, "precos" | "capacidadeMaxima"> = {
  capacidadeMaxima: 8,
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
};
const HOJE = "2026-11-01";
const REGRAS = { antecedenciaMinimaDias: 1, janelaReservaMeses: 12 };

function cotar(entrada: { checkin: string; checkout: string; hospedes: number }) {
  const resultado = cotarLocalmente(CASA, entrada, HOJE, REGRAS);
  if (resultado === undefined) throw new Error("a casa do teste tem `tipo` em todos os períodos");
  return resultado;
}

describe("resposta em cache sem `tipo` nos períodos", () => {
  it("não cota localmente: um total sem feriados/temporadas pareceria certo e estaria errado", () => {
    const semTipo = {
      ...CASA,
      precos: {
        ...CASA.precos,
        periodosEspeciais: CASA.precos.periodosEspeciais.map(({ tipo: _tipo, ...resto }) => resto as never),
      },
    };
    const entrada = { checkin: "2026-12-30", checkout: "2027-01-03", hospedes: 4 };
    expect(cotarLocalmente(semTipo, entrada, HOJE, REGRAS)).toBeUndefined();
  });
});

describe("cotação local (UC-P03)", () => {
  it("exemplo do UC: sex 20 a seg 23/11 com 7 hóspedes = R$ 2.200,00", () => {
    const r = cotar({ checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7 });
    if (ehErroCotacao(r)) throw new Error(r.mensagem);

    expect(r.totalCentavos).toBe(220_000);
    expect(formatarMoeda(r.totalCentavos).replace(/\s/g, " ")).toBe("R$ 2.200,00");
    expect(formatarValorPorNoite(r.totalCentavos, r.noites).replace(/\s/g, " ")).toBe("R$ 733,33");
    expect(r.detalhamento.map((l) => l.valorCentavos)).toEqual([65_000, 65_000, 50_000, 15_000, 25_000]);
  });

  it("a soma do detalhamento é sempre o total (RN7)", () => {
    const r = cotar({ checkin: "2026-12-27", checkout: "2027-01-03", hospedes: 8 });
    if (ehErroCotacao(r)) throw new Error(r.mensagem);
    expect(r.detalhamento.reduce((soma, linha) => soma + linha.valorCentavos, 0)).toBe(r.totalCentavos);
  });

  it("A7: hóspedes até os inclusos não geram linha de hóspede extra", () => {
    const r = cotar({ checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 6 });
    if (ehErroCotacao(r)) throw new Error(r.mensagem);
    expect(r.detalhamento.some((linha) => linha.tipo === "HOSPEDE_EXTRA")).toBe(false);
  });

  it("a cotação pública nunca tem desconto (RN5)", () => {
    const r = cotar({ checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 4 });
    if (ehErroCotacao(r)) throw new Error(r.mensagem);
    expect(r.descontoCentavos).toBe(0);
  });

  it("A3: abaixo do mínimo do Réveillon devolve o erro com o mínimo exigido e o período", () => {
    const r = cotar({ checkin: "2026-12-30", checkout: "2027-01-02", hospedes: 4 });
    if (!ehErroCotacao(r)) throw new Error("esperava erro de regra");
    expect(r.erro).toBe("MINIMO_NOITES");
    expect(r.detalhes).toMatchObject({ minimoExigido: 4, periodoNome: "Réveillon" });
  });

  it("capacidade excedida é erro de regra", () => {
    const r = cotar({ checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 9 });
    expect(ehErroCotacao(r) && r.erro).toBe("CAPACIDADE_EXCEDIDA");
  });
});

describe("visão da cotação: local, servidor e falhas", () => {
  const local = cotar({ checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7 });
  const servidor = (sobrescritas: Partial<CotacaoDoServidor> = {}): EstadoDoServidor => {
    if (ehErroCotacao(local)) throw new Error("local deveria ser válido");
    return {
      situacao: "ok",
      dados: {
        ...local,
        disponivel: true,
        noitesIndisponiveis: [],
        estimativa: true,
        avisoEstimativa: "Valor estimado.",
        ...sobrescritas,
      },
    };
  };

  it("enquanto confirma, mostra o valor local e um selo — nunca some o número", () => {
    const v = montarVisao(local, { situacao: "confirmando" });
    expect(v.cotacao?.totalCentavos).toBe(220_000);
    expect(v.confirmando).toBe(true);
    expect(v.naoConfirmada).toBe(false);
  });

  it("E2: o valor do servidor substitui o local, sem alarme", () => {
    const v = montarVisao(local, servidor({ totalCentavos: 230_000 }));
    expect(v.cotacao?.totalCentavos).toBe(230_000);
    expect(v.erro).toBeUndefined();
    expect(v.confirmando).toBe(false);
  });

  it("E1: a rede falhou — mantém o valor local e avisa discretamente", () => {
    const v = montarVisao(local, { situacao: "falhou" });
    expect(v.cotacao?.totalCentavos).toBe(220_000);
    expect(v.naoConfirmada).toBe(true);
    expect(v.erro).toBeUndefined();
  });

  it("A6: datas ocupadas mostram o preço E o aviso de indisponibilidade", () => {
    const v = montarVisao(local, servidor({ disponivel: false, noitesIndisponiveis: ["2026-11-21"] }));
    expect(v.cotacao?.totalCentavos).toBe(220_000);
    expect(v.disponivel).toBe(false);
    expect(v.noitesIndisponiveis).toEqual(["2026-11-21"]);
  });

  it("E3: erro 422 do servidor aparece como mensagem, mantendo o valor local", () => {
    const v = montarVisao(local, { situacao: "regra", mensagem: "Mínimo de 4 noites." });
    expect(v.erro).toBe("Mínimo de 4 noites.");
    expect(v.cotacao?.totalCentavos).toBe(220_000);
  });

  it("erro de regra local aparece de imediato, sem esperar a rede", () => {
    const erro = cotar({ checkin: "2026-12-30", checkout: "2027-01-02", hospedes: 4 });
    const v = montarVisao(erro, { situacao: "confirmando" });
    expect(v.erro).toContain("4");
    expect(v.cotacao).toBeUndefined();
  });

  it("sem datas escolhidas não há nada a mostrar", () => {
    const v = montarVisao(undefined, { situacao: "ocioso" });
    expect(v.cotacao).toBeUndefined();
    expect(v.erro).toBeUndefined();
  });
});

describe("hóspedes e chave de confirmação", () => {
  it("A4: limita à capacidade e a no mínimo 1", () => {
    expect(limitarHospedes(12, 8, 6)).toBe(8);
    expect(limitarHospedes(0, 8, 6)).toBe(1);
    expect(limitarHospedes(-3, 8, 6)).toBe(1);
  });

  it("valor vazio, decimal ou inválido volta ao padrão", () => {
    expect(limitarHospedes(Number(""), 8, 6)).toBe(1); // "" vira 0 → mínimo
    expect(limitarHospedes(Number.NaN, 8, 6)).toBe(6);
    expect(limitarHospedes(2.5, 8, 6)).toBe(6);
    expect(limitarHospedes(Number.POSITIVE_INFINITY, 8, 6)).toBe(6);
  });

  it("a chave muda com qualquer parte da pergunta, para não aceitar resposta de outra", () => {
    const base = { checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 4 };
    const chaves = new Set([
      chaveDaEntrada(base),
      chaveDaEntrada({ ...base, hospedes: 5 }),
      chaveDaEntrada({ ...base, checkout: "2026-11-24" }),
      chaveDaEntrada({ ...base, checkin: "2026-11-19" }),
    ]);
    expect(chaves.size).toBe(4);
  });
});

describe("mensagem de WhatsApp com datas (UC-P07)", () => {
  it("cita o período escolhido", () => {
    const m = montarMensagem({ tipo: "casa", nomeDaCasa: "Casa do Lago", checkin: "2026-11-20", checkout: "2026-11-23" });
    expect(m).toContain("20/11/2026 a 23/11/2026");
    expect(m).toContain("Casa do Lago");
  });

  it("com só uma das datas, cai na mensagem sem datas", () => {
    const m = montarMensagem({ tipo: "casa", nomeDaCasa: "Casa do Lago", checkin: "2026-11-20" });
    expect(m).not.toContain("20/11/2026");
  });
});
