# LiveKit — instalação neste PC e no servidor

## 1. O que já foi instalado neste PC

Instalação em 21/10/2026: **LiveKit Server 1.13.10**, Linux x86_64. Binário oficial baixado da release e conferido com o SHA-256 publicado pelo projeto.

- Executável: `/home/linconl/.local/bin/livekit-server` (atalho para a versão abaixo).
- Versão instalada: `/home/linconl/.local/share/mesa-viva/livekit/1.13.10/livekit-server`.
- Configuração: `/home/linconl/.config/mesa-viva/livekit-local.yaml`.
- Serviço: `/home/linconl/.config/systemd/user/mesa-viva-livekit.service`.
- Estado inicial: ativo e habilitado para iniciar no login deste usuário. Não foi configurado para iniciar antes do login.
- Sinalização: `ws://127.0.0.1:7880`.
- Mídia: `192.168.15.10:7882/UDP`, IP atual deste PC na rede local, após ajuste de compatibilidade com Firefox. Sinalização permanece em loopback. ICE/TCP continua desativado.

Esta instalação é **apenas para desenvolvimento neste computador**. Nenhum firewall/roteador foi alterado. A porta UDP de mídia escuta na interface de rede local (sujeita às regras existentes do firewall), mas a sinalização/API segue restrita ao próprio PC; isso não configura acesso de jogadores remotos. Não use `127.0.0.1` como endereço para jogadores remotos: ele aponta para o próprio computador de cada pessoa.

As credenciais locais `devkey` / `secret` são exemplos públicos do modo de desenvolvimento. **Nunca reutilizá-las no servidor público.** O modelo reproduzível fica em [infra/livekit/local.yaml](../infra/livekit/local.yaml).

### Ajuste local para Firefox

O relatório `about:webrtc` mostrou candidatos do Firefox pela interface de rede e somente candidato `127.0.0.1` do LiveKit, sem pares ICE. Habilitar `media.peerconnection.ice.loopback` não resolveu a tentativa relatada. Por autorização do proprietário, a configuração instalada passou a usar `rtc.node_ip: 192.168.15.10`, `rtc.ips.includes: [192.168.15.10/32]` e `rtc.enable_loopback_candidate: false`. Esse é o IP atual da interface Wi-Fi deste PC, não um endereço a copiar para o futuro servidor. Ainda requer validação manual de chamada no Firefox.

Se o DHCP ou a rede mudar, atualize os dois campos de IP no arquivo instalado e reinicie somente o LiveKit. Mantenha `bind_addresses: [127.0.0.1]`, `use_external_ip: false` e `tcp_port: 0` para preservar o escopo local da sinalização. `.env`, código do RPG e modelo de produção não precisam mudar por causa deste ajuste.

O arquivo `infra/livekit/local.yaml` preserva a configuração original inteiramente em loopback, para referência/reversão. Para reverter, copie esse modelo para `/home/linconl/.config/mesa-viva/livekit-local.yaml` e reinicie o serviço. Após concluir os testes, a preferência experimental de loopback do Firefox pode ser restaurada ao padrão.

### Comandos de operação local

```bash
systemctl --user status mesa-viva-livekit.service --no-pager
systemctl --user restart mesa-viva-livekit.service
systemctl --user stop mesa-viva-livekit.service
systemctl --user start mesa-viva-livekit.service
journalctl --user -u mesa-viva-livekit.service -n 40 --no-pager
/home/linconl/.local/bin/livekit-server --version
```

Para impedir o início no login, sem apagar a instalação:

```bash
systemctl --user disable --now mesa-viva-livekit.service
```

Para habilitar novamente:

```bash
systemctl --user enable --now mesa-viva-livekit.service
```

Não execute uma segunda instância manual enquanto o serviço estiver ativo: as portas já estarão ocupadas.

## 2. Limite desta entrega

