# Execução controlada da amostra de 15 tickets

**Estado atual: não ativar.** Este procedimento exige revisão do SQL corrigido, aprovação operacional específica e validação da fonte real. Nenhuma chamada real à API ClickDesk foi feita nesta branch.

## Antes da janela

1. Revisar o diff e o resultado dos testes locais. Aplicar a migração revisada somente em homologação; executar `tests/reconcile-audit-sample-control.sql` em uma instalação isolada, com tabelas vazias e `enabled=false`.
2. Verificar sessão autenticada pelo segredo interno existente, gate `RECONCILE_AUDIT_SAMPLE_ENABLED` desabilitado, tabela de controle desabilitada e nenhuma execução anterior. A PR de reconciliação não modifica indicadores, ledger, avaliações ou análise 360º.
3. Confirmar por escrito a janela de execução e a disponibilidade da integração oficial. Somente depois de aprovação da publicação, instalar a migração em produção com `enabled=false`; revisar permissões e ativar a janela com prazo determinado pelo mecanismo protegido. Não copiar credenciais para arquivos ou conversas.

## Durante a janela

1. Enviar um único ID por requisição POST autenticada a `/api/clickdesk/reconcile-audit-sample`, exclusivamente dos 15 IDs fixos no código e SQL. Um ID somente uma vez; nunca reabrir uma execução parada.
2. Para cada ID, conferir status persistido e evidência de detalhe estável, cadeia de responsáveis e departamentos, reabertura, autor explícito do encerramento, contribuição humana e voto oficial com horário e rótulo exatos. `done` significa leitura concluída, não conciliação definitiva.
3. Interromper imediatamente na primeira resposta HTTP 429, timeout, divergência de fonte ou estado ambíguo. O controle reserva 24 leituras por admissão e 360 no total sem devolução. Um 429 fecha o gate no banco; não religar automaticamente.
4. Revisar manualmente três IDs de cada grupo antes de qualquer ampliação. Se não houver evidência suficiente, manter `inconclusive`; jamais escrever no CSAT, pódio ou ledger a partir do diagnóstico.

## Ao encerrar

Desabilitar gate da aplicação e controle no banco, registrar quantidade de IDs admitidos, reservas consumidas, estados, HTTP 429 e limites observados. Comparar as 15 evidências com os votos oficiais sem expor conversa ou credenciais. Solicitar decisão separada antes de ampliar o universo; a allowlist desta branch não deve ser expandida implicitamente.
