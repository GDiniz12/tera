# Tera

Workspace desktop local para **projetos, tarefas, código e agentes de IA**. Protótipo funcional 0.1.0, Windows primeiro, interface em português brasileiro.

## Executar

Requisitos: Node.js 22.14+ (recomendado LTS atual), pnpm 11.25, Git e Windows x64.

```powershell
pnpm install
pnpm dev
```

Para gerar o executável portátil:

```powershell
pnpm package:win
```

Saída: `release/Tera-0.1.0-x64.exe`. O protótipo não possui assinatura de distribuição. Não há publicação nem atualização automática.

## Primeiro uso

1. Abra uma pasta em **Projetos**. O projeto abre na conversa, com a árvore de arquivos à esquerda. Clique num arquivo para abrir o código à direita; salve com Ctrl+S.
2. Em **Tarefas**, alterne entre **Quadro** e **Calendário**. As duas visualizações usam as mesmas tarefas e prazos.
3. Instale e autentique Codex e/ou Gemini CLI no terminal, seguindo suas documentações oficiais. Em **Configurações**, veja as CLIs detectadas; use o caminho personalizado apenas se a detecção falhar.
4. Para executar agentes, a pasta precisa ser um repositório Git com ao menos um commit. A aplicação não inicializa nem commita seus arquivos silenciosamente.
5. Inicie uma execução, escolha provedor e autonomia. Cada execução terá branch/worktree próprios. Alterações não commitadas na pasta original não serão copiadas.
6. Revise conversa, permissões e alterações. Em **Sessão**, escolha um modelo anunciado pela CLI para os próximos turnos, quando o agente estiver ocioso. A primeira mensagem usa o modelo padrão da CLI.
7. Abra o código da execução ou revele o worktree no Explorer. Integre as mudanças manualmente pelo Git. Worktrees não são apagados ao cancelar ou fechar.

Documentação dos provedores: [Codex App Server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md), [Gemini ACP](https://geminicli.com/docs/cli/acp-mode/).

## O que funciona e o que é demonstração

Árvore de arquivos, editor, conversa, tarefas, calendário, banco local, adaptadores CLI e permissões são funcionais. A área **Projeto** é uma reserva visual para futura gestão. A aba **GitHub** oferece PRs via GitHub CLI, branches locais, preparação de arquivos, commits e sincronização Git explícita. Veja [conexão, fluxos e limites do GitHub](docs/github.md). Navegador, terminal interativo, LSP do projeto, extensões VSCode e sincronização de dados do aplicativo estão fora desta versão.

O renderer não acessa Node.js. Os agentes usam os privilégios e policies das CLIs. Um worktree separa arquivos, mas **não é um sandbox de segurança**. O modo autônomo é selecionado explicitamente por sessão.

Dados persistem em `%APPDATA%/terabyte`, incluindo `terabyte.sqlite`. O caminho legado é mantido para preservar projetos e conversas existentes após a mudança de nome. `TERABYTE_DATA_DIR` permite usar outro perfil em testes. O aplicativo não copia tokens das CLIs; histórico pode conter código e resultados de ferramentas.

## Verificar

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:desktop
```

O teste desktop usa Electron real, perfil isolado e processos de CLI controlados. Não chama modelos pagos. Testes autenticados são separados e opcionais:

```powershell
pnpm test:live codex
pnpm test:live gemini "C:/caminho/absoluto/gemini.cmd"
```

Eles enviam uma mensagem curta à CLI autenticada, sem solicitar ferramentas. Consulte [validação](docs/validation.md) para resultados e limitações observadas.

## Desenvolvimento

Leia [AGENTS.md](AGENTS.md). Toda UI é baseada em componentes oficiais do **shadcn/ui**, preset Radix Nova com tokens neutros. A imagem original fornecida está preservada em `resources/brand/tera-original.png`.

[Arquitetura](docs/architecture.md) · [Skills locais e revisões](docs/skills.md) · [Roadmap](docs/roadmap.md)

Licença pública ainda não definida. O pacote está privado e marcado como `UNLICENSED` até essa decisão; as atribuições de dependências e skills permanecem sob suas licenças próprias.
