/**
 * Simulador embutido (UC-A04, passo 4): mostra a cotação com a configuração que está na tela,
 * ANTES de salvar. É a defesa contra "R$ 500 digitado como 50000": o admin vê o total e estranha.
 *
 * Quem calcula é o servidor (`POST .../precos/validar`), com a antecedência mínima e a janela reais;
 * a conta não é refeita no navegador. Cada mudança espera uma pausa na digitação, e uma resposta
 * antiga nunca sobrescreve uma mais nova.
 */
import { formatarDataPtBr } from "@recanto/shared/datas";
import { formatarMoeda } from "@recanto/shared/formato";
import type { ConfigPrecos, Cotacao, LinhaDetalhamento } from "@recanto/shared/precos";
import { useEffect, useRef, useState } from "preact/hooks";

import { mensagemDoErro } from "../../lib/admin/apiAdmin";

import { CampoDeTexto } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";

const ATRASO_DA_SIMULACAO_MS = 400;

type Estado =
  | { tipo: "parado" }
  | { tipo: "calculando" }
  | { tipo: "cotacao"; cotacao: Cotacao }
  | { tipo: "estadia-invalida"; mensagem: string }
  | { tipo: "falhou"; mensagem: string };

function descricaoDaLinha(linha: LinhaDetalhamento): string {
  if (linha.tipo !== "NOITE") return linha.rotulo;
  const origem = linha.periodoNome ?? (linha.tarifa === "FIM_DE_SEMANA" ? "fim de semana" : "diária base");
  return `${formatarDataPtBr(linha.data)} (${linha.rotulo}) · ${origem}`;
}

export function SimuladorDePrecos({
  casaId,
  config,
  hospedesIniciais,
}: {
  casaId: string;
  /** `undefined` quando a tela tem campo ilegível ou com erro: não há o que simular. */
  config: ConfigPrecos | undefined;
  hospedesIniciais: string;
}) {
  const { cliente } = useAdmin();
  const [checkin, definirCheckin] = useState("");
  const [checkout, definirCheckout] = useState("");
  const [hospedes, definirHospedes] = useState(hospedesIniciais);
  const [estado, definirEstado] = useState<Estado>({ tipo: "parado" });
  const ultimoPedido = useRef(0);

  const numeroDeHospedes = /^\d{1,3}$/.test(hospedes.trim()) ? Number(hospedes) : 0;
  const estadiaPreenchida = checkin !== "" && checkout !== "" && checkout > checkin && numeroDeHospedes > 0;
  const configEmTexto = config === undefined ? "" : JSON.stringify(config);

  useEffect(() => {
    // Invalida qualquer pedido em andamento: o que chegar depois disto é de uma configuração antiga.
    const pedido = ++ultimoPedido.current;
    if (config === undefined || !estadiaPreenchida) {
      definirEstado({ tipo: "parado" });
      return;
    }
    definirEstado({ tipo: "calculando" });
    const espera = window.setTimeout(() => {
      cliente
        .simularPrecos(casaId, config, { checkin, checkout, hospedes: numeroDeHospedes })
        .then((resultado) => {
          if (pedido !== ultimoPedido.current) return;
          if (resultado.cotacao !== null) definirEstado({ tipo: "cotacao", cotacao: resultado.cotacao });
          else if (resultado.erroCotacao !== null) definirEstado({ tipo: "estadia-invalida", mensagem: resultado.erroCotacao.mensagem });
          else definirEstado({ tipo: "parado" });
        })
        .catch((erro: unknown) => {
          if (pedido === ultimoPedido.current) definirEstado({ tipo: "falhou", mensagem: mensagemDoErro(erro) });
        });
    }, ATRASO_DA_SIMULACAO_MS);
    return () => window.clearTimeout(espera);
    // `config` entra pelo texto: um objeto novo com o mesmo conteúdo não deve refazer a conta.
  }, [cliente, casaId, configEmTexto, checkin, checkout, numeroDeHospedes, estadiaPreenchida]);

  return (
    <section class="simulador-admin" aria-labelledby="titulo-simulador">
      <h2 id="titulo-simulador">Simulador</h2>
      <p class="campo__ajuda">Confira o valor de uma estadia com os preços desta tela, mesmo sem salvar.</p>
      <div class="campos-em-linha campos-em-linha--tres">
        <CampoDeTexto chave="simulacao.checkin" rotulo="Check-in" tipo="date" valor={checkin} aoMudar={definirCheckin} />
        <CampoDeTexto chave="simulacao.checkout" rotulo="Check-out" tipo="date" valor={checkout} aoMudar={definirCheckout} />
        <CampoDeTexto chave="simulacao.hospedes" rotulo="Hóspedes" modo="numeric" valor={hospedes} aoMudar={definirHospedes} />
      </div>

      <div aria-live="polite">
        {config === undefined && <p class="campo__ajuda">Corrija os campos marcados para simular.</p>}
        {config !== undefined && !estadiaPreenchida && <p class="campo__ajuda">Escolha as datas (o check-out depois do check-in) e os hóspedes.</p>}
        {estado.tipo === "calculando" && <p class="campo__ajuda">Calculando…</p>}
        {estado.tipo === "estadia-invalida" && <p class="mensagem">{estado.mensagem}</p>}
        {estado.tipo === "falhou" && <p class="mensagem mensagem--erro">{estado.mensagem}</p>}
        {estado.tipo === "cotacao" && (
          <table class="simulador-admin__tabela">
            <caption class="visualmente-oculto">Detalhamento da cotação simulada</caption>
            <tbody>
              {estado.cotacao.detalhamento.map((linha, indice) => (
                <tr key={indice}>
                  <th scope="row">{descricaoDaLinha(linha)}</th>
                  <td>{formatarMoeda(linha.valorCentavos)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{formatarMoeda(estado.cotacao.totalCentavos)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </section>
  );
}
