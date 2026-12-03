import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { requireApiKey } from './middleware/apiKeyAuth.js';
import { SAMPLE_STREAMS } from './media/sampleStreams.js';
import { validateAndSanitizeHlsManifest } from './security/manifestValidator.js';

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '512kb' }));

interface TelemetryRecord {
  sessionId: string;
  ttffMs?: number;
  stallCount?: number;
  avgBitrateKbps?: number;
  receivedAt: string;
}

const telemetryStore: TelemetryRecord[] = [];

// 1. Healthcheck público
app.get('/v1/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '1.1.0',
    engine: 'NEXUS-NIE-v1',
    timestamp: new Date().toISOString(),
  });
});

// 2. Catálogo de streams homologados para testes
app.get('/v1/catalog', requireApiKey, (_req, res) => {
  res.json({ streams: SAMPLE_STREAMS });
});

// 3. Criação e validação de sessão de streaming para sites/apps
app.post('/v1/sessions', requireApiKey, (req, res) => {
  const { streamUrl, strategy = 'balanced', rawManifest } = req.body as {
    streamUrl?: string;
    strategy?: 'instant-start' | 'balanced' | 'data-saver';
    rawManifest?: string;
  };

  if (!streamUrl || typeof streamUrl !== 'string') {
    res.status(400).json({ error: 'Campo streamUrl é obrigatório.' });
    return;
  }

  try {
    const parsed = new URL(streamUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      res.status(400).json({ error: 'Apenas protocolos HTTP/HTTPS são permitidos.' });
      return;
    }
  } catch {
    res.status(400).json({ error: 'streamUrl inválida.' });
    return;
  }

  if (rawManifest) {
    const check = validateAndSanitizeHlsManifest(rawManifest);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
  }

  const strategyPresets = {
    'instant-start': { initialMaxBitrateBps: 1_500_000, targetBufferSec: 15, weightRisk: 2.0 },
    'balanced': { initialMaxBitrateBps: 2_200_000, targetBufferSec: 22, weightRisk: 2.4 },
    'data-saver': { initialMaxBitrateBps: 1_000_000, targetBufferSec: 14, weightRisk: 2.8 },
  };

  const sessionId = `nxs_${crypto.randomBytes(12).toString('hex')}`;
  res.status(201).json({
    sessionId,
    streamUrl,
    strategy,
    engineConfig: strategyPresets[strategy] ?? strategyPresets.balanced,
    expiresInSec: 3600,
  });
});

// 4. Decision API (Engine-as-a-Service para players nativos Android/iOS/SmartTV)
app.post('/v1/abr/decide', requireApiKey, (req, res) => {
  const {
    levels,
    currentLevelIndex = 0,
    bufferAheadSec = 0,
    segmentDurationSec = 4,
    recentThroughputsBps = [],
    estimatedRttMs = 60,
    viewportWidth = 1920,
  } = req.body as {
    levels?: Array<{ index: number; width: number; height: number; bitrateBps: number }>;
    currentLevelIndex?: number;
    bufferAheadSec?: number;
    segmentDurationSec?: number;
    recentThroughputsBps?: number[];
    estimatedRttMs?: number;
    viewportWidth?: number;
  };

  if (!Array.isArray(levels) || levels.length === 0) {
    res.status(400).json({ error: 'Array levels (com bitrateBps, width, height) é obrigatório.' });
    return;
  }

  const sorted = [...levels].sort((a, b) => a.bitrateBps - b.bitrateBps);
  const samples = recentThroughputsBps.length > 0 ? recentThroughputsBps : [2_500_000];
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const stdDev = Math.sqrt(samples.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / samples.length);
  const cv = mean > 0 ? stdDev / mean : 0.2;
  const conservativeBps = Math.max(80_000, mean - Math.min(1.5, 0.45 + cv) * stdDev);

  const minBitrate = Math.max(1, sorted[0].bitrateBps);
  let bestIndex = Math.min(currentLevelIndex, sorted.length - 1);
  let bestScore = -Infinity;
  let bestRisk = 0;

  for (let i = 0; i < sorted.length; i++) {
    const cand = sorted[i];
    const utility = Math.log2(Math.max(1, cand.bitrateBps / minBitrate)) + 1;
    const dlSec = (cand.bitrateBps * segmentDurationSec) / conservativeBps + estimatedRttMs / 1000;
    const ratio = dlSec / Math.max(0.25, bufferAheadSec);
    const risk = 1 / (1 + Math.exp(-6.0 * (ratio - 0.65)));
    const switchPenalty = i > currentLevelIndex ? 0.35 : i < currentLevelIndex ? 0.05 : 0;
    const wastePenalty =
      viewportWidth > 0 && cand.width > viewportWidth * 1.25
        ? 0.45 * (cand.width / viewportWidth - 1.25)
        : 0;

    const score = utility - 2.4 * risk - switchPenalty - wastePenalty;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
      bestRisk = risk;
    }
  }

  const targetBufferSec = conservativeBps >= 5_000_000 && cv <= 0.35 ? 18 : 36;

  res.json({
    selectedLevelIndex: bestIndex,
    selectedLevel: sorted[bestIndex],
    conservativeBandwidthBps: Math.round(conservativeBps),
    riskScore: Number(bestRisk.toFixed(3)),
    targetBufferSec,
    action:
      bestIndex > currentLevelIndex
        ? 'INCREASE_QUALITY'
        : bestIndex < currentLevelIndex
        ? 'DECREASE_QUALITY'
        : 'MAINTAIN_QUALITY',
  });
});

// 5. Coleta de Telemetria de QoE
app.post('/v1/telemetry', requireApiKey, (req, res) => {
  const { sessionId, ttffMs, stallCount, avgBitrateKbps } = req.body as TelemetryRecord;
  if (!sessionId) {
    res.status(400).json({ error: 'sessionId é obrigatório.' });
    return;
  }
  telemetryStore.push({
    sessionId,
    ttffMs,
    stallCount,
    avgBitrateKbps,
    receivedAt: new Date().toISOString(),
  });
  if (telemetryStore.length > 500) telemetryStore.shift();
  res.status(202).json({ accepted: true, totalStored: telemetryStore.length });
});

app.get('/v1/telemetry/summary', requireApiKey, (_req, res) => {
  res.json({ count: telemetryStore.length, recent: telemetryStore.slice(-20) });
});

app.listen(PORT, () => {
  console.log(`[NEXUS API v1] Disponível em http://localhost:${PORT}`);
});
