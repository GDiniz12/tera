# Skills de desenvolvimento

Instaladas localmente em `.agents/skills`, com seus arquivos de referência. Não são ferramentas do aplicativo e não são injetadas nos projetos abertos pelo usuário.

| Skill                       | Origem                                                                            | Revisão instalada                          | Licença declarada                                              |
| --------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| shadcn                      | https://github.com/shadcn-ui/ui/tree/main/skills/shadcn                           | `b19754fa65a9b47d361d1c4c3d4167505fdaf41c` | MIT; licença upstream incluída                                 |
| vercel-react-best-practices | https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices | `18e8440f8e9eebe072fe1617bf19af957e942a97` | MIT, declarada no frontmatter do SKILL.md e no README upstream |

Seleção: fontes oficiais e adequação ao renderer React e à regra obrigatória do shadcn/ui. Conteúdo principal inspecionado antes da cópia. Comandos de shell das skills não são executados automaticamente pelo aplicativo. A skill React também contém regras de Next.js/RSC que não se aplicam ao desktop.

A CLI shadcn inicializou o projeto com `pnpm dlx shadcn@latest init -t vite --base radix --preset nova`. Componentes foram obtidos pela CLI oficial; o resultado está versionado no repositório. Use `pnpm exec shadcn add <componente>` para novas composições, seguindo `AGENTS.md`.

Para atualizar skills, revisar a nova revisão e seus arquivos antes de substituir a cópia local, preservando atribuições e atualizando esta tabela. Não instalar globalmente.
