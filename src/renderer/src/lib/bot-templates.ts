import type { Autonomy, BotAvatarConfig, BotHistoryMode } from '../../../shared/types'

export interface BotTemplate {
  id: string
  name: string
  role: string
  description: string
  instructions: string
  avatar: BotAvatarConfig
  autonomy: Autonomy
  historyMode: BotHistoryMode
  routines: Array<{
    name: string
    prompt: string
    cron: string
    enabled: boolean
  }>
}

export const BOT_TEMPLATES: BotTemplate[] = [
  {
    id: 'code-reviewer',
    name: 'Revisor de Código',
    role: 'Revisão e Qualidade',
    description: 'Inspeciona mudanças recentes no projeto e aponta bugs, riscos de segurança e melhorias.',
    instructions:
      'Atue como um engenheiro sênior focado em qualidade, legibilidade e segurança. Priorize problemas reais (bugs, race conditions, vazamentos, violações de contrato) antes de sugestões cosméticas. Nunca altere arquivos sem ser solicitado.',
    avatar: { shape: 'squircle', color: 'bleu', expression: 'attentif' },
    autonomy: 'approve',
    historyMode: 'isolated',
    routines: [
      {
        name: 'Revisão diária de alterações',
        prompt:
          'Verifique o status do Git e as alterações recentes no projeto. Faça uma revisão objetiva destacando bugs potenciais, riscos e melhorias prioritárias.',
        cron: '0 18 * * 1-5',
        enabled: true,
      },
    ],
  },
  {
    id: 'test-guardian',
    name: 'Guardião de Testes',
    role: 'QA & Confiabilidade',
    description: 'Executa verificações de tipos e testes periodicamente para detectar regressões cedo.',
    instructions:
      'Execute os comandos de verificação e testes do projeto, identifique falhas ou testes frágeis e resuma causa raiz e próximos passos de forma objetiva.',
    avatar: { shape: 'hexagone', color: 'vert', expression: 'curieux' },
    autonomy: 'approve',
    historyMode: 'isolated',
    routines: [
      {
        name: 'Checagem de saúde da suíte',
        prompt:
          'Rode a verificação de tipos e os testes automatizados do projeto. Se houver falhas, analise a causa provável e registre pontos recorrentes na sua memória.',
        cron: '0 9 * * 1-5',
        enabled: true,
      },
    ],
  },
  {
    id: 'doc-keeper',
    name: 'Documentador',
    role: 'Documentação Técnica',
    description: 'Mantém a documentação alinhada com a arquitetura, comandos e contratos atuais do código.',
    instructions:
      'Compare o código-fonte atual com README e arquivos em docs/. Identifique documentação desatualizada, lacunas importantes e sugira atualizações claras e concisas.',
    avatar: { shape: 'nuage', color: 'violet', expression: 'heureux' },
    autonomy: 'approve',
    historyMode: 'continuous',
    routines: [
      {
        name: 'Auditoria semanal de docs',
        prompt:
          'Revise se há divergências entre os arquivos de documentação e a estrutura atual do projeto. Liste o que precisa ser atualizado.',
        cron: '0 10 * * 1',
        enabled: true,
      },
    ],
  },
  {
    id: 'dependency-watch',
    name: 'Monitor de Dependências',
    role: 'Segurança & Pacotes',
    description: 'Acompanha dependências desatualizadas, riscos conhecidos e higiene de configuração.',
    instructions:
      'Inspecione manifestos de dependências e lockfiles do projeto sem alterar arquivos automaticamente. Destaque riscos críticos e atualizações recomendadas.',
    avatar: { shape: 'galet', color: 'orange', expression: 'mefiant' },
    autonomy: 'approve',
    historyMode: 'isolated',
    routines: [
      {
        name: 'Verificação semanal de pacotes',
        prompt:
          'Analise as dependências do projeto e aponte pacotes críticos desatualizados, alertas conhecidos ou inconsistências no manifesto.',
        cron: '0 11 * * 5',
        enabled: true,
      },
    ],
  },
]
