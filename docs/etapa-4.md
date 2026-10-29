# Etapa 4 — Visão, luz e obstáculos

## Incremento 4.1 — Paredes, portas, janelas e colisão

- ferramenta Paredes permite desenhar segmentos com dois cliques no mapa;
- tipos: parede, porta e janela; seleção pelo mapa ou pela lista, alteração de tipo e remoção;
- portas e janelas podem ser abertas e fechadas pelo mestre;
- salvamento imediato por cena, persistência no banco e inclusão na exportação;
- camada Objetos controla a visualização e o bloqueio da edição dos segmentos;
- o servidor verifica todo o trajeto de cada movimento do jogador, incluindo o raio lógico do token e sua ocupação;
- paredes, janelas fechadas e portas fechadas bloqueiam movimento; portas e janelas abertas liberam passagem;
- o mestre mantém a possibilidade de mover tokens através dos obstáculos;
- movimentos do jogador rejeitados retornam à posição anterior com mensagem;
- geometria da cena ativa é atualizada em tempo real; cenas preparadas continuam privadas.

## Uso e validação manual pelo proprietário

1. Na ferramenta Paredes, escolher Parede e ativar Desenhar segmentos. Clicar no início e no fim; Esc cancela o segmento em andamento.
2. Deixar um vão na parede e preenchê-lo com um segmento do tipo Porta. Abrir/fechar pela seleção da porta.
3. Confirmar como jogador que arrastar através de uma parede, janela ou porta fechada é rejeitado, inclusive soltando o token do outro lado. Portas abertas devem liberar a passagem quando o vão comportar o token.
4. Para contornar obstáculos, mover o token em trechos. O trajeto atual é uma linha reta entre a origem e o destino; caminhos com pontos intermediários pertencem às ferramentas de movimento futuras.
5. Recarregar a cena e confirmar a persistência dos segmentos e do estado das portas. Verificar o bloqueio da edição pela camada Objetos.

## Validação da etapa

A validação visual e dos fluxos em sessões independentes é feita pelo proprietário.

## Incremento 4.2 — Visão individual e observadores

- ferramenta Névoa controla a visão individual por cena e a autorização/alcance em metros de cada token;
- novos tokens de personagens principais controlados por jogador recebem autorização inicial; familiares, invocações, NPCs e tokens livres precisam de autorização explícita;
- jogador escolhe apenas entre observadores visíveis autorizados e sob seu controle; a seleção persiste por cena/participante;
- máscara totalmente opaca fora do alcance e da linha de visão; sem observador autorizado, o mapa fica oculto;
- paredes e portas fechadas bloqueiam visão; janelas e portas abertas deixam ver;
- filtros de criaturas calculados no servidor e enviados individualmente por sessão, inclusive em reconexão, movimento e mudança de porta;
- imagens de tokens são autorizadas conforme a visibilidade atual também nas URLs diretas;
- mestre continua recebendo os tokens completos para preparação;
- memória de exploração, luz, visão no escuro e prévia como jogador ficam para os próximos incrementos.

Validação manual: atribuir tokens a dois jogadores, separá-los por parede, habilitar Visão individual e comparar suas telas. Conferir que a janela permite ver sem atravessar, a porta altera a visão ao abrir/fechar e o familiar só aparece na seleção de observador depois de autorizado. Revogar a permissão deve remover a visão imediatamente.

A imagem completa do mapa é fornecida ao navegador autorizado; a máscara visual não protege os pixels já enviados. Dados e imagens de criaturas fora da visão atual são filtrados pelo servidor.

## Incremento 4.3 — Memória de exploração

- opção Memorizar áreas exploradas na ferramenta Névoa, independente da ativação da visão individual;
- áreas exploradas aparecem escurecidas fora da visão atual; áreas desconhecidas permanecem totalmente opacas;
- criaturas continuam filtradas pela visão atual no servidor e não permanecem na memória do cenário;
- memória persistida por cena e token observador, sem compartilhar automaticamente o histórico entre personagem e familiar;
- desativar a memória apenas oculta seu histórico; reativá-la o restaura;
- desligar a visão individual não registra o mapa inteiro como explorado;
- mestre pode limpar um observador selecionado ou todos os observadores da cena, com confirmação;
- após limpar, a área atualmente vista pelos jogadores conectados volta a ser registrada;
- memória armazenada em pequenas células do mapa, verificadas nos cantos e centro, sem acumular imagens de criaturas;
- mudar para outro mapa ou para outras dimensões inicia uma nova memória; alterações de grid mantêm as áreas do mapa já descobertas;
- exploração registra posições confirmadas; teleporte do mestre não revela trajetos intermediários.

Validação manual: habilitar Visão individual e Memorizar áreas exploradas. Mover um observador para fora da área inicial e conferir o piso escurecido, sem criaturas fora da visão. Recarregar, trocar de observador e alternar as duas opções. Limpar a memória individual e a memória da cena e conferir a nova exploração.

## Incremento 4.4 — Névoa manual

