/**
 * O formulário de casa sem tela: conversão do que o admin digita, validação (a mesma do servidor,
 * em português), em qual aba cada erro aparece e a sugestão de slug (UC-A02).
 */
import type { Casa } from "@recanto/shared";
import { describe, expect, it } from "vitest";

import {
  abaDoCampo,
  abasComErro,
  errosDoServidor,
  formularioDaCasa,
  formularioVazio,
  montarCorpo,
  sugerirSlugLivre,
  validarFormulario,
  type FormularioCasa,
} from "../src/lib/admin/formularioCasa";

function formularioValido(): FormularioCasa {
  return {
    ...formularioVazio(),
    nome: "Casa do Lago",
    slug: "casa-do-lago",
    resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
    descricao: "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para toda a família.",
    ordem: "10",
    capacidadeMaxima: "8",
    hospedesInclusos: "6",
    quartos: "3",
    banheiros: "2",
    enderecoPublico: "Zona rural, Município X - UF",
  };
}

function erros(form: FormularioCasa): Record<string, string> {
  const resultado = validarFormulario(form);
  if (resultado.ok) throw new Error("Esperava erros, mas o formulário é válido.");
  return resultado.erros;
}

describe("validarFormulario", () => {
  it("um formulário completo vira a entrada da API, com números de verdade", () => {
    const resultado = validarFormulario(formularioValido());
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.entrada).toMatchObject({ nome: "Casa do Lago", ordem: 10, capacidadeMaxima: 8, hospedesInclusos: 6, quartos: 3 });
    expect(resultado.entrada.localizacao).toEqual({ enderecoPublico: "Zona rural, Município X - UF" });
  });

  it("formulário em branco aponta cada campo obrigatório, em português", () => {
    const e = erros(formularioVazio());
    expect(e["nome"]).toBe("Use pelo menos 3 caracteres.");
    expect(e["slug"]).toBeDefined();
    expect(e["resumo"]).toBe("Use pelo menos 20 caracteres.");
    expect(e["descricao"]).toBe("Use pelo menos 50 caracteres.");
    expect(e["capacidadeMaxima"]).toBe("Informe um número.");
    expect(e["localizacao.enderecoPublico"]).toBe("Preencha este campo.");
    for (const mensagem of Object.values(e)) expect(mensagem).not.toMatch(/Invalid|Too small|Too big|expected/i);
  });

  it("espaços em volta não contam como conteúdo", () => {
    expect(erros({ ...formularioValido(), nome: "   ab   " })["nome"]).toBe("Use pelo menos 3 caracteres.");
  });

  it("texto longo demais e número fora da faixa", () => {
    const e = erros({ ...formularioValido(), nome: "x".repeat(81), capacidadeMaxima: "51", quartos: "-1" });
    expect(e["nome"]).toBe("Use no máximo 80 caracteres.");
    expect(e["capacidadeMaxima"]).toBe("O valor máximo é 50.");
    expect(e["quartos"]).toBe("O valor mínimo é 0.");
  });

  it("número com casas decimais onde se espera inteiro, e texto onde se espera número", () => {
    const e = erros({ ...formularioValido(), quartos: "2,5", banheiros: "dois" });
    expect(e["quartos"]).toBe("Use um número inteiro, sem casas decimais.");
    expect(e["banheiros"]).toBe("Informe um número.");
  });

  it("slug fora do formato usa o texto do próprio schema", () => {
    expect(erros({ ...formularioValido(), slug: "Casa Do Lago!" })["slug"]).toContain("letras minúsculas");
  });

  it("RN8: hóspedes inclusos acima da capacidade é apontado junto com os outros erros", () => {
    // Com outro campo inválido o zod não chegaria a avaliar a regra que cruza os dois campos.
    const e = erros({ ...formularioValido(), hospedesInclusos: "10", nome: "" });
    expect(e["hospedesInclusos"]).toBe("Os hóspedes inclusos não podem passar da capacidade máxima da casa.");
    expect(e["nome"]).toBeDefined();
  });

  it("comodidades e camas: o erro aponta a linha e o campo", () => {
    const e = erros({
      ...formularioValido(),
      camas: [{ tipo: "CASAL", quantidade: "0", ambiente: "" }],
    });
    // `positive()`: zero não vale, e a mensagem não pode dizer que o mínimo é 0.
    expect(e["camas.0.quantidade"]).toBe("O valor precisa ser maior que 0.");
    expect(e["camas.0.ambiente"]).toBe("Preencha este campo.");
  });

  describe("mapa (entrada que vira <iframe>)", () => {
    it.each(["http://www.openstreetmap.org/export/embed.html", "https://evil.com/maps", "https://google.com/search?q=x"])(
      "recusa %s",
      (url) => {
        expect(erros({ ...formularioValido(), mapaEmbedUrl: url })["localizacao.mapaEmbedUrl"]).toBeDefined();
      },
    );

    it("texto que nem é endereço pede o endereço completo", () => {
      expect(erros({ ...formularioValido(), mapaEmbedUrl: "mapa" })["localizacao.mapaEmbedUrl"]).toBe(
        "Informe o endereço completo, começando por https://.",
      );
    });

    it.each(["https://www.openstreetmap.org/export/embed.html?bbox=1", "https://www.google.com/maps/embed?pb=1"])("aceita %s", (url) => {
      expect(validarFormulario({ ...formularioValido(), mapaEmbedUrl: url }).ok).toBe(true);
    });
  });

  it("coordenadas aceitam vírgula decimal e recusam fora da faixa", () => {
    const certo = validarFormulario({ ...formularioValido(), lat: "-21,123456", lng: "-45.5" });
    expect(certo.ok && certo.entrada.localizacao.lat).toBe(-21.123456);
    expect(certo.ok && certo.entrada.localizacao.lng).toBe(-45.5);
    const errado = erros({ ...formularioValido(), lat: "91", lng: "-181" });
    expect(errado["localizacao.lat"]).toBe("O valor máximo é 90.");
    expect(errado["localizacao.lng"]).toBe("O valor mínimo é -180.");
  });

  it("distância: referência e km validados por linha", () => {
    const e = erros({ ...formularioValido(), distancias: [{ referencia: "", km: "10000" }] });
    expect(e["localizacao.distancias.0.referencia"]).toBe("Preencha este campo.");
    expect(e["localizacao.distancias.0.km"]).toBe("O valor máximo é 9999.");
  });
});

