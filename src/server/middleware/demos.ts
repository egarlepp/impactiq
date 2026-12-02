import type { NextFunction, Request, Response } from 'express'
import { isDemosEnabled } from '../services/demos/settings.js'

// Every Demos route but the on/off switch itself refuses while Demos is off
// (Admin → Integrations → Demo Settings, docs/demos.md).
export async function requireDemosEnabled(_req: Request, res: Response, next: NextFunction): Promise<void> {
  if (await isDemosEnabled()) { next(); return }
  res.status(409).json({ data: null, error: 'errors.demos.disabled', meta: {} })
}