- opção Ativar névoa manual na ferramenta Névoa, independente da visão individual;
- botões Revelar área e Ocultar área permitem marcar retângulos com dois cliques em cantos opostos;
- prévia do retângulo durante a marcação e contornos coloridos para o mestre;
- a região mais recente prevalece onde há sobreposição;
- regiões salvas imediatamente, listadas para remoção e incluídas na exportação da configuração de visão;
- Desfazer última região remove a operação mais recente, sem apagar as outras;
- névoa manual sozinha começa oculta e mostra somente as áreas reveladas pelo mestre;
- junto da visão individual, regiões manuais prevalecem sobre a visão dinâmica e a memória: ocultar esconde a área e suas criaturas, revelar libera a área;
- criaturas explicitamente ocultas pelo mestre continuam protegidas mesmo em áreas reveladas;
- configuração e regiões são protegidas pelo bloqueio de Iluminação e névoa;
- controles Mão/Cursor também se aplicam à névoa manual; Esc cancela a marcação atual.

Validação manual: desativar Visão individual e ativar Névoa manual. Revelar um retângulo e conferir mapa/tokens no jogador. Ocultar uma parte e revelá-la de novo para confirmar a precedência. Desfazer a última região, recarregar e verificar a persistência. Repetir com visão individual e memória ativas.

## Incremento 4.5 — Prévia como jogador

- seletor Ver como jogador no topo do painel lateral da cena;
- consulta usa o mesmo filtro de visão, obstáculos, névoa manual, exploração e criaturas do jogador;
- mestre pode conferir o observador selecionado pelo participante ou simular outro observador autorizado;
- seleção da prévia não altera a escolha de observador do jogador;
- prévia disponível para cenas preparadas sem ativá-las na sala;
- exploração é lida e calculada sem gravar alterações no histórico;
- prévia atualiza a partir das alterações da cena recebidas pelo mestre;
- ferramentas de edição e movimento de tokens no mapa ficam desativadas enquanto a prévia está ativa; câmera continua livre;
- retorno explícito à visão do mestre, com câmeras da prévia e do mestre separadas;
- rota protegida pelo acesso administrativo e validação de participante/observador da mesma campanha.

Validação manual: comparar a prévia de dois participantes com suas sessões. Escolher um familiar autorizado na prévia, confirmar que o observador do jogador não mudou, sair e voltar à visão do mestre. Abrir uma cena preparada na prévia e confirmar que a cena da sala não mudou. A prévia de uma cena preparada não deve gravar exploração.

## Incremento 4.6 — Iluminação e visão no escuro

- ferramenta Luz com ambiente em luz plena, penumbra ou escuridão;
- fontes fixas com posição marcada no mapa ou informada em porcentagem;
- fontes vinculadas a tokens acompanham sua movimentação;
- luz plena e alcance total em metros por fonte: por exemplo, plena até 6 m e total de 12 m deixa penumbra entre 6 e 12 m;
- criação, edição, ativação/desativação e remoção de até 30 fontes por cena;
- contornos de alcance para preparação do mestre e persistência da configuração na cena/exportação;
- paredes e portas fechadas recortam a luz; janelas e portas abertas permitem sua passagem;
- configuração de visão no escuro por observador em Névoa, com 0 para desativar;
- visão no escuro melhora penumbra para luz plena e escuridão para penumbra dentro do alcance configurado, sempre limitada pelo alcance geral de visão;
- mapa e tokens em áreas escuras vistas por visão no escuro são mostrados em tons de cinza;
- memória registra somente áreas visíveis com a luz e os sentidos atuais;
- filtragem de criaturas e imagens permanece no servidor; prévia como jogador usa o mesmo cálculo;
- revelações manuais prevalecem sobre as restrições de iluminação;
- luz ambiente inicial plena preserva o comportamento das cenas existentes;
- iluminação afeta a visão individual; ao desligá-la, vale a exibição liberada pelo mestre e a névoa manual, quando ativa.

Validação manual: em uma cena com visão individual, escolher Escuridão e conferir um observador sem visão no escuro. Criar uma luz fixa, ajustar plena/penumbra e compará-la atrás de paredes, janelas e portas. Vincular uma fonte a um token, movê-lo e conferir o efeito na sessão do jogador. Configurar visão no escuro e comparar o mapa e os tokens em regiões escuras, de penumbra e iluminadas. Apagar a fonte e conferir que criaturas fora da visão não permanecem na memória.

Referência de interpretação de visão/luz: [Basic Rules 2014 — Adventuring](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/adventuring). Penalidades de testes, escuridão mágica e exceções específicas continuam sob decisão do mestre.

## Prévia de visão por token para o mestre

No painel direito, **Prévia de visão → Ver pelos olhos de um token** permite escolher qualquer token da cena, inclusive NPC sem dono, sem autorização de visão ou oculto. Usa alcance, visão no escuro, iluminação e obstáculos do token. Aplica visão individual apenas à prévia, mesmo se desligada na cena; não aplica memória nem revelações/ocultações manuais, para representar o campo de visão atual do token.

A consulta é exclusiva do mestre, somente leitura, sem alterar observadores, permissões, memória ou cena ativa. A edição fica bloqueada durante a prévia; **Voltar à visão do mestre** restaura a visualização completa. Prévia como jogador permanece separada e mantém as permissões desse participante. Tokens ocultos que não sejam o observador continuam omitidos; selecionar um token de outra cena é rejeitado.

Validação manual: escolher um NPC sem dono e conferir parede, porta, janela, fonte de luz e visão no escuro; comparar com prévia de jogador e sair da prévia. Confirmar que a sessão do jogador não mudou. Sem testes automatizados ou navegador pelo agente.
