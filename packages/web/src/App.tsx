import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BenchmarkMetrics,
  BenchmarkRunner,
  NexusHlsAdapter,
  NexusPlayerTelemetry,
  PRESET_NETWORK_PROFILES,
} from '@nexus/core';

const DEFAULT_STREAMS = [
  {
    title: 'Big Buck Bunny (HLS Multi-Bitrate)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
  {
    title: 'Tears of Steel (HLS Adaptive)',
    url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
  },
  {
    title: 'Sintel (Open Movie HLS)',
    url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
  },
];

export function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const adapterRef = useRef<NexusHlsAdapter | null>(null);

  const [streamUrl, setStreamUrl] = useState(DEFAULT_STREAMS[0].url);
  const [customUrl, setCustomUrl] = useState(DEFAULT_STREAMS[0].url);
  const [telemetry, setTelemetry] = useState<NexusPlayerTelemetry | null>(null);
  const [showMonitor, setShowMonitor] = useState(true);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState(PRESET_NETWORK_PROFILES[1].id);
  const [benchResults, setBenchResults] = useState<BenchmarkMetrics[]>([]);

  useEffect(() => {
    const adapter = new NexusHlsAdapter((data) => setTelemetry(data));
    adapterRef.current = adapter;
    if (videoRef.current) {
      adapter.attach(videoRef.current, streamUrl);
    }
    return () => adapter.destroy();
  }, [streamUrl]);

  const runner = useMemo(() => new BenchmarkRunner(), []);

  const handleRunBenchmark = () => {
    const profile =
      PRESET_NETWORK_PROFILES.find((p) => p.id === selectedProfileId) ?? PRESET_NETWORK_PROFILES[1];
    setBenchResults(runner.runAllComparisons(profile, 60, 4));
  };

  return (
    <div style={{ maxWidth: cinemaMode ? '100%' : 1280, margin: '0 auto', padding: 24 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, letterSpacing: '0.08em' }}>
            NEXUS <span style={{ color: '#38bdf8' }}>PLAYER</span>
          </h1>
          <small style={{ color: '#94a3b8' }}>Predictive Adaptive Streaming Engine</small>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={() => setCinemaMode((v) => !v)} style={btnStyle}>
            {cinemaMode ? 'Sair Modo Cinema' : 'Modo Cinema'}
          </button>
          <button onClick={() => setShowMonitor((v) => !v)} style={btnStyle}>
            {showMonitor ? 'Ocultar Monitor Técnico' : 'NEXUS Performance Monitor'}
          </button>
        </div>
      </header>

      <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        {DEFAULT_STREAMS.map((s) => (
          <button
            key={s.url}
            onClick={() => {
              setCustomUrl(s.url);
              setStreamUrl(s.url);
            }}
            style={{
              ...btnStyle,
              borderColor: streamUrl === s.url ? '#38bdf8' : '#1e293b',
            }}
          >
            {s.title}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <input
          value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)}
          placeholder="Cole uma URL .m3u8 ou .mp4..."
          style={{
            flex: 1,
            padding: '10px 14px',
            borderRadius: 8,
            border: '1px solid #1e293b',
            background: '#0f172a',
            color: '#f8fafc',
          }}
        />
        <button onClick={() => setStreamUrl(customUrl)} style={{ ...btnStyle, background: '#0284c7' }}>
          Carregar Stream
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: showMonitor ? '2fr 1fr' : '1fr', gap: 20 }}>
        <div style={{ background: '#000', borderRadius: 12, overflow: 'hidden', border: '1px solid #1e293b' }}>
          <video ref={videoRef} controls playsInline autoPlay muted style={{ width: '100%', display: 'block', maxHeight: '72vh' }} />
          {telemetry && (
            <div style={{ padding: 12, background: '#0f172a', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: '#94a3b8' }}>Qualidade:</span>
              <select
                value={adapterRef.current?.getManualQuality() ?? -1}
                onChange={(e) => adapterRef.current?.setManualQuality(Number(e.target.value))}
                style={{ background: '#1e293b', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: 6 }}
              >
                <option value={-1}>AUTO (NEXUS NIE)</option>
                {telemetry.levels.map((lvl) => (
                  <option key={lvl.index} value={lvl.index}>
                    {lvl.height}p ({Math.round(lvl.bitrateBps / 1000)} kbps)
                  </option>
                ))}
              </select>
              <button onClick={() => videoRef.current?.requestPictureInPicture?.()} style={btnStyle}>
                Picture-in-Picture
              </button>
            </div>
          )}
        </div>

        {showMonitor && (
          <aside style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: 12, padding: 16, fontSize: 13 }}>
            <h3 style={{ marginTop: 0, color: '#38bdf8' }}>NEXUS PERFORMANCE MONITOR</h3>
            {!telemetry ? (
              <p style={{ color: '#64748b' }}>Aguardando telemetria...</p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                <div><strong>Estado:</strong> {telemetry.playbackState}</div>
                <div><strong>Banda Prevista (NIE):</strong> {(telemetry.engineState.prediction.conservativeBps / 1e6).toFixed(2)} Mbps</div>
                <div><strong>Buffer Disponível:</strong> {telemetry.engineState.bufferAheadSec.toFixed(1)}s / Alvo {telemetry.engineState.targetBufferSec}s</div>
                <div><strong>Resolução Atual:</strong> {telemetry.levels[telemetry.engineState.currentLevelIndex]?.height ?? '-'}p</div>
                <div><strong>Codec / FPS:</strong> {telemetry.activeCodec} @ {telemetry.fps}fps</div>
                <div><strong>TTFF (Primeiro Quadro):</strong> {telemetry.startupReport.timeToFirstFrameMs ?? '-'} ms</div>
                <div><strong>Trocas de Qualidade:</strong> {telemetry.engineState.qualitySwitchesCount}</div>
                <div><strong>Último Segmento:</strong> {telemetry.lastSegmentLoadMs} ms</div>
                <div><strong>Risco de Stall:</strong> {((telemetry.engineState.lastDecision?.riskScore ?? 0) * 100).toFixed(0)}%</div>
                <div style={{ padding: 8, background: '#1e293b', borderRadius: 6, color: '#cbd5e1', marginTop: 6 }}>
                  <strong>Decisão NIE:</strong> {telemetry.engineState.lastDecision?.reason ?? 'Inicializando'}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      <section style={{ marginTop: 32, background: '#0f172a', border: '1px solid #1e293b', borderRadius: 12, padding: 20 }}>
        <h2 style={{ marginTop: 0, fontSize: 18, color: '#38bdf8' }}>NEXUS LAB — Benchmark Comparativo Determinístico</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
          <select
            value={selectedProfileId}
            onChange={(e) => setSelectedProfileId(e.target.value)}
            style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', padding: '8px 12px', borderRadius: 8 }}
          >
            {PRESET_NETWORK_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button onClick={handleRunBenchmark} style={{ ...btnStyle, background: '#0284c7' }}>
            Executar Simulação (60s)
          </button>
        </div>

        {benchResults.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#94a3b8' }}>
                  <th style={{ padding: 8 }}>Algoritmo</th>
                  <th style={{ padding: 8 }}>TTFF (ms)</th>
                  <th style={{ padding: 8 }}>Stall Total (s)</th>
                  <th style={{ padding: 8 }}>Rebuffering (%)</th>
                  <th style={{ padding: 8 }}>Interrupções</th>
                  <th style={{ padding: 8 }}>Bitrate Médio</th>
                  <th style={{ padding: 8 }}>Trocas</th>
                  <th style={{ padding: 8 }}>Consumo (MB)</th>
                </tr>
              </thead>
              <tbody>
                {benchResults.map((r) => (
                  <tr key={r.algorithmName} style={{ borderBottom: '1px solid #1e293b' }}>
                    <td style={{ padding: 8, fontWeight: 600 }}>{r.algorithmName}</td>
                    <td style={{ padding: 8 }}>{r.timeToFirstFrameMs} ms</td>
                    <td style={{ padding: 8 }}>{r.totalStallDurationSec} s</td>
                    <td style={{ padding: 8 }}>{r.rebufferingRatioPercent}%</td>
                    <td style={{ padding: 8 }}>{r.interruptionCount}</td>
                    <td style={{ padding: 8 }}>{r.averageBitrateKbps} kbps</td>
                    <td style={{ padding: 8 }}>{r.qualitySwitches}</td>
                    <td style={{ padding: 8 }}>{r.totalBandwidthConsumedMb} MB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  background: '#1e293b',
  color: '#f8fafc',
  border: '1px solid #334155',
  padding: '8px 14px',
  borderRadius: 8,
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};
