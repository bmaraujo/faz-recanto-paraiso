/** Apoio dos testes de tela do backoffice: sessão falsa, rede falsa e atalhos para mexer na tela. */
import { vi } from "vitest";

export const CONFIG = { dominioLogin: "recanto-paraiso-dev.auth.sa-east-1.amazoncognito.com", clientId: "cliente123abc" };

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(payload)}.x`;
}

export function guardarSessaoDeAdmin(): void {
  sessionStorage.setItem(
    "recanto.admin.tokens",
    JSON.stringify({
      acesso: jwt({ "cognito:groups": ["admin"] }),
      identidade: jwt({ email: "dono@exemplo.test" }),
      expiraEm: Date.now() + 3_600_000,
    }),
  );
}

export const json = (corpo: unknown, status = 200): Response => new Response(JSON.stringify(corpo), { status });

export const erroDeApi = (status: number, erro: string, mensagem: string, detalhes: Record<string, unknown> = {}): Response =>
  json({ erro, mensagem, detalhes }, status);

export interface ChamadaDeRede {
  metodo: string;
  caminho: string;
  corpo: unknown;
}

type Resposta = Response | Promise<Response>;
export type Rota = (chamada: ChamadaDeRede) => Resposta | undefined;

/** Responde a config do login e deixa cada teste dizer como a API responde; guarda o que foi chamado. */
export function simularRede(rotas: Rota[]): ChamadaDeRede[] {
  const chamadas: ChamadaDeRede[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const caminho = String(entrada);
      if (caminho === "/admin/config.json") return json(CONFIG);
      const chamada: ChamadaDeRede = {
        metodo: init?.method ?? "GET",
        caminho,
        corpo: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
      };
      chamadas.push(chamada);
      for (const rota of rotas) {
        const resposta = rota(chamada);
        if (resposta !== undefined) return resposta;
      }
      return json({ erro: "NAO_ENCONTRADO", mensagem: "sem rota no teste", detalhes: {} }, 404);
    }),
  );
  return chamadas;
}

export async function esperar(condicao: () => boolean, descricao: () => string): Promise<void> {
  const limite = Date.now() + 2000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`Não chegou ao estado esperado. ${descricao()}`);
    await new Promise((resolver) => setTimeout(resolver, 10));
  }
}

/** Escreve em um campo como o navegador faz: muda o valor e avisa com o evento `input`. */
export function digitar(id: string, valor: string): void {
  const campo = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (campo === null) throw new Error(`Não há campo #${id}`);
  campo.value = valor;
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}

export function marcar(id: string, marcado: boolean): void {
  const campo = document.getElementById(id) as HTMLInputElement | null;
  if (campo === null) throw new Error(`Não há campo #${id}`);
  campo.checked = marcado;
  campo.dispatchEvent(new Event("change", { bubbles: true }));
}

/** O botão cujo texto começa com `texto` (o resto pode ser o aviso escondido para leitor de tela). */
export function botao(raiz: HTMLElement, texto: string): HTMLButtonElement {
  const achado = [...raiz.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim().startsWith(texto));
  if (achado === undefined) throw new Error(`Não há botão "${texto}". Botões: ${[...raiz.querySelectorAll("button")].map((b) => b.textContent?.trim()).join(" | ")}`);
  return achado;
}

/** Deixa a tela se redesenhar com o que acabou de ser digitado (o Preact agrupa as atualizações). */
export const assentar = (): Promise<void> => new Promise((resolver) => setTimeout(resolver, 20));
