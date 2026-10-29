# Etapa 2 — Cenas, biblioteca, grid e tokens

## Incremento 2.1 — Cenas

- cenas preparadas e uma cena ativa por campanha, com ativação explícita do mestre;
- workspace de cena com mapa, tela cheia, ferramentas laterais e barra inferior para editar outra cena sem alterar a exibição atual;
- upload de imagem e persistência de cenas/configuração;
- somente a cena ativa é entregue às sessões de jogador.

## Incremento 2.2 — Câmera e camadas

- câmera independente por usuário, persistida no navegador;
- arraste, zoom centrado no cursor e comandos de reenquadramento;
- camadas persistentes com controles de visibilidade e bloqueio;
- bloqueios efetivos de fundo, grid e tokens; desbloqueio precisa ser salvo antes de modificar a camada.

## Incremento 2.3 — Biblioteca, grid completo e tokens

- biblioteca por campanha para mapas, ilustrações, retratos e tokens, com busca, miniaturas, remoção protegida e reutilização do mesmo arquivo;
- grade quadrada, hexagonal vertical/horizontal e sem grade, com tamanho, deslocamentos, cor, opacidade, espessura, visibilidade e encaixe;
- calibração da escala por distância conhecida;
- tokens vinculados a personagens ou criados como NPCs, com imagem, rotação, controle atribuído, ocupação lógica e tamanho visual independentes;
- mestre pode ocultar, revelar, bloquear, reatribuir e remover tokens;
- jogadores recebem apenas tokens visíveis da cena ativa e só movem tokens atribuídos a eles; autorização e encaixe são verificados no servidor.

## Validação manual pelo proprietário

O agente não inicia testes automatizados, build, servidor ou navegador. Ao executar a aplicação localmente, confira:

1. Importar assets nas quatro categorias, pesquisar e reutilizar um mapa em mais de uma cena.
2. Ajustar tipos de grid, deslocamentos, transparência, espessura e calibração; salvar e recarregar.
3. Criar tokens de personagem e NPC, atribuir a jogadores, alterar tamanho/ocupação, ocultar, bloquear e remover.
4. Com uma sessão de jogador, confirmar que cenas preparadas e tokens ocultos não aparecem e que só os tokens atribuídos podem ser movidos.
5. Bloquear Fundo, Grid e Tokens e confirmar que as ações correspondentes ficam indisponíveis até desbloquear e salvar.

## Próximos incrementos

- ferramentas de paredes, portas, luz e névoa;
- régua, áreas de efeito, desenhos, marcações, pings e duplicação/reutilização avançada de cenas e tokens.
