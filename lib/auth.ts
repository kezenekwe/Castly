import { createClient } from './supabase/client'

export async function signUp(email: string, password: string, redirectTo: string) {
  const supabase = createClient()
  return supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: redirectTo },
  })
}

export async function signIn(email: string, password: string) {
  const supabase = createClient()
  return supabase.auth.signInWithPassword({ email, password })
}

export async function signOut() {
  const supabase = createClient()
  return supabase.auth.signOut()
}
