interface Props {
  value: string
  onChange: (v: string) => void
  disabled: boolean
}

export default function TopicInput({ value, onChange, disabled }: Props) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm text-gray-400 font-medium">Topic</label>
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        placeholder="e.g. The science of sleep, The history of jazz, Why trees communicate..."
        maxLength={500}
        rows={3}
        className="w-full rounded-lg bg-[#0f1520] border border-white/10 px-4 py-3 text-white placeholder-gray-600 resize-none focus:outline-none focus:border-white/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      />
      <p className="text-xs text-gray-600 text-right">{value.length}/500</p>
    </div>
  )
}
