# Régua diária: contrato e lacunas verificadas em 03/12/2026

## Evidência

- Produção e homologação: `clickdesk_chat_resolutions` têm zero linhas. A tabela foi criada para reconstrução por histórico, com chave única (ticket, data da resolução, área, atendente), mas a captura oficial não a alimenta.
- `enqueue_clickdesk_resolved_capture_v3` consulta `/support/reports/agents?from=...&to=...&department_ids[]=3&department_ids[]=12` e `/support/reports/ratings`. `finalize_clickdesk_resolved_capture_v3` exige que `attendances = resolved` por atendente e reconcilia soma do grupo com o resumo. Esses relatórios fornecem totais e avaliações, não uma lista de IDs de cada resolução.
- O endpoint atual `/api/clickdesk/tickets` seleciona `occurred_date` do ledger, derivada de `last_public_at`. Essa data pode anteceder a resolução e não serve para decompor a régua oficial.
- A rota `daily-resolution-bridge` nesta branch é somente leitura e retorna `coverage: unverified` mesmo quando há registros. Não cria resolução, não reclassifica voto, não chama IA e não altera métricas. Com as tabelas vazias, retorna lista vazia e uma nota explícita. A rota ainda não está ligada à interface.

## Contrato necessário antes de preencher a tabela

Para cada resolução, registrar ticket_id, data/hora e fuso da transição, autor explícito do fechamento (humano/IA/automação/desconhecido), analista responsável no instante e evidência de eventos/histórico. Separar a última mensagem humana da autoria do fechamento. Uma reabertura e nova resolução podem formar duas ocorrências; a chave única atual permite mais de uma data, mas não duas resoluções do mesmo ticket, atendente e área no mesmo dia. Se a API contar ambas, será necessária chave de evento/ciclo antes de inserção.

Comparar os eventos reais de uma amostra autorizada com `resolved` no relatório oficial por dia e atendente, incluindo transferência, fechamento por IA, reabertura e avaliação tardia. Exigir igualdade por dia, pessoa, equipe e competência, além de rastrear excessos e ausências individualmente. A diferença 2927 - 2354 = 573 é aritmética entre bases com contratos diferentes, não prova de 573 IDs ausentes. Os 227 IDs de avaliações também não são automaticamente resoluções daquele dia.

## Plano de integração

1. Validar formato real da API por ticket na rotina interna autenticada e construir capturador idempotente, paginado e limitado, aproveitando inventário e histórico já coletados. Não gravar no ledger durante a reconciliação.
2. Registrar resolução em estrutura existente após confirmar evento, ator e ciclo. Se o contrato exigir múltiplos ciclos no mesmo dia, preparar migração específica de chave única em homologação.
3. Vincular voto pelo ID e horário de avaliação; preservar o voto oficial. Vincular Visão 360º pela análise persistida e autoria comprovada, sem reenfileirar.
4. Exibir na régua os tickets comprovados, o total oficial e a diferença sem preencher lacunas fictícias. Só declarar `complete` quando cada corte conciliar, inclusive zeros conferidos.
5. Repetir o confronto na visão do gestor e do analista, e revisar permissão de cada analista. Depois integrar a UI.

Nenhuma migração ou captura foi aplicada nesta branch. PR #161 permanece independente.
