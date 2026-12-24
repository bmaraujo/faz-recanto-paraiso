/**
 * Rascunho do formulário de casa no `localStorage` (UC-A02, A4 e E8): quem sai sem salvar, perde
 * a sessão ou fecha a aba por engano pode restaurar o que digitou. Nunca salva sozinho no servidor.
 *
 * O que fica de fora: `enderecoCompleto`. O endereço exato da fazenda não pode vazar (RN11/RN8) e
 * o `localStorage` fica gravado em disco, em um navegador que pode ser compartilhado. Quem
 * restaura o rascunho digita esse campo de novo — um preço baixo por não deixar o dado parado.
 */
import { TIPOS_CAMA } from "@recanto/shared/casas";
import { COMODIDADES } from "@recanto/shared/comodidades";

import { formularioVazio, type FormularioCasa } from "./formularioCasa";

type Armazenamento = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Uma casa nova tem uma chave só; cada casa existente, a sua. */
const PREFIXO = "recanto.admin.rascunho.";
export const CHAVE_DA_CASA_NOVA = "nova";

export interface Rascunho {
  formulario: FormularioCasa;
  /** A versão da casa que o admin estava editando; serve para avisar que o rascunho pode estar velho. */
  versaoBase: number | undefined;
  salvoEm: string;
}

const eObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/**
 * O JSON vem de um lugar que o código não controla (outra versão do site, edição manual): cada
 * campo só é aceito se tiver o tipo certo; o que não tiver volta ao valor vazio. Nunca lança.
 */
function lerFormulario(valor: unknown): FormularioCasa | undefined {
  if (!eObjeto(valor)) return undefined;
  const vazio = formularioVazio();
  const lido: Record<string, unknown> = { ...vazio };

  for (const [chave, padrao] of Object.entries(vazio)) {
    const candidato = valor[chave];
    if (typeof padrao === "string" && typeof candidato === "string") lido[chave] = candidato;
    if (typeof padrao === "boolean" && typeof candidato === "boolean") lido[chave] = candidato;
  }

  const comodidades = valor["comodidades"];
  if (Array.isArray(comodidades)) {
    lido["comodidades"] = comodidades.filter((c): c is string => typeof c === "string" && (COMODIDADES as readonly string[]).includes(c));
  }

  const camas = valor["camas"];
  if (Array.isArray(camas)) {
    lido["camas"] = camas.flatMap((cama: unknown) =>
      eObjeto(cama) &&
      typeof cama["tipo"] === "string" &&
      (TIPOS_CAMA as readonly string[]).includes(cama["tipo"]) &&
      typeof cama["quantidade"] === "string" &&
      typeof cama["ambiente"] === "string"
        ? [{ tipo: cama["tipo"], quantidade: cama["quantidade"], ambiente: cama["ambiente"] }]
        : [],
    );
  }

  const distancias = valor["distancias"];
  if (Array.isArray(distancias)) {
    lido["distancias"] = distancias.flatMap((d: unknown) =>
      eObjeto(d) && typeof d["referencia"] === "string" && typeof d["km"] === "string"
        ? [{ referencia: d["referencia"], km: d["km"] }]
        : [],
    );
  }

  // Nunca restaura o endereço exato, mesmo que alguém o tenha posto no JSON.
  lido["enderecoCompleto"] = "";
  return lido as unknown as FormularioCasa;
}

export function salvarRascunho(
  armazenamento: Armazenamento,
  chave: string,
  formulario: FormularioCasa,
  versaoBase: number | undefined,
  agora: Date = new Date(),
): void {
  const rascunho = {
    formulario: { ...formulario, enderecoCompleto: "" },
    versaoBase,
    salvoEm: agora.toISOString(),
  };
  try {
    armazenamento.setItem(PREFIXO + chave, JSON.stringify(rascunho));
  } catch {
    // Cota cheia ou navegação privada: perder o rascunho não pode atrapalhar quem está digitando.
  }
}

export function lerRascunho(armazenamento: Armazenamento, chave: string): Rascunho | undefined {
  try {
    const bruto = armazenamento.getItem(PREFIXO + chave);
    if (bruto === null) return undefined;
    const dados: unknown = JSON.parse(bruto);
    if (!eObjeto(dados)) return undefined;
    const formulario = lerFormulario(dados["formulario"]);
    if (formulario === undefined) return undefined;
    return {
      formulario,
      versaoBase: typeof dados["versaoBase"] === "number" ? dados["versaoBase"] : undefined,
      salvoEm: typeof dados["salvoEm"] === "string" ? dados["salvoEm"] : "",
    };
  } catch {
    return undefined;
  }
}

export function apagarRascunho(armazenamento: Armazenamento, chave: string): void {
  try {
    armazenamento.removeItem(PREFIXO + chave);
  } catch {
    // Mesmo motivo de `salvarRascunho`.
  }
}
