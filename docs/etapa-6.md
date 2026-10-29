# Etapa 6 — Chat, diário, notas e documentos

## Incremento 6.1 — Chat temporário da sessão

- Mestre: ferramenta **Chat** na lateral esquerda da cena. Jogador: **Chat da sessão**, abaixo do mapa, inclusive em tela cheia. Chat é da campanha, não da cena; trocar o mapa não encerra a conversa.
- Mensagem pública para toda a sala ou privada entre mestre e um jogador. Mestre escolhe o destinatário; jogador tem apenas a própria conversa com o mestre. Autor, destino, horário e modalidade aparecem no histórico.
- Permissões aplicadas no servidor tanto ao histórico quanto aos eventos: mensagens privadas não são enviadas aos outros jogadores ou a outra campanha. Participantes revogados perdem autorização. Sem renderização de HTML, scripts, anexos ou links automáticos: conteúdo é texto simples escapado pelo React.
- Até 4000 caracteres por mensagem e 10 mensagens por autor em 10 segundos. Reenvio após falha usa o mesmo comando, sem duplicar a mensagem na sessão. Reutilizar comando com outro conteúdo é rejeitado.
- Histórico paginado em grupos de 50, filtro público/privado, atualização e reconexão. Rolagem do histórico não salta ao fim enquanto o usuário lê mensagens antigas; botão avisa novas mensagens e permite voltar ao fim.
- **Preferência explícita do proprietário:** histórico somente durante a sessão. Sessão corresponde ao período em que a sala está aberta. Mensagens e confirmações ficam apenas na memória do servidor; fechar/arquivar a sala ou reiniciar o servidor elimina o histórico. Reabrir começa sem mensagens anteriores. Fechar somente uma aba não encerra a sessão dos demais.
- Não grava chat em SQLite, armazenamento do navegador ou exportação/backup. Histórico usa `Cache-Control: no-store`. Reinício/reabertura muda o identificador da sessão e impede reenviar um comando antigo como se pertencesse à sessão nova. Até 5000 mensagens por sessão como limite de memória; envio exige sala aberta inclusive para o mestre.

Validação manual pelo proprietário: abrir sala, mestre e dois jogadores; enviar pública e privadas em ambas as direções e comparar históricos. Conferir destinatário obrigatório no mestre, isolamento de campanhas, texto com marcação HTML, mudança de cena, mensagens anteriores e reconexão. Fechar/reabrir a sala e reiniciar o servidor devem zerar histórico; recarregar só a página deve recuperá-lo enquanto a sessão continua aberta.

Verificação: TypeScript e consistência de diff. Sem testes automatizados, navegador, publicação ou início do servidor. Validação visual/funcional pendente pelo proprietário.

## Diário e notas — removidos por solicitação do proprietário

A funcionalidade de diário/notas foi retirada das telas do mestre e dos jogadores, das rotas e dos eventos. Não deve ser reintroduzida sem pedido explícito. A migração e os registros existentes permanecem no banco para evitar perda de dados; o chat temporário continua funcionando normalmente.

A barra esquerda de ferramentas do mestre foi ampliada em 20%: de 76 px para 91,2 px.

Documentos e pistas também foram pulados por solicitação do proprietário. Desenvolvimento segue para o painel de músicas e efeitos importados (etapa 7), sem diário/notas.
