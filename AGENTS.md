# Tera — Instruções do Projeto para Agentes

Leia este arquivo integralmente antes de planejar ou modificar qualquer parte do repositório.
O **Tera** (repositório legado `TeraByte`) é um aplicativo desktop local-first para Windows voltado a desenvolvedores que trabalham diariamente com projetos de código, tarefas e agentes de IA.

- **Nome oficial do produto:** Tera (`dev.tera.desktop`). O nome legado `terabyte` é preservado apenas onde há compatibilidade de dados/protocolo (ex.: `%APPDATA%/terabyte`, `TERABYTE_DATA_DIR`, identificadores legados).
- **Idioma:** toda a interface do usuário (textos, labels, mensagens de erro, tooltips, placeholders) deve ser escrita em **português brasileiro (pt-BR)**. Código, tipos, nomes de arquivos, símbolos e identificadores devem ser escritos em **inglês**.

---

## 1. Propósito e Visão do Produto

O Tera existe para ser uma **central de comando local-first para desenvolvimento assistido por agentes de IA**.

- **Público-alvo:** desenvolvedores que usam agentes de coding (CLIs e modelos locais) no dia a dia e querem transparência, controle local, revisão clara de mudanças e organização por projeto/tarefa.
- **Problema que resolve:** unificar em um único workspace desktop o fluxo hoje fragmentado entre terminais, CLIs de agentes, editor de código, revisão de diffs, gestão de tarefas e Git/GitHub.
- **Diferenciais centrais:**
  - **Multi-provedor sem vendor lock-in:** integra os provedores e contas que o usuário já possui (`antigravity`, `codex`, `claude`, `opencode` e `local`), respeitando o harness nativo de cada ferramenta.
  - **Controle e transparência:** aprovações explícitas de comandos, ferramentas e edições (com visualização de diffs), perguntas estruturadas ao usuário e monitoramento de cotas quando suportado.
  - **Workspace integrado:** conversa com agentes, árvore de arquivos, editor de código (Monaco), terminal interativo integrado (`node-pty` + `xterm`), ditado/transcrição local por voz (`whisper.cpp`), anexos, quadro Kanban + Calendário de tarefas e aba Git/GitHub (via `git` e `gh`).
  - **Local-first de verdade:** dados em SQLite local, sem nuvem obrigatória, sem conta Tera e sem telemetria própria.

### O que o Tera NÃO é (Anti-escopo)

Não introduza features, abstrações ou dependências que violem estes limites sem solicitação explícita:

- **Não é uma IDE completa concorrente do VS Code:** não tenta oferecer LSP completo do workspace, marketplace de extensões ou debugger avançado nesta etapa. Monaco e xterm são motores especializados integrados ao fluxo de agentes.
- **Não é um serviço SaaS/nuvem:** não adicionar conta de usuário, autenticação proprietária, telemetria própria, cobrança ou sincronização em nuvem nesta etapa.
- **Não é um sandbox de sistema operacional:** os agentes rodam com os privilégios e políticas das CLIs e do sistema do usuário; a segurança operacional depende de validação de IPC, isolamento do renderer e aprovações explícitas na UI.
- **Não executa ações Git silenciosas ou destrutivas:** não cria worktrees automáticos e nunca faz `commit`, `merge`, `push` ou alteração de configurações globais das CLIs sem ação/confirmação explícita do usuário.

---

## 2. Stack e Mapa da Arquitetura

Stack principal: **Electron + React 19 + TypeScript + Vite (`electron-vite`) + Tailwind CSS v4 + shadcn/ui + SQLite nativo (`node:sqlite`)**, gerenciado com **pnpm**.

