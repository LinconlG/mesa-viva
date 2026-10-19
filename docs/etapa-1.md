# Etapa 1 — Campanhas, convidados e persistência

## Vertical implementada

- senha administrativa armazenada com `scrypt`, salt individual e comparação segura;
- cookie administrativo HTTP-only com validade de 12 horas;
- criação de no máximo duas campanhas ativas;
- sala aberta/fechada e convite rotativo por campanha;
- solicitação pública de entrada por nome;
- aprovação como novo participante ou recuperação de participante existente;
- cookie individual HTTP-only com validade de 90 dias;
- recuperação de sessão e revogação imediata de todas as sessões do participante;
- isolamento de participantes, pedidos e sessões por campanha no SQLite;
- painel responsivo com campanhas, convite, solicitações e participantes;
- modo demonstrável da prévia estática salvo em `localStorage`.

## Segurança do fluxo

O link de convite não carrega a senha do mestre. Um nome repetido não comprova identidade. Cada solicitação recebe um segredo de reivindicação separado; a sessão do jogador só é emitida ao navegador que conhece esse segredo após a aprovação. O servidor armazena apenas hashes dos tokens de sessão.

## Verificação automatizada

O teste de integração cria duas campanhas, rejeita a terceira, abre a sala, solicita entrada, aprova o jogador, recupera a sessão e confirma que a revogação invalida o acesso.

## Próximos incrementos

- editar, arquivar e exportar campanhas pela interface;
- associar personagens durante a aprovação;
- propagar solicitações e presença por Socket.IO;
- ensaiar reinício dos containers com recuperação do estado;
- validar mestre e dois jogadores em navegadores independentes.
