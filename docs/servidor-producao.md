# Servidor — preparação da implantação

Este é o pacote inicial da etapa 9, **ainda não uma implantação validada**. Nenhum servidor foi iniciado, publicado ou alterado pelo agente. O uso local com `npm start` e o LiveKit instalado neste PC continuam separados.

Se a intenção for jogar apenas na mesma rede, use o [modo LAN com HTTPS local](rede-local.md), sem domínio público. Este guia continua reservado à implantação pública futura.

## 1. Topologia e requisitos

Destino: uma VM Linux com Docker Engine e Docker Compose, usando rede do host. Não usar este Compose em Docker Desktop, Docker rootless ou num host onde outro processo já ocupe as portas abaixo. Não rodar duas cópias desta implantação no mesmo host.

Os três containers usam `network_mode: host` para evitar descoberta de gateway e encaminhamento adicional de mídia. Aplicação e sinalização do LiveKit escutam somente em loopback; Caddy recebe as conexões públicas. Essa escolha reduz isolamento de rede entre containers e host: usuários/processos locais devem ser confiáveis. Nenhum container recebe socket Docker ou modo privilegiado.

| Serviço | Endereço/porta | Acesso |
| --- | --- | --- |
| RPG | `127.0.0.1:3000/TCP` | Somente host/proxy |
| LiveKit API/sinalização | `127.0.0.1:7880/TCP` | Somente host/proxy/backend |
| Caddy HTTP/HTTPS | `80/TCP`, `443/TCP`, `443/UDP` | Público; UDP 443 é HTTP/3 opcional |
| LiveKit ICE/TCP | `7881/TCP` | Público, fallback de mídia |
| LiveKit ICE/UDP multiplexado | `7882/UDP` | Público, mídia principal |

O Caddy também usa administração local em `127.0.0.1:2019`; não a exponha. Certificados/configurações do Caddy e banco/assets/backups têm volumes nomeados. Imagens de Node e LiveKit foram consultadas no registro e possuem manifests Linux AMD64 e ARM64; valide a arquitetura real do servidor (`uname -m`) antes de instalar. Não se infere arquitetura pelo número de OCPU.

Limites iniciais editáveis no Compose: app 2 GB/1 CPU, voz 1 GB/1 CPU, proxy 256 MB/0,5 CPU. São limites por container, não uma garantia de capacidade. A sessão piloto e a carga de duas campanhas ainda precisam ser avaliadas.

## 2. DNS/DDNS e acesso externo

Configure **dois nomes DNS diferentes**, por exemplo um para a mesa e outro para a voz, ambos apontando para o IP público da VM. No DuckDNS, crie/atualize os dois nomes na sua conta. O token do provedor não pertence ao aplicativo nem deve ser colocado no Git ou compartilhado no chat.