describe("montarCorpo", () => {
  it("campos opcionais vazios saem do corpo (o servidor não guarda o vazio)", () => {
    const corpo = montarCorpo({ ...formularioValido(), regras: "  ", enderecoCompleto: "", comoChegar: "" });
    expect(corpo["regras"]).toBeUndefined();
    expect(corpo["localizacao"]).toEqual({
      enderecoPublico: "Zona rural, Município X - UF",
      enderecoCompleto: undefined,
      lat: undefined,
      lng: undefined,
      mapaEmbedUrl: undefined,
      comoChegar: undefined,
      distancias: undefined,
    });
  });

  it("o status vai sempre como rascunho: quem muda status é a ação própria, que valida RN7", () => {
    expect(montarCorpo(formularioValido())["status"]).toBe("RASCUNHO");
  });
});

describe("formularioDaCasa (ida e volta)", () => {
  const casa: Casa = {
    casaId: "01HQAAAAAAAAAAAAAAAAAAAAAA",
    slug: "casa-do-lago",
    nome: "Casa do Lago",
    status: "ATIVA",
    ordem: 10,
    destaque: true,
    resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
    descricao: "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para toda a família.",
    capacidadeMaxima: 8,
    hospedesInclusos: 6,
    quartos: 3,
    banheiros: 2,
    camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
    comodidades: ["LAGO", "WIFI"],
    regras: "- Som até 22h",
    localizacao: {
      enderecoPublico: "Zona rural, Município X - UF",
      enderecoCompleto: "Estrada Y, km 12",
      lat: -21.123456,
      lng: -45.123456,
      mapaEmbedUrl: "https://www.openstreetmap.org/export/embed.html?bbox=1",
      comoChegar: "Siga pela estrada.",
      distancias: [{ referencia: "Centro", km: 12.5 }],
    },
    fotos: [],
    tokenIcal: "segredo",
    publicacaoPendente: false,
    versao: 3,
    criadoEm: "2026-10-01T10:00:00-03:00",
    atualizadoEm: "2026-10-11T18:04:00-03:00",
    atualizadoPor: "sub-1",
  };

  it("abrir e salvar sem mexer em nada envia exatamente o que a casa já tinha", () => {
    const resultado = validarFormulario(formularioDaCasa(casa));
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    const { casaId: _1, fotos: _2, tokenIcal: _3, publicacaoPendente: _4, versao: _5, criadoEm: _6, atualizadoEm: _7, atualizadoPor: _8, status: _9, ...conteudo } = casa;
    expect(resultado.entrada).toEqual({ ...conteudo, status: "RASCUNHO" });
  });

  it("não carrega o token do iCal para o formulário", () => {
    expect(JSON.stringify(formularioDaCasa(casa))).not.toContain("segredo");
  });
});

describe("abas", () => {
  it.each([
    ["nome", "identificacao"],
    ["slug", "identificacao"],
    ["descricao", "casa"],
    ["hospedesInclusos", "casa"],
    ["camas.2.quantidade", "casa"],
    ["comodidades", "comodidades"],
    ["comodidades.1", "comodidades"],
    ["regras", "regras"],
    ["localizacao.mapaEmbedUrl", "localizacao"],
    ["localizacao.distancias.0.km", "localizacao"],
    ["campoQueNaoExiste", "identificacao"],
  ])("%s fica na aba %s", (campo, aba) => {
    expect(abaDoCampo(campo)).toBe(aba);
  });

  it("lista só as abas com erro, na ordem das abas", () => {
    expect(abasComErro({ "localizacao.lat": "x", nome: "x", "camas.0.tipo": "x" })).toEqual(["identificacao", "casa", "localizacao"]);
    expect(abasComErro({})).toEqual([]);
  });
});

describe("errosDoServidor", () => {
  it("transforma a lista de campos do 400 em erros por campo", () => {
    expect(Object.keys(errosDoServidor(["nome", "localizacao.lat"]))).toEqual(["nome", "localizacao.lat"]);
  });

  it("ignora o que não é uma lista de textos", () => {
    expect(errosDoServidor(undefined)).toEqual({});
    expect(errosDoServidor("nome")).toEqual({});
    expect(errosDoServidor([1, null])).toEqual({});
  });
});

describe("sugerirSlugLivre (E1)", () => {
  it.each([
    ["casa-do-lago", "casa-do-lago-2"],
    ["casa-do-lago-2", "casa-do-lago-3"],
    ["casa-do-lago-9", "casa-do-lago-10"],
    ["casa", "casa-2"],
  ])("%s → %s", (entrada, saida) => {
    expect(sugerirSlugLivre(entrada)).toBe(saida);
  });

  it("nunca passa do limite de 60 caracteres do slug", () => {
    const longo = "a".repeat(60);
    const sugestao = sugerirSlugLivre(longo);
    expect(sugestao.length).toBeLessThanOrEqual(60);
    expect(sugestao.endsWith("-2")).toBe(true);
  });
});
