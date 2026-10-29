# Etapa 9 — Operação e sessão piloto

## 9.1 — Pacote de implantação preparado

- Compose de produção independente para Linux/rede do host: app em loopback, LiveKit com sinalização em loopback/mídia externa e Caddy com dois domínios HTTPS. Arquivos locais/de desenvolvimento não substituídos.
- Arquivos privados de ambiente/configuração com exemplos separados e exclusão do Git/contexto Docker; nenhuma credencial real gerada nesta entrega. Configuração inicial do mestre documentada por túnel SSH antes da abertura pública.
- Cookies `Secure` e confiança somente no proxy loopback habilitados explicitamente no perfil de servidor. Verificação de configuração impede inicialização com exemplos de domínio/credenciais e URLs inconsistentes. `npm start` local preserva o comportamento anterior.
- Dockerfile usa lockfile com `npm ci`, Node 22.22.3 e inclui fontes/manifests dos workspaces apontados pelos links do runtime. Antes esses destinos não eram copiados. Configuração de não-root do app preservada; recursos, filesystem de leitura e rotação de logs definidos no pacote de produção.
- Tutorial em [servidor-producao.md](servidor-producao.md): DNS/DDNS, portas/firewall/SSH, credenciais, instalação inicial, operação, ressalvas de atualização/volumes e validação manual. TURN não incluído no pacote base, com limite de conectividade declarado.
- Sem publicação, criação/início de containers, alteração de firewall/DNS ou reinício de serviços locais. Sem testes automatizados ou build. Manifestos de Node/LiveKit consultados para AMD64/ARM64; demais verificações limitadas a tipagem, configuração Compose e whitespace.

Próximo incremento: 9.2 — backup e restauração completos. Depois, guias, validação de redes/fallback e sessão piloto. Esta etapa não está declarada concluída e a preparação do Compose não comprova uma implantação funcional.

## Modo LAN solicitado pelo proprietário

- Compose LAN independente, rede do host Linux, IP RFC1918 escolhido e HTTPS local via Caddy. Mesa em 8443/TCP e sinalização WSS em 8444/TCP no IP escolhido; mídia em 17882/UDP. Backend 3100, API LiveKit 17880 e administração do Caddy 12019 restritos a loopback. Sem ICE/TCP/TURN neste modo.
- `npm run lan:configure -- --ip IP`: gera arquivos privados com credenciais aleatórias correspondentes/600, valida que o IP pertence ao PC, preserva arquivos existentes e permite atualização explícita somente de IP. Não executado pelo agente nesta entrega; os arquivos privados serão criados pelo proprietário.
- `lan:up`: verifica configuração/IP/usuário, recusa porta usual do backend nativo ocupada, constrói/inicia app e voz quando executado pelo proprietário, aguarda prontidão e exige cadastro administrativo antes de iniciar o proxy pela primeira vez. `lan:down` preserva dados/volumes; `lan:status` mostra serviços.
- A pasta `data` existente é montada pelo mesmo UID/GID do proprietário: não exige cópia de campanhas, mas proíbe uso simultâneo com o backend nativo no mesmo SQLite. A verificação de porta é defensiva, não um bloqueio global de banco; instalações com portas/caminhos personalizados precisam de revisão manual.
- `lan:certificate`: exporta somente a CA pública, mostra fingerprint SHA-256, não sobrescreve arquivo existente e não instala confiança automaticamente. Confiança precisa ser configurada no anfitrião e em cada aparelho. Certificados privados permanecem no volume exclusivo do Caddy LAN.
- Perfis de implantação validam URLs/portas e cookies seguros para LAN ou produção. Mensagem de contexto inseguro no painel de voz orienta o uso de HTTPS/CA. Configuração nativa corrigida para Firefox e `.env` local não foram alterados.
- Guia [rede-local.md](rede-local.md) com comandos, certificados, portas, dados existentes, limites de Wi-Fi/firewall e atualização de IP. Diagnóstico anteriormente removido não foi reintroduzido.
- Sem testes automatizados, build, início de containers, chamadas, importação de CA ou mudanças de firewall/roteador executados pelo agente. Verificações limitadas à tipagem, sintaxe do script, configuração Compose e whitespace; validação LAN real pendente com o proprietário.
