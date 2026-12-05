import { describe, expect, it } from 'vitest'
import { canDeleteContent, canEditContent, isApprovalKind, isContentApprover, splitByApproval, type ApprovalCaller, type ContentApproval } from './demoApproval.js'

const who = (over: Partial<ApprovalCaller> = {}): ApprovalCaller => ({ id: 'me', isAppAdmin: false, isTeamAdmin: false, isLeader: false, ...over })

describe('content approval rules', () => {
  it('App Admins, Team Admins and Leaders approve; a contributor does not', () => {
    expect(isContentApprover(who())).toBe(false)
    expect(isContentApprover(who({ isLeader: true }))).toBe(true)
    expect(isContentApprover(who({ isTeamAdmin: true }))).toBe(true)
    expect(isContentApprover(who({ isAppAdmin: true }))).toBe(true)
  })

  it('an unapproved item is deleted by its creator, an App Admin or a Team Admin, not a Leader', () => {
    const item = { createdBy: 'other', approved: false }
    expect(canDeleteContent(who(), item)).toBe(false)
    expect(canDeleteContent(who({ isLeader: true }), item)).toBe(false)
    expect(canDeleteContent(who({ isTeamAdmin: true }), item)).toBe(true)
    expect(canDeleteContent(who({ isAppAdmin: true }), item)).toBe(true)
    expect(canDeleteContent(who({ id: 'other' }), item)).toBe(true)
  })

  it('an unapproved item is edited by its creator or an approver', () => {
    const item = { createdBy: 'other', approved: false }
    expect(canEditContent(who(), item)).toBe(false)
    expect(canEditContent(who({ id: 'other' }), item)).toBe(true)
    expect(canEditContent(who({ isLeader: true }), item)).toBe(true)
  })

  it('approved content keeps the open Playbooks rules', () => {
    const item = { createdBy: null, approved: true }
    expect(canEditContent(who(), item)).toBe(true)
    expect(canDeleteContent(who(), item)).toBe(true)
  })

  it('splits a list and keeps its order', () => {
    const a = (approved: boolean) => ({ approval: { approved } as ContentApproval })
    const items = [{ id: 1, ...a(true) }, { id: 2, ...a(false) }, { id: 3, ...a(true) }]
    const split = splitByApproval(items)
    expect(split.approved.map((i) => i.id)).toEqual([1, 3])
    expect(split.userCreated.map((i) => i.id)).toEqual([2])
  })

  it('knows its kinds', () => {
    expect(isApprovalKind('pains')).toBe(true)
    expect(isApprovalKind('doc_sources')).toBe(false)
  })
})
