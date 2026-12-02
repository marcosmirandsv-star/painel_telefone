# Recuperação qualitativa — 02/12/2026
Produção, execução exclusivamente diagnóstica usando a função já existente clickdesk-verified-capture. Request 68481: HTTP 200, dry_run, 9/9, 503 mensagens retornadas à função, 0 erros, 0 linhas gravadas. Não foram obtidos textos individuais, histórico de eventos ou prova de encerramento; a função fornece resumo de último autor humano, não autor real de fechamento.
| Ticket | Autor da última mensagem pública e atual responsável | Mensagens | Voto oficial |
|---|---|---:|---|
|1088556|Thiago Reis|47|Neutro|
|1095970|Karolyne Moreira|52|Ótimo|
|1096509|Karolyne Moreira|30|Bom|
|1096736|Karolyne Moreira|89|Ótimo|
|1097741|Karolyne Moreira|34|Bom|
|1098046|Thiago Reis|176|Ótimo|
|1098478|Thiago Reis|32|Ótimo|
|1098557|Thiago Reis|33|Ótimo|
|1125517|Karolyne Moreira|10|Neutro|
Todos closed, últimos autores coincidem com os avaliados oficiais. Transferências/participação múltipla em 1095970 e 1098046 não autorizam crédito duplicado.
Requests 68482/68483: HTTP 200 rating_probe para os sete que o parser diagnóstico classificou incorretamente como ticket_unrated. Campo satisfaction contém rating=5,label=Ótimo,sentiment=positive em cinco, e rating=3,label=Neutro,sentiment=negative em 1088556/1125517. Os sete coincidem com o voto oficial. Outros dois foram lidos como positivos no primeiro dry-run. O campo satisfaction.rated_at e satisfaction.history existem na estrutura da API, mas o diagnóstico não expõe seus valores; ainda não se sabe sua precisão ou validade. Não inferir horário/ordem. A discrepância comprovada é no parser de clickdesk-verified-capture, não necessariamente no worker 360.
Próximo passo: obter os valores exatos de satisfaction.rated_at/history, closed_at e eventos de fechamento/reabertura em rotina de leitura autorizada; não alterar funções existentes, não reativar endpoint expirado, não modificar o gate sem prova. Ferramentas disponíveis não oferecem conector direto ClickDesk e o piloto de fechamento existente usa lista fixa de outros IDs. Não publicar nova versão por este diagnóstico. Priorizar o neutro 1125517 e os oito bloqueados, usar IA apenas após evidência válida. Nenhuma exclusão, alteração de CSAT, fila, credenciais, funções implantadas ou Telefone/55PBX; nenhuma chamada à IA.