# Etapa 5 — Dados, combate e ferramentas de mesa

## Incremento 5.1 — Rolagens e histórico

Implementado:

- Mestre: ferramenta **Dados** na lateral da cena. Jogador: **Dados e histórico**, abaixo do mapa, também disponível em tela cheia.
- Fórmulas com d4, d6, d8, d10, d12, d20 e d100; soma e subtração, por exemplo `2d6+3` e `1d20+5`.
- Vantagem/desvantagem em uma fórmula contendo exatamente um d20 positivo; exibe os dois resultados e o escolhido.
- Resultado e decomposição gerados no servidor com aleatoriedade criptográfica, sem avaliar código da fórmula.
- Modos público, somente mestre e jogador + mestre. Neste último modo, o mestre precisa escolher um jogador da campanha; para o jogador, o destinatário é ele próprio. O histórico identifica o destinatário das novas rolagens privadas. Expressão e resultado secretos não são enviados ao autor no modo somente mestre, nem ao histórico ou socket de jogadores não autorizados.
- Histórico persistente por campanha; painel mostra as últimas 100 rolagens autorizadas e recupera atualizações ao reconectar. Exportação administrativa inclui as rolagens.
- Até 100 dados, 20 termos e 150 caracteres por expressão; até 10 rolagens por autor/campanha em 10 segundos. Jogador só cria rolagens com sala aberta.
- Identificador de comando persistido: tentar novamente após falha confirma a mesma rolagem, sem repetir o resultado ou evento. Reutilizar o identificador com outro conteúdo é rejeitado.
- Montagem visual com quantidades independentes para cada tipo de dado, controles +/−, bônus/penalidade e opção de limpar. Vários dados iguais ou diferentes são rolados juntos, com resultado individual na decomposição e total combinado. A digitação de fórmulas continua disponível. Atalhos ligados aos campos da ficha, macros e combate ainda não estão neste incremento.

Validação manual pelo proprietário: abrir mestre e dois jogadores na mesma campanha; comparar os três modos no histórico de cada um; testar `2d6+3`, d20 com vantagem/desvantagem, fórmula inválida e reconexão; confirmar isolamento entre campanhas. Recarregar a página deve preservar os resultados.

Verificação realizada: TypeScript e consistência de diff. Sem navegador, servidor de prévia ou testes automatizados.

## Incremento 5.2 — Iniciativa, rodadas e turnos

- Ferramenta **Combate** na lateral do mestre; requer cena ativa e permite selecionar tokens para compor um encontro independente por cena.
- Iniciativa manual ou botão de rolagem d20 + campo Iniciativa da ficha; tokens sem ficha usam bônus zero. Decomposição da última rolagem disponível ao mestre.
- Ordenação decrescente explícita, mantendo a ordem dos empates; setas permitem corrigir desempates e qualquer posição. Alterar iniciativa não reordena silenciosamente nem muda o participante atual.
- Iniciar/encerrar sem apagar a lista, avançar/voltar, pausar/retomar o avanço dos turnos, definir participante atual e corrigir rodada. Avançar após o último aumenta a rodada; voltar do primeiro retorna ao último da rodada anterior, sem ultrapassar o início do encontro.
- Adicionar/retirar tokens não modifica fichas. Tokens excluídos da cena são retirados da lista e a seleção atual é corrigida.
- Jogadores acompanham a lista, rodada e turno na área **Iniciativa e turnos**, inclusive em tela cheia. Somente tokens presentes na visão autorizada entram no histórico de estado e eventos enviados ao jogador; turnos não visíveis mostram uma indicação genérica, sem nome, posição ou iniciativa da criatura oculta.
- Estado persistente e sincronização em tempo real; revisão impede sobrescritas concorrentes e identificador de comando evita duplicar avanço ou rolagem após falha de rede. Reconexão recupera estado autorizado. Exportação administrativa inclui estado e registro de comandos.
- Retornar turno ou corrigir ordem não altera PV, recursos ou fichas. Pausa neste incremento interrompe apenas avanço dos turnos, não a movimentação no mapa.

Validação manual: incluir tokens de jogador e NPC, preencher/rolar iniciativa, ordenar e ajustar empates; iniciar, avançar uma rodada, voltar e pausar/retomar. Conferir em dois jogadores com visões diferentes, excluir token participante e recarregar páginas. Mudança para outra cena não deve misturar encontros.

