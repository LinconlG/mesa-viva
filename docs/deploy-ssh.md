# Atualizar a Oracle pelo PC (Linux e Windows)

Execute no computador onde está o código. O script usa Python 3.9+, Git e o cliente OpenSSH e envia o commit local por SSH. Utiliza somente a biblioteca padrão do Python: não precisa executar `pip install`. Não precisa de Node.js, Docker, rsync, Bash ou tar no PC para fazer deploy. O build acontece na VM Linux com Docker Engine/Compose v2, Bash, tar e flock.

Padrões desta instalação:

- SSH: `ubuntu@163.176.162.140`, porta 22;
- pasta remota: `~/mesa-viva`;
- projeto Compose: `mesa-viva-production`;
- configuração existente: `.env.production` e `compose.production.yaml`;
- serviços existentes: `app`, `proxy` (Caddy) e `voice` (LiveKit).

A pasta `~/containers` não é utilizada. O script atualiza a imagem do app e pausa/reinicia o proxy durante a troca; não atualiza LiveKit/Caddy, configurações de rede, firewall ou certificados.

## 1. Preparar o PC

Instale Python 3.9 ou superior, Git e o cliente OpenSSH. No Windows, use PowerShell; o instalador de Python fornece o comando `py`, Git for Windows fornece `git`, e o recurso Cliente OpenSSH fornece `ssh`. Confira:

```text
py --version
git --version
ssh -V
```

No Linux, confira a versão com `python3 --version`. Guarde a chave `.key` fora do repositório. O script pede somente seu caminho; a chave não é enviada à VM nem gravada em configuração. No Linux, ajuste a permissão se necessário:

```bash
chmod 600 /caminho/oracle.key
```

Se a chave tem senha, carregue-a previamente no `ssh-agent` do sistema (`ssh-add CAMINHO_DA_CHAVE`). O deploy usa `BatchMode=yes` para que a autenticação não consuma o arquivo enviado. Caso haja `Permission denied`, confira usuário, chave, agente e permissões. O script aceita e registra a chave de host no primeiro acesso (`accept-new`); uma chave de host conhecida que mudar será rejeitada.

## 2. Salvar a versão que será publicada

O script exige **árvore Git limpa** e envia apenas `HEAD`. Revise as alterações e faça commit dos arquivos desejados antes de executar. Arquivos ignorados, chave SSH, configurações privadas, banco local, node_modules e `.git` não são enviados. A lista de diretórios enviados é restrita aos arquivos de build e aos workspaces `apps`/`packages`; arquivos privados rastreados nesses diretórios bloqueiam o deploy.

Não é necessário enviar o commit a um serviço Git remoto. O `package.json` define a versão; cada deploy acrescenta data UTC e commit à tag, mesmo quando a versão permanece igual.

## 3. Atualizar

Na pasta local do projeto, no Windows/PowerShell:

```text
py scripts/deploy.py
```

No Linux:

```bash
python3 scripts/deploy.py
```

Quando aparecer `Caminho da chave SSH (.key):`, informe o caminho completo. Exemplos:

```text
/home/seu-usuario/chaves/oracle.key
C:\Users\SeuUsuario\chaves\oracle.key
```

Também pode informar diretamente (aspas são necessárias em caminhos com espaços):

```powershell
py scripts/deploy.py --key "C:\Users\SeuUsuario\chaves\oracle.key"
```

```bash
python3 scripts/deploy.py --key "$HOME/chaves/oracle.key"
```

O script:

1. Valida configuração, app saudável, proxy, volumes e exclusão mútua de deploys.
2. Envia o código para `~/mesa-viva/.deploy/releases/TAG` e constrói uma imagem identificada por versão/commit/data, mantendo o app anterior disponível durante o build.
3. Preserva a imagem anterior com uma tag própria. Pausa proxy/app e copia integralmente `/data` e `/assets`, com o app parado, para `~/mesa-viva/.deploy/backups/TAG`. Preserva também as configurações privadas existentes.
4. Compara os arquivos com os arquivos tar e grava checksums SHA-256 antes de iniciar a nova imagem.
5. Inicia somente o app, aguarda o healthcheck Docker por até três minutos e confere o ID da imagem.
6. Atualiza somente `APP_IMAGE_TAG` em `.env.production`, inicia o proxy e mostra a identificação da versão.

