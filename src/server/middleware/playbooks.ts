import type { NextFunction, Request, Response } from 'express'
import { hasPlaybooksAccess } from '../services/playbooks/access.js'

// Every Playbooks route needs the "playbooks" page key (services/playbooks/access.ts).
export async function requirePlaybooks(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.user && await hasPlaybooksAccess(req.user.id)) { next(); return }
  res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
}
