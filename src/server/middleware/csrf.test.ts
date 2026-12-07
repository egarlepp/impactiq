// The CSRF check (double-submit cookie): a state-changing request needs the token, except on the Bearer-only
// endpoints that never read a session cookie. The MCP server is one (v1.556.0): MCP clients never send a token.
import { describe, it, expect } from 'vitest'
import type { NextFunction, Request, Response } from 'express'
import { csrf } from './csrf.js'

function run(method: string, path: string, headers: Record<string, string> = {}): { passed: boolean; status: number | null } {
  let status: number | null = null
  let passed = false
  const req = { method, path, headers } as unknown as Request
  const res = {
    setHeader: () => res,
    status: (s: number) => { status = s; return res },
    json: () => res,
  } as unknown as Response
  const next: NextFunction = () => { passed = true }
  csrf(req, res, next)
  return { passed, status }
}

describe('csrf', () => {
  it('refuses a POST without the token', () => {
    expect(run('POST', '/api/activities')).toEqual({ passed: false, status: 403 })
  })

  it('lets a GET through', () => {
    expect(run('GET', '/api/activities').passed).toBe(true)
  })

  it('lets the Bearer-only MCP endpoint through, as MCP clients send no token', () => {
    expect(run('POST', '/api/mcp', { authorization: 'Bearer iqk_x' }).passed).toBe(true)
  })

  it('accepts a POST whose header matches the cookie', () => {
    expect(run('POST', '/api/activities', { cookie: 'impactiq_csrf=abc', 'x-csrf-token': 'abc' }).passed).toBe(true)
  })
})
