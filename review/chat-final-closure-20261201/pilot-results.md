# Piloto ClickDesk — 01/12/2026

Diagnóstico autenticado, exclusivamente leitura, Edge Function isolada clickdesk-closure-pilot-20261201 v1–v3. Respostas HTTP 200, requisições pg_net 62853, 62862, 62867. Histórico completo nos 11 tickets; 11 avaliações nota 5 reconhecidas, 3 créditos válidos, 8 fora da contagem humana. Nenhuma linha de desempenho alterada. Amostra dirigida, não representativa do mês.

| Ticket | Resultado | Crédito anterior na ledger |
|---|---|---|
| 1117506 | aberto após encerramento humano | não |
| 1119093 | encerramento IA | Polliana Santana |
| 1098798 | aberto após encerramento humano | João Vitor Almeida |
| 1107943 | encerramento Evelyn, fora do escopo | não |
| 1114817 | encerramento IA | Carlos Lemos |
| 1109905 | encerramento IA | Carlos Lemos |
| 1112042 | encerramento IA | Paulo Victor |
| 1109506 | encerramento humano válido | Igor Siqueira |
| 1103297 | encerramento sistema | João Pedro Vianey |
| 1108510 | encerramento humano válido | Thiago Reis |
| 1097555 | encerramento humano válido | Vanessa Silva |

Seis créditos antigos inválidos estavam presentes e sem marcação pending na consulta final. A função incremental atual grava confirmações e pendências, mas não invalida todos os créditos antigos no caminho de IDs explícitos. get_clickdesk_metric_rows exclui pendências, mas os indicadores oficiais recebidos continuam separados. Próxima intervenção: implementar invalidação rastreável/idempotente, com revalidação e proteção contra evidência incompleta; revisar competência pela data do encerramento, atribuição da avaliação e cobertura; simular antes da troca de fonte. Não publicar números parciais. Não alterar telefone ou autenticação. Piloto real validou nota 5; outras notas foram testadas apenas sinteticamente. Não houve alteração nas funções operacionais existentes.
