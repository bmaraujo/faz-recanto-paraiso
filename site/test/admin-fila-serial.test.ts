import { describe, expect, it } from "vitest";

import { FilaSerial } from "../src/lib/admin/filaSerial";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("FilaSerial", () => {
  it("nunca roda duas tarefas ao mesmo tempo, e na ordem em que chegaram", async () => {
    const fila = new FilaSerial();
    const log: string[] = [];
    let simultaneas = 0;
    let maximo = 0;
    const tarefa = (nome: string, ms: number) => () =>
      (async () => {
        simultaneas += 1;
        maximo = Math.max(maximo, simultaneas);
        log.push(`inicio ${nome}`);
        await esperar(ms);
        log.push(`fim ${nome}`);
        simultaneas -= 1;
        return nome;
      })();

    const resultados = await Promise.all([fila.executar(tarefa("a", 20)), fila.executar(tarefa("b", 1)), fila.executar(tarefa("c", 1))]);

    expect(resultados).toEqual(["a", "b", "c"]);
    expect(maximo).toBe(1);
    expect(log).toEqual(["inicio a", "fim a", "inicio b", "fim b", "inicio c", "fim c"]);
  });

  it("uma tarefa que falha não trava a fila, e o erro chega a quem a pediu", async () => {
    const fila = new FilaSerial();
    const falha = fila.executar(() => Promise.reject(new Error("falhou")));
    const seguinte = fila.executar(() => Promise.resolve("ok"));
    await expect(falha).rejects.toThrow("falhou");
    await expect(seguinte).resolves.toBe("ok");
  });
});
