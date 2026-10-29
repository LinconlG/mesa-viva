# Etapa 8 — Voz por distância

## Preparação — LiveKit neste PC

- Solicitado instalar o transporte neste computador e deixar tutorial para o servidor futuro.
- LiveKit Server 1.13.10 instalado no usuário `linconl`, a partir do binário oficial Linux amd64, com SHA-256 conferido.
- Serviço de usuário `mesa-viva-livekit.service` ativo e habilitado no login. Sinalização TCP 7880 e mídia UDP 7882 limitadas a `127.0.0.1`; ICE/TCP desativado na configuração local. Nenhuma porta de firewall/roteador aberta e nenhum serviço de sistema com root instalado.
- Modelos locais e de servidor em `infra/livekit/`. Tutorial completo em [instalacao-livekit.md](instalacao-livekit.md).
- `.env.example` documenta configuração local de desenvolvimento, sem inserir segredos reais ou mudar o comando de início do RPG.
- Verificações realizadas: versão do binário, checksum publicado, serviço ativo/habilitado e endereços dos listeners. Sem testes automatizados, navegador, chamada de voz ou `npm start`.

## 8.1 — Integração básica de voz global

- SDKs oficiais `livekit-server-sdk` e `livekit-client` instalados e fixados no lockfile.
- Backend autentica mestre ou participante aprovado, exige campanha não arquivada e sessão aberta. JWT de 30 segundos restrito à sala, microfone e assinatura de áudio; sem câmera, dados ou permissão de gravação. Segredo somente no backend.
- Sala de voz independente por campanha/geração. Fechamento, arquivamento ou revogação invalida a geração inteira: todos precisam entrar novamente. Limpeza administrativa periódica a cada 5 segundos remove salas antigas, inclusive após reinício do backend. Expiração de sessão também é reavaliada.
- Limite importante do LiveKit self-hosted: remover alguém não revoga JWT já emitido. Por isso a troca de geração isola os participantes autorizados; tokens antigos podem recriar a sala antiga até expirar/ser renovados pelo LiveKit, mas ela não é reutilizada pelo RPG e a limpeza periódica a remove. Falhas de rede podem atrasar a remoção; não é revogação instantânea absoluta.
- Mestre: ferramenta **Voz** à esquerda da cena. Jogador: seção **Voz da sessão**. Painel permanece montado ao alternar ferramentas/fechar seção, preservando a chamada. Sair da tela desconecta e libera captura.
- Entrada explícita apenas para ouvir; microfone separado e optativo, inicialmente mudo. Modo padrão pressionar para falar (Espaço, V ou B), botão para segurar, modo aberto, seleção de entrada/saída quando suportada, volume de vozes e participantes/fala ativa. Atalho não inicia fala ao digitar em campos. Perda de foco solta o PTT; reconexão exige reativar microfone.
- `.env` local criado com credenciais públicas do serviço de desenvolvimento e ignorado pelo Git. Inicialização direta do servidor carrega `.env` da raiz sem substituir variáveis de ambiente já fornecidas. `LIVEKIT_INTERNAL_URL` opcional separa API administrativa da URL pública.
- Sem gravação pelo aplicativo. Cada identidade tem uma conexão de voz por campanha; entrar de outra aba pode encerrar a conexão anterior.

### Validação manual pelo proprietário

1. Executar `npm run build` e depois `npm start`; abrir `http://localhost:3000` (ou a porta configurada). Não usar o site hospedado: o LiveKit instalado aceita somente loopback neste PC.
2. Abrir sessão da campanha e entrar como mestre em um navegador e jogador aprovado em outro perfil/navegador. Usar fones; para ouvir a própria voz, transmitir em apenas um dos acessos.
3. Entrar na chamada nos dois painéis. Ativar microfone em um, segurar o botão/tecla e verificar a escuta no outro. Conferir silenciar, modo aberto, volume e dispositivos.
4. Digitar no chat com Espaço/V/B e conferir que não inicia transmissão. Soltar tecla, trocar aba/janela e conferir interrupção.
5. Fechar sala ou revogar participante: chamada deve encerrar e exigir nova entrada dos acessos ainda autorizados. Conferir isolamento com outra campanha e bloqueio de acesso pendente.

Verificações de código: tipagem e whitespace; sem testes automatizados, build, navegador, chamada ou `npm start` executados pelo agente.

## 8.2 — Atenuação por distância e observador autorizado