Para jogadores em outros computadores na mesma rede, use o novo [modo LAN](rede-local.md), com LiveKit próprio em outras portas, HTTPS local e CA confiável nos aparelhos. Não substitua a configuração nativa deste PC pela configuração LAN manualmente.

**A integração está implementada, ainda pendente de validação manual da chamada.** Há painel de voz por distância, emissão de tokens autenticada, microfone opcional, pressionar para falar e observador autorizado. O mestre configura alcances/curva e pode liberar voz global temporária. Não há gravação de voz pelo aplicativo. Veja os passos de validação em [etapa-8.md](etapa-8.md).

O servidor carrega `.env` da raiz na inicialização direta; variáveis já definidas no processo prevalecem. Neste PC foi criado `.env` ignorado pelo Git com as três variáveis locais de `.env.example`. Execute `npm run build` e depois `npm start`; abra `http://localhost:3000`, entre numa campanha com sessão aberta e use **Voz** no mestre ou **Voz da sessão** no jogador. Entre como jogador em outro perfil/navegador e use fones para testar. O microfone só é solicitado ao clicar em **Ativar microfone**. O serviço local não funciona para jogadores em outros PCs nem para o site hospedado.

## 3. Preparar o servidor futuro

Para a instalação conjunta do RPG + proxy HTTPS + LiveKit por Docker Compose, use o novo [guia de servidor](servidor-producao.md). O roteiro manual abaixo é uma alternativa; não execute serviço systemd e container LiveKit ao mesmo tempo nas mesmas portas.

Este roteiro usa Linux com systemd, acesso administrativo e uma instância única. Para Docker, TURN/TLS e redes mais restritivas, veja a seção 7 antes de escolher a implantação definitiva.

Tenha:

- domínio/subdomínio, por exemplo `voz.seu-dominio.com`, apontando para o IP público do servidor;
- acesso para configurar firewall e, se houver, encaminhamento de portas no roteador;
- certificado válido e proxy HTTPS/WSS;
- uma cópia atual do projeto no servidor.

Se a conexão estiver sob CGNAT, abrir portas no roteador não resolve sozinho: será necessário IP público, VPS ou outra solução de rede. Um proxy HTTP comum não transporta automaticamente a mídia UDP.

### 3.1 Baixar o binário oficial e conferir integridade

Execute no servidor. O exemplo fixa a mesma versão instalada no PC, sem atualizar automaticamente para outra release.

```bash
lk_version=1.13.10
case "$(uname -m)" in
  x86_64) lk_arch=amd64 ;;
  aarch64|arm64) lk_arch=arm64 ;;
  *) echo 'Arquitetura não coberta por este roteiro'; exit 1 ;;
esac
lk_archive="livekit_${lk_version}_linux_${lk_arch}.tar.gz"
lk_install_dir=$(mktemp -d /tmp/mesa-viva-livekit.XXXXXX)
cd "$lk_install_dir"
curl -fL --retry 2 -o "$lk_archive" "https://github.com/livekit/livekit/releases/download/v${lk_version}/${lk_archive}"
curl -fL --retry 2 -o checksums.txt "https://github.com/livekit/livekit/releases/download/v${lk_version}/checksums.txt"
awk -v name="$lk_archive" '$2 == name { print }' checksums.txt | sha256sum --check -
```

**Só prossiga se a conferência terminar com `OK`.** Em caso de falha, interrompa e refaça o download, sem extrair/executar o arquivo.

```bash
tar -xzf "$lk_archive" livekit-server LICENSE
sudo install -m 755 livekit-server /usr/local/bin/livekit-server
/usr/local/bin/livekit-server --version
```

Se já houver LiveKit no servidor, salve a configuração e a versão anterior antes de substituir o executável. Não faça atualização durante a sessão de jogo.

### 3.2 Criar usuário e configuração

```bash
getent passwd livekit || sudo useradd --system --no-create-home --shell /usr/sbin/nologin livekit
sudo install -d -m 750 -o root -g livekit /etc/livekit
```