## Incremento 5.3 — Movimento por turno e orçamento

- Servidor autoriza movimento apenas do token controlado pelo jogador que estiver no turno atual. Pausa de turnos ou pausa de movimento bloqueiam jogadores; mestre continua reposicionando livremente, inclusive fora do turno e atravessando paredes, sem cobrar movimento.
- Caminho declarado pelo arraste, com até 256 pontos e colisão em cada trecho. Quadrados usam uma célula por passo diagonal, hexágonos usam distância axial entre centros; sem encaixe/sem grid, custo contínuo euclidiano respeita a escala da cena. Diagonais alternadas e seleção de outras políticas no quadrado ainda não estão neste incremento.
- Orçamento inicial deriva do modo de deslocamento da ficha; tokens sem ficha recebem 9 m e podem ser ajustados pelo mestre. Modos caminhar, voar, nadar, escalar e escavar. Trocar modo mantém orçamento e gasto atuais, sem conceder uma nova reserva; na próxima entrada natural em turno, o orçamento usa a velocidade do modo escolhido mais o extra recorrente.
- Prévia validada de token, visão e luz transmitida em tempo real, com posição temporária dentro de transação revertida. Não salva exploração nem gasta movimento. Soltar confirma caminho e cobrança juntos; cancelar ou desconectar restaura o retrato confirmado. O servidor restaura a posição visual após cessarem as prévias, sem deixar posição gratuita persistida.
- Caminhos acima do saldo são rejeitados integralmente. Jogador vê metros pretendidos/confirmados, custo e restante. Retornar fisicamente consome deslocamento novamente.
- Orçamento, gasto, extra recorrente e multiplicador de custo são ajustáveis pelo mestre. Para Dash ou exceção só no turno atual, ajustar Orçamento deste turno; Extra por turno permanece nos próximos turnos. Terreno difícil pode usar multiplicador 2.
- Início de um novo turno pela progressão natural renova orçamento; voltar turno, reordenar, definir turno ou mudar modo não restaura silenciosamente o gasto. Reiniciar combate é uma ação explícita de novo encontro.
- Desfazer último movimento deste turno pelo mestre restaura origem e cobrança, apenas se o token ainda estiver no destino desse comando e o gasto pertencer à mesma entrada de turno/encontro. Cadeados continuam protegendo posição. Correção aritmética do gasto também está disponível.
- Posição, cobrança e comando confirmado persistidos atomicamente; reenvio do mesmo identificador não desconta duas vezes. Interface oferece confirmação do movimento pendente após falha ambígua de conexão. Outro movimento não começa enquanto houver confirmação pendente.
- Pausa geral de movimento na ferramenta Combate funciona mesmo com combate desligado. Modo e orçamento de um jogador são enviados apenas para os tokens sob seu controle e visíveis; criaturas ocultas continuam fora dos eventos de iniciativa.
- Exportação administrativa inclui comandos de movimento e correções.

Ajuste de interface: o mestre pode arrastar tokens com o Cursor em qualquer ferramenta, exceto durante desenho/marcação ativa. O seletor persistente no painel direito alterna **Contabilizar movimento** (padrão em cena ativa, respeita turno/saldo/obstáculos e permite controlar NPCs sem dono) e **Reposicionar livremente** (sem cobrança). Em cenas preparadas, o movimento é sempre livre. Controles de cada integrante do encontro começam recolhidos para o mestre e expandem ao clicar no nome/iniciativa.

Validação manual pelo proprietário: iniciar encontro com dois tokens, tentar mover fora do turno, gastar saldo em vários arrastes e ultrapassá-lo; contornar obstáculos e conferir quadrado/hex/sem grid; cancelar arraste, pausar, voltar turno e reconectar. Conferir luz durante prévia e saldo somente após soltar. Testar ajuste para Dash, multiplicador 2, troca de modo sem recarga e desfazer pelo mestre. Recarregar deve preservar posições e gasto.

Verificação: TypeScript e diff; sem testes automatizados, navegador ou início do servidor.

## Incremento 5.4 — PV, condições, efeitos e concentração

