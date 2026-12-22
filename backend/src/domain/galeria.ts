/**
 * Regras da galeria de fotos de uma casa (UC-A03): reordenar, editar e excluir.
 *
 * Funções puras sobre `Foto[]` — não leem o banco nem o S3. O handler lê a
 * casa, chama uma destas funções e grava o resultado com controle de versão.
 * Nenhuma delas altera o array recebido: devolvem um novo.
 */
import type { Foto } from "@recanto/shared";

/** RN15: ordens espaçadas de 10 em 10 permitem inserir uma foto no meio sem
 * reescrever todas as outras. */
export const PASSO_ORDEM_FOTO = 10;

export type ResultadoReordenacao =
  | { ok: true; fotos: Foto[] }
  | { ok: false; motivo: "IDS_DIFERENTES_DAS_FOTOS" | "IDS_REPETIDOS" };

/**
 * A ordem enviada precisa ser uma permutação exata das fotos da casa: nem
 * faltar, nem sobrar, nem repetir. Aceitar uma lista parcial apagaria fotos
 * da galeria em silêncio (a gravação substitui o array inteiro).
 */
export function reordenarFotos(fotos: Foto[], idsNaNovaOrdem: string[]): ResultadoReordenacao {
  if (new Set(idsNaNovaOrdem).size !== idsNaNovaOrdem.length) {
    return { ok: false, motivo: "IDS_REPETIDOS" };
  }

  const porId = new Map(fotos.map((foto) => [foto.fotoId, foto]));
  const mesmoConjunto =
    idsNaNovaOrdem.length === fotos.length && idsNaNovaOrdem.every((id) => porId.has(id));
  if (!mesmoConjunto) {
    return { ok: false, motivo: "IDS_DIFERENTES_DAS_FOTOS" };
  }

  return {
    ok: true,
    fotos: idsNaNovaOrdem.map((id, indice) => ({
      ...(porId.get(id) as Foto),
      ordem: (indice + 1) * PASSO_ORDEM_FOTO,
    })),
  };
}

export interface AlteracoesFoto {
  textoAlternativo?: string;
  legenda?: string;
  principal?: boolean;
}

/**
 * Aplica as alterações a uma foto. `undefined` quando a foto não existe.
 *
 * RN7: marcar uma foto como principal desmarca todas as outras na mesma
 * escrita — o array volta inteiro, então não há instante com duas principais.
 * `principal: false` na foto principal é aceito e deixa a casa sem principal:
 * a vitrine já abre a galeria pela primeira da ordem nesse caso, e a ativação
 * da casa (`faltandoParaAtivar`) volta a exigir uma.
 */
export function editarFoto(
  fotos: Foto[],
  fotoId: string,
  alteracoes: AlteracoesFoto,
): Foto[] | undefined {
  if (!fotos.some((foto) => foto.fotoId === fotoId)) return undefined;

  return fotos.map((foto) => {
    if (foto.fotoId === fotoId) {
      return {
        ...foto,
        textoAlternativo: alteracoes.textoAlternativo ?? foto.textoAlternativo,
        legenda: alteracoes.legenda ?? foto.legenda,
        principal: alteracoes.principal ?? foto.principal,
      };
    }
    return alteracoes.principal === true ? { ...foto, principal: false } : foto;
  });
}

export interface ResultadoExclusao {
  fotos: Foto[];
  removida: Foto;
}

/**
 * Remove a foto. `undefined` quando ela não existe.
 *
 * RN9/E11: se a removida era a principal, a primeira da ordem assume. Sem
 * isso a casa ativa ficaria sem principal e a publicação bloquearia por um
 * motivo que o admin não causou de propósito.
 */
export function excluirFoto(fotos: Foto[], fotoId: string): ResultadoExclusao | undefined {
  const removida = fotos.find((foto) => foto.fotoId === fotoId);
  if (removida === undefined) return undefined;

  const restantes = fotos.filter((foto) => foto.fotoId !== fotoId);
  if (!removida.principal || restantes.length === 0) {
    return { fotos: restantes, removida };
  }

  const primeiraDaOrdem = restantes.reduce((menor, foto) => (foto.ordem < menor.ordem ? foto : menor));
  return {
    fotos: restantes.map((foto) =>
      foto.fotoId === primeiraDaOrdem.fotoId ? { ...foto, principal: true } : foto,
    ),
    removida,
  };
}
