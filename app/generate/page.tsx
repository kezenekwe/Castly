'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import TopicInput from '@/components/TopicInput'
import DurationPicker from '@/components/DurationPicker'
import GenerationProgress from '@/components/GenerationProgress'
import SignOutButton from '@/components/SignOutButton'

const EPISODE_LIMIT = 5

type Status = 'idle' | 'scripting' | 'synthesizing' | 'error'

export default function GeneratePage() {
  const router = useRouter()
  const [topic, setTopic] = useState('')
  const [duration, setDuration] = useState(10)
  const [status, setStatus] = useState<Status>('idle')
  const [charCount, setCharCount] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [episodeCount, setEpisodeCount] = useState<number | null>(null)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('episodes')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setEpisodeCount(count ?? 0))
  }, [])

  const isGenerating = status === 'scripting' || status === 'synthesizing'
  const atLimit = episodeCount !== null && episodeCount >= EPISODE_LIMIT

  async function handleGenerate() {
    if (!topic.trim()) return

    setStatus('scripting')
    setCharCount(0)
    setErrorMsg('')

    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.push('/auth')
        return
      }

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!

      // Step 1: stream the script
      const scriptRes = await fetch(`${supabaseUrl}/functions/v1/generate-script`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ topic: topic.trim(), duration }),
      })

      if (!scriptRes.ok) {
        const err = await scriptRes.json().catch(() => ({}))
        throw new Error((err as { error?: string }).error ?? `HTTP ${scriptRes.status}`)
      }

      const reader = scriptRes.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let accumulated = ''

      outer: while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const payload = line.slice(6)
          if (payload === '[DONE]') break outer

          let parsed: { text?: string; error?: string }
          try {
            parsed = JSON.parse(payload)
          } catch {
            continue
          }

          if (parsed.error) throw new Error(parsed.error)
          if (parsed.text) {
            accumulated += parsed.text
            setCharCount(accumulated.length)
          }
        }
      }

      const script = JSON.parse(accumulated)

      // Step 2: synthesize audio + save episode
      setStatus('synthesizing')

      const audioRes = await fetch(`${supabaseUrl}/functions/v1/synthesize-audio`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ topic: topic.trim(), duration, script }),
      })

      if (!audioRes.ok) {
        const err = await audioRes.json().catch(() => ({}))
        throw new Error((err as { error?: string }).error ?? `HTTP ${audioRes.status}`)
      }

      const { episodeId } = await audioRes.json()
      setEpisodeCount(c => (c ?? 0) + 1)
      router.push(`/player/${episodeId}`)
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Something went wrong')
      setStatus('error')
    }
  }

  return (
    <main className="min-h-screen bg-[#080c12] text-white">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-10">
          <div>
            <h1 className="text-2xl font-semibold">Castly</h1>
            <p className="text-gray-500 text-sm mt-1">Generate a podcast on any topic</p>
          </div>
          <Link href="/history" className="text-sm text-gray-400 hover:text-white transition-colors">
            Your episodes
          </Link>
        </div>

        <div className="flex flex-col gap-6">
          <TopicInput value={topic} onChange={setTopic} disabled={isGenerating} />
          <DurationPicker value={duration} onChange={setDuration} disabled={isGenerating} />

          {status === 'error' && (
            <p className="text-red-400 text-sm bg-red-400/10 px-4 py-3 rounded-lg">{errorMsg}</p>
          )}

          {atLimit && (
            <p className="text-amber-400/80 text-sm bg-amber-400/10 px-4 py-3 rounded-lg">
              You&apos;ve used all {EPISODE_LIMIT} free episodes.{' '}
              <Link href="/upgrade" className="underline underline-offset-2 hover:text-amber-300 transition-colors">
                Upgrade for more
              </Link>
            </p>
          )}

          <button
            onClick={handleGenerate}
            disabled={isGenerating || !topic.trim() || atLimit || episodeCount === null}
            className="w-full py-3.5 rounded-lg bg-white text-black font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-100 transition-colors"
          >
            {isGenerating ? 'Generating...' : atLimit ? 'Free limit reached' : 'Generate Podcast'}
          </button>
        </div>

        {status === 'scripting' && (
          <GenerationProgress charCount={charCount} label="Writing your script..." />
        )}
        {status === 'synthesizing' && (
          <GenerationProgress charCount={0} label="Synthesizing audio..." />
        )}

        <div className="mt-16 pt-6 border-t border-white/5">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
