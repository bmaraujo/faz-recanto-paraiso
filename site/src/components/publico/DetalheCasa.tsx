/**
 * Ilha: detalhe de uma casa (UC-P01). O slug vem da URL `/casas/<slug>`, que o
 * servidor reescreve para o shell `/detalhe-da-casa/` (ver `lib/rotas.ts`).
 *
 * Renderiza só no navegador (`client:only`): precisa de `window.location`, e o
 * conteúdo vem da API viva. Os trechos em HTML (`descricaoHtml`, `regrasHtml`,
 * `comoChegarHtml`) chegam já sanitizados pelo servidor (markdown-it com HTML cru
 * desligado + allowlist do sanitize-html, ADR-007), por isso podem ser inseridos
 * como HTML. Nunca insira aqui um texto que não tenha passado por essa rota.
 */
import { useEffect, useMemo } from "preact/hooks";
import type { CasaPublicaDetalhe } from "@recanto/shared";

import { ErroApi, obterCasa } from "../../lib/api";
import { formatarCapacidade } from "../../lib/formato";
import { extrairSlugDoCaminho } from "../../lib/rotas";
import { definirNoindex } from "../../lib/seo";
import { contar, descreverCama, rotuloComodidade } from "../../lib/rotulos";
import { useConfigPublica } from "../../lib/useConfigPublica";
import { useRecurso, type EstadoRecurso } from "../../lib/useRecurso";
import { useContextoWhatsApp } from "../../lib/useContextoWhatsApp";
import {
  definirContextoWhatsApp,
  lerContextoWhatsApp,
  montarMensagem,
  montarUrlWhatsApp,
} from "../../lib/whatsapp";
import { Carregando, Erro } from "./Estados";
import { Galeria } from "./Galeria";
import { PrecosDaCasa } from "./PrecosDaCasa";
import { SimuladorDeEstadia } from "./SimuladorDeEstadia";

const NOME_DO_SITE = "Recanto Paraíso";

function NaoEncontrada() {
  return (
    <div class="mensagem" role="status">
      <h1>Não encontramos esta casa</h1>
      <p>O endereço pode estar errado ou a casa não está mais disponível.</p>
      <a class="botao" href="/casas">
        Ver todas as casas
      </a>
    </div>
  );
}

/** Título e descrição da aba: a página é montada no navegador, então o `<head>` é ajustado aqui. */
function usarCabecalhoDaCasa(casa: CasaPublicaDetalhe | undefined): void {
  useEffect(() => {
    if (casa === undefined) return;
    document.title = `${casa.nome} | ${NOME_DO_SITE}`;
    document.querySelector('meta[name="description"]')?.setAttribute("content", casa.resumo);
    // O simulador (filho) pode já ter registrado as datas da URL; o efeito do pai roda
    // depois do dele e não pode apagá-las.
    const atual = lerContextoWhatsApp();
    if (!(atual.tipo === "casa" && atual.nomeDaCasa === casa.nome)) {
      definirContextoWhatsApp({ tipo: "casa", nomeDaCasa: casa.nome });
    }
    return () => definirContextoWhatsApp({ tipo: "home" });
  }, [casa]);
}

function ehNaoEncontrada(estado: EstadoRecurso<CasaPublicaDetalhe>): boolean {
  return estado.situacao === "erro" && estado.erro instanceof ErroApi && estado.erro.tipo === "NAO_ENCONTRADO";
}

export function DetalheCasa() {
  const slug = useMemo(() => extrairSlugDoCaminho(window.location.pathname), []);

  const { estado, tentarNovamente } = useRecurso(
    () => (slug === undefined ? Promise.reject(new ErroApi("NAO_ENCONTRADO", 404)) : obterCasa(slug)),
    [slug],
  );
  const casa = estado.situacao === "ok" ? estado.dados : undefined;
  usarCabecalhoDaCasa(casa);

  // Casa inexistente é servida com HTTP 200 (shell); o noindex evita soft-404 no Google.
  const naoEncontrada = ehNaoEncontrada(estado);
  useEffect(() => {
    definirNoindex(document, naoEncontrada);
  }, [naoEncontrada]);

  // O número do WhatsApp só importa para o botão; falhar aqui não deve derrubar a página.
  const estadoConfig = useConfigPublica();
  const contextoWhatsApp = useContextoWhatsApp({ tipo: "home" });

  if (estado.situacao === "carregando") return <Carregando />;
  if (estado.situacao === "erro") {
    return naoEncontrada ? <NaoEncontrada /> : <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;
  }
  if (casa === undefined) return null;

  const numero = estadoConfig.situacao === "ok" ? estadoConfig.dados.whatsapp : undefined;
  const contextoDaCasa = contextoWhatsApp.tipo === "casa" ? contextoWhatsApp : { tipo: "casa" as const, nomeDaCasa: casa.nome };
  const urlWhatsApp = montarUrlWhatsApp(numero, montarMensagem(contextoDaCasa));

  return (
    <article class="detalhe">
      <div>
        <h1>{casa.nome}</h1>
        <Galeria fotos={casa.fotos} nomeDaCasa={casa.nome} />
        <ul class="fatos">
          <li>{formatarCapacidade(casa.capacidadeMaxima)}</li>
          <li>{contar(casa.quartos, "quarto", "quartos")}</li>
          <li>{contar(casa.banheiros, "banheiro", "banheiros")}</li>
        </ul>
        <p>{casa.resumo}</p>
        <div class="html-da-casa" dangerouslySetInnerHTML={{ __html: casa.descricaoHtml }} />

        {casa.comodidades.length > 0 && (
          <section aria-labelledby="titulo-comodidades">
            <h2 id="titulo-comodidades">Comodidades</h2>
            <ul class="etiquetas">
              {casa.comodidades.map((codigo) => (
                <li key={codigo}>{rotuloComodidade(codigo)}</li>
              ))}
            </ul>
          </section>
        )}

        {casa.camas.length > 0 && (
          <section aria-labelledby="titulo-camas">
            <h2 id="titulo-camas">Onde dormir</h2>
            <ul>
              {casa.camas.map((cama) => (
                <li key={`${cama.ambiente}-${cama.tipo}`}>
                  {cama.ambiente}: {descreverCama(cama.tipo, cama.quantidade)}
                </li>
              ))}
            </ul>
          </section>
        )}

        {casa.regrasHtml !== undefined && (
          <section aria-labelledby="titulo-regras">
            <h2 id="titulo-regras">Regras da casa</h2>
            <div class="html-da-casa" dangerouslySetInnerHTML={{ __html: casa.regrasHtml }} />
          </section>
        )}

        <section aria-labelledby="titulo-localizacao">
          <h2 id="titulo-localizacao">Localização</h2>
          <p>{casa.localizacao.enderecoPublico}</p>
          {casa.localizacao.comoChegarHtml !== undefined && (
            <div class="html-da-casa" dangerouslySetInnerHTML={{ __html: casa.localizacao.comoChegarHtml }} />
          )}
          {casa.localizacao.distancias.length > 0 && (
            <ul>
              {casa.localizacao.distancias.map((d) => (
                <li key={d.referencia}>
                  {d.referencia}: {d.km} km
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside>
        <SimuladorDeEstadia casa={casa} />
        <PrecosDaCasa precos={casa.precos} />
        <p>
          Check-in a partir das {casa.horarioCheckin}; check-out até as {casa.horarioCheckout}.
        </p>
        {urlWhatsApp !== undefined && (
          <a class="botao" href={urlWhatsApp} target="_blank" rel="noopener noreferrer">
            Perguntar pelo WhatsApp
          </a>
        )}
      </aside>
    </article>
  );
}
