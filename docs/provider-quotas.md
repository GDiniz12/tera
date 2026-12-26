# Indicadores de limites

Ao lado das configurações, a conversa selecionada determina o provedor exibido. Sem conversa selecionada, aparecem os provedores conectados. O HoverCard shadcn abre por hover, foco ou clique. Escape fecha os detalhes.

Cada período informado tem um círculo: do externo para o interno, do menor para o maior período. Verde representa percentual restante; o fundo cinza representa consumo. Para vários grupos de modelos, cada círculo resume o menor saldo do período, com todos os grupos discriminados nos detalhes. Não se presume que todo provedor tenha cinco horas e uma semana.

As consultas passam por IPC validado e executam no main, sem shell, sem acessar credenciais diretamente e sem persistir cotas. Atualização a cada minuto e ao recuperar foco; cache em memória por provedor/caminho por 30 segundos. Falhas e formatos desconhecidos ficam indisponíveis, nunca equivalem a 100%. Ao vencer a data informada, o círculo fica neutro até uma nova confirmação; não se estima renovação automática.

- Codex: `account/rateLimits/read` do app-server, `rateLimitsByLimitId` com fallback para `rateLimits`, janelas primary/secondary. Converte `usedPercent` para saldo e timestamp Unix para data. Fonte: https://learn.chatgpt.com/docs/app-server
- Antigravity: `agy usage --json`, dados estruturados `command.data.groups[].buckets[]`. Preserva grupos, fração restante e reset opcional. Requer versão com esse comando e conta com visibilidade de cotas. Fonte: https://antigravity.google/docs/cli/commands/usage/

Validação: testes controlados cobrem normalização dos dois protocolos, consultas às CLIs, deduplicação e validação IPC. `pnpm exec tsx tests/quota-smoke.ts` valida no Electron os dois círculos, hover, foco, Escape e detalhes de ambos os provedores, com CLIs controladas. A consulta autenticada do Antigravity instalado foi executada e retornou grupos Gemini e Claude/GPT com janelas de cinco horas e semanais. Não foi realizado teste autenticado de cotas Codex nesta alteração. Contas por API key ou versões sem consulta compatível podem não fornecer esses dados.
