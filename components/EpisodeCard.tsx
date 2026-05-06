import Link from 'next/link'

interface Props {
  id: string
  topic: string
  duration: number
  createdAt: string
}

export default function EpisodeCard({ id, topic, duration, createdAt }: Props) {
  const date = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(createdAt))

  return (
    <Link
      href={`/player/${id}`}
      className="flex items-center justify-between px-5 py-4 rounded-xl bg-white/5 hover:bg-white/10 transition-colors group"
    >
      <p className="text-sm text-gray-200 group-hover:text-white transition-colors truncate pr-4">
        {topic}
      </p>
      <div className="flex items-center gap-4 shrink-0 text-xs text-gray-500">
        <span>{duration} min</span>
        <span>{date}</span>
      </div>
    </Link>
  )
}
