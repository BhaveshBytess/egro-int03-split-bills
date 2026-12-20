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

  it('keeps initial group and user loading pending and ignores the old account list after re-login', async () => {
    const oldGroups = deferred()
    const oldUsers = deferred()
    let listReads = 0
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/auth/login')) return Promise.resolve(response({ token: 'ben-token', user: { id: 'user-ben', name: 'Ben' } }))
      if (url.endsWith('/groups')) {
        listReads++
        return listReads === 1 ? oldGroups.promise : Promise.resolve(response([{ id: 'g2', name: 'Ben trip', members }]))
      }
      if (url.endsWith('/users')) return listReads === 1 ? oldUsers.promise : Promise.resolve(response(members))
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    expect(screen.getByRole('button', { name: /Loading/ })).toBeDisabled()
    expect(screen.getByText('Loading your groups…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    fireEvent.change(screen.getByLabelText('Demo user ID'), { target: { value: 'user-ben' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ben-demo-2026' } })
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }))
    expect(await screen.findByRole('button', { name: /Ben trip/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /Create group/ })).toBeEnabled())
    oldGroups.resolve(response([{ id: 'g1', name: 'Old Ava group', members }]))
    oldUsers.resolve(response(members))
    await waitFor(() => expect(screen.getByRole('button', { name: /Ben trip/ })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Old Ava group/ })).not.toBeInTheDocument()
  })

  it('blocks duplicate expense submissions and offers GET-only refresh after a saved POST', async () => {
    const save = deferred()
    let saveCalls = 0
    let detailReads = 0
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups') && init.method !== 'POST') return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1/expenses')) { saveCalls++; return save.promise }
      if (url.endsWith('/groups/g1')) {
        detailReads++
        if (detailReads === 1) return Promise.resolve(response(detail('g1', 'Trip Alpha')))
        if (detailReads === 2) return Promise.resolve(response({ message: 'refresh failed' }, 500))
        return Promise.resolve(response({ ...detail('g1', 'Trip Alpha'), expenses: [{ id: 'e1', description: 'Dinner', amount: 1250, paidBy: 'user-ava', createdAt: '2026-01-01T00:00:00.000Z' }] }))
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
    expect(await screen.findByRole('alert')).toHaveTextContent(/Expense saved, but the group could not be refreshed/)
    expect(screen.getByLabelText('What was it for?')).toHaveValue('')
    expect(screen.getByLabelText('Amount')).toHaveValue(null)
    expect(screen.getByRole('button', { name: /Refresh before adding another/ })).toBeDisabled()
    expect(screen.queryByText(/Expense added and split equally/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Saved change recovery' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved expense' }))
    expect(await screen.findByText('Dinner')).toBeInTheDocument()
    expect(saveCalls).toBe(1)
    expect(await screen.findByRole('status')).toHaveTextContent(/Saved expense and balances refreshed/)
  })

  it('clears the submitted expense draft when navigating during the active POST', async () => {
    const save = deferred()
    let saveCalls = 0
    let detailReads = 0
    const savedDetail = {
      ...detail('g1', 'Trip Alpha'),
      expenses: [{ id: 'e1', description: 'Dinner', amount: 1250, paidBy: 'user-ava', createdAt: '2026-01-01T00:00:00.000Z' }],
    }
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups') && init.method !== 'POST') return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1/expenses')) { saveCalls++; return save.promise }
      if (url.endsWith('/groups/g1')) {
        detailReads++
        return Promise.resolve(response(detailReads === 1 ? detail('g1', 'Trip Alpha') : savedDetail))
      }
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    await screen.findByRole('heading', { name: 'Trip Alpha' })
    fireEvent.change(screen.getByLabelText('What was it for?'), { target: { value: 'Dinner' } })
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '12.50' } })
    fireEvent.click(screen.getByRole('button', { name: /Add expense/ }))
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '← All groups' }))
    expect(await screen.findByRole('heading', { name: 'Trips & groups' })).toBeInTheDocument()
    save.resolve(response({ id: 'e1' }))
    const groupCard = await screen.findByRole('button', { name: /Trip Alpha/ })
    await waitFor(() => expect(groupCard).toBeEnabled())
    fireEvent.click(groupCard)
    await screen.findByRole('heading', { name: 'Trip Alpha' })
    expect(screen.getByLabelText('What was it for?')).toHaveValue('')
    expect(screen.getByLabelText('Amount')).toHaveValue(null)
    expect(await screen.findByText('Dinner')).toBeInTheDocument()
    expect(saveCalls).toBe(1)
  })

  it('clears a saved group draft on POST success and offers GET-only list refresh after GET failure', async () => {
    let groupReads = 0
    let groupPosts = 0
    const fetchMock = vi.fn((url, init = {}) => {
      if (url.endsWith('/groups') && init.method === 'POST') { groupPosts++; return Promise.resolve(response({ id: 'g3' }, 201)) }
      if (url.endsWith('/groups')) {
        groupReads++
        if (groupReads === 2) return Promise.resolve(response({ message: 'list refresh failed' }, 500))
        return Promise.resolve(response([...groups, { id: 'g3', name: 'Created group', members }]))
      }
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Created group' } })
    fireEvent.click(screen.getByLabelText('Ben'))
    fireEvent.click(screen.getByRole('button', { name: /Create group/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Group created, but the group list could not be refreshed/)
    expect(screen.getByLabelText('Group name')).toHaveValue('')
    expect(screen.getByLabelText('Ben')).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Saved change recovery' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh group list' }))
    expect(await screen.findByText('Created group')).toBeInTheDocument()
    expect(groupPosts).toBe(1)
    expect(await screen.findByRole('status')).toHaveTextContent(/Group list refreshed/)
  })

  it('clears group and expense drafts when signing out', async () => {
    const fetchMock = vi.fn((url) => {
      if (url.endsWith('/auth/login')) return Promise.resolve(response({ token: 'ava-new-token', user: { id: 'user-ava', name: 'Ava' } }))
      if (url.endsWith('/groups')) return Promise.resolve(response(groups))
      if (url.endsWith('/users')) return Promise.resolve(response(members))
      if (url.endsWith('/groups/g1')) return Promise.resolve(response(detail('g1', 'Trip Alpha')))
      throw new Error(`Unexpected request ${url}`)
    })
    authenticatedApp(fetchMock)
    await screen.findByRole('heading', { name: 'Trips & groups' })
    await waitFor(() => expect(screen.getByLabelText('Ben')).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Private draft' } })
    fireEvent.click(screen.getByLabelText('Ben'))
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    await screen.findByRole('heading', { name: 'Trip Alpha' })
    fireEvent.change(screen.getByLabelText('What was it for?'), { target: { value: 'Private dinner draft' } })
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '42.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    fireEvent.change(screen.getByLabelText('Demo user ID'), { target: { value: 'user-ava' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ava-demo-2026' } })
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }))
    await screen.findByRole('heading', { name: 'Trips & groups' })
    await waitFor(() => expect(screen.getByLabelText('Ben')).toBeEnabled())
    expect(screen.getByLabelText('Group name')).toHaveValue('')
    expect(screen.getByLabelText('Ben')).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: /Trip Alpha/ }))
    await screen.findByRole('heading', { name: 'Trip Alpha' })
    expect(screen.getByLabelText('What was it for?')).toHaveValue('')
    expect(screen.getByLabelText('Amount')).toHaveValue(null)
  })
})
