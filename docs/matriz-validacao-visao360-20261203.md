# Matriz de validação da Visão 360º — 03/12/2026

Consulta somente leitura em produção antes da execução independente das 20h15 BRT. `done` e HTTP 200 significam transporte concluído, não aprovação qualitativa. Não reprocessar estes tickets por esta auditoria.

| Ticket | Situação observada | Integridade técnica a conferir | Qualidade analítica a conferir | Desenvolvimento profissional a conferir | Decisão agora |
| --- | --- | --- | --- | --- | --- |
| 1082449 | `done`, duas leituras, sem concordância; ambas classificam `maintain`, mas diferem nas citações e na narrativa | Último humano, fechamento e voto 03/11 12:48 UTC; citações literais próprias anteriores à avaliação, sem duplicidade | Distinguir seleção de trechos de interpretação; não atribuir a causa do neutro ao humano sem prova | Reconhecer boa prática apenas se as leituras convergirem sobre o comportamento sustentado | Revisão humana; análise inconclusiva não é reprovação automática |
| 1082894 | `done`, duas leituras; julgamento `develop` × `maintain` | Último humano e voto 03/11 15:13 UTC; cada citação e autoria | Julgamento incompatível exige comparação com a conversa verificada e limites de cobertura | Não impor orientação de desenvolvimento com divergência substantiva | Revisão humana; não aprovar orientação automática |
| 1082926 | Fila `pending`, nenhuma análise persistida | Voto `Péssimo` 03/11 19:56 UTC; verificar autoria, fechamento, idempotência e evidências após execução independente | Separar comportamento, causa da nota e responsabilidade | Cobrar ação específica somente com mensagem pública própria e suficiente | Aguardar execução |
| 1086522 | Fila `failed`, nenhuma análise persistida | Voto `Neutro` 05/11 14:34 UTC; conferir erro e execução autorizada sem duplicar | Qualificar insuficiência de cobertura, se houver | Inconclusão fundamentada é aceitável | Aguardar execução |
| 1093401 | Fila `failed`, nenhuma análise persistida | Resposta pública 13/11 18:41 UTC; avaliação `Ruim` apenas em 16/11 12:36 UTC; checar temporalidade | Não confundir data do atendimento com data do voto | Orientação específica somente se a conversa sustentar | Aguardar execução |
| 1094762 | Fila `failed`, nenhuma análise persistida | Voto `Neutro` 13/11 14:42 UTC; autoria e citações | Distinguir causa sistêmica, humana e evidência insuficiente | Boas práticas e oportunidades somente com referência verificável | Aguardar execução |
| 1088556 (regressão) | `done`, leituras concordantes, `context` | Mensagem pública e voto no mesmo minuto em 06/11; confirmar segundo exato, fechamento e fonte imutável | Influência humana `neutral`, causa não presumida | Ausência de coaching pode ser adequada ao caso | Referência, ainda sem aprovação humana registrada |
| 1096509 (regressão) | `done`, leituras concordantes, `maintain` | Mensagem pública e voto no mesmo minuto em 16/11; verificar segundo exato e citações | Influência humana `neutral`, sem extrapolar a nota | Confirmar se a prática a manter é concreta e sustentada | Referência, ainda sem aprovação humana registrada |

## Portões de aprovação por ticket

1. **Integridade técnica:** exatamente uma análise associada à identidade correta; voto original preservado; evidências literais com ID, autor e horário verificados; nenhuma citação posterior ao voto ou encerramento; cobertura declarada.
2. **Qualidade analítica:** interpretação consistente com a conversa pública e suas lacunas; comportamento observado separado da causa da avaliação; responsabilidade humana apenas quando demonstrada. Divergências entre leituras permanecem para decisão humana.
3. **Desenvolvimento:** boa prática ou ação concreta ligada a evidência própria; uma conclusão inconclusiva é legítima quando informa por que faltam dados. Repetição de inconclusões em casos com cobertura completa deve ser investigada como falha de utilidade.

O lote de 20 depende de revisão fundamentada da amostra nos três portões. Não há decisão de liberação nesta matriz. A inspeção da conversa/citações pelo gestor permanece necessária; este documento registra metadados, não reproduz dados de clientes.
