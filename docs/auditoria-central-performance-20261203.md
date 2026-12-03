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

## Continuação — divergências, régua e conciliação

Nos tickets 1082449 e 1082894, as duas leituras têm evidências públicas do próprio analista (6/6 e 5/5 referências, respectivamente). No primeiro, ambas propõem **manter** uma prática e dispensam coaching corretivo, mas selecionam citações diferentes; o comparador exige igualdade exata de todos os objetos de evidência e descarta a orientação. No segundo, a classificação diverge entre **desenvolver** e **manter**, e as citações também divergem. Esta segunda discordância é substantiva e precisa de revisão humana. A limitação de cobertura textual (anexos e outros canais fora do recorte) impede atribuir causa da nota em ambos. Não há evidência de citações inventadas nos registros validados. Não relaxar o comparador automaticamente: primeiro separar a divergência de seleção de trechos da divergência de julgamento; uma síntese de práticas coincidentes só pode citar a interseção verificada e precisa de validação qualitativa.

O preview da PR #161 é protegido pela autenticação Vercel no navegador. A rota `/chat?type=recovery` redirecionou à página de login da Vercel antes da aplicação; não há conta de teste autorizada identificada. Os testes unitários de link, typecheck e HTTP 200 do preview não validam recebimento de e-mail, senha real, convite, expiração, mudança de senha nem encerramento de sessão. Esses fluxos aguardam uma conta de teste autorizada e acesso ao preview, sem utilizar contas reais.

Régua do gestor preparada na branch: um componente com todos os dias disponíveis do período, barras de tendência e leitura do primeiro ao último dia coberto; cada data é selecionável por mouse ou setas, com foco visível e descrição acessível. Zero confirmado e falta de cobertura têm textos distintos. Dia corrente e pico são destacados. O calendário de férias/folgas/feriados continua sem integração comprovada e não é inferido apenas pela data ou pelo volume.

Conciliação de 01–30/11/2026 da captura oficial: 15 analistas elegíveis, 2.927 atendimentos resolvidos, 940 avaliações positivas e 85 negativas. Fiscal/Especializado: 6 analistas, 1.312 atendimentos, 484 positivas, 35 negativas, CSAT bruto 93,26% e avaliações/atendimentos 39,56%. ERP/Outros: 9 analistas, 1.615 atendimentos, 456 positivas, 50 negativas, CSAT bruto 90,12% e avaliações/atendimentos 31,33%. Para cada um dos 15, o número de votos positivos e negativos na tabela de avaliações oficiais coincide com as colunas da captura individual. O endpoint entrega ao gestor e ao analista a mesma função canônica `get_clickdesk_official_ranking_v2` quando a cobertura está completa; sem sessões de teste dos dois papéis não se confirmou visualmente posição/elegibilidade nem os números mostrados em cada tela. Não comparar diretamente 2.354 tickets do ledger histórico com 2.927 resolvidos oficiais como se fossem a mesma coorte. Dos 1.025 votos oficiais, 228 linhas (227 tickets únicos) não têm linha no ledger final; 69 tickets estão pendentes de conciliação e 158 ausentes do ledger. Exemplos rastreáveis: 1081635, 1081984, 1081995, 1082091, 1082199. Não ajustar totais para encobrir essa diferença; investigar período de atendimento/avaliação e a captura por ticket antes de declarar falha.

Nos 43 neutros de novembro, 39 seguem em revisão, 1 pendente e 3 verificados. Dos 39, 33 registram histórico incompleto e anexo não inspecionado; 32 têm mensagens do detalhe não cobertas, 22 snapshots alterados e 2 não comprovam mensagem própria anterior à nota (categorias sobrepostas). Os seis com cobertura marcada completa: três discordam da causa (sistema versus inconclusivo; misto versus inconclusivo; sistema versus externo); três têm erros de validação de evidências (dois de contagem e um de evidência de serviço). Não há autorização para excluir ou ampliar processamento com esses resultados.

Os 43 neutros do inventário histórico e as 42 linhas de rótulo Neutro no extrato oficial atual não são a mesma contagem de avaliações: no ticket 1109735 o evento conservado é Neutro às 16h49 UTC, enquanto o voto oficial posterior é Péssimo às 17h44 UTC, com `source_hash` distinto. Nenhuma decisão sobre a nota antiga pode ser aplicada ao voto posterior; o vínculo por hash na função atual impede isso. Preservar ambos para auditoria, sem corrigir contagens artificialmente.
