# Integração de créditos — 01/12/2026

A função isolada clickdesk-closure-pilot-20261201 v4 foi publicada, sem agendamento e com autenticação pelo token existente, exclusivamente dry_run. Requisição 62888 retornou HTTP 200: 9 créditos existentes, 9 históricos completos e versões de origem compatíveis com inventário; 6 invalidações (4 IA, 1 sistema, 1 reabertura), 3 confirmações humanas. Os 6 payloads reais foram executados contra a RPC candidata e o trigger em tabelas temporárias; todos aplicados e repetição reconhecida. O teste de tentativa de DELETE e UPDATE de pendência pelo worker legado preservou as seis invalidações. A restituição foi simulada, não comprovada com novo encerramento real. Todos os testes SQL fizeram rollback. Não foram alterados indicadores ou funções operacionais.

## Pendências antes de habilitar
- Adaptar o worker operacional, não apenas o piloto, para seleção automática por versão de origem, inclusive revalidar créditos existentes e novas inclusões; não usar amostra fixa.
- Tornar atualização de crédito e restituição atômicas, validar concorrência com escritores antigos e permissões em homologação.
- Provar exclusão por equipe com histórico e identidade de escopo, distinguindo ambiguidade; piloto integrado só incluiu créditos existentes de IA/sistema/reabertura e controles válidos.
- Conferir data de competência do encerramento versus última mensagem, notas 1–4 em casos reais, e cobertura do inventário; não excluir histórico inconclusivo automaticamente.
- Unificar fonte gerencial/individual e pódio após cobertura suficiente; indicadores oficiais atuais continuam received.
- Só depois ativar alterações em produção; manter Telefone/55PBX e autenticação intactos.