Na pasta do projeto, copie o modelo:

```bash
sudo install -m 640 -o root -g livekit infra/livekit/server.example.yaml /etc/livekit/livekit.yaml
sudo nano /etc/livekit/livekit.yaml
```

Gere um par de credenciais **novo**, no servidor:

```bash
/usr/local/bin/livekit-server generate-keys
```

Substitua os dois marcadores em `keys:` pelo par gerado. Guarde-o em local seguro; não cole o segredo no chat, em código público, prints ou commits. O arquivo real deve continuar com leitura restrita. Não acrescente `--dev` ao serviço de produção.

O modelo usa sinalização TCP 7880, ICE/TCP 7881 e ICE/UDP multiplexado em 7882. Ele escuta nas interfaces do servidor; **o firewall deve impedir acesso externo direto a 7880**, deixando a sinalização pública passar pelo proxy TLS.

`rtc.use_external_ip: true` permite descoberta do IP público. Servidores com NAT incomum podem exigir endereço explícito; nesse caso, configure `rtc.node_ip` com o IP público real e `use_external_ip: false`, conforme a documentação oficial. Não copie os filtros loopback da configuração local para produção.

### 3.3 Instalar o serviço de produção

Ainda na pasta do projeto:

```bash
sudo install -m 644 infra/livekit/livekit-server.service.example /etc/systemd/system/mesa-viva-livekit.service
sudo systemctl daemon-reload
sudo systemctl enable --now mesa-viva-livekit.service
sudo systemctl status mesa-viva-livekit.service --no-pager
```

Esse serviço usa `/usr/local/bin/livekit-server` e `/etc/livekit/livekit.yaml`, executando como usuário `livekit`. Ele é diferente do serviço `--user` instalado no PC.

## 4. HTTPS/WSS e proxy

Com Caddy instalado **diretamente no host**, acrescente ao Caddyfile existente, sem apagar seus outros sites:

```caddyfile
voz.seu-dominio.com {
    reverse_proxy 127.0.0.1:7880
}
```

Substitua o domínio pelo seu. Faça a validação e recarga pelo procedimento da sua instalação do Caddy. A URL pública usada pelo futuro cliente do RPG será `wss://voz.seu-dominio.com`.

