# Roadmap

## 0.1 — protótipo funcional

- Desktop Windows, shadcn/ui, logo original e interface pt-BR escura.
- Projetos locais, arquivos e Monaco.
- SQLite, kanban, calendário e histórico.
- Codex App Server e Gemini ACP; worktrees paralelos e permissões.
- Aba GitHub com PRs reais via gh, branches locais, commits e sincronização Git explícita; pacote portátil Windows.

## Próximas entregas

1. Revisar a experiência com uso real: navegação entre tarefa, execução e worktree; histórico extenso; gerenciamento e limpeza explícita de ambientes.
2. Ampliar testes de compatibilidade com versões autenticadas de Gemini e Codex, incluindo solicitações de input e ferramentas adicionais. Adicionar Claude Code como novo adaptador.
3. Ampliar GitHub: login integrado, checks/diffs, branches remotas e forks; validar fluxos autenticados. A primeira integração via sessão do gh está descrita em [GitHub](github.md).
4. Navegador embutido isolado, controle por ferramentas e políticas de acesso; pesquisar a integração antes de implementar.
5. Tools/MCP e skills específicas do TeraByte para os agentes operarem tarefas e resultados.
6. LSP, busca no conteúdo, terminal e revisão/integração de branches.
7. Portabilidade, instaladores assinados e atualização automática.

Antes de publicar: escolher licença open source, políticas de contribuição e marca, e revisar o empacotamento das dependências e suas atribuições. Monetização permanece uma possibilidade futura, sem código ou decisões comerciais embutidos nesta entrega.
