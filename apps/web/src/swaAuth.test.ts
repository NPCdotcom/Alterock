import assert from 'node:assert/strict'
import test from 'node:test'
import {
  actorFromPrincipal,
  hasRole,
  isAgent,
  isApprover,
  type SwaClientPrincipal,
} from './swaAuth.ts'

const agent: SwaClientPrincipal = {
  identityProvider: 'github',
  userId: '1',
  userDetails: 'alice',
  userRoles: ['authenticated', 'agent'],
}

const approver: SwaClientPrincipal = {
  identityProvider: 'github',
  userId: '2',
  userDetails: 'bob',
  userRoles: ['authenticated', 'agent', 'approver'],
}

test('role helpers distinguish agent and approver', () => {
  assert.equal(isAgent(agent), true)
  assert.equal(isApprover(agent), false)
  assert.equal(isAgent(approver), true)
  assert.equal(isApprover(approver), true)
  assert.equal(hasRole(agent, 'agent'), true)
})

test('actorFromPrincipal builds C1 hint', () => {
  assert.equal(actorFromPrincipal(agent), 'user:alice')
  assert.equal(actorFromPrincipal(null), undefined)
})
