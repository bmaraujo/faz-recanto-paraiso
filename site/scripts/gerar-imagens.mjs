/**
 * Gera as versões otimizadas das fotos do site a partir de `imagens-originais/`.
 *
 *   npm run imagens -w site
 *
 * Por que um script e não o pipeline de imagens do Astro: o resultado é um arquivo
 * estático, versionado e previsível, sem processamento de imagem no build do site.
 * As saídas ficam em `public/img/` e são commitadas.
 *
 * Só reduz (nunca amplia) e grava SEM metadados (sharp não copia EXIF por padrão):
 * foto de celular costuma carregar GPS, e o endereço exato não pode ficar público (RN8).
 */
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const ORIGINAIS = fileURLToPath(new URL("../imagens-originais/", import.meta.url));
const SAIDA = fileURLToPath(new URL("../public/img/", import.meta.url));

/** Larguras do `srcset`. A original tem 1200 px, então 1200 é o teto. */
const LARGURAS = [480, 720, 960, 1200];
const QUALIDADE_WEBP = 58;
/** 0 a 6: mais esforço = arquivo menor, build mais lento (roda só quando a foto muda). */
const ESFORCO_WEBP = 6;

/**
 * Recorte horizontal (4:3) para o celular, onde o hero é largo e baixo: da copa das
 * árvores ao início do caminho, com a casa no meio. A original é 1200x1600 e a casa
 * fica a cerca de 47% da altura, então o recorte começa em y = 300.
 */
const RECORTE_PAISAGEM = { left: 0, top: 300, width: 1200, height: 900 };

const VERSOES = [
  { prefixo: "entrada-retrato", recorte: undefined },
  { prefixo: "entrada-paisagem", recorte: RECORTE_PAISAGEM },
];

await mkdir(SAIDA, { recursive: true });

for (const { prefixo, recorte } of VERSOES) {
  for (const largura of LARGURAS) {
    const nome = `${prefixo}-${String(largura)}.webp`;
    let imagem = sharp(`${ORIGINAIS}entrada-da-fazenda.jpeg`).rotate(); // respeita a orientação gravada
    if (recorte !== undefined) imagem = imagem.extract(recorte);
    const info = await imagem
      .resize({ width: largura, withoutEnlargement: true })
      .webp({ quality: QUALIDADE_WEBP, effort: ESFORCO_WEBP, smartSubsample: true })
      .toFile(`${SAIDA}${nome}`);
    console.log(`${nome}  ${String(info.width)}x${String(info.height)}  ${String(Math.round(info.size / 1024))} KB`);
  }
}
