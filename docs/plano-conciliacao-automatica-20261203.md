# Conciliação oficial × ledger — diagnóstico e rotina proposta

Estado verificado em 03/12/2026, produção somente leitura. O CSV adjacente contém as 228 avaliações e 227 IDs sem ledger final; nenhuma classificação provisória equivale a autoria ou encerramento comprovados.

## Fontes cruzadas antes de consultar ClickDesk

| Coorte | IDs | Evidência já armazenada | Próximo passo seguro |
| --- | ---: | --- | --- |
| Sem pendência, presente no inventário e na fila antiga | 142 | Candidato de inventário, fila `pending`, voto oficial e avaliação de evento | Consultar histórico de cada ID uma vez, com versão da fonte; verificar resposta pública, eventos, transferência e encerramento |
| Sem pendência e ausente do inventário/fila | 16 | Votos de 30/11 entre 18:02 e 20:51 UTC, posteriores à última captura de inventário registrada às 15:52 UTC | Incluir votos oficiais como fonte de descoberta da investigação, sem atribuir atendimento a priori; consultar histórico por ID |
| Pendência de autor fora do cadastro elegível | 49 | Motivo anterior e voto oficial | Confirmar identidade do último autor, eventual transferência, IA e cadastro vigente à época |
| Falha de leitura do histórico | 12 | Motivo anterior | Repetir leitura controlada com erro e versão registrados; não creditar sem histórico completo |
| Sem resposta pública humana comprovada | 8 | Motivo anterior | Validar se houve encerramento por IA, ausência de mensagem ou cobertura incompleta |

Todas as 46.346 linhas da fila histórica `clickdesk_chat_capture_queue` estão `pending`; esse status não é prova individual de defeito, pois o reconciliador atual pagina candidatos do inventário e não consome essa fila como mecanismo de trabalho. O endpoint existente `/api/clickdesk/reconcile` usa `readTicketHistory` e `finalHumanTicket`, limita lote a 12, quatro leituras concorrentes, prazo e `dry_run`; exige autenticação Master ou rotina interna autorizada. Nenhuma sessão autorizada para consultar o ClickDesk ticket por ticket estava disponível nesta auditoria. Não usar a proteção do preview como atalho.

O diagnóstico SQL preparado em `supabase/release-candidates/official-vote-ledger-gap-page-20261203.sql` é somente leitura, paginado e restrito ao `service_role`. Ele usa **votos oficiais**, inclusive os 16 que o inventário não descobriu, e mostra por ID quantidade de votos, pendência, presença de inventário/fila e correspondência de evento. Não foi aplicado. Antes de agendar qualquer execução: provar plano de consulta, permissões e limite em homologação; não transformar voto em ledger sem autoria final verificada.

## Fluxo permanente proposto

1. Em cada período, comparar votos oficiais por `(ticket_id, source_owner_key, rated_at, source_hash)` com ledger e avaliações de evento; preservar reavaliações como eventos distintos. Comparar indicadores apenas após definir a mesma coorte, data e equipe; 2.927 resolvidos oficiais e 2.354 tickets históricos do ledger não são equivalentes por definição.
2. Gerar IDs faltantes, duplicados e versões modificadas; paginação determinística por ID. Gravar chave idempotente por evento/versão e estado da investigação, inclusive último erro, instante e próxima tentativa. Não consultar novamente versão inalterada já comprovada ou caso com revisão humana pendente.
3. Aproveitar histórico capturado se completo e recente. Consultar ClickDesk apenas IDs novos ou alterados, com teto por execução, retentativa limitada, `Retry-After`, circuito para falhas em massa e sem chamadas de IA. Validar ticket, mensagens públicas, eventos de transferência/fechamento e horário exato da avaliação; vincular cada evidência ao hash/versão e ao autor.
4. Registrar causa **comprovada** por evento: voto após atendimento, reavaliação, transferência, encerramento pela IA, falha de captura/atribuição ou diferença legítima. Caso não haja prova, registrar `inconclusive` com lacuna precisa para revisão; nunca ajustar total por diferença agregada.
5. Expor relatório de contagens e IDs com auditoria de transições. Escrita no ledger e qualquer efeito em CSAT/pódio exigem gate independente de autoria, temporalidade e regra vigente. Não instalar cron nesta etapa.

Impacto potencial dos 228 votos sem ledger: 135 votos em Fiscal/Especializado (120 positivos, 15 negativos) e 93 em ERP/Outros (85 positivos, 8 negativos; neutros aparecem no sentimento negativo da fonte). O total **oficial** já inclui esses votos; não se provou diferença quantitativa entre as visões nem elegibilidade de pódio afetada. Nenhum indicador foi recalculado.
