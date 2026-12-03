export interface StreamCatalogItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly protocol: 'HLS' | 'MP4';
  readonly codec: string;
  readonly url: string;
  readonly durationLabel: string;
}

export const SAMPLE_STREAMS: readonly StreamCatalogItem[] = [
  {
    id: 'bbb-hls',
    title: 'Big Buck Bunny (Adaptive HLS Multi-Bitrate)',
    description: 'Stream HLS oficial com múltiplas resoluções (240p a 1080p) para testar troca adaptativa do NIE.',
    protocol: 'HLS',
    codec: 'H.264 / AAC',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    durationLabel: '10:34',
  },
  {
    id: 'tears-of-steel-hls',
    title: 'Tears of Steel (Blender Foundation - HLS)',
    description: 'Cenas de alta complexidade visual e movimento rápido para testar taxa de quadros e buffer.',
    protocol: 'HLS',
    codec: 'H.264 / AAC',
    url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
    durationLabel: '12:14',
  },
  {
    id: 'sintel-hls',
    title: 'Sintel (Open Movie - HLS Adaptive)',
    description: 'Animação cinematográfica com faixas adaptativas.',
    protocol: 'HLS',
    codec: 'H.264 / AAC',
    url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    durationLabel: '14:48',
  },
];
