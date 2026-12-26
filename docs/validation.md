# Validação da entrega 0.1.0

Ambiente: Windows x64, Node 22.14.0, pnpm 11.25.0, Git 2.49.0.windows.1, Electron 45.8.0, TypeScript 6.0.3. Versões reproduzíveis no `pnpm-lock.yaml`.

## Verificações automatizadas

- `pnpm typecheck`: sem erros.
- `pnpm lint`: sem erros; componentes upstream e skills vendorizadas excluídos da regra autoral.
- `pnpm test`: 10 testes, 3 arquivos. Caminhos/symlinks, conflito de revisões, binários, busca, SQLite/reabertura, validação de inputs, worktrees paralelos, negociação dos provedores, seleção de modelo, aprovação/negação, cancelamento e retomada.
- `pnpm build`: renderer, main e preload gerados.
- `pnpm test:desktop`: Electron real com perfil isolado. Abre projetos e áreas em abas internas, preserva rascunhos e verifica seletores independentes e fechamento seguro sem erros no renderer. Os testes de protocolo e persistência permanecem em `pnpm test`.

Os testes de protocolo usam processos locais determinísticos. Eles verificam o comportamento do cliente, mas não substituem a compatibilidade com contas e versões reais.

## CLIs reais

**Codex 0.178.0-alpha.5:** executável existente detectado, autenticado via ChatGPT. App Server conectado, 9 modelos anunciados, sessão criada, mensagem enviada e resposta `TERABYTE_OK` recebida, turno concluído. O teste não solicitou comandos nem alterações de arquivos. Não representa validação de todas as ferramentas ou policies da conta.

**Gemini CLI 0.74.0:** obtido pelo cache de `pnpm dlx`, sem instalação global e sem alterar o PATH do usuário. `--acp` anunciado; negociação real iniciada. A criação da sessão foi recusada com `Gemini API key is missing or not configured.` Portanto, a conversa autenticada Gemini **não foi validada neste ambiente**. É necessário instalar/configurar e autenticar a CLI no terminal antes do uso. O adaptador Gemini passou nos testes controlados.

## Empacotamento

Executável portátil gerado em `release/TeraByte-0.1.0-x64.exe`; aplicação extraída em `release/win-unpacked`. O comando `pnpm test:package` valida inicialização, preload isolado, SQLite e configurações no aplicativo empacotado.

`pnpm test:package` passou no pacote Windows gerado, sem erros de renderer. O modo `pnpm dev` também foi exercitado com o teste `tests/dev-smoke.ts`: carregamento React, IPC e configurações passaram sem erros. A porta de depuração foi usada somente na instância de teste, encerrada ao final.

O pacote é um protótipo sem assinatura de distribuição. Não foi publicado, não contém autenticação Gemini e não inclui CLIs dos provedores. A imagem de marca original e as atribuições das principais bibliotecas visuais acompanham os recursos.

## Limites conhecidos

- Windows é a plataforma exercitada. macOS/Linux ainda não foram empacotados ou testados.
- A área Projeto é uma reserva visual para gestão; navegador e terminal integrado não estão implementados. A aba GitHub está implementada; testes autenticados remotos ainda estão pendentes.
- O modelo inicial é o padrão da CLI; outro modelo anunciado pode ser escolhido na aba Sessão após conexão e fora de um turno ativo.
- Codex suporta nesta versão os prompts de aprovação de comandos e arquivos. Requests adicionais não implementados são recusados e registrados.
- Históricos e worktrees são preservados, mas não há limpeza automática, paginação de históricos extensos ou sincronização.
- SQLite é experimental no Node 22 usado pelos testes; o pacote executa com o runtime do Electron.

## Aba GitHub

Typecheck, lint, build e 38 testes (8 arquivos) passaram após a integração. O smoke `tests/github-smoke.ts` passou no Electron real com perfil isolado: navegação, estado sem gh, preparação de arquivo, primeiro commit e criação de branch, sem erros do renderer. Os testes de API do GitHub usam respostas controladas; nenhum PR ou push real foi efetuado. O gh não foi detectado no ambiente de teste desktop. Consulte [GitHub](github.md) para configurar e validar uma conta real. O pacote portátil anterior não foi regenerado nesta mudança.

## Navegação em abas internas

Projetos, conversas, arquivos, Tarefas, GitHub, Projeto e Configurações abrem novas abas dentro de uma única janela Electron. A barra superior permite alternar e fechar abas. Sem abas, aparece somente a ação para abrir um projeto. A aba de projeto mostra apenas o nome da pasta. Criação/edição de tarefas e preparação de execuções são formulários nas próprias abas. Confirmações e menus continuam locais à ação. Tarefas, GitHub e Projeto iniciam sem projeto selecionado; o seletor afeta somente a aba atual. A área Projeto continua sendo uma reserva visual.

O conteúdo das abas permanece montado para preservar rascunhos, arquivos e seleções ao alternar. Fechar uma aba com arquivo não salvo pede confirmação. Fechar uma aba não encerra agentes em execução; fechar o aplicativo pede confirmação se houver agentes ativos ou arquivos não salvos em qualquer aba, inclusive nas ocultas. Os observadores são compartilhados por pasta e encerrados junto com o aplicativo. As abas não são restauradas após reiniciar.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (56 testes em 11 arquivos), `pnpm build` e `pnpm test:desktop` passaram. O teste desktop usa Electron real, perfil e duas pastas temporários: verifica uma única janela nativa, múltiplas abas da mesma área, seleção independente de projetos, preservação de rascunhos de conversa/tarefa/arquivo, criação de tarefa, atualização externa de arquivo, rejeição do antigo IPC de abertura de janelas e proteção ao fechar abas/aplicativo. Nenhuma operação remota autenticada de GitHub ou IA foi executada nesta validação. O executável portátil anterior não foi regenerado.
