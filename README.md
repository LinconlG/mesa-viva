# Mesa Viva

Mesa virtual 2D autohospedada para jogar D&D 5.5e com amigos. A implementação segue os marcos do plano oficial e está atualmente na **Etapa 1 — Campanhas, convidados e persistência**.

## Estado atual

- monorepo com `apps/web`, `apps/server`, `packages/domain`, `packages/protocol` e `infra`;
- React + TypeScript + Vite no cliente;
- Fastify, Socket.IO e SQLite no servidor;
- laboratório navegável para grid quadrado, hexagonal nas duas orientações e movimento contínuo;
- colisão considerando o caminho e o raio do token;
- prova de áudio iniciada somente após interação;
- curva de atenuação de voz por distância, sem influência de paredes;
- visão individual, névoa opaca, paredes e porta interativa;
- administração por senha com `scrypt` e cookie HTTP-only;
- até duas campanhas ativas, salas abertas/fechadas e convites rotativos;
- solicitações de entrada, aprovação, recuperação de sessão por 90 dias e revogação;
- personagens persistentes por campanha, criados no painel e associados na aprovação ou depois;
- presença, solicitações e mudanças de acesso sincronizadas por Socket.IO;
- edição, arquivamento reversível, restauração e exportação segura de campanhas;
- página pública de convite com solicitação, acompanhamento e recuperação da sessão;
- visão do jogador com campanha, personagens e presença;
- painel navegável com modo demonstrável persistido em `localStorage` na prévia estática;
- Compose básico com aplicação sem privilégios, Caddy, volumes, healthchecks e rotação de logs.

A Etapa 1 está concluída localmente, incluindo recuperação após reinício e validação manual com navegadores independentes. Ainda pendem da Etapa 0 a prova LiveKit entre duas redes externas e a medição na VM alvo. O próximo marco funcional é a Etapa 2 — biblioteca, mapas e cenas.

## Desenvolvimento

Requer Node.js 22.22.3 e npm 10.9.8.

```bash
npm install
npm test
npm run build
npm start
```

Acesse `http://localhost:3000`. No primeiro acesso, o site pede a criação da senha administrativa; depois, o mestre cria campanhas e compartilha o endereço `/entrar/<convite>` com os jogadores.

Para executar cliente e servidor com recarga durante desenvolvimento, use dois terminais:

```bash
npm run dev
npm run dev:web
```

## Containers

```bash
cp .env.example .env
docker compose up -d --build
```

Acesse `http://localhost:8080`. O SQLite e os diretórios de arquivos/backups ficam em volumes nomeados.

> Não use `docker compose down -v` em uma instalação com dados importantes: a opção `-v` remove os volumes.

## Estrutura

```text
apps/web          administração de campanhas e laboratório técnico
apps/server       API, sessões, Socket.IO e persistência SQLite
packages/domain   grids, geometria e regras testáveis
packages/protocol contratos de tempo real
infra             entrada HTTP/HTTPS e futura configuração de voz
docs              decisões e resultados de provas técnicas
```