- Voz por distância é o padrão. Backend calcula a distância euclidiana em metros na cena ativa, usando a mesma escala quadrada/hexagonal/livre e o encaixe visual dos tokens. Só envia ganhos individuais, nunca coordenadas dos outros observadores.
- Alcances por campanha: volume pleno até 3 m e silêncio a partir de 18 m inicialmente. Mestre pode salvar outros alcances (máximo 1000 m) e escolher curva linear, suave ou acentuada. Migração 24 armazena configuração/revisão; incluída na exportação da campanha. Edições concorrentes exigem recarregar a versão atual.
- Observador único compartilhado com a visão da cena: seleção explícita autorizada, senão personagem principal, senão primeiro token controlado não oculto com visão concedida. Escolher no painel de voz atualiza também a visão; escolher na cena atualiza a voz. Não soma personagens/familiares.
- Mestre fala globalmente e ouve todos por padrão. Pode simular a escuta de um token da cena ativa sem alterar a câmera ou o alcance da própria fala. A simulação não é reaproveitada em outra cena.
- Sem observador autorizado, jogador ouve o mestre, mas não fala como personagem nem escuta outros personagens por distância. Interface bloqueia ativação e backend restringe publicação no LiveKit; reconciliação de permissões ocorre a cada segundo. Recuperar autorização requer reativar o microfone.
- Modo global temporário, controlado apenas pelo mestre, permite conversa/preparação sem tokens. Encerra ao fechar/renovar a sala ou reiniciar o backend. Alcances/curva persistem.
- Ganhos personalizados via Socket.IO em até 200 ms após o estado confirmado no servidor, com heartbeat de 1 s. Cálculo usa cache por campanha/observador a cada ciclo. Cliente aplica ganho por faixa com Web Audio e multiplica pelo volume local de vozes, sem afetar músicas/efeitos. Sem heartbeat por 2,5 s, escuta/microfone são silenciados até recuperar estado; microfone exige reativação.
- Paredes, portas, janelas, luz, névoa e câmera não entram no cálculo. Estéreo direcional ainda não implementado.
- Como previsto no plano, atenuação é mecânica de jogo no fluxo normal, não confidencialidade contra clientes modificados: o SFU compartilha faixas na mesma sala e o ganho final é aplicado no cliente. Conversas privadas exigiriam canais autorizados separados.
- Verificações realizadas: tipagem e whitespace. Sem testes automatizados, build, navegador, microfone ou chamada executados pelo agente.

### Validação manual deste incremento

1. Executar `npm run build`, reiniciar com `npm start` e entrar na chamada em acessos separados. O LiveKit deste PC continua limitado a localhost.
2. Para conferir distância entre jogadores, usar mestre + dois jogadores aprovados, cada um com token autorizado na cena ativa. Ou usar dois acessos (jogador transmitindo + mestre) e selecionar outro token em **Escuta do mestre** para simular a distância.
3. No modo por distância, aproximar/afastar tokens: voz plena até 3 m, redução até 18 m e silêncio além disso. A movimentação precisa estar confirmada, não apenas em prévia. Conferir grids quadrados, hexagonais e livres.
4. Alterar zoom/câmera, colocar parede entre tokens e alterar iluminação: o volume não deve mudar. Trocar observador para familiar autorizado deve usar somente sua posição.
5. Mudar alcances/curva e salvar. Ativar modo global: todos devem se ouvir mesmo sem token; retornar ao modo por distância deve restaurar as restrições.
6. Sem simulação, o mestre deve ouvir todos e ser ouvido por todos. Perder token/controle/visão concedida deve bloquear a fala do jogador; recuperar deve permitir reativação. Conferir troca da cena ativa e isolamento de campanhas.

Validação real da chamada, reconexão e duas redes externas/fallback ainda pendente com o proprietário; etapa 8 não declarada concluída.

## Ajuste de instalação local — Firefox

- Chrome conectou; Firefox autenticou e abriu a sinalização, mas falhou em ICE. Relatório fornecido pelo proprietário em Downloads mostrou candidatos locais da interface de rede, remoto somente em `127.0.0.1` e nenhuma combinação ICE, mesmo com preferência de loopback habilitada.
- Com autorização explícita, a configuração instalada neste PC passou a anunciar/escutar mídia UDP no IP atual `192.168.15.10:7882`. Sinalização/API continuam em `127.0.0.1:7880`, sem ICE/TCP e sem alterações em firewall/roteador. Ajuste não aplicado ao modelo de produção nem ao `.env` do RPG.
- Serviço LiveKit reiniciado para aplicar a configuração; chamadas existentes precisam entrar novamente. Compatibilidade de chamada ainda depende de validação manual do proprietário. Instruções de manutenção/reversão no tutorial de instalação.

## Diagnóstico removido

O proprietário confirmou que o ajuste local do LiveKit resolveu a conexão no Firefox. O painel de diagnóstico, coleta de estatísticas e relatório copiável foram removidos a pedido, sem alterar voz por distância ou a configuração local que resolveu a conexão. Validação em duas redes externas e fallback de transporte continuam pendentes.
