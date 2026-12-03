import { NextFunction, Request, Response } from 'express';

const VALID_KEYS = new Set([
  process.env.NEXUS_API_KEY || 'nx_dev_public_key_2026',
]);

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('x-api-key');
  if (!key || !VALID_KEYS.has(key)) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Header x-api-key ausente ou inválido. Use nx_dev_public_key_2026 em ambiente local.',
    });
    return;
  }
  next();
}
