export function validateAndSanitizeHlsManifest(rawManifest: string): {
  valid: boolean;
  error?: string;
  sanitized?: string;
} {
  if (!rawManifest || typeof rawManifest !== 'string') {
    return { valid: false, error: 'Manifesto vazio ou inválido.' };
  }

  const trimmed = rawManifest.trim();
  if (!trimmed.startsWith('#EXTM3U')) {
    return { valid: false, error: 'Cabeçalho obrigatório #EXTM3U ausente.' };
  }

  if (trimmed.length > 2 * 1024 * 1024) {
    return { valid: false, error: 'Manifesto excede o limite seguro de 2MB.' };
  }

  // Bloqueia tentativas de injeção de scripts ou esquemas perigosos (file://, javascript:)
  const forbiddenPatterns = [/<script/i, /javascript:/i, /file:\/\//i, /data:text\/html/i];
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(trimmed)) {
      return { valid: false, error: 'Manifesto contém diretivas não autorizadas.' };
    }
  }

  return { valid: true, sanitized: trimmed };
}
