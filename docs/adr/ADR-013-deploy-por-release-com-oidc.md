# ADR-013 — Deploy por release, com OIDC e uma role por stage

| | |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-23 |
| **Origem** | O [ADR-009](./ADR-009-conteudo-no-banco-com-publicacao.md) previa um pipeline do GitHub Actions; o [ADR-012](./ADR-012-site-consome-api-viva.md) tirou o rebuild por publicação. Sobrou o deploy do código. |

## Contexto

O deploy era feito à mão (`cdk deploy` + `npm run publicar`). Queremos que publicar uma release
no GitHub faça o deploy. O repositório é **público**: qualquer pessoa lê o workflow e pode abrir PR
de fork. Se a confiança da role for frouxa, terceiros chegam à conta AWS.

## Decisão

- **OIDC**, sem chave AWS guardada no GitHub.
- **Uma role por stage**, confiando em `sub` exato do *Environment* do GitHub
  (`repo:<dono>/<repo>:environment:<stage>`). `dev` sem aprovação; `prod` com aprovação manual.
- A role **não** é administradora: só assume as roles do bootstrap do CDK e publica o site.
- A stack `cicd` é implantada **à mão**, nunca pelo workflow.
- O provedor OIDC do GitHub já existe na conta (a AWS permite um por URL): é **importado**.
- Um workflow de **CI** separado roda nos PRs **sem nenhuma credencial**.

## Alternativas descartadas

- **Chave de acesso (`AWS_ACCESS_KEY_ID`) nos secrets:** vaza e não expira.
- **`sub` por repositório (`repo:<dono>/<repo>:*`):** qualquer branch, PR ou fork do próprio
  repositório assumiria a role; o Environment é o que carrega a aprovação.
- **Uma role única para `dev` e `prod`:** um deploy de `dev` não pode alcançar `prod`.
- **Permissions boundary na role:** não restringe o que o CloudFormation faz pela role de execução do
  bootstrap, então daria falsa sensação de segurança.

## Consequências

- Risco residual (ver [CI/CD](../03-tecnico/12-infraestrutura-cdk.md#cicd)): quem dispara o workflow
  tem, na prática, o poder da role de execução do CloudFormation. A defesa é controlar **quem** dispara.
- `cdk deploy --require-approval never`: não há terminal no CI; o freio é o Environment.
- Custo: nenhum (OIDC e IAM são gratuitos; Actions é ilimitado em repositório público).