```text
src/
├── main/                 # Processo principal (Node.js): única camada com acesso a SO, disco, Git, SQLite e subprocessos
│   ├── index.ts          # Bootstrap Electron, janelas, ciclo de vida e handlers IPC validados
│   ├── store.ts          # Persistência SQLite (WAL, migrações versionadas via PRAGMA user_version)
│   ├── files.ts          # Árvore de arquivos, leitura/escrita segura (SHA-256), busca e watchers (chokidar)
│   ├── git.ts            # Operações Git locais, status, diffs e branches
│   ├── github.ts         # Integração GitHub real via GitHub CLI (gh) e fluxos Git explícitos
│   ├── runs.ts           # Orquestração do ciclo de vida das execuções de agentes
│   ├── terminal.ts       # Sessões de terminal PTY (node-pty) e detecção de shells no Windows
│   ├── speech.ts         # Transcrição local de áudio (whisper.cpp, modelos ggml)
│   ├── attachments.ts    # Armazenamento e resolução de anexos de conversa
│   ├── secrets.ts        # SecretStore usando safeStorage do Electron + fallback TERA_LOCAL_API_KEY
│   └── providers/        # Adaptadores (adapters, claude, local, desktop), RPC, processos, modelos, cotas, diffs de aprovação, perguntas e auth
├── preload/
│   └── index.ts          # Ponte CJS isolada expondo exclusivamente a API tipada `window.tera`
├── renderer/
│   └── src/              # UI React + shadcn/ui + Monaco + xterm (sem acesso a Node.js)
└── shared/
    ├── types.ts          # Contratos de domínio, provedores, eventos, aprovações e IPC
    ├── validation.ts     # Schemas Zod usados no main para validar todos os payloads de IPC
    ├── permissions.ts    # Regras de avaliação e padrões de permissão de comandos
    ├── settings.ts       # Normalização e defaults de configurações
    └── diff.ts           # Utilitários de diff compartilhados
```

Documentação de apoio em `docs/` (consulte antes de mexer nos domínios correspondentes):
- `docs/architecture.md` — visão de processos, dados e protocolos.
- `docs/github.md` — conexão, fluxos e limites da integração com GitHub (`gh`).
- `docs/provider-quotas.md` — funcionamento e limites da leitura de cotas.
- `docs/skills.md` — origem e revisão das skills locais em `.agents/skills`.
- `docs/validation.md` — resultados de validação e limites observados.
- `docs/roadmap.md` — direção planejada do produto.

---

## 3. Design System e Interface (Obrigatório)

**Nada, absolutamente nada de design deve ser criado sem ter como base componentes do `shadcn/ui`.**

- Componha componentes oficiais do `shadcn/ui` (preset Radix Nova), seus tokens semânticos, variantes e padrões. **Não crie um design system paralelo** nem invente paletas ou estilos ad-hoc fora dos tokens.
- Tema **escuro neutro** como padrão visual.
- **Monaco** é o motor especializado de código e **xterm** é o motor especializado de terminal; todos os painéis, barras, modais, menus e controles ao redor deles devem seguir `shadcn/ui`.
- A identidade visual original é preservada em `resources/brand` (não substituir nem descartar `tera-original.png` e ícones oficiais sem solicitação explícita).
- Antes de criar ou alterar UI React, siga as skills locais em `.agents/skills/shadcn` e `.agents/skills/vercel-react-best-practices` (ignorando regras exclusivas de servidor Next.js, que não se aplicam ao renderer Electron).

---

## 4. Segurança, Provedores e Git/GitHub

### Isolamento e Fronteira de Confiança
- **Renderer isolado:** sem Node.js, `contextIsolation: true`, `sandbox: true`. Monaco e assets devem ser carregados do próprio pacote, sem dependência de CDN.
- **IPC estrito:** `preload` expõe somente canais tipados em `window.tera`; todo argumento de IPC deve ser validado no `main` com Zod (`src/shared/validation.ts`).
- **Acesso a arquivos:** o renderer não arbitra caminhos absolutos fora do projeto. O `main` resolve a raiz do projeto, bloqueia path traversal, acesso a `.git` e symlinks externos.
- **Sem interpolação de shell:** nunca interpole prompts, nomes de arquivos, branches ou caminhos em comandos de shell. Inicie processos diretamente com lista de argumentos (`execFile` / `spawn` sem shell).

### Segredos e Credenciais
- **Nunca** registre tokens, chaves de API ou credenciais em logs, eventos, erros ou no banco SQLite.
- Chaves gerenciadas pelo Tera (como provedor local) pertencem exclusivamente ao `SecretStore` (`src/main/secrets.ts`, via `safeStorage` do Electron ou `TERA_LOCAL_API_KEY` no ambiente). O Tera não copia tokens das CLIs externas.

