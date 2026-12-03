# NEXUS PLAYER

![Build & Test](https://github.com/phstutors/nexus-player/actions/workflows/ci.yml/badge.svg)
![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)

**NEXUS PLAYER** é uma engine e arquitetura de streaming adaptativo de nova geração construída sobre a premissa:

> *"Um player que entende a conexão, prevê as condições de reprodução e toma decisões antes que o usuário perceba qualquer problema."*

---

## Principais Módulos

- **NEXUS Intelligence Engine (NIE):** Modelo adaptativo multicritério (`NEXUS_QUALITY_DECISION`) que combina utilidade perceptual logarítmica, pontuação sigmoide de risco de interrupção ($R_{stall}$), penalidade de desperdício de banda (resolução vs. viewport físico) e cooldown dinâmico anti-oscilação (*quality oscillation*).
- **NEXUS Network Predictor (NNP):** Previsão local de throughput baseada em Suavização Exponencial Dupla (*Holt's Linear Trend*), EWMA adaptativa e monitoramento de jitter de latência.
- **NEXUS Smart Buffer:** Alocação dinâmica de buffer ajustada por regime de rede (`FAST_STABLE`, `FAST_VOLATILE`, `SLOW_STABLE`, `CRITICAL_POOR`) e memória física do dispositivo (`navigator.deviceMemory`).
- **NEXUS Instant Start:** Otimização de TTFF (*Time To First Frame*) com `preconnect`, seleção conservadora do segmento inicial e telemetria isolada de cada etapa do arranque.
- **NEXUS SDK (`@nexus/sdk`):** Wrapper Plug & Play para incorporar o player em qualquer site ou aplicação web em poucas linhas.
- **NEXUS REST API (`@nexus/server`):** API v1 com autenticação `x-api-key`, validação de manifestos HLS (`#EXTM3U`) e *Decision API* (`/v1/abr/decide`) para players nativos (Android, iOS, Smart TVs).
- **NEXUS LAB:** Laboratório determinístico de benchmark comparando o NIE contra *Throughput-Based ABR*, *Buffer-Based (BOLA-like)* e *Hybrid Reference ABR*.

---

## Estrutura do Repositório

```text
nexus-player/
├── .github/workflows/ci.yml      # Pipeline automatizado de build e testes (GitHub Actions)
├── packages/
│   ├── core/                     # @nexus/core - Engine matemática, adaptador HLS, NEXUS LAB e testes
│   ├── sdk/                      # @nexus/sdk - SDK Plug & Play para sites e apps web
│   ├── server/                   # @nexus/server - API REST v1 e validador de manifestos
│   └── web/                      # @nexus/web - Interface Cinema em React + Vite + NEXUS LAB UI
├── test-standalone.html          # Demo completa autocontida (zero build)
├── demo-integracao-sdk.html      # Exemplo prático de integração em 4 linhas via SDK
├── .env.example
├── LICENSE
└── README.md
```

---

## Como Testar Imediatamente (Zero Build)

Abra qualquer um dos arquivos HTML diretamente no navegador (ou publique o repositório no **GitHub Pages**):

1. **`test-standalone.html`**: Player completo com *Big Buck Bunny*, *Tears of Steel*, *Sintel*, upload de arquivo local, **NEXUS Performance Monitor** em tempo real e **NEXUS LAB**.
2. **`demo-integracao-sdk.html`**: Demonstração prática de como integrar o `NexusSDK` em qualquer página web.

---

## Instalação e Execução Local (Monorepo)

```bash
# 1. Instalar dependências de todos os pacotes
npm install

# 2. Compilar TypeScript (core, sdk, server, web)
npm run build

# 3. Executar suíte de testes unitários e benchmark determinístico
npm test

# 4. Iniciar a API REST v1 (porta 4000)
npm run dev:server

# 5. Iniciar a interface React + Vite (porta 5173)
npm run dev:web
```

---

## Uso Rápido do SDK (`@nexus/sdk`)

```javascript
import { NexusSDK } from '@nexus/sdk';

const player = NexusSDK.createPlayer('#nexus-embed', {
  apiKey: 'nx_dev_public_key_2026',
  apiEndpoint: 'http://localhost:4000',
  src: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  strategy: 'balanced', // 'instant-start' | 'balanced' | 'data-saver'
  showPerformanceMonitor: true,
  onQualityChange: (level) => console.log('Nova resolução:', level.height + 'p')
});
```

---

## Endpoints da API REST v1 (`@nexus/server`)

Inclua o header `x-api-key: nx_dev_public_key_2026` nas requisições protegidas:

- `GET /v1/health` — Status do serviço e versão da engine.
- `GET /v1/catalog` — Lista de streams HLS homologados para teste.
- `POST /v1/sessions` — Valida URL/manifesto e inicia uma sessão de reprodução.
- `POST /v1/abr/decide` — *Engine-as-a-Service*: calcula a qualidade ótima e o buffer alvo para clientes externos.
- `POST /v1/telemetry` — Recebe métricas reais de QoE (TTFF, stalls, bitrate médio).

---

## Limitações Conhecidas

- **Cold Start:** Nos primeiros 2 segmentos, sem histórico local acumulado, o algoritmo utiliza dicas da Network Information API (`navigator.connection.downlink`, quando suportado) e inicia conservadoramente para proteger o *Instant Start*.
- **Safari / iOS:** Em dispositivos iOS sem suporte completo a MSE (iPhones), a seleção granular de segmentos delega parte da troca ao HLS nativo do sistema operacional.
