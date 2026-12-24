/**
 * Aba "Preços" de uma casa (UC-A04). Como as fotos, vive fora do `<form>` da casa: tem o próprio
 * "Salvar" e a própria versão (os preços têm versão separada da casa). Salvar é sempre um clique;
 * nada é gravado sozinho.
 *
 * Os erros só aparecem depois da primeira tentativa de salvar (um formulário recém-aberto, com
 * campos em branco, não deve nascer todo vermelho). Os avisos, que não bloqueiam, aparecem sempre.
 */
import type { Casa } from "@recanto/shared";
import { DIAS_DA_SEMANA, hojeEmSaoPaulo, type DiaDaSemana } from "@recanto/shared/datas";
import { useEffect, useMemo, useState } from "preact/hooks";

import { codigoDoErro, ErroAdmin, mensagemDoErro, type PrecosDaCasa } from "../../lib/admin/apiAdmin";
import {
  analisarFormulario,
  CAMPO_GERAL,
  formularioDaConfig,
  type FormularioPrecos,
} from "../../lib/admin/formularioPrecos";

import { CampoDeTexto, idDoCampo } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { EditorDePeriodos } from "./EditorDePeriodos";
import { Carregando, Erro } from "./Estados";
import { ReajusteDePrecos } from "./ReajusteDePrecos";
import { SimuladorDePrecos } from "./SimuladorDePrecos";

const ROTULO_DO_DIA: Record<DiaDaSemana, string> = {
  DOM: "Dom",
  SEG: "Seg",
  TER: "Ter",
  QUA: "Qua",
  QUI: "Qui",
  SEX: "Sex",
  SAB: "Sáb",
};

/**
 * Campos de nível superior levam o prefixo `precos.` no id: `capacidadeMaxima` e `hospedesInclusos`
 * também existem na aba "A casa", e dois elementos com o mesmo id ligam o rótulo e o foco ao campo errado.
 * Os de período (`feriados.0.nome`) já são únicos.
 */
const idDoErro = (chave: string): string => (chave.includes(".") ? chave : `precos.${chave}`);

const igual = (a: FormularioPrecos, b: FormularioPrecos): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Uma casa nova nasce com preços zerados e `versao` 0: não é dado do admin. */
const ehPadrao = (precos: PrecosDaCasa): boolean => precos.versao === 0;

function formularioInicial(precos: PrecosDaCasa, casa: Casa): FormularioPrecos {
  const form = formularioDaConfig(precos, ehPadrao(precos));
  // Capacidade e hóspedes inclusos já foram informados no cadastro da casa: não pedir de novo.
  return ehPadrao(precos)
    ? { ...form, capacidadeMaxima: String(casa.capacidadeMaxima), hospedesInclusos: String(casa.hospedesInclusos) }
    : form;
}

type Carga =
  | { tipo: "carregando" }
  | { tipo: "erro"; erro: unknown }
  | { tipo: "pronto"; versao: number; salvo: FormularioPrecos };

