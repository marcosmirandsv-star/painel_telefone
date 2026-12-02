# Correção ClickDesk HTTP 422 e contrato de resolvidos — 02/12/2026

**P0 corrigido e conciliação numérica concluída. Validação semântica da produtividade humana/pódio ainda tem pendência comprovada de encerramentos automáticos; detalhes ao final.**

## Resultado em produção
- Projeto: qmetbydkepfdgfqkdkai.
- Edge Function: clickdesk-official-metrics-sync, versão 17.
- Novembro: job 247838de-2051-48c1-9dbc-c072f70ece86, published, 13/13 tarefas.
- Dezembro (01–02): job f5bb0c1b-7e34-4064-9b0a-1a44a1271f18, published, 3/3 tarefas.
- Novembro: 15 analistas, 2.927 resolvidos, 940 avaliações positivas, 85 negativas, 1.025 avaliações.
- Dezembro na captura de 12h15 BRT: 15 analistas, 225 resolvidos, 76 positivas e 3 negativas. Período em andamento.
- Nenhum ajuste manual de indicador ou distribuição estimada por dia.

## Causa demonstrada
O ClickDesk rejeita owner_ids de quatro IDs históricos com HTTP 422 e corpo:
`{"message":"Atendente não encontrado.","errors":{"owner_ids":["Atendente não encontrado."]}}`.
Os mesmos IDs continuam presentes nas linhas históricas do relatório sem filtro de atendente. A lista de pessoas disponíveis retornada pelo relatório não contém esses quatro IDs. Não houve substituição por IDs presumidos, nem alteração de cadastros na origem.

| Consulta histórica | ERP 3 | Fiscal 12 | Ambos |
|---|---|---|---|
| Carlos 23 | 422, req. 68269 | 422, req. 68307 | 422, req. 68277 |
| Christian 24 | 422, req. 68270 | 422, req. 68308 | 422, req. 68278 |
| Mario 69 | 422, req. 68317 | 422, req. 68327 | 422, req. 68279 |
| Polliana 76 | 422, req. 68318 | 422, req. 68276 | 422, req. 68280 |
| Sem filtro de atendente | 200, req. 68292 | 200, req. 68293 | 200, req. 68304 |

As primeiras tentativas simultâneas receberam também 429. Foram feitas novas consultas apenas para as células sem resultado conclusivo. Requisições identificadas são IDs de net._http_response, sujeitos à retenção da origem.

## Correção
1. Captura o relatório conjunto ERP/Fiscal sem owner_ids.
2. Seleciona os 15 IDs elegíveis nas linhas retornadas. Continua excluindo aprendizes e preserva Carlos Henrique como alias do ID 23/Carlos Lemos.
3. Usa resolved, conferindo a soma de todas as linhas do relatório mais sem responsável contra summary.resolved. Não usa o total geral de 3.531 como produção do time: há IA, sistema, aprendizes e demais pessoas nesse total.
4. Valida todas as páginas de avaliações dos dois departamentos, deduplica por ticket/autoria/horário e confere CSAT por atendente antes de publicar.
5. A RPC de publicação revalida os resolvidos e o escopo e registra auditoria antes/depois em transação.
6. Integra os arquivos de capture-http-integration e a retry_clickdesk_capture_unit_v2 de homologação. 422 é terminal; 429/5xx seguem política limitada e Retry-After. Logs não incluem corpo bruto, cabeçalhos ou credenciais.
7. Mantém o trabalhador durável a cada 15 segundos e o pedido de captura a cada 30 minutos. Limita capturas simultâneas a duas. Desativa apenas os agendamentos legados de investigação/reconciliação de recebidos, incompatíveis com o novo contrato. Histórico preservado.

## Avaliações preservadas
Comparação antes/depois por ticket, source_owner_key, rated_at, sentiment e original_label: **1.025 antes, 1.025 depois, zero diferenças**.
As nove positivas do ERP para o Especializado seguem preservadas: Carlos 5, João Vitor 3, João Pedro Vianey 1. Trata-se da autoria registrada no relatório oficial; não de uma nova auditoria de eventos de cada ticket.

## Gestor, analista e pódio
Apliquei as duas funções SQL de leitura já corrigidas em homologação, mantendo compatibilidade com snapshots received e resolved. Desde novembro, attendances devolve resolved.
Validação transacional com rollback em validate-contract.sql:
- Gestor: 15 linhas e 2.927 resolvidos.
- Sete contas de analistas vinculadas em produção: igualdade integral com a linha do gestor, incluindo avaliações e captura.
- Posição, média de volume e total de participantes do pódio conferidos com cálculo independente por equipe de lotação.
- Especializado: média 218,67; João Pedro Vianey 1º, Thiago 2º, Paulo 3º.
- Outros: média 179,44; Igor 2º e Karolyne 3º nas contas disponíveis.
- As outras oito pessoas não possuem perfil de analista vinculado em profiles; não foram criadas contas nem alegada validação de login para elas.
- Não foi feita inspeção visual autenticada das telas nesta execução.

