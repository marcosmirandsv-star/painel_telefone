# Auditoria técnica — Central de Performance — 03/12/2026

Base de código: `56030e3f`. Produção: Supabase `qmetbydkepfdgfqkdkai`. Consultas de produção nesta auditoria foram de leitura; a rotina independente de despacho da Visão 360º não foi acionada nem alterada. Nenhuma mudança deste documento está publicada.

## 1. Qualidade das análises da Visão 360º

Rubrica experimental de avaliação humana: autoria e temporalidade (20), evidência real (25), coerência de CX (20), responsabilidade (20), desenvolvimento profissional (15). Referência inicial: 85/100. Esta rubrica não altera o cálculo de produção. Autoria incorreta, citação inexistente ou culpa humana sem prova impedem a aprovação independentemente da soma; dimensões sem evidência recebem estado **não avaliado**, nunca pontuação presumida.

O código verifica ID e versão da fonte, mensagens/eventos retornados, último autor, limite anterior à avaliação, citações literais extraídas de catálogo, escopo de mensagem pública do analista e duas leituras independentes. Na cobertura parcial, força causa da nota e influência humana a `unclear/low`, exige referência própria para coaching e mantém `exclusion_eligible=false`. Distingue o comportamento observado do motivo da nota e da responsabilidade. Há limite deliberado: snapshots concordantes não comprovam que canais e anexos omitidos pela fonte foram cobertos; o validador não consegue provar toda a coerência sem leitura humana.

Amostra disponível até a consulta: tickets `1082449` e `1082894`, ambos com despacho concluído e HTTP 200. Autoria entre análise, ledger e avaliação coincide; última mensagem pública anterior à avaliação; alerta temporal falso. Há respectivamente 6 e 5 referências. Nos dois, as leituras discordaram (`_readings_agreed=false`), `analyst_takeaway.kind=none`, `coaching_signal.available=false`, confiança de desenvolvimento baixa e causa da nota inconclusiva. **Não aprovar qualitativamente esses dois casos com base apenas no HTTP 200.** Reavaliar desenvolvimento após leitura das evidências e depois dos quatro tickets restantes; nenhuma pontuação 85 foi atribuída sem revisão humana completa.

## 2. Neutros

Inventário observado: 159 linhas, todas com rótulo original Neutro e sentimento interno negativo. Pela data local da avaliação: outubro 111 (2 para revisão, 103 pendentes, 6 falhas técnicas); novembro 43 (39 para revisão, 1 pendente, 3 verificados); dezembro 5 pendentes. A referência histórica de 143 não descreve o inventário atual. Os 39 de novembro para revisão têm análise e hash do transcript, mas duas leituras sem concordância; 33 registram cobertura incompleta, 6 cobertura completa. Os 3 verificados de novembro têm causa sistema (2) ou externa (1), porém `exclusion_eligible=false`. Não houve exclusão nesta auditoria.

O executor de novembro reivindica um ticket por vez, preserva `source_hash`, autoria e avaliação original e grava classificação sem exclusão automática. O endpoint de decisão de gestão exige perfil e justificativa; decisões previstas no sistema são manter, excluir por sistema e excluir por fator externo. Lacuna de taxonomia para a revisão humana: registrar explicitamente falha humana comprovada, causa exclusiva da IA, responsabilidade mista, atendimento adequado sem falha humana e evidência insuficiente; estas situações hoje não são decisões separadas na interface. Não inferir elegibilidade apenas do rótulo geral. Falha humana comprovada permanece no CSAT; demais casos precisam da prova causal e da regra vigente antes da decisão formal.

## 3. Analista

O painel do Chat mostra média da equipe, critérios individuais do ranking, limites de CSAT e avaliações e posição no pódio; a API de métricas consulta `get_clickdesk_official_ranking_v2` para contexto canônico. A interface apresenta análises qualitativas, revisão de avaliações, alteração de senha e saída. Falta validar a igualdade numérica gestor × analista com sessões reais por equipe e período; leitura de código não prova o resultado exibido.

Fluxo de senha: `/` já apresenta formulário de nova senha ao receber link de recuperação/convite. A rota `/chat` inicializava a sessão sem redirecionar esses links; um link recebido nessa rota podia carregar o painel antes do formulário. Correção preparada nesta branch: preservar o tipo do link em `/chat` e encaminhá-lo à tela de definição de senha em `/` antes de carregar dados; também redirecionar quando chega o evento `PASSWORD_RECOVERY`. Um teste com e-mail real e sessão limpa ainda é necessário no preview; não declarar o incidente integralmente resolvido apenas pelo teste de código.

## 4. Gestor

Na área de operação há gráfico interativo dos últimos 14 dias cobertos e cartões estáticos para todos os dias do período. Eles repetem volume diário, mas os cartões cobrem dias fora do gráfico. Substituir ambos exige preservar seleção de todos os dias, cobertura ausente, pico, dia corrente, tendência e leitura por teclado; não remover um componente isoladamente. As áreas de operação, equipe, qualidade, ações e pódio existem no código, mas filtros, permissões, exportações e leitura final no preview requerem verificação funcional com acesso de gestor.

## Criticidade e sequência

| Prioridade | Constatação | Consequência | Ação |
| --- | --- | --- | --- |
| P0 | HTTP 200 sem convergência qualitativa nos dois casos consultados | Escala prematura do lote | Condicionar expansão à revisão da amostra e utilidade do coaching |
| P1 | Link de recuperação na rota Chat sem encaminhamento ao formulário | Painel pode abrir antes da nova senha | Correção isolada nesta branch; validar link real no preview |
| P1 | 39 neutros de novembro sem concordância de leituras | Decisão automática sem base | Manter revisão humana e CSAT atual |
| P2 | Gráfico e cartões diários parcialmente redundantes | Navegação mais longa | Desenhar régua única acessível que preserve cobertura total |
| P2 | Teste legado exige layout inicial do projeto | Suíte Chat falha sem regressão real | Atualizar a expectativa do teste |

Publicação em produção bloqueada até a conclusão e aprovação da validação da Visão 360º. Nem o CSAT, nem as regras do pódio, nem os indicadores, nem o Telefone/55PBX foram alterados nesta branch.
