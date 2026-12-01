# Gate de implantação — 01/12/2026

Verificação em homologação: funções SQL de revalidação V2 instaladas; worker clickdesk-credit-recheck-v2 não listado; auditoria com zero decisões. A tentativa anterior de criar o código e publicar o worker foi bloqueada pela ferramenta de segurança do ChatGPT; a causa específica não foi informada. Não foi feita nova tentativa de contornar a restrição.

A implementação da Edge Function operacional ainda precisa ser concluída e revisada por um responsável com acesso autorizado. Não confundir a função clickdesk-closure-validation existente com a V2. O piloto de produção é somente leitura. Não há autorização técnica para substituir o worker antigo sem validação da nova integração.

Critérios de aceite: selecionar até quatro créditos automaticamente, ler histórico completo do ClickDesk, verificar versão e escopo, aplicar RPC atômica somente mediante evidência suficiente, conferir auditoria e resultado, impedir reativação por rotina legada e garantir que nenhuma alteração atinja o Telefone/55PBX ou autenticação. Se evidência inconclusiva, registrar revisão; não invalidar por hipótese. Após aceite, priorizar créditos desatualizados e verificar cobertura de novos tickets antes de publicar fechamento. Produção não deve ser alterada nesta etapa.

Referências na branch: credit-recheck-v2-homolog.sql, credit-transition-shadow-worker.ts, credit-worker-integration-results.md. Procedimento oficial de publicação: https://supabase.com/docs/guides/functions/deploy.
