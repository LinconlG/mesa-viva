# Usar no próprio PC ou na rede local (LAN)

## Qual modo usar?

- **Só neste PC, como antes:** `npm run build` e `npm start`. O LiveKit nativo continua na configuração já ajustada para Chrome/Firefox. Nada dela é alterado pelo modo LAN.
- **Outros computadores/aparelhos na mesma rede:** use o novo Compose LAN com HTTPS local, descrito abaixo. Não precisa de domínio público, DuckDNS, certificado público nem encaminhamento de portas no roteador.
- **Jogadores pela internet:** use o [guia de produção](servidor-producao.md), não este modo LAN.

Este pacote LAN exige Linux, Node/npm nas versões do projeto (os comandos auxiliares usam somente módulos nativos), Docker Engine com Docker Compose e usuário não root com permissão para usar Docker. Não foi validado em Docker Desktop/rootless. Docker precisa baixar imagens/dependências na primeira construção; a configuração não exige serviços de DNS/TLS públicos para a partida LAN.

## 1. Preparar a configuração neste PC

Na pasta `/home/linconl/Documents/RPG-webapp`:

```bash
npm run lan:configure -- --ip 192.168.15.10
```

Esse era o IP da interface Wi-Fi deste PC quando o modo foi preparado. Se mudou, use o IPv4 privado atual. O comando confere se ele realmente pertence a uma interface deste PC e, se não, lista opções. Não aceita IP público, loopback, IPv6 ou nome arbitrário neste incremento.

O comando gera `.env.lan` e `infra/livekit/lan.yaml` com credenciais aleatórias correspondentes, proprietário atual e permissão 600. Não imprime os segredos, não sobrescreve configuração existente silenciosamente e não altera `.env`, banco, firewall, roteador, certificados do sistema ou o LiveKit nativo. Os arquivos privados ficam fora do Git e da imagem Docker.

Repetir a configuração para o mesmo IP preserva as credenciais. Não compartilhe os arquivos privados, nem a saída de `docker compose config`/`inspect` com valores resolvidos.

## 2. Preservar as campanhas e iniciar

**Pare o `npm start` antes de iniciar a LAN.** O modo LAN monta a pasta `data` deste mesmo projeto, preservando campanhas, personagens, mapas e áudios guardados no SQLite. Não cria outra base vazia intencionalmente, não copia nem migra dados automaticamente. Nunca execute dois backends contra essa mesma pasta ao mesmo tempo, nem em outro computador por compartilhamento de rede.

O comando de início recusa a porta usual 3000 ocupada. Se você usa outro `PORT`, pare esse processo também; a verificação não é um bloqueio universal de banco. Se sua instalação usa `DATABASE_PATH` personalizado fora de `data/mesa-viva.sqlite`, revise o volume antes de usar a LAN: o script não o importa.

Você não precisa parar o LiveKit nativo já instalado, porque o LiveKit LAN usa portas diferentes. Ele não deve ser confundido com a nova instância do Compose.

```bash
npm run lan:up
```

Isso constrói a imagem e inicia app/voz. Se ainda não houver senha administrativa, o proxy LAN não é iniciado por esse comando: cadastre a senha do mestre em `http://localhost:3100` e repita `npm run lan:up`. O cadastro pode ser feito antes da abertura à rede; se o cookie `Secure` não for conservado no HTTP do localhost, faça login depois por HTTPS. Se o banco já tiver mestre configurado, esse passo é dispensado.

Com o proxy iniciado, o endereço da mesa será:

```text
https://192.168.15.10:8443
```

Use esse endereço **também no PC anfitrião** para a sessão LAN. A voz será direcionada automaticamente a `wss://192.168.15.10:8444`, e não ao localhost do computador de cada jogador. Sem configuração manual de URL por jogador.

**Ainda falta confiar no certificado local**, conforme a próxima seção. Só ignorar o aviso de certificado não é a configuração suportada para liberar microfone/WebSocket seguro. O agente não executou o início dos containers ou uma chamada LAN.

## 3. Confiar na autoridade certificadora local

Depois que o proxy iniciar, exporte apenas o certificado público da CA:

```bash
npm run lan:certificate
```

O arquivo resultante é `lan-root.crt`, na raiz do projeto. O comando mostra seu fingerprint SHA-256, não exporta chaves privadas e não instala confiança automaticamente. Se o arquivo já existir, ele não é sobrescrito: preserve/renomeie a cópia antes de exportar de novo.

Transfira **somente esse `.crt` público** aos aparelhos da partida por um meio confiável e compare o fingerprint com o exibido no PC anfitrião. Nunca distribua o volume de dados do Caddy, `root.key`, chaves intermediárias ou `.env.lan`.

Importe a CA como autoridade confiável para sites:

