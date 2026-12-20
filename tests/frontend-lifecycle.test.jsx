/** @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { App } from '../src/main.tsx'

const session = { token: 'test-token', user: { id: 'user-ava', name: 'Ava' } }
const members = [
  { id: 'user-ava', name: 'Ava', balance: 0 },
  { id: 'user-ben', name: 'Ben', balance: 0 },
]
const groups = [
  { id: 'g1', name: 'Trip Alpha', members },
  { id: 'g2', name: 'Trip Beta', members },
]
const detail = (id, name) => ({ id, name, members, expenses: [] })
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })
const deferred = () => {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

function authenticatedApp(fetchImpl) {
  localStorage.setItem('splitbills-session', JSON.stringify(session))
  vi.stubGlobal('fetch', fetchImpl)
  render(<App />)
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('frontend request lifecycle', () => {
  it('keeps invalid login credentials distinct from an expired session and locks the pending button', async () => {
    const login = deferred()
    const fetchMock = vi.fn(() => login.promise)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    fireEvent.change(screen.getByLabelText('Demo user ID'), { target: { value: 'user-ava' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }))
    expect(screen.getByRole('button', { name: /Signing in/ })).toBeDisabled()
    login.resolve(response({ message: 'Invalid credentials' }, 401))
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect/i)
    expect(screen.getByRole('alert')).not.toHaveTextContent(/session expired/i)
  })

  it('ignores a slower stale group response after navigation to another group', async () => {
    const first = deferred()
    const fetchMock = vi.fn((url) => {
      if (url.endsWith('/groups')) return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1')) return first.promise
      if (url.endsWith('/groups/g2')) return Promise.resolve(response(detail('g2', 'Trip Beta')))
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    fireEvent.click(screen.getByRole('button', { name: /YOUR SPACE/ }))
    fireEvent.click(screen.getByRole('button', { name: /Trip Beta/ }))
    expect(await screen.findByRole('heading', { name: 'Trip Beta' })).toBeInTheDocument()
    first.resolve(response(detail('g1', 'Trip Alpha')))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Trip Beta' })).toBeInTheDocument())
  })

  it('ignores an in-flight group response after logout', async () => {
    const pendingDetail = deferred()
    const fetchMock = vi.fn((url) => {
      if (url.endsWith('/groups')) return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1')) return pendingDetail.promise
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    pendingDetail.resolve(response(detail('g1', 'Trip Alpha')))
    expect(await screen.findByRole('heading', { name: /Good trips/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Trip Alpha' })).not.toBeInTheDocument()
  })

  it('blocks duplicate expense submissions and shows no success if the refresh fails', async () => {
    const save = deferred()
    let saveCalls = 0
    let detailReads = 0
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups') && init.method !== 'POST') return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1/expenses')) { saveCalls++; return save.promise }
      if (url.endsWith('/groups/g1')) {
        detailReads++
        return Promise.resolve(detailReads === 1 ? response(detail('g1', 'Trip Alpha')) : response({ message: 'refresh failed' }, 500))
      }
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    await screen.findByRole('heading', { name: 'Trip Alpha' })
    fireEvent.change(screen.getByLabelText('What was it for?'), { target: { value: 'Dinner' } })
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '12.50' } })
    const submit = screen.getByRole('button', { name: /Add expense/ })
    const form = submit.closest('form')
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(submit).toBeDisabled()
    expect(saveCalls).toBe(1)
    save.resolve(response({ id: 'e1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/refresh failed/)
    expect(screen.queryByText(/Expense added and split equally/i)).not.toBeInTheDocument()
  })
})
