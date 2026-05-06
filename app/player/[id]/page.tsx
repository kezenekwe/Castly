import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AudioPlayer from '@/components/AudioPlayer'
import SignOutButton from '@/components/SignOutButton'

type ScriptLine = { speaker: string; text: string }

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()

  const { data: episode } = await supabase
    .from('episodes')
    .select('id, topic, duration, script, audio_url, created_at')
    .eq('id', id)
    .single()

  if (!episode) redirect('/history')

  const { data: signedUrlData } = await supabase.storage
    .from('audio')
    .createSignedUrl(episode.audio_url, 3600)

  if (!signedUrlData?.signedUrl) redirect('/history')

  const script = episode.script as ScriptLine[]

  return (
    <main className="min-h-screen bg-[#080c12] text-white">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="mb-8">
          <a
            href="/history"
            className="text-xs text-gray-600 hover:text-gray-400 transition-colors"
          >
            ← All episodes
          </a>
          <h1 className="text-xl font-semibold mt-4">{episode.topic}</h1>
          <p className="text-gray-500 text-sm mt-1">{episode.duration} min episode</p>
        </div>

        <AudioPlayer src={signedUrlData.signedUrl} />

        <div className="mt-10">
          <h2 className="text-sm font-medium text-gray-400 uppercase tracking-wide mb-6">
            Script
          </h2>
          <div className="flex flex-col gap-5">
            {script.map((line, i) => (
              <div key={i} className="flex gap-4">
                <span
                  className={`text-xs font-semibold pt-1 w-12 shrink-0 uppercase tracking-wide ${
                    line.speaker === 'Alex' ? 'text-blue-400' : 'text-purple-400'
                  }`}
                >
                  {line.speaker}
                </span>
                <p className="text-gray-300 text-sm leading-relaxed">{line.text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-16 pt-6 border-t border-white/5">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