Os arquivos de código existentes diretamente em `~/mesa-viva` permanecem como estavam: o código de cada publicação fica em `.deploy/releases/TAG`. Para novas atualizações, use este script; um build manual na pasta principal pode compilar o código antigo. O Compose e os arquivos privados usados em execução continuam sendo os da pasta principal.

Há indisponibilidade durante backup/troca; o tempo depende do volume de dados. Faça a atualização fora de uma sessão de jogo. Chat em memória e chamadas podem ser interrompidos. O healthcheck confirma a disponibilidade técnica da aplicação; o proprietário ainda deve validar login, cena, uploads e voz.

## 4. Consultar a versão em produção

```text
py scripts/deploy.py --status
```

No Linux: `python3 scripts/deploy.py --status`.

Pede o caminho da chave e mostra imagem, ID, saúde, versão, commit e data do build, inclusive se o container estiver parado. Também informa um marcador de recuperação pendente. Não exige árvore Git limpa nem altera a instalação. Imagens anteriores à introdução deste script podem mostrar versão/commit/data vazios; a imagem atual `mesa-viva:production-2026-10-21` continua identificável pelo nome e pelo ID.

Para outro destino, pasta ou porta:

```text
py scripts/deploy.py --host ubuntu@OUTRO_IP --path mesa-viva --port 22 --key "CAMINHO.key"
py scripts/deploy.py --status --host ubuntu@OUTRO_IP --path mesa-viva --port 22 --key "CAMINHO.key"
```

## 5. Falhas e recuperação

Falhas exibem `ERRO`, o motivo e um código de saída diferente de zero. A VM informa a etapa que falhou (validação, envio, build, backup, inicialização, healthcheck ou proxy). A saída SSH/build é registrada também no PC em `.deploy/logs/IDENTIFICADOR.log`; erros de autenticação/rede incluem instruções para conferir chave, porta e agente. Ctrl+C informa que a operação foi interrompida e pede que o estado remoto seja conferido. Problemas anteriores à conexão, como Git sujo ou chave inexistente, são exibidos diretamente no terminal.

Se falhar antes da manutenção, o app anterior segue em execução. Se falhar durante a troca, antes de reabrir o proxy, o script mantém o proxy parado, para o app novo, restaura os volumes a partir do snapshot e inicia a imagem anterior. Isso também reverte migrações do banco. A restauração usa os volumes identificados no container original e o ID exato da imagem anterior. Se a falha ocorrer ao reabrir o proxy, preserva os dados e sinaliza intervenção: o app novo pode já ter recebido gravações públicas, que não devem ser descartadas por uma restauração automática.

Uma recuperação bem-sucedida reabre o proxy, mas o comando continua retornando erro porque a atualização não foi aplicada. O backup fica preservado. O script não imprime logs do app nem configurações resolvidas que possam conter segredos.

Falhas de energia, `kill -9`, encerramento do PC ou perda de SSH podem impedir a recuperação automática. Nesse caso, consulte a VM antes de tentar outro deploy. O arquivo `.deploy/RECOVERY_REQUIRED` bloqueia uma nova atualização e informa o backup e a imagem anterior. Não apague o marcador para contornar uma recuperação incompleta. Em caso de falha da própria recuperação, o proxy permanece parado.

Para inspecionar por SSH, na pasta `~/mesa-viva`:

```bash
docker compose --env-file .env.production -f compose.production.yaml ps -a
cat .deploy/RECOVERY_REQUIRED
```

O snapshot possui `data.tar`, `assets.tar`, `SHA256SUMS`, `manifest` e as configurações anteriores. A imagem anterior tem a tag `mesa-viva:before-TAG`. Uma recuperação manual precisa parar app/proxy, verificar os checksums, substituir o conteúdo dos volumes pelos arquivos tar com proprietário/permissões preservados, restaurar `.env.production` e iniciar a imagem anterior antes de reabrir o proxy. Não basta trocar a imagem após uma migração.

Os backups e configurações contêm dados e segredos: `.deploy` usa permissão 700 e não entra no Git/contexto de build. São cópias locais na mesma VM; mantenha também uma cópia protegida fora dela para recuperação de perda do servidor. Releases, imagens e backups não são apagados automaticamente; acompanhe o espaço livre. **Não use `down -v` nem limpeza de volumes.** A restauração integral ainda precisa ser validada pelo proprietário em ambiente separado.

Referências técnicas: [Compose up](https://docs.docker.com/reference/cli/docker/compose/up/) e [volumes Docker](https://docs.docker.com/engine/storage/volumes/).
