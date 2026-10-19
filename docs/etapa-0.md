# Etapa 0 — Fundação e provas técnicas

## Cena de referência

- mapa inicial: até 4096 × 4096 px;
- 50 tokens, 200 segmentos de obstáculo e 10 luzes;
- 7 conexões por sala e carga adicional de 14 conexões em duas salas;
- uma música e dois ambientes/efeitos simultâneos.

## Metas

- renderização próxima de 60 FPS e utilizável acima de 30 FPS;
- confirmação de comandos com p95 abaixo de 300 ms quando o RTT for até 100 ms;
- entrada na cena em até 10 s com conexão de 20 Mb/s;
- diferença de música abaixo de 500 ms após estabilização;
- sessão de voz por uma hora sem cortes frequentes.

## Registro das provas

| Prova | Estado | Evidência |
| --- | --- | --- |
| Grid quadrado | Automatizada + laboratório | encaixe no centro da célula, nunca no vértice |
| Hexagonal vertical/horizontal | Automatizada + laboratório | encaixe axial e canvas geométrico contínuo |
| Sem grid | Automatizada | posição contínua preservada |
| Colisão no caminho/raio | Automatizada + laboratório | cruzamento, contorno e raio do token |
| Áudio após interação | Laboratório | ambiente sintetizado contínuo, volume e parada explícita |
| Curva de voz por distância | Automatizada + laboratório | ganho linear; paredes não entram no cálculo |
| Áudio de teste da distância | Laboratório | fala repetida recebe o ganho calculado pelo alcance |
| Máscara circular de visão | Laboratório | área externa permanece realmente oculta |
| Visão com obstáculos | Automatizada + laboratório | polígono radial recortado no primeiro obstáculo, com ângulos normalizados e sem auto-interseção |
| Porta e colisão | Automatizada + laboratório | porta fechada bloqueia; aberta remove o segmento |
| LiveKit entre redes externas | Pendente externo | requer dois clientes e portas reais |
| Arquitetura/recursos da VM | Pendente externo | executar `uname -m`, medir CPU, memória e disco |
