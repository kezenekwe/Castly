'use client'

import { useState, useEffect } from 'react'

const SCRIPTING_MESSAGES = [
  'Researching your topic...',
  'Outlining the conversation...',
  'Writing the script...',
  'Refining the dialogue...',
  'Adding the finishing touches...',
]

const SYNTHESIZING_MESSAGES = [
  'Synthesizing audio...',
  "Rendering Alex's voice...",
  "Rendering Jordan's voice...",
  'Stitching the episode together...',
  'Almost ready...',
]

interface Props {
  charCount: number
  label: string
}

export default function GenerationProgress({ charCount, label }: Props) {
  const [msgIndex, setMsgIndex] = useState(0)
  const messages = label.startsWith('Synth') ? SYNTHESIZING_MESSAGES : SCRIPTING_MESSAGES

  useEffect(() => {
    setMsgIndex(0)
    const id = setInterval(() => {
      setMsgIndex(i => (i + 1) % messages.length)
    }, 4000)
    return () => clearInterval(id)
  }, [label])

  return (
    <div className="mt-8 flex flex-col items-center gap-3 py-6">
      <div className="flex gap-2 items-center">
        <div className="w-2 h-2 rounded-full bg-white/60 animate-bounce [animation-delay:-0.3s]" />
        <div className="w-2 h-2 rounded-full bg-white/60 animate-bounce [animation-delay:-0.15s]" />
        <div className="w-2 h-2 rounded-full bg-white/60 animate-bounce" />
      </div>
      <p className="text-gray-400 text-sm">{messages[msgIndex]}</p>
      {charCount > 0 && (
        <p className="text-gray-600 text-xs font-mono">{charCount.toLocaleString()} chars</p>
      )}
    </div>
  )
}
