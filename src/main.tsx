import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

type User = { id: string; name: string }
type Group = { id: string; name: string; members?: User[] }
type Member = User & { balance: number }
type Expense = { id: string; description: string; amount: number; paidBy: string; createdAt: string }
type Settlement = { id: string; from: string; to: string; amount: number; createdAt: string }
type RepaymentSuggestion = { from: string; to: string; amount: number }
type GroupDetail = { id: string; name: string; members: Member[]; expenses: Expense[]; settlements: Settlement[]; suggestions: RepaymentSuggestion[] }
type Session = { token: string; user: User }
const API = '/api'
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100)
const rupeesToPaise = (value: string) => {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a valid amount with up to two decimal places.')
  const [whole, fraction = ''] = value.trim().split('.')
  const paise = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (!Number.isSafeInteger(paise)) throw new Error('Enter an amount between ₹1.00 and ₹100,000.00.')
  return paise
}

export function App() {
  const [session, setSession] = useState<Session | null>(() => { try { return JSON.parse(localStorage.getItem('splitbills-session') || 'null') } catch { return null } })
  const [listLoading, setListLoading] = useState(Boolean(session))
  const [listReady, setListReady] = useState(false)
  const [users, setUsers] = useState<User[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [selected, setSelected] = useState<GroupDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [groupName, setGroupName] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [payer, setPayer] = useState('')
  const [settlementFrom, setSettlementFrom] = useState('')
  const [settlementTo, setSettlementTo] = useState('')
  const [settlementAmount, setSettlementAmount] = useState('')
  const [view, setView] = useState<'login'|'groups'>('login')
  const [savedChange, setSavedChange] = useState<'group' | { groupId: string; kind: 'expense' | 'settlement' } | null>(null)
  const pendingRef = useRef(false)
  const sessionEpoch = useRef(0)
  const navigationEpoch = useRef(0)
  const listEpoch = useRef(0)

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const requestEpoch = sessionEpoch.current
    const requestSession = session
    const response = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(requestSession ? { Authorization: `Bearer ${requestSession.token}` } : {}), ...init.headers } })
    const data = await response.json().catch(() => ({}))
    if (requestEpoch !== sessionEpoch.current) throw new Error('This request is no longer current.')
    if (response.status === 401 && path === '/auth/login') throw new Error('User ID or password is incorrect. Please try again.')
    if (response.status === 401 && requestSession) { logout(); setError('Your session expired. Please sign in again.'); throw new Error('Your session expired. Please sign in again.') }
    if (!response.ok) throw new Error(data.message || data.error || `Request failed (${response.status}).`)
    return data as T
  }
  function logout() { sessionEpoch.current++; navigationEpoch.current++; listEpoch.current++; pendingRef.current = false; setBusy(false); setListLoading(false); setListReady(false); localStorage.removeItem('splitbills-session'); setSession(null); setSelected(null); setGroups([]); setUsers([]); setGroupName(''); setSelectedIds([]); setDesc(''); setAmount(''); setPayer(''); setSettlementFrom(''); setSettlementTo(''); setSettlementAmount(''); setSavedChange(null); setError(''); setNotice(''); setView('login') }
  function showGroups() { navigationEpoch.current++; setSelected(null); setError(''); setNotice(''); if (!pendingRef.current) setBusy(false) }
  function beginRequest() { if (pendingRef.current) return false; pendingRef.current = true; setBusy(true); return true }
  function endRequest() { pendingRef.current = false; setBusy(false) }
  async function loadGroups() {
    const epoch = sessionEpoch.current
    const list = ++listEpoch.current
    setListLoading(true)
    try { const [g, u] = await Promise.all([request<Group[]>('/groups'), request<User[]>('/users')]); if (epoch !== sessionEpoch.current || list !== listEpoch.current) return false; setGroups(g); setUsers(u); setListReady(true); setView('groups'); setError(''); return true }
    catch (e) { if (epoch === sessionEpoch.current && list === listEpoch.current) { setListReady(false); setError((e as Error).message) }; return false }
    finally { if (epoch === sessionEpoch.current && list === listEpoch.current) setListLoading(false) }
  }
  useEffect(() => { if (session) void loadGroups() }, [session?.token])
  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!beginRequest()) return; const form = new FormData(e.currentTarget); const epoch = sessionEpoch.current; setError('')
    try {
      const result = await request<{ token: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ userId: form.get('userId'), password: form.get('password') }) })
      if (epoch !== sessionEpoch.current) return
      localStorage.setItem('splitbills-session', JSON.stringify(result)); setSession(result)
    } catch (e) { if (epoch === sessionEpoch.current) setError((e as Error).message) } finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  async function createGroup(e: React.FormEvent) {
    e.preventDefault(); if (pendingRef.current) return; if (!groupName.trim()) return setError('Give your group a name.')
    if (!beginRequest()) return; const epoch = sessionEpoch.current; setError(''); setNotice(''); setSavedChange(null)
    try {
      await request('/groups', { method: 'POST', body: JSON.stringify({ name: groupName.trim(), memberIds: selectedIds }) })
      if (epoch !== sessionEpoch.current) return
      setGroupName(''); setSelectedIds([])
      if (await loadGroups()) setNotice('Group created. You are included as a member.')
      else if (epoch === sessionEpoch.current) { setSavedChange('group'); setError('Group created, but the group list could not be refreshed. Refresh the list to see it.') }
    } catch (e) { if (epoch === sessionEpoch.current) setError((e as Error).message) } finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  async function openGroup(id: string) {
    if (pendingRef.current) return; const nav = ++navigationEpoch.current; const epoch = sessionEpoch.current; setBusy(true); setError(''); setNotice(''); setSelected(null)
    try { const detail = await request<GroupDetail>(`/groups/${encodeURIComponent(id)}`); if (nav !== navigationEpoch.current || epoch !== sessionEpoch.current) return; setSelected(detail); setPayer(detail.members[0]?.id || ''); setSettlementFrom(''); setSettlementTo(''); setSettlementAmount('') }
    catch (e) { if (nav === navigationEpoch.current && epoch === sessionEpoch.current) setError((e as Error).message) } finally { if (nav === navigationEpoch.current && epoch === sessionEpoch.current) setBusy(false) }
  }
  async function addExpense(e: React.FormEvent) {
    e.preventDefault(); if (!selected || pendingRef.current) return
    let paise: number
    try { paise = rupeesToPaise(amount) } catch (e) { setError((e as Error).message); return }
    if (paise < 100 || paise > 10000000) return setError('Amount must be between ₹1.00 and ₹100,000.00.')
    if (!desc.trim()) return setError('Add a short expense description.')
    if (!beginRequest()) return; const epoch = sessionEpoch.current; const groupId = selected.id; const nav = navigationEpoch.current; setError(''); setNotice(''); setSavedChange(null)
    try {
      await request(`/groups/${encodeURIComponent(groupId)}/expenses`, { method: 'POST', body: JSON.stringify({ description: desc.trim(), amount: paise, paidBy: payer }) })
      if (epoch !== sessionEpoch.current) return
      setDesc(''); setAmount('')
      if (nav !== navigationEpoch.current) return
      try {
        const detail = await request<GroupDetail>(`/groups/${encodeURIComponent(groupId)}`)
        if (epoch !== sessionEpoch.current || nav !== navigationEpoch.current) return
        setSelected(detail); setNotice('Expense added and split equally.'); setSavedChange(null)
      } catch {
        if (epoch === sessionEpoch.current && nav === navigationEpoch.current) {
          setSavedChange({ groupId, kind: 'expense' }); setNotice(''); setError('Expense saved, but the group could not be refreshed. Refresh the saved expense; do not submit it again.')
        }
      }
    } catch (e) { if (epoch === sessionEpoch.current && nav === navigationEpoch.current) setError((e as Error).message) } finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  async function addSettlement(e: React.FormEvent) {
    e.preventDefault(); if (!selected || pendingRef.current) return
    let paise: number
    try { paise = rupeesToPaise(settlementAmount) } catch (e) { setError((e as Error).message); return }
    if (paise <= 0) return setError('Settlement amount must be positive.')
    if (!settlementFrom || !settlementTo || settlementFrom === settlementTo) return setError('Choose two different group members.')
    if (!beginRequest()) return
    const epoch = sessionEpoch.current; const groupId = selected.id; const nav = navigationEpoch.current
    setError(''); setNotice(''); setSavedChange(null)
    try {
      await request(`/groups/${encodeURIComponent(groupId)}/settlements`, { method: 'POST', body: JSON.stringify({ from: settlementFrom, to: settlementTo, amount: paise }) })
      if (epoch !== sessionEpoch.current) return
      setSettlementAmount('')
      if (nav !== navigationEpoch.current) return
      try {
        const detail = await request<GroupDetail>(`/groups/${encodeURIComponent(groupId)}`)
        if (epoch !== sessionEpoch.current || nav !== navigationEpoch.current) return
        setSelected(detail); setNotice('Settlement recorded. Balances refreshed.'); setSavedChange(null)
      } catch {
        if (epoch === sessionEpoch.current && nav === navigationEpoch.current) {
          setSavedChange({ groupId, kind: 'settlement' }); setNotice(''); setError('Settlement saved, but the group could not be refreshed. Refresh the saved settlement; do not submit it again.')
        }
      }
    } catch (e) { if (epoch === sessionEpoch.current && nav === navigationEpoch.current) setError((e as Error).message) }
    finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  async function refreshSavedChange() {
    if (!savedChange || !beginRequest()) return
    const epoch = sessionEpoch.current
    const change = savedChange
    setError('')
    try {
      if (change === 'group') {
        if (await loadGroups()) { setSavedChange(null); setNotice('Group list refreshed.') }
        else if (epoch === sessionEpoch.current) setError('The group was created, but the list still could not be refreshed. Try refreshing again.')
      } else {
        const detail = await request<GroupDetail>(`/groups/${encodeURIComponent(change.groupId)}`)
        if (epoch !== sessionEpoch.current) return
        setSelected(detail); setSavedChange(null); setNotice(change.kind === 'settlement' ? 'Saved settlement and balances refreshed.' : 'Saved expense and balances refreshed.')
      }
    } catch (e) { if (epoch === sessionEpoch.current) setError(`The saved change is still in place, but refresh failed: ${(e as Error).message}`) }
    finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  async function retryInitialLoad() {
    if (!beginRequest()) return
    const epoch = sessionEpoch.current
    try { if (await loadGroups()) setNotice('Groups and members refreshed.') }
    finally { if (epoch === sessionEpoch.current) endRequest() }
  }
  const payerName = useMemo(() => new Map((selected?.members || []).map(m => [m.id, m.name])), [selected])
  const memberName = (id: string) => payerName.get(id) || 'Group member'

  if (!session) return <main className="login-page"><section className="login-card"><div className="brand"><div className="brand-mark">S</div><span>split<b>bills</b></span></div><p className="eyebrow">SHARED SPENDING, SIMPLIFIED</p><h1>Good trips<br/>start here.</h1><p className="muted">Sign in to keep every shared expense clear, fair, and easy to settle.</p>
    <form className="stack" onSubmit={login}><label>Demo user ID<input name="userId" required disabled={busy} placeholder="Enter the ID from the README"/></label><label>Password<input name="password" type="password" required disabled={busy} placeholder="Enter demo password"/></label><button className="primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span>→</span></button></form>
    <p className="hint">Use any seeded account and password listed in the project README.</p>{error && <p className="alert" role="alert">{error}</p>}</section><aside className="login-art"><div className="art-top">TRAVEL TOGETHER <span>✳</span></div><div className="orbit"><div className="coin">₹</div><div className="orbit-note">Dinner · Goa<br/><strong>₹900.00</strong></div><div className="orbit-mini">✓ PAID</div></div><div className="art-bottom"><span>ONE TRIP.</span><br/><strong>EVERYTHING<br/>IN BALANCE.</strong></div></aside></main>

  return <div className="app-shell"><header className="topbar"><a className="brand" href="#" onClick={e => {e.preventDefault(); showGroups()}}><div className="brand-mark">S</div><span>split<b>bills</b></span></a><div className="top-actions"><span className="welcome">Hi, {session.user.name}</span><button className="text-btn" onClick={logout}>Sign out</button></div></header>
    <main className="content"><nav className="breadcrumb"><button onClick={showGroups}>YOUR SPACE</button>{selected && <><span>/</span><strong>{selected.name}</strong></>}</nav>
    {error && <p className="alert" role="alert">{error}{session && !selected && !listReady && !savedChange && <button disabled={busy || listLoading} onClick={retryInitialLoad}>{listLoading || busy ? 'Loading…' : 'Retry loading groups'}</button>}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button></p>}{savedChange && <div className="saved-recovery" role="group" aria-label="Saved change recovery"><p>{savedChange === 'group' ? 'The group was created. Refresh the group list to continue.' : `The ${savedChange.kind} was saved. Refresh the group details to continue; do not submit it again.`}</p><button disabled={busy} onClick={refreshSavedChange}>{busy ? 'Refreshing…' : savedChange === 'group' ? 'Refresh group list' : `Refresh saved ${savedChange.kind}`}</button></div>}{notice && <p className="success" role="status">{notice}</p>}
    {selected ? <><div className="page-heading"><div><p className="eyebrow">GROUP OVERVIEW</p><h1>{selected.name}</h1><p className="muted">A clear view of what everyone has spent.</p></div><button className="secondary" onClick={showGroups}>← All groups</button></div>
      <section className="balance-grid">{selected.members.map(m => <article className="balance-card" key={m.id}><span className="avatar">{m.name.slice(0,1).toUpperCase()}</span><div><h3>{m.name}{m.id === session.user.id ? <small> YOU</small> : ''}</h3><p className={m.balance >= 0 ? 'positive' : 'negative'}>{m.balance > 0 ? 'is owed ' : m.balance < 0 ? 'owes ' : 'settled up'}{m.balance !== 0 && money(Math.abs(m.balance))}</p></div><span className="balance-value">{m.balance >= 0 ? '+' : '−'}{money(Math.abs(m.balance))}</span></article>)}</section>
      <div className="detail-grid"><section className="panel"><div className="panel-title"><div><p className="eyebrow">NEW EXPENSE</p><h2>Add a shared cost</h2></div><span className="panel-icon">＋</span></div><form className="stack" onSubmit={addExpense}><label>What was it for?<input value={desc} onChange={e => setDesc(e.target.value)} placeholder="e.g. Dinner at the beach" maxLength={120} disabled={busy || Boolean(savedChange)}/></label><div className="form-row"><label>Amount<input type="number" inputMode="decimal" min="1.00" max="100000.00" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" disabled={busy || Boolean(savedChange)}/></label><label>Paid by<select value={payer} onChange={e => setPayer(e.target.value)} disabled={busy || Boolean(savedChange)}>{selected.members.map(m => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label></div><p className="hint">Split equally across {selected.members.length} group members.</p><button className="primary" disabled={busy || Boolean(savedChange) || !selected.members.length}>{busy ? 'Saving…' : savedChange ? 'Refresh before adding another' : 'Add expense'} <span>→</span></button></form></section>
      <section className="panel expenses"><div className="panel-title"><div><p className="eyebrow">ACTIVITY</p><h2>Recent expenses</h2></div><span className="count">{selected.expenses.length}</span></div>{!selected.expenses.length ? <div className="empty"><div>◷</div><strong>No expenses yet</strong><p>Shared costs will appear here.</p></div> : <div className="expense-list">{selected.expenses.map(x => <article className="expense-row" key={x.id}><span className="expense-icon">↗</span><div className="expense-info"><strong>{x.description}</strong><span>Paid by {payerName.get(x.paidBy) || 'group member'} · {new Date(x.createdAt).toLocaleDateString()}</span></div><strong className="expense-amount">{money(x.amount)}</strong></article>)}</div>}</section></div>
      <div className="detail-grid settlement-grid"><section className="panel"><div className="panel-title"><div><p className="eyebrow">SETTLE UP</p><h2>Record a repayment</h2></div><span className="panel-icon">↔</span></div><form className="stack" onSubmit={addSettlement}><div className="form-row"><label>Paid by<select value={settlementFrom} onChange={e => setSettlementFrom(e.target.value)} disabled={busy || Boolean(savedChange)}><option value="">Choose debtor</option>{selected.members.filter(m => m.balance < 0).map(m => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label><label>Received by<select value={settlementTo} onChange={e => setSettlementTo(e.target.value)} disabled={busy || Boolean(savedChange)}><option value="">Choose creditor</option>{selected.members.filter(m => m.balance > 0).map(m => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label></div><label>Settlement amount<input type="number" inputMode="decimal" min="0.01" step="0.01" value={settlementAmount} onChange={e => setSettlementAmount(e.target.value)} placeholder="0.00" disabled={busy || Boolean(savedChange)}/></label><p className="hint">Repay an outstanding balance. Overpayments are rejected.</p><button className="primary" disabled={busy || Boolean(savedChange) || !selected.members.some(m => m.balance < 0) || !selected.members.some(m => m.balance > 0)}>{busy ? 'Recording…' : 'Record settlement'} <span>→</span></button></form></section>
      </div><section className="panel settlement-history"><div className="panel-title"><div><p className="eyebrow">PAYMENT HISTORY</p><h2>Settlements</h2></div><span className="count">{selected.settlements?.length || 0}</span></div>{!selected.settlements?.length ? <div className="empty"><strong>No settlements yet</strong><p>Recorded repayments will appear here.</p></div> : <div className="expense-list">{selected.settlements.map(x => <article className="expense-row" key={x.id}><span className="expense-icon">✓</span><div className="expense-info"><strong>{memberName(x.from)} paid {memberName(x.to)}</strong><span>{new Date(x.createdAt).toLocaleDateString()}</span></div><strong className="expense-amount">{money(x.amount)}</strong></article>)}</div>}</section>
      <section className="panel repayment-panel"><div className="panel-title"><div><p className="eyebrow">REPAYMENT PLAN</p><h2>Who pays whom</h2></div><span className="count">{selected.suggestions?.length || 0}</span></div>{!selected.suggestions?.length ? <div className="empty"><strong>Everyone is settled</strong><p>No repayments are suggested.</p></div> : <div className="expense-list">{selected.suggestions.map((x, index) => <article className="expense-row" key={`${x.from}-${x.to}-${index}`}><span className="expense-icon">→</span><div className="expense-info"><strong>{memberName(x.from)} pays {memberName(x.to)}</strong><span>Suggested repayment</span></div><strong className="expense-amount">{money(x.amount)}</strong></article>)}</div>}</section></>
    : <><div className="page-heading"><div><p className="eyebrow">YOUR SPACE</p><h1>Trips & groups</h1><p className="muted">Shared plans, neatly in balance.</p></div><span className="heading-icon">↗</span></div><div className="groups-layout"><section><div className="section-label">YOUR GROUPS <span>{groups.length}</span></div>{(busy || listLoading) && !groups.length ? <div className="empty">Loading your groups…</div> : !groups.length ? <div className="empty group-empty"><div>✳</div><strong>Your next trip starts here.</strong><p>Create a group and invite the people sharing the spend.</p></div> : <div className="group-list">{groups.map(g => <button className="group-card" key={g.id} disabled={busy || listLoading} onClick={() => openGroup(g.id)}><div className="group-symbol">✳</div><div><strong>{g.name}</strong><span>{g.members?.length ? `${g.members.length} members` : 'Open group details'}</span></div><span className="arrow">↗</span></button>)}</div>}</section><section className="panel create-panel"><div className="panel-title"><div><p className="eyebrow">GET STARTED</p><h2>Create a group</h2></div><span className="panel-icon">＋</span></div><form className="stack" onSubmit={createGroup}><label>Group name<input value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="e.g. Goa weekend" maxLength={80} disabled={busy || listLoading || !listReady}/></label><fieldset disabled={busy || listLoading || !listReady}><legend>Add members</legend><p className="hint">You’ll be included automatically.</p><div className="user-picker">{users.filter(u => u.id !== session.user.id).map(u => <label key={u.id} className="check-user"><input type="checkbox" checked={selectedIds.includes(u.id)} onChange={e => setSelectedIds(e.target.checked ? [...selectedIds, u.id] : selectedIds.filter(id => id !== u.id))}/><span>{u.name}</span></label>)}</div></fieldset><button className="primary" disabled={busy || listLoading || !listReady}>{busy ? 'Creating…' : listLoading ? 'Loading…' : 'Create group'} <span>→</span></button></form></section></div></>}
    </main><footer>Split fairly. Travel freely. <span>INT-03 · EXPENSE SHARING</span></footer></div>
}

const appRoot = document.getElementById('app')
if (appRoot) createRoot(appRoot).render(<React.StrictMode><App /></React.StrictMode>)

