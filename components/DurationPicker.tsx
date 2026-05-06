interface Props {
  value: number
  onChange: (v: number) => void
  disabled: boolean
}

export default function DurationPicker({ value, onChange, disabled }: Props) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm text-gray-400 font-medium">Duration</label>
      <div className="flex gap-3">
        {[10, 15].map(min => (
          <button
            key={min}
            type="button"
            onClick={() => onChange(min)}
            disabled={disabled}
            className={`flex-1 py-3 rounded-lg border text-sm font-medium transition-colors disabled:cursor-not-allowed ${
              value === min
                ? 'bg-white text-black border-white'
                : 'bg-transparent text-gray-400 border-white/10 hover:border-white/30 hover:text-white disabled:opacity-50'
            }`}
          >
            {min} min
          </button>
        ))}
      </div>
    </div>
  )
}
