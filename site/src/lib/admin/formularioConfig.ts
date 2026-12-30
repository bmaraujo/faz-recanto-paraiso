/** Formulário da configuração geral (UC-A13), sem interface. A validação é o schema do servidor. */
import { configGeralSchema, type ConfigGeralEditavel, type ConfigGeralEntrada } from "@recanto/shared/config-schema";

export type CamposNumericos = "prazoSolicitacaoHoras" | "antecedenciaMinimaDias" | "janelaReservaMeses" | "maxSolicitacoesPendentesPorEmail";

export type FormularioDeConfig = Omit<ConfigGeralEditavel, CamposNumericos | "faixasCancelamento"> &
  Record<CamposNumericos, string> & {
    faixasCancelamento: { diasMinimos: string; percentualDevolucao: string }[];
  };

export function formularioDaConfig(config: ConfigGeralEditavel): FormularioDeConfig {
  return {
    ...config,
    prazoSolicitacaoHoras: String(config.prazoSolicitacaoHoras),
    antecedenciaMinimaDias: String(config.antecedenciaMinimaDias),
    janelaReservaMeses: String(config.janelaReservaMeses),
    maxSolicitacoesPendentesPorEmail: String(config.maxSolicitacoesPendentesPorEmail),
    faixasCancelamento: config.faixasCancelamento.map((f) => ({
      diasMinimos: String(f.diasMinimos),
      percentualDevolucao: String(f.percentualDevolucao),
    })),
  };
}

/** Campo vazio vira `NaN`, que o schema recusa com a mensagem do próprio campo. */
const numero = (texto: string): number => (texto.trim() === "" ? Number.NaN : Number(texto));

export type AnaliseDaConfig = { ok: true; entrada: ConfigGeralEntrada } | { ok: false; erros: Record<string, string> };

export function analisarConfig(form: FormularioDeConfig, versao: number): AnaliseDaConfig {
  const entrada: ConfigGeralEntrada = {
    ...form,
    prazoSolicitacaoHoras: numero(form.prazoSolicitacaoHoras),
    antecedenciaMinimaDias: numero(form.antecedenciaMinimaDias),
    janelaReservaMeses: numero(form.janelaReservaMeses),
    maxSolicitacoesPendentesPorEmail: numero(form.maxSolicitacoesPendentesPorEmail),
    faixasCancelamento: form.faixasCancelamento.map((f) => ({
      diasMinimos: numero(f.diasMinimos),
      percentualDevolucao: numero(f.percentualDevolucao),
    })),
    versao,
  };
  const validado = configGeralSchema.safeParse(entrada);
  if (validado.success) return { ok: true, entrada };

  const erros: Record<string, string> = {};
  for (const problema of validado.error.issues) {
    // Erro dentro de uma faixa aparece junto da lista.
    const campo = String(problema.path[0]);
    erros[campo] ??= problema.message;
  }
  return { ok: false, erros };
}
