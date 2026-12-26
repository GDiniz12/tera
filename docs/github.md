# GitHub no Tera

A aba GitHub usa o Git local para alterações e branches e o GitHub CLI para dados da conta e pull requests. Todas as chamadas passam pelo IPC validado e são executadas no main, com argumentos separados, sem shell. Não são armazenados tokens no banco, renderer ou logs do Tera.

## Conectar

1. Instale Git e [GitHub CLI](https://cli.github.com/), disponíveis no PATH, e reinicie o app.
2. No terminal, execute `gh auth login --hostname github.com --web` e siga o login oficial. O armazenamento da credencial pertence ao gh; consulte as opções de armazenamento seguro oferecidas por ele.
3. Abra a raiz de um repositório Git. Configure seu `origin` para GitHub usando HTTPS sem credenciais na URL ou SSH (`git@github.com:owner/repo.git`).
4. Na aba GitHub, clique em **Atualizar**. A conta exibida é a conta ativa que `gh api user` retorna para github.com. Troca e encerramento da sessão são feitos por `gh auth switch` e `gh auth logout` no terminal.

O login no gh e a autenticação do transporte Git são distintos. Push/fetch usam a configuração Git existente da máquina (SSH ou credential helper). O app não muda configurações globais, identidade de commit ou helpers. Erros de comandos são resumidos sem ecoar saídas que possam conter credenciais.

## Fluxos disponíveis

- PRs: consulta até 100 recentes, filtros por estado e abertura no navegador. Criação real em rascunho após revisão e confirmação; requer origem já publicada no mesmo repositório e no mesmo commit local. A chamada REST não faz push implícito. Comentários, revisão, fechamento e merge são feitos no GitHub.
- Alterações: preparar/retirar arquivos individualmente, revisar diff preparado e criar commit local com mensagem. Conteúdo modificado depois do preparo permanece fora do commit. Hooks e assinatura configurados no Git são preservados; assinatura interativa pode precisar do terminal.
- Branches: listar locais, criar a partir do HEAD, trocar e excluir apenas sem forçar. Exige árvore limpa. Branches exclusivamente remotas ainda precisam ser criadas localmente pelo terminal.
- Sincronização: buscar referências do origin, atualizar a branch atual apenas por fast-forward e enviar a branch atual com refspec explícito. Não há force push, merge automático, reset destrutivo ou descarte de arquivos.

## Proteções e limites

Operações modificadoras são serializadas por raiz, bloqueadas durante execuções ativas de IA e revisam uma assinatura de HEAD, refs, status, diffs, origin e conteúdo dos arquivos novos antes da execução. Commit, branches, pull, push e PR exigem confirmação nativa com o destino e os dados da operação. Alterações externas desde a leitura exigem atualizar e revisar novamente. Isso não substitui os locks internos do Git nem impede que outro programa altere arquivos durante a execução de um comando.

Subpastas de repositórios são recusadas para não operar acidentalmente em um projeto pai. O app não inicializa repositórios, instala ferramentas, configura origin, faz login ou publica automaticamente. Sem rede ou gh, o Git local continua utilizável. Atualização dos dados é manual e após operações; não há polling em segundo plano.

Primeira versão suporta github.com e origin, sem GitHub Enterprise ou fluxo de forks. Os comandos têm timeout de 60 segundos e saída máxima de 8 MB; arquivos novos acima de 8 MB devem ser preparados no terminal. Se uma criação remota falhar por timeout, atualize e verifique se o PR já existe antes de tentar novamente.

## Validação

`tests/github.test.ts` cobre Git real em pastas temporárias: isolamento, subpastas, caminhos literais, revisão obsoleta, conteúdo preparado, primeiro commit, branches, locks e erros sem credenciais. O protocolo do gh e criação de PR usam respostas controladas, sem autenticação real ou publicação.

`pnpm build` seguido de `pnpm exec tsx tests/github-smoke.ts` verifica a interface Electron com dados isolados, login ausente, preparação, primeiro commit e criação de branch; diálogos são confirmados apenas nesse ambiente de teste. Não valida acesso autenticado ao GitHub nem push/pull reais.

Referências: [autenticação gh](https://cli.github.com/manual/gh_auth_login), [gh api](https://cli.github.com/manual/gh_api) e [listagem de PRs](https://cli.github.com/manual/gh_pr_list).
