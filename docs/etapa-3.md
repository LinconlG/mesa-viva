# Etapa 3 — Personagens, fichas e reutilização

## Incremento 3.1 — Ficha D&D 5e persistente

- ficha D&D 5e (modelo de 2014), exibida abaixo dos personagens e acessível pelo mestre e pelo jogador proprietário;
- identidade, classe, nível, experiência, inspiração e seis atributos com modificadores;
- resistências, as 18 perícias e níveis de proficiência/especialização;
- CA, iniciativa, deslocamento, PV, dados de vida e testes contra a morte;
- ficha própria de magias com círculos adicionáveis, magias individuais, componentes, descrição, alcance, duração, CD, ataque mágico e espaços máximos/gastos/disponíveis;
- moedas, equipamentos, proficiências, idiomas, ataques, características, personalidade, história e notas;
- autorização validada no servidor para impedir edição de personagens alheios;
- ficha incluída na exportação da campanha.

## Próximos incrementos

- atalhos de rolagem (dependem do módulo de dados);

## Incremento 3.2 — Inventário e recursos estruturados

- itens adicionáveis com nome, quantidade, descrição, equipado e sintonizado;
- moedas, tesouros e anotações anteriores preservados;
- recursos e cargas adicionáveis com usos máximos/disponíveis e referência de recuperação;
- gastar um uso e restaurar usos são ações explícitas; restauração exige confirmação;
- dados persistidos na ficha do personagem com as mesmas permissões de mestre/proprietário;
- alterações são gravadas pelo botão Salvar ficha.

## Validação manual pelo proprietário

1. Abrir uma ficha pelo painel do mestre, preencher campos, salvar e recarregar.
2. Abrir a mesma ficha na sessão do jogador associado e confirmar os mesmos valores.
3. Confirmar que um jogador não consegue acessar a ficha de outro personagem por URL de API.
4. Adicionar itens, alterar quantidade, marcar equipado/sintonizado, salvar e recarregar.
5. Adicionar um recurso, gastar/restaurar usos, salvar e conferir a persistência.

## Incremento 3.3 — Modelos de NPC e cópias independentes

- painel Modelos de NPC na campanha para criar, renomear, editar ficha e excluir modelos;
- na ferramenta Tokens da cena, selecionar um modelo e criar de 1 a 20 criaturas;
- cada criatura recebe identidade, ficha, PV, inventário, magias e recursos próprios;
- criaturas criadas começam ocultas dos jogadores por padrão; o mestre pode desmarcar essa opção;
- a ficha individual abre abaixo da cena pelo token, e também está disponível na lista de personagens da campanha;
- editar ou excluir um modelo não altera criaturas já criadas; remover um token mantém a ficha;
- criação em lote é atômica e respeita campanha e bloqueio da camada Tokens;
- modelos são privados do mestre e incluídos na exportação da campanha.

Validação manual: criar um modelo Goblin, salvar PV e recursos, gerar cinco cópias, alterar a ficha de apenas uma delas e confirmar que as outras quatro e o modelo mantêm seus valores. Excluir o modelo deve preservar todas as cópias.

## Incremento 3.4 — Familiares, invocações e retratos

- criação pelo mestre de familiar/invocação vinculados a um personagem da mesma campanha;
- cada criatura tem ficha própria e recebe inicialmente o jogador do personagem vinculado, com reatribuição pelo mestre;
- envio, troca e remoção de retrato pela ficha, pelo mestre ou pelo jogador proprietário;
- autorização conferida no servidor para o envio e leitura de retratos;
- retratos armazenados na biblioteca da campanha e usados por padrão em novos tokens vinculados;
- trocar/remover o retrato não modifica a imagem dos tokens existentes; o mestre pode escolhê-la no editor do token;
- vínculo de familiar/invocação concede controle conforme atribuição, sem conceder visão adicional nesta etapa.

Validação manual: criar um familiar e uma invocação, verificar a associação ao jogador e suas fichas independentes. Enviar um retrato como jogador e criar um novo token desse personagem. Conferir que outro jogador não pode acessar ou substituir o retrato por URL de API.
