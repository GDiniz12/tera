# Arquitetura — 0.1.0

## Processos e confiança

O processo main controla SQLite (`node:sqlite`), arquivos, watchers, Git e subprocessos CLI. O renderer usa React/shadcn/ui e Monaco carregado do próprio pacote, sem CDN. O preload CJS expõe `window.tera` em contexto isolado. Sandbox do renderer e validação de origem/frame de IPC ficam habilitados.

`src/shared/types.ts` define operações, dados e eventos. `validation.ts` valida todos os argumentos no main com Zod. O cliente não fornece caminhos absolutos para operações de arquivos: identifica um projeto e opcionalmente uma execução registrada. O main resolve a raiz e bloqueia traversal, `.git` e links externos. O sistema local do usuário e as CLIs continuam sendo partes confiáveis: não existe sandbox próprio para comandos das CLIs.

## Dados

Banco `terabyte.sqlite` em `app.getPath('userData')`, com WAL e migração versionada (`PRAGMA user_version=2`). Projetos, tarefas, bots, logs de rotina e execuções usam IDs UUID; eventos são ordenados e mensagens em streaming atualizam a mesma linha. Preferências guardam somente caminhos das CLIs. Credenciais não são copiadas pelo Tera. Conversas e saídas de ferramentas podem conter dados sensíveis do projeto.

## Bots proativos e agendador (Cron)

Cada bot pertence a um projeto específico (com suporte a clonagem entre projetos) e pode definir identidade, instruções complementares, memória persistente (armazenada no SQLite, sem gravar arquivos no repositório do usuário), provedor/modelo/autonomia próprios, modo de histórico (`isolated` ou `continuous`), avatar SVG animado (núcleo TypeScript/SVG portado de `jeremy-prt/bloub`, licença MIT) e múltiplas rotinas agendadas com expressões cron de 5 campos no fuso horário local.

O `BotManager` (`src/main/bots.ts`) executa o agendador no processo `main` enquanto o aplicativo estiver aberto (sem catch-up automático de horários perdidos enquanto fechado). Um mesmo bot nunca sobrepõe execuções: se já estiver ativo quando um cron disparar, o disparo é ignorado e registrado em `bot_logs`; bots distintos podem rodar em paralelo. Ao concluir uma execução, blocos `<tera-bot-memory>...</tera-bot-memory>` na resposta final atualizam a memória persistente do bot. Exclusão de bot remove em cascata o bot, sua memória, seus logs e suas execuções.

Ao abrir o aplicativo, sessões marcadas como iniciando, executando ou aguardando aprovação tornam-se interrompidas. Nenhum comando é reexecutado automaticamente. Fechar o aplicativo encerra árvores de processos e conserva o histórico. A interface pergunta antes de fechar se houver arquivos não salvos ou execuções ativas.

## Git e arquivos

Cada execução atua diretamente no diretório do projeto (`project.path`), permitindo trabalhar inclusive em pastas sem repositório Git inicializado ou sem commits. Quando houver Git, o Tera registra o commit inicial e a branch atual para exibir o diff do projeto na aba Alterações. Não há commit, merge ou push automáticos. Revise os diffs e integre manualmente pelo Git. Execuções legadas com caminho de worktree antigo são migradas para o diretório do projeto ao serem retomadas.

O editor permite texto UTF-8 até 2 MB. Salvar compara SHA-256 da revisão lida e serializa gravações do aplicativo por arquivo. Mudanças externas recarregam abas limpas; abas sujas mantêm as edições e exibem conflito. Essa checagem não equivale a um bloqueio exclusivo contra outros processos. O explorador omite `.git` e symlinks; busca limita o resultado a 200 arquivos e não percorre dependências/builds. Watchers têm profundidade máxima 15.

## Provedores

- Codex: `app-server` via JSON-RPC/stdio, initialize → model/list → thread/start ou thread/resume → turn/start. Aprovações de comandos e arquivos são encaminhadas à UI. Requests não suportados são recusados, nunca aprovados implicitamente. Mensagens de raciocínio privado não são coletadas.
- Gemini CLI: `--acp`, negociação de protocolo 1, session/new ou session/load, modos anunciados pelo servidor, session/prompt e session/request_permission. Leitura/escrita e terminal via proxy ACP não são anunciados; o harness nativo executa suas ferramentas. Retomada exige loadSession anunciado.
- Modelo inicial: padrão da CLI. Após conexão, a aba Sessão lista modelos anunciados e permite escolher o modelo dos próximos turnos enquanto o agente está ocioso.
- Autonomia com aprovações: Codex workspace-write/on-request; Gemini default. Autônoma: Codex danger-full-access/never; Gemini yolo/auto-approve apenas quando anunciado. O aplicativo não altera configurações globais para conceder permissões.
- Windows: executáveis são iniciados sem shell. Shims npm/pnpm conhecidos são resolvidos pelo `bin` do pacote, executado com Node do PATH. Prompts nunca são argumentos de shell.

Instruções de plataforma são complementares: developerInstructions no Codex e contexto explícito no prompt Gemini. Não substituem o system prompt nativo nem gravam instruções nos projetos dos usuários. Tools/MCP e skills próprias da plataforma ainda não são distribuídos aos agentes.

## Limites do protótipo

Não há LSP do workspace, terminal interativo, extensões VSCode, merge visual, navegador, sincronização de dados ou telemetria própria. O editor oferece os recursos locais do Monaco, não equivalência ao VSCode. A aba GitHub usa Git e gh no main, com IPC validado e confirmação explícita para commits, branches, push, pull e criação real de PR em rascunho. Consulte [GitHub](github.md) para autenticação, proteções e limites.

A aplicação verifica presença e suporte ao protocolo pelas CLIs, mas a autenticação só é confirmada ao conectar a sessão. Modelos, extensões, policies e ferramentas efetivamente disponíveis dependem da CLI e da conta do usuário. Nenhuma chave API é criada automaticamente.
