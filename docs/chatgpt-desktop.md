# ChatGPT/Codex instalado no Windows

O Tera pode usar o motor Codex distribuído dentro do aplicativo ChatGPT/Codex da Microsoft Store. Não é necessário instalar a CLI separadamente quando esse motor está presente. Isso continua executando um processo `codex app-server`; não controla a janela do ChatGPT nem importa conversas, cookies ou credenciais privadas do aplicativo.

## Detecção e conexão

Em Provedores de IA, o cartão ChatGPT / Codex mostra a origem selecionada e o estado de autenticação. Deixe o caminho personalizado vazio para a detecção automática. A prioridade é: caminho personalizado, motor do aplicativo, CLI gerenciada pelo Tera, CLI do PATH.

A consulta usa `Get-AppxPackage` para o usuário atual, com script fixo, janela oculta e timeout. São reconhecidos os pacotes `OpenAI.ChatGPT` e `OpenAI.Codex`, inclusive em outro volume. Pacotes auxiliares não são tratados como aplicativos. O motor é procurado em `app/resources/codex.exe` e `resources/codex.exe`, das versões mais recentes para as antigas.

Encontrar o aplicativo não equivale a confirmar uma conexão. O executável deve anunciar `app-server`; a conta é verificada por `account/read` e os modelos por `model/list`. Se necessário, Conectar inicia o login oficial já usado pelo adaptador Codex. Estar conectado na interface do ChatGPT não garante que o motor disponibilize essa mesma sessão. Nenhum token é copiado pelo Tera.

As execuções mantêm o adaptador existente: diretório do projeto, permissões, streaming, cancelamento e persistência. A descoberta é refeita nas novas conexões, evitando persistir caminhos versionados do WindowsApps.

## Limitações

- Detecção automática apenas dos pacotes Microsoft Store no Windows; instalações portáteis e outros sistemas podem usar o caminho personalizado do motor ou a CLI.
- Aplicativos sem motor Codex acessível são identificados, mas não habilitam execução por si só.
- O layout interno do pacote pode mudar. Nesse caso, atualizar a detecção ou configurar outro executável compatível.
- Não implementa inferência independente do motor Codex. O [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) é outra integração, com registro, consentimento e gestão próprios de tokens; não foi confundido com reaproveitar a sessão do aplicativo.
- O protocolo utilizado é o [Codex app-server](https://developers.openai.com/blog/codex-as-a-platform).

## Validação

Testes controlados cobrem inventário vazio/inválido, versões, outro volume, caminhos com espaços, pacote sem motor, pacotes auxiliares, prioridade do caminho personalizado, alternativa CLI e remoção do motor após descoberta.

Teste autenticado real neste Windows: pacote `OpenAI.Codex` versão `26.1215.5372.0`, descoberta automática sem caminho explícito, nove modelos retornados e turno concluído com `TERABYTE_OK`. Nenhum novo login foi iniciado. Esse resultado comprova esta instalação, não todas as versões do aplicativo. A solicitação de teste proíbe ferramentas e usa um diretório temporário em `.local`.