export function AbaDePrecos({ casa, aoSalvar }: { casa: Casa; aoSalvar: () => void }) {
  const { cliente, aoSessaoExpirada } = useAdmin();
  const [carga, definirCarga] = useState<Carga>({ tipo: "carregando" });
  const [form, definirForm] = useState<FormularioPrecos | undefined>(undefined);
  const [tentouSalvar, definirTentouSalvar] = useState(false);
  const [salvando, definirSalvando] = useState(false);
  const [falha, definirFalha] = useState<unknown>(undefined);
  const [salvouAgora, definirSalvouAgora] = useState(false);
  const [focoPendente, definirFocoPendente] = useState<string | undefined>(undefined);

  async function carregar(): Promise<void> {
    definirCarga({ tipo: "carregando" });
    definirFalha(undefined);
    try {
      const precos = await cliente.obterPrecos(casa.casaId);
      const inicial = formularioInicial(precos, casa);
      definirForm(inicial);
      definirCarga({ tipo: "pronto", versao: precos.versao, salvo: inicial });
    } catch (erro) {
      definirCarga({ tipo: "erro", erro });
    }
  }

  useEffect(() => void carregar(), [casa.casaId]);

  const alterado = carga.tipo === "pronto" && form !== undefined && !igual(form, carga.salvo);

  // Fechar a página com preços não salvos: o navegador pergunta antes.
  useEffect(() => {
    if (!alterado) return;
    const avisar = (evento: BeforeUnloadEvent): void => evento.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado]);

  const hoje = hojeEmSaoPaulo(new Date());
  const analise = useMemo(() => (form === undefined ? undefined : analisarFormulario(form, hoje)), [form, hoje]);

  useEffect(() => {
    if (focoPendente === undefined) return;
    document.getElementById(idDoCampo(idDoErro(focoPendente)))?.focus();
    definirFocoPendente(undefined);
  }, [focoPendente]);

  if (carga.tipo === "carregando") return <Carregando quantidade={4} />;
  if (carga.tipo === "erro") return <Erro erro={carga.erro} aoTentarNovamente={() => void carregar()} />;
  if (form === undefined || analise === undefined) return null;

  const errosVisiveis = tentouSalvar ? analise.erros : {};
  // Cada edição parte do estado MAIS RECENTE, não do que foi renderizado: duas edições no mesmo
  // instante (colar, preenchimento automático) não podem apagar uma à outra.
  const alterar = (derivar: (atual: FormularioPrecos) => Partial<FormularioPrecos>): void => {
    definirForm((atual) => (atual === undefined ? atual : { ...atual, ...derivar(atual) }));
    definirSalvouAgora(false);
  };
  const mudar = (parcial: Partial<FormularioPrecos>): void => alterar(() => parcial);
  const campo = (chave: keyof FormularioPrecos & string, rotulo: string, extra: { moeda?: boolean; ajuda?: string } = {}) => (
    <CampoDeTexto
      chave={`precos.${chave}`}
      rotulo={rotulo}
      modo={extra.moeda === true ? "decimal" : "numeric"}
      {...(extra.moeda === true ? { prefixo: "R$" } : {})}
      {...(extra.ajuda === undefined ? {} : { ajuda: extra.ajuda })}
      valor={form[chave] as string}
      aoMudar={(valor) => mudar({ [chave]: valor })}
      erro={errosVisiveis[chave]}
    />
  );

  async function salvar(): Promise<void> {
    if (salvando || form === undefined || analise === undefined || carga.tipo !== "pronto") return;
    definirFalha(undefined);
    definirSalvouAgora(false);
    definirTentouSalvar(true);

    if (analise.config === undefined) {
      definirFocoPendente(Object.keys(analise.erros).find((chave) => chave !== CAMPO_GERAL));
      return;
    }

    definirSalvando(true);
    try {
      const resposta = await cliente.salvarPrecos(casa.casaId, analise.config, carga.versao);
      // O que ficou salvo é o que está na tela agora; a versão nova vem do servidor.
      definirCarga({ tipo: "pronto", versao: resposta.precos.versao, salvo: form });
      definirTentouSalvar(false);
      definirSalvouAgora(true);
      aoSalvar();
    } catch (erro) {
      definirFalha(erro);
    } finally {
      definirSalvando(false);
    }
  }

  const conflito = codigoDoErro(falha) === "CONFLITO_VERSAO";
  const sessaoExpirada = falha instanceof ErroAdmin && falha.tipo === "SESSAO_EXPIRADA";
  const quantidadeDeErros = Object.keys(errosVisiveis).length;

  return (
    <form
      class="formulario-casa"
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      {carga.versao === 0 && (
        <div class="mensagem" role="status">
          Esta casa ainda não tem preços. Sem preços válidos ela não pode ser ativada.
        </div>
      )}

      <fieldset class="lista-editavel">
        <legend>Diárias</legend>
        <div class="campos-em-linha">
          {campo("diariaBase", "Diária base", { moeda: true, ajuda: "Vale quando nenhuma outra regra se aplica. Digite em reais: 500 ou 500,00." })}
          {campo("diariaFimDeSemana", "Diária de fim de semana", { moeda: true })}
        </div>
        <fieldset class="dias-da-semana">
          <legend>Contam como fim de semana</legend>
          {DIAS_DA_SEMANA.map((dia) => (
            <label class="campo__marcar" key={dia}>
              <input
                type="checkbox"
                checked={form.diasFimDeSemana.includes(dia)}
                onChange={(evento) => {
                  const marcado = evento.currentTarget.checked;
                  alterar((atual) => ({
                    diasFimDeSemana: marcado
                      ? DIAS_DA_SEMANA.filter((d) => d === dia || atual.diasFimDeSemana.includes(d))
                      : atual.diasFimDeSemana.filter((d) => d !== dia),
                  }));
                }}
              />
              <span>{ROTULO_DO_DIA[dia]}</span>
            </label>
          ))}
          {errosVisiveis["diasFimDeSemana"] !== undefined && <p class="campo__erro">{errosVisiveis["diasFimDeSemana"]}</p>}
        </fieldset>
      </fieldset>

      <fieldset class="lista-editavel">
        <legend>Taxas e hóspedes</legend>
        <div class="campos-em-linha">
          {campo("taxaLimpeza", "Taxa de limpeza", { moeda: true, ajuda: "Cobrada uma vez por estadia." })}
          {campo("valorHospedeExtra", "Hóspede extra, por noite", { moeda: true })}
          {campo("hospedesInclusos", "Hóspedes inclusos na diária")}
          {campo("capacidadeMaxima", "Capacidade máxima")}
        </div>
      </fieldset>

      <fieldset class="lista-editavel">
        <legend>Noites</legend>
        <div class="campos-em-linha">
          {campo("minNoitesPadrao", "Mínimo de noites (padrão)")}
          {campo("maxNoites", "Máximo de noites", { ajuda: "No máximo 60 (limite do sistema)." })}
        </div>
      </fieldset>

      <EditorDePeriodos tipo="feriados" periodos={form.feriados} erros={errosVisiveis} aoMudar={(derivar) => alterar((atual) => ({ feriados: derivar(atual.feriados) }))} />
      <EditorDePeriodos tipo="temporadas" periodos={form.temporadas} erros={errosVisiveis} aoMudar={(derivar) => alterar((atual) => ({ temporadas: derivar(atual.temporadas) }))} />

      <SimuladorDePrecos casaId={casa.casaId} config={analise.config} hospedesIniciais={form.hospedesInclusos} />

      <div aria-live="polite" class="formulario-casa__avisos">
        {analise.avisos.length > 0 && (
          <div class="mensagem mensagem--aviso" role="status">
            <p>Atenção (não impede de salvar):</p>
            <ul>
              {analise.avisos.map((aviso) => (
                <li key={aviso}>{aviso}</li>
              ))}
            </ul>
          </div>
        )}
        {errosVisiveis[CAMPO_GERAL] !== undefined && (
          <div class="mensagem mensagem--erro" role="alert">
            {errosVisiveis[CAMPO_GERAL]}
          </div>
        )}
        {quantidadeDeErros > 0 && (
          <div class="mensagem mensagem--erro" role="alert">
            {quantidadeDeErros === 1 ? "Há 1 campo para corrigir." : `Há ${String(quantidadeDeErros)} campos para corrigir.`}
          </div>
        )}
        {conflito && (
          <div class="mensagem mensagem--erro" role="alert">
            <p>Os preços foram alterados em outra aba ou dispositivo. Recarregue para ver a versão atual; o que você digitou aqui será descartado.</p>
            <button type="button" class="botao" onClick={() => void carregar()}>
              Recarregar preços
            </button>
          </div>
        )}
        {sessaoExpirada && (
          <div class="mensagem mensagem--erro" role="alert">
            <p>{mensagemDoErro(falha)} O que você digitou continua na tela.</p>
            <button type="button" class="botao" onClick={aoSessaoExpirada}>
              Entrar novamente
            </button>
          </div>
        )}
        {falha !== undefined && !conflito && !sessaoExpirada && <Erro erro={falha} aoTentarNovamente={() => void salvar()} />}
        {salvouAgora && (
          <div class="mensagem" role="status">
            Preços salvos. Reservas que já existem mantêm o valor combinado. O site só mostra os novos preços depois que o conteúdo for publicado.
          </div>
        )}
      </div>

      <div class="formulario-casa__rodape">
        <button type="submit" class="botao" disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar preços"}
        </button>
        <ReajusteDePrecos config={analise.config} aoAplicar={(nova) => mudar(formularioDaConfig(nova, false))} />
        {alterado && <span class="campo__ajuda">Há alterações não salvas.</span>}
      </div>
    </form>
  );
}