Se o IP mudar, mantenha os registros atualizados pelo mecanismo de DDNS do provedor. Não foi instalado agendador de DDNS. Consulte a [especificação do DuckDNS](https://www.duckdns.org/spec.jsp). Não deixe um registro AAAA apontando para um IPv6 sem roteamento/firewall funcional.

Na Oracle, revise tanto a lista de segurança/NSG da VCN quanto o firewall do sistema. Libere somente as entradas web/mídia listadas acima. **Preserve o acesso SSH existente**, inclusive se usar uma porta diferente de 22. Não execute `ufw enable` ou altere política padrão antes de revisar isso. Nenhuma regra é aplicada por estes arquivos.

Em notebook/rede doméstica, CGNAT, NAT e encaminhamento de portas precisam ser tratados separadamente. Um túnel HTTPS não garante transporte da mídia. A descoberta de IP externo do LiveKit exige conectividade de saída; a implantação final precisa ser validada a partir de outra rede.

Referências: [HTTPS automático do Caddy](https://caddyserver.com/docs/automatic-https), [portas do LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## 3. Configuração privada no servidor futuro

Na pasta do projeto copiada para o servidor, usando um usuário não root:

```bash
cp infra/production.env.example .env.production
cp infra/livekit/production.example.yaml infra/livekit/production.yaml
chmod 600 .env.production infra/livekit/production.yaml
id -u
id -g
```

Edite os arquivos antes de iniciar qualquer serviço:

- `.env.production`: defina `RPG_DOMAIN` e `VOICE_DOMAIN` sem `https://`, porta ou caminho; substitua todos os exemplos. Defina `LIVEKIT_UID`/`LIVEKIT_GID` com os IDs não root do proprietário do YAML. Registre uma versão em `APP_IMAGE_TAG` para permitir manter imagens anteriores.
- Gere dois valores independentes com `openssl rand -hex 16` (chave) e `openssl rand -hex 32` (segredo). Faça isso no seu terminal privado e não envie os resultados ao chat.
- Coloque a chave e o segredo tanto nas variáveis correspondentes do `.env.production` quanto no mapa `keys:` do `infra/livekit/production.yaml`. Eles precisam ser idênticos nos dois arquivos.
- Mantenha `bind_addresses: [127.0.0.1]`, porta de sinalização 7880, `use_external_ip: true`, TCP 7881 e UDP 7882. Não copie o IP de Wi-Fi nem as credenciais deste PC para a VM.

O YAML privado é montado somente para leitura. Credenciais e `.env*` são excluídos do contexto Docker; o YAML privado também é ignorado pelo Git. Variáveis de ambiente do container continuam visíveis a quem administra Docker: restrinja esse acesso.

O perfil `server` recusa os domínios de exemplo, chaves de desenvolvimento, segredo curto, URLs incompatíveis ou cookies sem `Secure`. O Compose deriva a URL pública `wss://VOICE_DOMAIN` e usa `http://127.0.0.1:7880` internamente.

Validação de configuração, **sem iniciar containers**:

```bash
docker compose --env-file .env.production -f compose.production.yaml config --quiet
```

Não compartilhe a saída de `config` sem `--quiet`, nem de `docker inspect`: ela pode conter os segredos resolvidos. Não mescle `compose.production.yaml` com o Compose de desenvolvimento; ele é um arquivo independente.

## 4. Construir e cadastrar o mestre antes de publicar

Os comandos desta seção são para você executar no servidor quando decidir implantar. Não foram executados pelo agente.

```bash
docker compose --env-file .env.production -f compose.production.yaml build app
docker compose --env-file .env.production -f compose.production.yaml pull voice proxy
docker compose --env-file .env.production -f compose.production.yaml up -d app voice
docker compose --env-file .env.production -f compose.production.yaml ps
```

O primeiro cadastro de senha administrativa deve ocorrer **antes de iniciar o proxy público**, evitando que outra pessoa ocupe o cadastro inicial. Do seu computador, abra um túnel SSH (adapte usuário, IP e porta SSH, se necessário):

```bash
ssh -N -L 3300:127.0.0.1:3000 USUARIO@IP_DO_SERVIDOR
```

Abra `http://localhost:3300`, acesse o painel do mestre e cadastre uma senha forte. Se o navegador não conservar o cookie `Secure` no acesso HTTP do túnel, o cadastro ainda deve concluir; faça o login novamente por HTTPS depois. Confirme no host que `/api/admin/status` informa `configured: true` antes de expor o proxy. Não configure a primeira senha por uma página pública recém-aberta.

Depois do cadastro:

```bash
docker compose --env-file .env.production -f compose.production.yaml up -d
```

O Caddy tenta emitir/renovar os certificados dos dois domínios quando DNS e conectividade externa estiverem corretos. Falha de DNS/portas não é resolvida pelo Compose. Abra a URL HTTPS de `RPG_DOMAIN`; não use diretamente o IP ou a porta interna do app.

## 5. Verificação manual e operação

Confira login do mestre, aprovação de convidado, Socket.IO, upload de mapa, ficha e persistência após reinício. Compare os listeners com a tabela da seção 1. A configuração pública deve enviar cookies de sessão com `HttpOnly`, `SameSite` e `Secure`.

Confira voz em Chrome e Firefox, primeiro numa rede e depois em dois acessos de internet diferentes. Confirme distância, mestre global, isolamento entre campanhas, fechamento/revogação, reconexão e microfone opcional.

**TURN ainda não está configurado neste pacote base.** ICE/TCP 7881 é uma alternativa a UDP, mas não atende toda rede corporativa/VPN/NAT. Se os acessos de teste exigirem TURN/TLS, adapte a topologia seguindo a [implantação oficial em VM](https://docs.livekit.io/transport/self-hosting/vm/). Não abra um segundo servidor TURN na 443 já ocupada pelo Caddy nem inicie duas instâncias de LiveKit. Etapa 8 externa e etapa 9 não estão encerradas enquanto isso não for avaliado.

Comandos habituais:

```bash
docker compose --env-file .env.production -f compose.production.yaml ps
docker compose --env-file .env.production -f compose.production.yaml logs --tail=80 app proxy voice
docker compose --env-file .env.production -f compose.production.yaml restart app
docker compose --env-file .env.production -f compose.production.yaml stop
docker compose --env-file .env.production -f compose.production.yaml up -d
```

Reiniciar voz encerra as chamadas. O LiveKit tem até três minutos para encerramento gracioso; isso pode atrasar uma parada. Os logs têm rotação, mas podem conter metadados de sala/participantes: revise antes de compartilhar.

`stop` preserva volumes. **Nunca use `down -v`, `volume rm` ou limpeza de volumes para atualizar**: isso pode apagar campanhas, imagens, áudios e certificados. Mudar o nome do projeto Compose faz parecer que os dados desapareceram por selecionar outros volumes; mantenha `mesa-viva-production` ou planeje uma migração explícita.

## 6. Atualização e trabalho restante

Para a instalação existente, há agora um [script Python de atualização por SSH para Linux e Windows](deploy-ssh.md), executado no PC com `python3 scripts/deploy.py` (Linux) ou `py scripts/deploy.py` (Windows). Ele identifica o commit, constrói uma imagem na VM, cria snapshot de dados/arquivos com o app parado e tenta recuperar a instalação anterior se a troca falhar. Acrescente `--status` para consultar a identificação da imagem em execução. O procedimento ainda precisa de validação operacional do proprietário; o script não foi executado contra a VM pelo agente.

Antes de atualizar dados reais, tenha backup íntegro e restauração validada. O snapshot do deploy cobre a troca de versão; **a rotina geral de backup/restauração, com cópia fora da VM e restauração validada, continua pendente**. Não trate exportação sem importação validada como recuperação comprovada.

Após essa proteção estar disponível: registre o código/`APP_IMAGE_TAG` anterior, escolha uma nova tag para a nova imagem, revise mudanças de schema, construa a nova versão e aplique `up -d app`. Preserve a imagem anterior. Reverter código sem restaurar um snapshot compatível pode ser inseguro após migrações; não prometa rollback só trocando a imagem.

Ainda pendentes: backup/restauração completos, guias de uso, validação de rede/TURN, reinício do host, restauração em ambiente separado e piloto com seis jogadores + mestre (e carga adicional de duas campanhas). Nenhuma medição de capacidade foi realizada nesta entrega.
