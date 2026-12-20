/** @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { App } from '../src/main.tsx'

const session = { token: 'test-token', user: { id: 'user-ava', name: 'Ava' } }
const members = [
  { id: 'user-ava', name: 'Ava', balance: -5000 },
  { id: 'user-ben', name: 'Ben', balance: 3000 },
  { id: 'user-chloe', name: 'Chloe', balance: 2000 },
]
const groups = [{ id: 'g1', name: 'Trip Alpha', members }]
const before = {
  id: 'g1', name: 'Trip Alpha', members, expenses: [], settlements: [],
  suggestions: [
    { from: 'user-ava', to: 'user-ben', amount: 3000 },
    { from: 'user-ava', to: 'user-chloe', amount: 2000 },
  ],
}
const after = {
  ...before,
  members: [
    { id: 'user-ava', name: 'Ava', balance: -3000 },
    { id: 'user-ben', name: 'Ben', balance: 1000 },
    { id: 'user-chloe', name: 'Chloe', balance: 2000 },
  ],
  settlements: [{ id: 's1', from: 'user-ava', to: 'user-ben', amount: 2000, createdAt: '2026-12-20T12:00:00.000Z' }],
  suggestions: [
    { from: 'user-ava', to: 'user-ben', amount: 1000 },
    { from: 'user-ava', to: 'user-chloe', amount: 2000 },
  ],
}
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })

function renderAuthenticated(fetchImpl) {
  localStorage.setItem('splitbills-session', JSON.stringify(session))
  vi.stubGlobal('fetch', fetchImpl)
  render(<App />)
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('settlement and repayment UI', () => {
  it('shows deterministic repayment suggestions and records a settlement with updated history and balances', async () => {
    let detailReads = 0
    let settlementBody
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups')) return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1/settlements') && init.method === 'POST') {
        settlementBody = JSON.parse(init.body)
        return Promise.resolve(response({ id: 's1' }, 201))
      }
      if (url.endsWith('/groups/g1')) {
        detailReads++
        return Promise.resolve(response(detailReads === 1 ? before : after))
      }
      throw new Error(`Unexpected request ${url}`)
    })
    renderAuthenticated(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))

    expect(await screen.findByRole('heading', { name: 'Who pays whom' })).toBeInTheDocument()
    expect(screen.getByText('Ava pays Ben')).toBeInTheDocument()
    expect(screen.getByText('Ava pays Chloe')).toBeInTheDocument()
    const panel = screen.getByRole('heading', { name: 'Record a repayment' }).closest('section')
    const selects = panel.querySelectorAll('select')
    fireEvent.change(selects[0], { target: { value: 'user-ava' } })
    fireEvent.change(selects[1], { target: { value: 'user-ben' } })
    fireEvent.change(panel.querySelector('input[type="number"]'), { target: { value: '20.00' } })
    fireEvent.click(screen.getByRole('button', { name: /Record settlement/ }))

    expect(await screen.findByRole('status')).toHaveTextContent('Settlement recorded. Balances refreshed.')
    expect(settlementBody).toEqual({ from: 'user-ava', to: 'user-ben', amount: 2000 })
    expect(screen.getByText('Ava paid Ben')).toBeInTheDocument()
    expect(document.querySelector('.balance-grid').textContent).toContain('₹30.00')
    expect(document.querySelector('.balance-grid').textContent).toContain('₹10.00')
  })

  it('keeps GET-only recovery after a saved settlement refresh failure', async () => {
    let detailReads = 0
    let settlementPosts = 0
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups')) return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1/settlements') && init.method === 'POST') { settlementPosts++; return Promise.resolve(response({ id: 's1' }, 201)) }
      if (url.endsWith('/groups/g1')) {
        detailReads++
        if (detailReads === 1) return Promise.resolve(response(before))
        if (detailReads === 2) return Promise.resolve(response({ message: 'refresh failed' }, 500))
        return Promise.resolve(response(after))
      }
      throw new Error(`Unexpected request ${url}`)
    })
    renderAuthenticated(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    const panel = await screen.findByRole('heading', { name: 'Record a repayment' }).then(h => h.closest('section'))
    const selects = panel.querySelectorAll('select')
    fireEvent.change(selects[0], { target: { value: 'user-ava' } })
    fireEvent.change(selects[1], { target: { value: 'user-ben' } })
    fireEvent.change(panel.querySelector('input[type="number"]'), { target: { value: '20.00' } })
    fireEvent.click(screen.getByRole('button', { name: /Record settlement/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Settlement saved, but the group could not be refreshed/)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.getByRole('group', { name: 'Saved change recovery' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved settlement' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Saved settlement and balances refreshed.')
    expect(settlementPosts).toBe(1)
    expect(detailReads).toBe(3)
  })
})
