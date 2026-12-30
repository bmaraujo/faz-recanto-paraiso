/**
 * Configuração geral (UC-A13): contato, regras de reserva, horários, cancelamento e textos do site.
 * Um único Salvar; o que foi digitado continua na tela quando o envio falha.
 */
import { avisosDaConfig, type AvisoDeConfig, type ConfigGeralEditavel } from "@recanto/shared/config-schema";
import { formatarDataPtBr, hojeEmSaoPaulo, somarDias } from "@recanto/shared/datas";
import { useState } from "preact/hooks";

import type { ConfigDoAdmin } from "../../lib/admin/apiAdmin";
import { analisarConfig, formularioDaConfig, type FormularioDeConfig } from "../../lib/admin/formularioConfig";
import { useRecurso } from "../../lib/useRecurso";

import { CampoDeAreaDeTexto, CampoDeTexto, CampoSimNao } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";

type CampoSimples = Exclude<keyof FormularioDeConfig, "faixasCancelamento" | "devolveTaxaLimpeza">;

/** A data mais próxima que alguém pode pedir: mais concreto que "1 dia". */
function exemploDeAntecedencia(dias: string): string | undefined {
  const n = Number(dias);
  if (dias.trim() === "" || !Number.isInteger(n) || n < 0 || n > 90) return undefined;
  return `A data mais próxima que alguém pode pedir é ${formatarDataPtBr(somarDias(hojeEmSaoPaulo(new Date()), n))}.`;
}

