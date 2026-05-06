import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import EpisodeCard from '@/components/EpisodeCard'
import SignOutButton from '@/components/SignOutButton'

export default async function HistoryPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  const { data: episodes } = await supabase
    .from('episodes')
    .select('id, topic, duration, created_at')
    .order('created_at', { ascending: false })
    .limit(5)

  return (
    <main className="min-h-screen bg-[#080c12] text-white">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-10">
          <div>
            <h1 className="text-2xl font-semibold">Your Episodes</h1>
            <p className="text-gray-500 text-sm mt-1">Your last 5 episodes</p>
          </div>
          <Link
            href="/generate"
            className="text-sm text-gray-400 hover:text-white transition-colors"
          >
            + New episode
          </Link>
        </div>

        {episodes && episodes.length > 0 ? (
          <div className="flex flex-col gap-3">
            {episodes.map(ep => (
              <EpisodeCard
                key={ep.id}
                id={ep.id}
                topic={ep.topic}
                duration={ep.duration}
                createdAt={ep.created_at}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 py-20 text-center">
            <p className="text-gray-400">No episodes yet.</p>
            <Link
              href="/generate"
              className="text-sm text-white underline underline-offset-4 hover:text-gray-300 transition-colors"
            >
              Generate your first one
            </Link>
          </div>
        )}

        <div className="mt-16 pt-6 border-t border-white/5">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