Se ainda não tiver Caddy, siga a [instalação oficial](https://caddyserver.com/docs/install). Não instale um segundo proxy nas mesmas portas de outro já existente.

**Atenção ao Docker:** o `compose.yaml` atual do RPG utiliza um proxy dentro de container. Dentro dele, `127.0.0.1` é o próprio container, não o host onde este LiveKit foi instalado. Não copie o trecho acima sem adaptar a rede. Nesse cenário, use uma rede/endereço de host explícito com firewall adequado, ou a implantação Docker oficial da seção 7. A configuração completa de produção do RPG pertence à etapa 9 e não foi ativada nesta instalação.

## 5. Portas e firewall

Para o modelo deste repositório:

| Porta | Finalidade | Acesso externo |
| --- | --- | --- |
| 80/TCP | Certificado/redirecionamento pelo proxy | Conforme seu proxy |
| 443/TCP | HTTPS/WSS público | Sim |
| 7880/TCP | API/sinalização interna do LiveKit | Não; somente proxy/backend autorizado |
| 7881/TCP | Alternativa ICE/TCP | Sim |
| 7882/UDP | Mídia WebRTC multiplexada | Sim |

Se usar UFW, confira primeiro a regra de SSH para não perder acesso remoto. Exemplos de liberação depois de ajustar o proxy:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 7881/tcp
sudo ufw allow 7882/udp
sudo ufw status numbered
```

Esses comandos **não** ativam o UFW, não abrem SSH e não corrigem regras antigas. Confirme política de entrada, regras existentes e bloqueio de 7880 antes de publicar. Repita as permissões necessárias no firewall da hospedagem e no roteador. Este roteiro não executou mudanças de firewall no PC.

Como usamos `rtc.udp_port: 7882`, não é necessário abrir também a faixa UDP 50000–60000. Se trocar para a configuração por faixa, adapte firewall e configuração juntos. Referência: [portas do LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## 6. Configuração futura do RPG

O backend precisa do mesmo par de credenciais usado em `keys:`:

```dotenv
LIVEKIT_URL=wss://voz.seu-dominio.com
LIVEKIT_API_KEY=SUA_CHAVE_DE_PRODUCAO
LIVEKIT_API_SECRET=SEU_SEGREDO_DE_PRODUCAO
```

O segredo deve ficar **somente no backend**. O navegador recebe um token temporário limitado à sala, não a chave secreta. Não use prefixo `VITE_` para esse segredo. A inicialização direta deste RPG carrega `.env` da raiz. Em Compose, passe as variáveis ao container por `environment`/`env_file`; o arquivo `.env` do Compose por si só pode servir apenas para interpolação.

Se o backend for containerizado, defina `LIVEKIT_INTERNAL_URL=http://livekit:7880` (adapte ao endereço realmente alcançável pelo backend) para a API administrativa. `LIVEKIT_URL` continua sendo o endereço WS/WSS alcançável pelos navegadores. Sem a URL interna, o backend usa a pública convertida para HTTP/HTTPS.

## 7. TURN e redes restritivas

O modelo mínimo fornecido não inclui TURN. UDP 7882 e ICE/TCP 7881 podem não bastar em redes corporativas, VPNs ou NAT restritivo. Antes de usar a voz numa sessão externa, configure e valide o fallback de rede.

Para implantação completa com TURN/TLS, recomendo seguir o [gerador oficial para máquinas virtuais](https://docs.livekit.io/transport/self-hosting/vm/). Ele prepara uma composição própria com proxy e TURN. Escolha **essa implantação ou o serviço manual acima**: não deixe duas instâncias disputando as mesmas portas.

TURN/TLS e HTTPS podem disputar 443. A solução exige o desenho de rede do gerador, proxy de camada 4 ou endereço dedicado — não basta acrescentar um bloco HTTP ao Caddyfile. Não abra 5349 imaginando que isso resolverá automaticamente clientes que só permitem 443. O modelo `server.example.yaml` é uma base, não uma promessa de conectividade em todas as redes.

## 8. Validação manual

1. Confirmar que o serviço está ativo e sem erros nos logs.
2. Conferir HTTPS do RPG e WSS do LiveKit; não permitir certificado inválido.
3. Entrar como mestre e jogador autorizado, em dispositivos com fones, aceitando o microfone por ação explícita.
4. Conferir isolamento de duas campanhas, usuário pendente sem acesso e revogação/fechamento de sala.
5. Usar dois acessos de internet diferentes e conferir mídia, reconexão e fallback TURN.
6. Só depois validar distância dos tokens, push-to-talk, volume e sessão prolongada.

Nesta entrega foram conferidos versão, checksum, estado do serviço e listeners locais. **Não foram executados testes automatizados, navegador, captura de microfone, teste de chamada ou `npm start`.**

## 9. Atualização e recuperação

Mantenha cópia privada da configuração e registre versão/checksum antes de atualizar. Faça download e conferência como na seção 3.1, pare o serviço, substitua o binário e reinicie fora do horário de jogo. Se houver problema, volte ao binário anterior e à configuração compatível. Não publique backups que contenham as credenciais.

Referências oficiais: [release 1.13.10](https://github.com/livekit/livekit/releases/tag/v1.13.10), [uso local](https://docs.livekit.io/transport/self-hosting/local/), [implantação](https://docs.livekit.io/transport/self-hosting/deployment/) e [tokens/permissões](https://docs.livekit.io/frontends/reference/tokens-grants/).
