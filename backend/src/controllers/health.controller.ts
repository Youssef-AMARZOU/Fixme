import type { Request, Response } from 'express';

export function getHealth(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    service: 'fixme-backend',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
  });
}
