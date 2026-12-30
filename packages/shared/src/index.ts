// Ponto único de entrada do pacote. Imports sem extensão: o consumo é sempre por
// bundler (esbuild no backend, Vite/Astro no site, Vitest nos testes).
export * from "./dominio/datas";
export * from "./dominio/precos";
export * from "./dominio/disponibilidade";
export * from "./dominio/contato";
export * from "./dominio/whatsapp";
export * from "./dominio/casas";
export * from "./dominio/configGeral";
export * from "./dominio/formato";
export * from "./dominio/vitrine";
export * from "./dominio/precosPublicos";
export * from "./dominio/reservaManual";
export * from "./comodidades";
export * from "./schemas/comum";
export * from "./schemas/precos";
export * from "./schemas/cotacao";
export * from "./schemas/disponibilidade";
export * from "./schemas/casa";
export * from "./schemas/bloqueio";
export * from "./schemas/solicitacao";
export * from "./schemas/reservaAdmin";
export * from "./schemas/reservaManual";
export * from "./schemas/configGeral";
