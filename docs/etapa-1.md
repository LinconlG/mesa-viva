# Etapa 1 — Campanhas, convidados e persistência

## Vertical implementada

- senha administrativa armazenada com `scrypt`, salt individual e comparação segura;
- cookie administrativo HTTP-only com validade de 12 horas;
- criação de no máximo duas campanhas ativas;
- sala aberta/fechada e convite rotativo por campanha;
- link público `/entrar/<convite>` com prévia da sala e formulário de entrada;
- solicitação pública de entrada por nome;
- aprovação como novo participante ou recuperação de participante existente;
- recusa de solicitação e revogação imediata de todas as sessões do participante;
- cookie individual HTTP-only com validade de 90 dias;
- recuperação de sessão e de personagens vinculados ao participante;
- personagens persistentes por campanha, com criação no painel e associação/desassociação a jogadores;
- associação de personagem durante a aprovação, por personagem existente ou criação imediata;
- isolamento de participantes, pedidos, personagens e sessões por campanha no SQLite;
- edição de nome e resumo da campanha;
- arquivamento reversível que fecha a sala e suspende sessões sem apagar dados;
- restauração respeitando o limite de duas campanhas ativas;
- exportação JSON de campanha, participantes, personagens e solicitações sem senhas, cookies ou tokens;
- painel responsivo com campanhas, convite, solicitações, participantes e personagens;
- modo demonstrável da prévia estática salvo em `localStorage`.

## Tempo real

- Socket.IO autentica o mestre pelo cookie administrativo e o jogador pelo cookie de sessão;
- cada conexão entra apenas na sala da própria campanha;
- presença online é contabilizada por participante e publicada na sala da campanha;
- o painel do mestre recebe a lista de solicitações, participantes, personagens e presença sem recarregar a página;
- solicitações, aprovações, recusas, revogações, personagens e abertura/fechamento da sala disparam atualizações;
- revogar um participante encerra os sockets daquele participante e atualiza a presença;
- o conteúdo de solicitações e personagens é enviado apenas para sockets administrativos autenticados;
- uma nova conexão recebe o retrato autorizado atual da campanha observada, sem depender de eventos antigos.

## Segurança do fluxo

O link de convite não carrega a senha do mestre. Um nome repetido não comprova identidade. Cada solicitação recebe um segredo de reivindicação separado; a sessão do jogador só é emitida ao navegador que conhece esse segredo após a aprovação. O servidor armazena apenas hashes dos tokens de sessão e valida o token administrativo com HMAC e comparação de tempo constante.

A associação de personagem é sempre uma decisão do mestre. O jogador recebe apenas os personagens vinculados ao seu próprio participante na recuperação de sessão. Um personagem pode ser transferido entre jogadores sem apagar a ficha ou o histórico da campanha.

## Verificação automatizada

- teste de integração de campanhas: limite de duas, abertura da sala, solicitação, aprovação, reivindicação, recuperação e revogação;
- teste do ciclo administrativo: edição, exportação sanitizada, arquivamento, restauração e recuperação após reinício;
- teste de integração de personagens: criação, associação na aprovação, recuperação na sessão, desvinculação e recusa de solicitação;
- teste de limite de seis participantes ativos por campanha;
- teste de tempo real: autenticação administrativa, observação da campanha, presença do jogador, nova solicitação e desconexão por revogação;
- testes de domínio cobrem grids, snap, colisão, visão, raio e atenuação de voz.

Resultado local: **17 testes aprovados** (12 de domínio e 5 de integração), tipagem e build sem erros. O fluxo também foi validado manualmente pelo proprietário com navegadores independentes e reinício do servidor.

## Critério de conclusão

- mestre e jogadores mantêm sessões independentes;
- recarregar ou reiniciar o servidor preserva campanhas, personagens e acessos;
- aprovação, recuperação em outro navegador e revogação foram exercitadas;
- duas campanhas permanecem isoladas e limitadas pela interface;
- campanha pode ser exportada, arquivada e restaurada sem exclusão destrutiva.

Próximo marco: **Etapa 2 — biblioteca, mapas e cenas**.
