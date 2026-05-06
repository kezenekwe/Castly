'use client'

import { useRouter } from 'next/navigation'
import { signOut } from '@/lib/auth'

export default function SignOutButton() {
  const router = useRouter()
  return (
    <button
      onClick={async () => { await signOut(); router.push('/auth'); router.refresh() }}
      className="text-xs text-gray-600 hover:text-gray-400 transition-colors"
    >
      Sign out
    </button>
  )
}
