# OpenBot como referência

O código local em `C:/Users/gabri/Desktop/projetos/Cognits/openbot` foi consultado para entender detecção de CLIs, sessões e autenticação. As áreas mais relevantes são `src/backend/acp-agent-command.ts`, `provider-terminal-login.ts`, `acp-client.ts` e os guias `docs/provider-probes.md` e `docs/provider-terms.md`.

Decisões aplicadas nesta rodada: provedores aparecem como integrações detectadas, com estado e versão; o caminho do executável é uma configuração avançada. A navegação principal apresenta a conversa e os arquivos do projeto juntos.

Não foram copiados arquivos ou trechos do OpenBot. Sua licença declarada é **PolyForm Noncommercial 1.0.0**; o TeraByte pretende ser código aberto, então qualquer reutilização de implementação exigiria análise própria de licença antes de ocorrer. A arquitetura atual dos adaptadores Codex/Gemini permanece própria e será aprofundada em etapas futuras, especialmente nos fluxos de autenticação e recuperação de sessão.