### Provedores de IA e Execuções
- Provedores suportados no código: `antigravity`, `codex`, `claude`, `opencode` e `local`.
- **Execução direta no projeto:** cada execução atua diretamente no diretório do projeto (sem criar worktrees).
- **Preservação do harness:** instruções da plataforma são complementares; não sobrescreva o system prompt nativo, instruções locais do projeto do usuário nem configurações globais de CLI.
- **Capacidades reais:** verifique dinamicamente a disponibilidade, modelos, modos de autonomia e recursos anunciados por cada provedor. Requests não suportados devem ser recusados explicitamente — nunca aprovados silenciosamente e nunca simulados como sucesso.

### Git e GitHub
- Operações reais de Git e GitHub (`src/main/git.ts`, `src/main/github.ts`) rodam no `main` com IPC validado e exigem ação/confirmação explícita do usuário (commits, branches, push, pull, PRs via `gh`).
- Agentes trabalhando neste repositório **nunca** devem executar `git commit`, `git merge`, `git push` ou descartar alterações do usuário automaticamente.

---

## 5. Persistência e Compatibilidade

- Banco local SQLite (`node:sqlite`, WAL, foreign keys ativadas) em `%APPDATA%/terabyte/terabyte.sqlite`.
  - O diretório legado `terabyte` é mantido intencionalmente para preservar projetos, tarefas e históricos existentes após a mudança de nome para **Tera**.
  - Testes isolados usam a variável `TERABYTE_DATA_DIR`.
- **Migrações versionadas:** qualquer alteração de schema deve incrementar `PRAGMA user_version` com migração segura e compatível com bancos existentes.
- **Integridade de edição de arquivos:** salvar no editor exige validação de revisão (SHA-256) para evitar sobrescrever mudanças externas silenciosamente; nunca descartar edições não salvas do usuário.

---

## 6. Fluxo de Desenvolvimento, Testes e Qualidade

### Comandos Principais (Windows / PowerShell)

```powershell
pnpm dev            # Desenvolvimento (electron-vite)
pnpm typecheck      # Verificação de tipos TypeScript (tsc --noEmit)
pnpm lint           # ESLint no repositório
pnpm format         # Prettier (src, tests, docs, *.md, *.json, *.ts)
pnpm test           # Testes unitários e de integração (Vitest)
pnpm build          # Build de produção (main, preload, renderer)
pnpm test:desktop   # Smoke test desktop com Electron real + CLIs controladas (fixtures)
pnpm test:live      # Teste manual opcional com CLI autenticada real
pnpm package:win    # Build + pacote portátil Windows x64 (release/Tera-0.1.0-x64.exe)
pnpm test:package   # Smoke test do executável empacotado
```

### Regras de Testes e Verificação
- Sempre rode validações proporcionais ao que foi alterado (no mínimo `pnpm typecheck`, `pnpm lint` e `pnpm test` em mudanças de código; `pnpm build` / `pnpm test:desktop` quando mexer em Electron, IPC, preload ou fluxos principais).
- Sempre teste **isolamento de arquivos/Git, persistência, protocolos de provedores e permissões** quando esses módulos forem alterados.
- **Qualidade real:** não escreva testes superficiais que apenas repetem a implementação ou forçam mocks irreais.
- **Honestidade na validação:** documente limitações encontradas, declare explicitamente o que foi e o que não foi executado e sempre distinga **testes controlados (fixtures)** de **testes autenticados reais (`test:live`)**.

### Conduta e Versionamento
- Trabalhe estritamente no escopo solicitado e preserve alterações pré-existentes no workspace.
- Ao alterar arquitetura, contratos IPC, provedores ou fluxos críticos, mantenha `AGENTS.md` e os documentos relevantes em `docs/` sincronizados.
- Versão atual: **0.1.0 (SemVer)**. O pacote permanece privado (`UNLICENSED`) enquanto a licença pública não for definida — não publicar nem configurar distribuição/atualização automática antes dessa definição.