- **Firefox:** use o gerenciador de certificados em Configurações → Privacidade e Segurança → Certificados → Ver certificados → Autoridades → Importar. Escolha a confiança para identificar sites. O Firefox pode usar um armazenamento separado do sistema.
- **Chrome/Chromium e outros aparelhos:** importe no gerenciador de certificados/autoridades locais do navegador ou no armazenamento de autoridades confiáveis do sistema, conforme a plataforma. Importar apenas como certificado pessoal não equivale a confiar na CA para sites.
- Reinicie/reabra o navegador se necessário. Abra a mesa HTTPS **sem aviso de certificado**; confira também `https://IP:8444` sem erro de TLS. Essa segunda URL é sinalização de voz, não outra mesa.

Faça isso no PC anfitrião e em cada aparelho de jogador. Instalar uma CA concede confiança aos certificados assinados por ela, não só ao RPG: aceite apenas sua própria CA e proteja o volume que contém suas chaves. Remova essa confiança quando não precisar mais dela. Nada disso é aplicado automaticamente ao sistema.

O Caddy mantém a mesma CA no volume `mesa-viva-lan_lan-caddy-data`. Não apague esse volume numa atualização comum, ou todos precisarão confiar numa nova CA. O nome do projeto é fixado pelos comandos LAN para evitar selecionar outros volumes acidentalmente.

Referências: [HTTPS local do Caddy](https://caddyserver.com/docs/automatic-https#local-https), [contexto seguro para microfone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#privacy_and_security).

## 4. Portas e alcance da rede

| Porta | Escuta | Uso |
| --- | --- | --- |
| `8443/TCP` | Somente IP LAN escolhido | Mesa HTTPS |
| `8444/TCP` | Somente IP LAN escolhido | Voz WSS |
| `17882/UDP` | Somente IP LAN escolhido | Mídia WebRTC |
| `3100/TCP` | `127.0.0.1` | Backend interno/cadastro inicial |
| `17880/TCP` | `127.0.0.1` | LiveKit API/sinalização interna |
| `12019/TCP` | `127.0.0.1` | Administração interna do Caddy |

Não usa portas 80/443 nem o LiveKit nativo em 7880/7882. O proxy LAN usa HTTP/1.1 e HTTP/2, sem listeners HTTP/3 em UDP. A mídia LAN está em UDP; ICE/TCP e TURN estão desativados neste pacote. Wi-Fi de convidados, isolamento entre clientes do ponto de acesso, VPNs ou firewall podem impedir a conexão mesmo na mesma casa. Não há garantia de passagem por redes isoladas/restritivas.

Não foi aberta nenhuma regra. Se seu firewall bloquear as três primeiras portas, permita somente a sub-rede confiável/interface escolhida, preservando SSH e regras existentes. Não libere tudo nem encaminhe essas portas no roteador. Um IP privado sozinho não substitui firewall e autenticação; dispositivos com rota até ele e permissão de rede podem alcançá-lo.

## 5. Conferência manual

1. No anfitrião e em outro computador da LAN, abrir a URL HTTPS e conferir certificado confiável.
2. Entrar como mestre e jogador aprovado, conferir cena ativa, movimentação e chat. Como o host do endereço mudou de localhost para o IP LAN, cookies antigos podem não se aplicar: login/aprovação nesse navegador podem ser necessários. Dados do banco não são apagados.
3. Entrar na voz, liberar microfone explicitamente, usar fones e conferir PTT/volume/distância. Testar Chrome e Firefox em dispositivos diferentes.
4. Fechar/revogar sessão e conferir o bloqueio; reiniciar o modo LAN e conferir persistência de campanhas e da CA.

Comandos:

```bash
npm run lan:status
npm run lan:down
npm run lan:up
```

`lan:down` usa `docker compose down` **sem `-v`**, preserva a pasta `data` e os volumes de certificados. Nenhum dos comandos apaga campanhas. Para voltar ao modo antigo, pare a LAN com `lan:down` antes de usar `npm start`.

Não inicie o modo produção e o LAN contra o mesmo banco. Não execute limpeza de volumes para tentar corrigir uma falha.

## 6. Se o IP mudar

Prefira reservar o IP deste PC no DHCP do roteador, se quiser estabilidade. Sem mudar o roteador, pode atualizar a configuração quando o IP mudar:

```bash
npm run lan:down
npm run lan:configure -- --ip NOVO_IP_PRIVADO --update-ip
npm run lan:up
```

O comando altera só os campos de IP e preserva credenciais; arquivos privados continuam com permissão restrita. Caddy emite certificado para o novo IP com a mesma CA persistida. Atualize o endereço enviado aos jogadores. Não é necessário reinstalar a CA se o volume que a contém foi preservado.

Este modo usa o IPv4 escolhido: não o copie para outro computador sem gerar a configuração daquela máquina. Backup/restauração completos continuam pendentes no próximo incremento operacional.
