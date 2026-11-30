'use client'

import { useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

export default function AnalystAccountActions() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.length < 8 || password !== confirmation) {
      setMessage('Use pelo menos 8 caracteres e confirme a mesma senha.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      setPassword('')
      setConfirmation('')
      setOpen(false)
      setMessage('Senha alterada com sucesso.')
    } catch {
      setMessage('Não foi possível alterar a senha. Se necessário, saia e use Esqueci minha senha na tela de acesso.')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      window.location.replace('/')
    } catch {
      setMessage('Não foi possível encerrar a sessão. Tente novamente.')
      setBusy(false)
    }
  }

  function toggle() {
    setOpen(value => !value)
    setPassword('')
    setConfirmation('')
    setMessage('')
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="chat-app-back-link" disabled={busy} aria-expanded={open} onClick={toggle}>Alterar senha</button>
      <button type="button" className="chat-app-back-link" disabled={busy} onClick={() => void logout()}>Sair</button>
      {open && (
        <form className="w-full rounded-xl border border-white/20 bg-slate-900 p-4 text-slate-100 space-y-3" onSubmit={changePassword}>
          <label className="block text-sm">Nova senha
            <input className="mt-1 w-full rounded border border-white/20 bg-slate-950 p-2" type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} required />
          </label>
          <label className="block text-sm">Confirme a nova senha
            <input className="mt-1 w-full rounded border border-white/20 bg-slate-950 p-2" type="password" autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)} minLength={8} required />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="chat-app-back-link" disabled={busy} type="submit">{busy ? 'Salvando...' : 'Salvar nova senha'}</button>
            <button className="chat-app-back-link" disabled={busy} type="button" onClick={toggle}>Cancelar</button>
          </div>
        </form>
      )}
      {message && <p className="w-full text-sm" role="status">{message}</p>}
    </div>
  )
}