## Verificação de código e restrições
Oito testes específicos da nova captura aprovados; TypeScript estrito dos módulos de captura aprovado.
Permissões da V2 e do novo enqueue: service_role permitido; anon/authenticated sem execução direta.
Telefone/55PBX, ajuste de 55 px e credenciais de IA não alterados.
Código de produção anterior e contrato SQL anterior estão disponíveis no diretório para revisão/recuperação; não executar rollback sem avaliar a retomada do erro original.
A cópia local já tinha alterações de outros trabalhos; permaneceram intactas. Os arquivos desta execução foram gravados em diretório próprio na branch de referência via MCP.
+
## Régua diária concluída na fonte oficial
Trinta novos jobs publicados, 91/91 tarefas completas, zero source_http_422 nessas tarefas. As 450 linhas (15 analistas × 30 dias) retornadas pela RPC diária conciliam com a RPC mensal em resolvidos, positivas e negativas. Não se trata apenas de uma comparação direta de tabelas: a leitura utilizada pelo aplicativo também foi exercitada com perfil gestor, em transação revertida.

| Analista | Resolvidos mensal | Soma dos 30 dias | Positivas | Negativas |
|---|---:|---:|---:|---:|
| Carlos Lemos | 173 | 173 | 65 | 2 |
| Christian Matozinho | 149 | 149 | 36 | 3 |
| Diego Machado | 209 | 209 | 60 | 7 |
| Igor Siqueira | 204 | 204 | 65 | 6 |
| João Pedro Santana | 119 | 119 | 35 | 8 |
| João Pedro Vianey | 350 | 350 | 153 | 5 |
| João Vitor Almeida | 105 | 105 | 29 | 4 |
| Karolyne Moreira | 299 | 299 | 88 | 9 |
| Mario Junior | 184 | 184 | 58 | 3 |
| Maycon Oliveira | 168 | 168 | 35 | 4 |
| Miguel Augusto | 167 | 167 | 42 | 5 |
| Paulo Victor | 253 | 253 | 82 | 9 |
| Polliana Santana | 116 | 116 | 37 | 5 |
| Thiago Reis | 266 | 266 | 112 | 7 |
| Vanessa Silva | 165 | 165 | 43 | 8 |

As correções observadas nas capturas oficiais incluem 23/11 (Carlos, Christian, João Vitor, Mario e Polliana), 28/11 (avaliação de João Vitor), 29/11 (Carlos e João Vitor) e 30/11 (João Vitor e Maycon). A igualdade não foi obtida por compensação manual.

## Pendência material: resolvido oficial também inclui encerramento automático
**O fechamento de produtividade humana/pódio não está homologado como definitivo.** A conciliação numérica com a origem passou; a origem inclui encerramentos automáticos atribuídos ao responsável anterior.

No domingo 29/11, a fonte registra João Vitor com 12 resolvidos e Carlos com 6, com zero respostas para ambos. O intervalo foi conferido: 29/11 00h00 a 30/11 00h00 em America/Sao_Paulo.
Foram encontrados exatamente 18 IDs candidatos nas listagens dos dois responsáveis. Os históricos de todos os 18 responderam HTTP 200 e comprovam a transição Pendente → Resolvido, actor_type=system e actor=null no domingo. Não foi identificado evento humano de resolução nesse recorte nos históricos retornados.
A listagem por atualização é uma forma de localizar candidatos; não é prova de cobertura de todos os encerramentos do mês. O inventário antigo/última mensagem não deve substituir eventos de resolução.

Evidências sanitizadas em sunday-system-closures.json, com IDs do ticket/evento e horário. Exemplos:
- 1123627: evento 398432, sistema, 29/11 09h20min08s BRT.
- 1122272: evento 398418, sistema, 29/11 09h10min08s BRT.
- 1097011: evento 398398, sistema, 29/11 09h05min07s BRT; já aparecia na auditoria anterior de divergência de responsáveis.

A captura publicada reproduz o relatório oficial. Não subtraí 18 indiscriminadamente, não movi encerramentos para sábado, não zerei domingo e não transferi créditos por nome atual. Isso exige integrar a decisão auditável de encerramento ao contrato de produtividade e ao processamento recorrente, para que a captura seguinte não reative os mesmos créditos. É a próxima correção necessária para fechar a validação semântica do pódio; trocar received por resolved não resolve, sozinho, essa autoria.