function Formulario({ inicial }: { inicial: ConfigDoAdmin }) {
  const { cliente } = useAdmin();
  const [form, definirForm] = useState<FormularioDeConfig>(() => formularioDaConfig(inicial.config));
  const [versao, definirVersao] = useState(inicial.versao);
  const [avisos, definirAvisos] = useState<AvisoDeConfig[]>(() => avisosDaConfig(inicial.config as ConfigGeralEditavel));
  const [erros, definirErros] = useState<Record<string, string>>({});
  const [enviando, definirEnviando] = useState(false);
  const [falha, definirFalha] = useState<unknown>();
  const [salvo, definirSalvo] = useState(false);

  const alterar = (parcial: Partial<FormularioDeConfig>): void => {
    definirSalvo(false);
    definirFalha(undefined);
    definirForm((atual) => ({ ...atual, ...parcial }));
  };
  const avisoDe = (campo: string): string | undefined => avisos.find((a) => a.campo === campo)?.mensagem;
  const campo = (chave: CampoSimples, rotulo: string, ajuda?: string) => (
    <CampoDeTexto
      chave={`config.${chave}`}
      rotulo={rotulo}
      valor={form[chave]}
      erro={erros[chave]}
      {...((ajuda ?? avisoDe(chave)) === undefined ? {} : { ajuda: (ajuda ?? avisoDe(chave)) as string })}
      aoMudar={(valor) => alterar({ [chave]: valor })}
    />
  );
  const textoLongo = (chave: CampoSimples, rotulo: string) => (
    <CampoDeAreaDeTexto
      chave={`config.${chave}`}
      rotulo={rotulo}
      linhas={10}
      valor={form[chave]}
      erro={erros[chave]}
      {...(avisoDe(chave) === undefined ? {} : { ajuda: avisoDe(chave) as string })}
      aoMudar={(valor) => alterar({ [chave]: valor })}
    />
  );
  const alterarFaixa = (indice: number, parcial: Partial<FormularioDeConfig["faixasCancelamento"][number]>): void =>
    alterar({ faixasCancelamento: form.faixasCancelamento.map((f, i) => (i === indice ? { ...f, ...parcial } : f)) });

  async function enviar(): Promise<void> {
    const analise = analisarConfig(form, versao);
    definirErros(analise.ok ? {} : analise.erros);
    if (!analise.ok) return;
    definirEnviando(true);
    definirFalha(undefined);
    try {
      const resultado = await cliente.salvarConfig(analise.entrada);
      definirForm(formularioDaConfig(resultado.config));
      definirVersao(resultado.versao);
      definirAvisos(resultado.avisos);
      definirSalvo(true);
    } catch (erro) {
      definirFalha(erro);
    } finally {
      definirEnviando(false);
    }
  }

  const quantidadeDeErros = Object.keys(erros).length;

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void enviar();
      }}
    >
      <h2>Identidade e contato</h2>
      {campo("nomeFazenda", "Nome da fazenda")}
      {campo("whatsapp", "WhatsApp do site")}
      {campo("emailContato", "E-mail de contato", "Aparece no rodapé do site.")}
      {campo("emailAdmin", "Seu e-mail (não aparece no site)")}
      {campo("emailRemetente", "E-mail remetente", "Será usado quando o envio de e-mails for ativado.")}
      {campo("emailResponder", "Responder para")}

      <h2>Regras de reserva</h2>
      <p class="campo__ajuda">Valem para os próximos pedidos. Os que já existem não mudam.</p>
      {campo("prazoSolicitacaoHoras", "Prazo do pedido (horas)", "Por quanto tempo um pedido segura as datas.")}
      {campo("antecedenciaMinimaDias", "Antecedência mínima (dias)", exemploDeAntecedencia(form.antecedenciaMinimaDias))}
      {campo("janelaReservaMeses", "Janela de reserva (meses)")}
      {campo("maxSolicitacoesPendentesPorEmail", "Máximo de pedidos abertos por e-mail")}

      <h2>Horários</h2>
      <div class="campos-em-linha">
        {campo("horarioCheckin", "Check-in a partir de")}
        {campo("horarioCheckout", "Check-out até")}
      </div>

      <h2>Política de cancelamento</h2>
      {form.faixasCancelamento.length === 0 && <p class="campo__ajuda">Nenhuma faixa definida.</p>}
      {form.faixasCancelamento.map((faixa, i) => (
        <div class="campos-em-linha" key={i}>
          <CampoDeTexto chave={`config.faixa.${String(i)}.dias`} rotulo="Dias antes (no mínimo)" modo="numeric" valor={faixa.diasMinimos} aoMudar={(diasMinimos) => alterarFaixa(i, { diasMinimos })} />
          <CampoDeTexto chave={`config.faixa.${String(i)}.percentual`} rotulo="Devolução (%)" modo="numeric" valor={faixa.percentualDevolucao} aoMudar={(percentualDevolucao) => alterarFaixa(i, { percentualDevolucao })} />
          <button type="button" class="botao botao--secundario" onClick={() => alterar({ faixasCancelamento: form.faixasCancelamento.filter((_, j) => j !== i) })}>
            Remover faixa
          </button>
        </div>
      ))}
      {erros["faixasCancelamento"] !== undefined && (
        <p class="campo__ajuda campo__ajuda--alerta" role="alert">
          {erros["faixasCancelamento"]}
        </p>
      )}
      <button type="button" class="botao botao--secundario" onClick={() => alterar({ faixasCancelamento: [...form.faixasCancelamento, { diasMinimos: "", percentualDevolucao: "" }] })}>
        Adicionar faixa
      </button>
      <CampoSimNao chave="config.devolveTaxaLimpeza" rotulo="Devolver a taxa de limpeza em qualquer cancelamento" valor={form.devolveTaxaLimpeza} aoMudar={(devolveTaxaLimpeza) => alterar({ devolveTaxaLimpeza })} />

      <h2>Textos do site</h2>
      <p class="campo__ajuda">Aceitam Markdown (## Título, **negrito**, listas). Aparecem no site em até 5 minutos.</p>
      {textoLongo("textoPrivacidade", "Política de privacidade")}
      {textoLongo("textoTermos", "Termos de uso")}
      {textoLongo("textoCancelamento", "Política de cancelamento (texto)")}

      <div aria-live="polite">
        {quantidadeDeErros > 0 && <p class="mensagem mensagem--erro">Confira os campos destacados antes de salvar.</p>}
        {falha !== undefined && <Erro erro={falha} aoTentarNovamente={() => void enviar()} />}
        {salvo && <p class="mensagem">Configuração salva.</p>}
      </div>
      <button type="submit" class="botao" disabled={enviando}>
        {enviando ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}

export function TelaDeConfig() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(() => cliente.obterConfig(), [cliente]);
  return (
    <section aria-labelledby="titulo-config">
      <div class="admin-titulo">
        <h1 id="titulo-config">Configuração</h1>
      </div>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && <Formulario inicial={estado.dados} />}
    </section>
  );
}
