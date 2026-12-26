# TeraByte — instruções do projeto

Leia este arquivo antes de modificar o projeto. TeraByte é um desktop local-first para projetos, tarefas e agentes de coding. Idioma da interface: pt-BR; identificadores: inglês.

## Design obrigatório

**Nada, absolutamente nada de design deve ser criado sem ter como base componentes do shadcn/ui.** Componha componentes oficiais, seus tokens semânticos, variantes e padrões. Não crie um design system paralelo. Monaco é o motor especializado de código; seus painéis e controles seguem shadcn/ui. Tema escuro neutro. A logo original é preservada em `resources/brand`.

## Arquitetura e segurança

- Electron + React + TypeScript + Vite; pnpm. Renderer sem Node.js, contextIsolation habilitado, sandbox habilitado.
- Arquivos, Git, banco SQLite e processos CLI pertencem ao main. Preload expõe somente IPC tipado com validação no main.
- Nunca interpolar prompts ou caminhos em comandos de shell. Nunca incluir credenciais em logs ou no banco.
- Cada execução de IA atua diretamente no diretório do projeto (sem criar worktrees). Não fazer commit, merge ou push automaticamente.
- Preservar o harness e as instruções do projeto do usuário. Não sobrescrever configurações globais de CLI.
- Capacidades dos provedores são verificadas; não simular sucesso de integrações reais. PRs são demonstração claramente sinalizada.
- Dados locais e migrações versionadas. Não adicionar conta, telemetria própria, cobrança ou sync nesta etapa.

## Fluxo de desenvolvimento

- Skills locais em `.agents/skills`; origens em `docs/skills.md`. Use shadcn para UI e React best practices para React. Regras específicas de servidor Next.js não se aplicam ao renderer.
- `pnpm dev`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm package:win`.
- Testar isolamento de arquivos/Git, persistência, protocolos e permissões quando alterados. Não introduzir testes que apenas repetem implementação.
- Não descartar edições do usuário. Mudanças externas exigem verificação da revisão antes de salvar.
- Documentar limitações e distinguir testes controlados de testes autenticados reais.
- Versão inicial 0.1.0, SemVer. Licença pública pendente; não publicar antes dessa definição.
