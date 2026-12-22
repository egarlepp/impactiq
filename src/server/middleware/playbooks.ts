import type { NextFunction, Request, Response } from 'express'
import { hasPlaybooksAccess } from '../services/playbooks/access.js'

const READ_METHODS = new Set(['GET', 'HEAD'])

/**
 * Demo content is one copy for the whole install, so a session opened by a demo
 * access link or a reviewer pass (v1.609.0) reads it and never changes it. Use
 * on any route that adds or changes that content.
 */
export function refuseAccessLinkWrites(req: Request, res: Response, next: NextFunction): void {
  if (!req.accessLinkId || READ_METHODS.has(req.method)) { next(); return }
  res.status(403).json({ data: null, error: 'errors.demo_access.read_only', meta: {} })
}

// Every Playbooks route needs the "playbooks" page key (services/playbooks/access.ts).
export async function requirePlaybooks(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.user && await hasPlaybooksAccess(req.user.id)) { refuseAccessLinkWrites(req, res, next); return }
  res.status(403).json({ data: null, error: 'errors.forbidden', meta: {} })
}