- Dentro de cada integrante expansível de **Combate**, o mestre acompanha PV atuais/máximos/temporários, aplica dano/cura digitados e corrige PV, condições, concentração e observações.
- PV de tokens com personagem usam a própria ficha; não existe uma cópia de PV por encontro. NPCs com fichas independentes mantêm seus próprios PV. Tokens sem ficha têm estado próprio persistente.
- Dano consome temporários antes dos atuais e não deixa PV abaixo de zero; cura é limitada ao máximo. Conceder PV temporários é ajuste explícito do valor, sem soma automática. Resistência, vulnerabilidade, morte, testes contra a morte e mudanças de condições permanecem manuais.
- Condições são nomes livres separados por vírgula. Concentração registra nome da magia/efeito; dano deixa lembrete para conferir o teste, sem rolar ou encerrar automaticamente. O mestre pode marcar conferido ou limpar/trocar a concentração.
- Até 30 efeitos adicionáveis, com nome, origem, duração textual e lembrete de término por rodada ou início/fim do turno do próprio token. Avançar turnos marca lembretes; não remove efeitos nem desfaz alterações. Voltar turno não apaga lembretes. Remoção é explícita.
- Estado auxiliar é compartilhado entre cenas do mesmo personagem e permanece ao retirar o token do encontro; tokens sem ficha usam registro ligado ao próprio token. Estado e histórico entram na exportação administrativa.
- Jogadores veem PV e estado apenas dos seus tokens visíveis, sem controles de alteração por este painel. Os outros integrantes mantêm linhas compactas apenas de nome/iniciativa. Não são enviados PV/efeitos/observações de NPCs ou personagens de outros jogadores.
- Alterações são transacionais, versionadas e auditadas; repetir comando após falha não duplica dano/cura/efeitos. Desfazer último ajuste exige que não haja mudança posterior de PV/estado; correção manual permanece disponível.
- Ficha aberta recebe alterações de PV sem sobrescrever os outros campos. Se o próprio PV estiver sendo editado, a edição é preservada e o salvamento detecta conflito. **Atualizar PV** carrega apenas os valores confirmados; não descarta os demais campos.

Validação manual pelo proprietário: configurar máximos e temporários, aplicar dano/cura, conferir na ficha e recarregar; testar concentração e conferência após dano, adicionar efeito com término na próxima rodada/início/fim de turno e remover manualmente. Comparar mestre e dois jogadores, testar dois NPCs independentes, uma ficha aberta durante ajuste e desfazer o último ajuste.

Verificação: TypeScript e consistência de diff. Sem testes automatizados, navegador ou início do servidor.

Próximo incremento: régua, áreas de efeito, ping e ferramentas de mesa.

## Janela flutuante de combate do mestre

- Botão **Combate** abre uma janela não modal para preparar participantes e iniciativas. Iniciar combate a abre automaticamente; recarregar uma cena ativa com combate em andamento também recupera a janela.
- Arrastar pelo título move a janela; arrastar o canto inferior direito redimensiona. Os mesmos controles aceitam setas do teclado. Dimensão/posição ficam salvas localmente por cena, com limites da tela e ajuste ao entrar/sair de tela cheia.
- Minimizar ou usar Escape fora de campos não encerra nem pausa o encontro. Reabrir pelo botão Combate ou pelo atalho minimizado. Painel fica montado enquanto minimizado para preservar comandos pendentes e edições.
- Sem bloqueio ou fundo modal: mapa e demais ferramentas continuam acessíveis. Prévia como jogador/NPC esconde temporariamente a janela sem descartar seu estado.
- Lista compacta com nome, iniciativa, PV e destaque do turno. Clique em um integrante mostra apenas os controles dele dentro da própria janela. Controles de próximo/anterior/pausa ficam acima da lista, e ajustes de preparação/correção/encerramento ficam em **Gerenciar encontro**.
- A lateral passa a mostrar apenas o acesso à janela; interface do jogador e regras de combate não foram alteradas.

Validação manual: abrir Combate, selecionar tokens, rolar/ordenar iniciativas e iniciar; mover/redimensionar/minimizar/reabrir; clicar em integrantes diferentes; conferir mapa utilizável, tela cheia e recarregamento. Sem navegador ou testes automatizados pelo agente.

## Incremento 5.5 — Régua e caminho de medição

- Mestre: ferramenta **Régua** na barra esquerda, usando Cursor. Jogador: botão **Régua** dentro do mapa, também disponível em tela cheia. A barra do mapa permite ativar/desativar sem mover tokens.
- Clique marca início e pontos intermediários, até 128 pontos; o trecho até o cursor é prévia. **Concluir** ou Enter fixa o resultado. Clique após concluir começa um novo caminho; **Desfazer ponto**/Backspace remove o último e **Limpar**/Escape apaga a medição.
- Encaixe opcional nos centros do grid, com origens/deslocamentos iguais aos padrões quadrado e hexagonal. Nos dois hexágonos, mede distância axial; sem grid ou sem encaixe, mede o caminho contínuo pela escala da cena.
- Quadrado com encaixe oferece diagonal de uma célula, diagonais alternadas 1/2 células e distância euclidiana. A alternância continua entre pontos intermediários, sem reiniciar a contagem a cada trecho.
- Exibe metros por trecho e total, com tamanho de texto/traços consistente ao usar zoom. Botão do meio ainda arrasta o mapa; a Mão do mestre permite suspender a régua e navegar.
- Medição é temporária, local e privada. Não envia pontos para outros usuários, não move tokens, não gasta recursos, não altera cobrança de combate, não verifica colisão/terreno e não revela criaturas ou pixels sob a névoa. Só a própria linha pode ser desenhada sobre a máscara.
- Trocar cena ou configuração de geometria limpa pontos; mudar escala atualiza os metros. A régua não cria marcações persistentes nem modifica camadas protegidas.

Validação manual pelo proprietário: medir dois pontos e um caminho com curva nos três grids/sem grid; comparar diagonais em quadrado e conferir deslocamentos do grid; usar zoom, pan com botão do meio, concluir/desfazer/limpar e tela cheia. Conferir que tokens, saldo de movimento e sessão de outro usuário não mudaram.

Verificação: TypeScript e consistência de diff. Sem testes automatizados, navegador ou início do servidor.

## Incremento 5.6 — Áreas de efeito e ping

- Barra no rodapé do mapa, compartilhada pelo mestre e jogador, inclusive em tela cheia: **Áreas de efeito** e **Ping**. Não substitui a régua; ferramentas de marcação e régua são alternadas para não arrastar tokens acidentalmente. Botão do meio continua movendo a câmera.
- Círculo/esfera projetada com raio em metros, cone de 90° com alcance, linha e retângulo/cubo projetado com comprimento e largura. Rotação em graus, cor e encaixe opcional da origem nos centros do grid. Escala respeita quadrados, ambos os hexágonos e configuração de metros por célula.
- Clique posiciona uma prévia privada. **Compartilhar área** publica; selecionar uma área permite reposicionar, ajustar e salvar ou remover. Retângulo/linha partem do centro da borda inicial; rotação zero aponta para a direita. O autor pode alterar suas áreas; o mestre pode alterar/remover todas. Até 50 áreas por cena.
- Áreas são persistidas por cena (migração 19), recuperadas ao reconectar/reiniciar e incluídas na exportação administrativa. Cena preparada aceita apenas o mestre; jogadores só acessam a cena ativa da própria campanha com sala aberta. Trocar cena não autoriza acesso às marcações da cena preparada.
- Ping é público e temporário, dura três segundos e não altera câmera/enquadramento. Limite de frequência no servidor. Formatos e coordenadas são validados; efeitos ocultos/bloqueados não aceitam alterações e a camada oculta não renderiza as marcações.
- Desenhos podem aparecer sobre a névoa como anotações intencionais, mas não revelam pixels, criaturas ou luzes. Áreas não aplicam dano, condições, custo de movimento ou colisão; paredes não recortam seus formatos. Prévia não é compartilhada até salvar. Sair/Escape encerra a ferramenta sem apagar áreas confirmadas.

Validação manual pelo proprietário: abrir mestre e dois jogadores, posicionar/publicar os quatro formatos; conferir escala nos três grids, rotação, cor, encaixe, edição e remoção. Jogador não deve editar marcações de outro autor; mestre pode. Testar ping, tela cheia, alternância com régua, cadeado/visibilidade de Efeitos e troca de cena. Recarregar/reiniciar deve manter áreas, nunca recuperar pings antigos.

Verificação: TypeScript e consistência de diff. Sem testes automatizados, navegador ou início do servidor. Validação visual/funcional pendente pelo proprietário.

Próxima etapa do plano: etapa 6 — chat, diário, notas e documentos. Não iniciada.
