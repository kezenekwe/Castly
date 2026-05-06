import { createClient } from 'npm:@supabase/supabase-js'
import { corsHeaders } from '../_shared/cors.ts'

const ELEVENLABS_URL = 'https://api.elevenlabs.io/v1/text-to-speech'
const ELEVENLABS_MODEL = 'eleven_multilingual_v2'

type ScriptLine = { speaker: string; text: string }

function errorResponse(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function buildWavBuffer(pcmData: Uint8Array, sampleRate = 24000): Uint8Array {
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8)
  const blockAlign = numChannels * (bitsPerSample / 8)
  const dataSize = pcmData.length
  const buf = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buf)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)
  new Uint8Array(buf, 44).set(pcmData)
  return new Uint8Array(buf)
}

async function synthesizeTurn(
  text: string,
  voiceId: string,
  apiKey: string,
): Promise<Uint8Array> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${ELEVENLABS_URL}/${voiceId}?output_format=pcm_24000`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: ELEVENLABS_MODEL,
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    })

    if (res.status === 429 && attempt === 0) {
      await new Promise(r => setTimeout(r, 1000))
      continue
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`ElevenLabs ${res.status}: ${body}`)
    }

    return new Uint8Array(await res.arrayBuffer())
  }

  throw new Error('ElevenLabs: max retries exceeded')
}

function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const arr of arrays) {
    result.set(arr, offset)
    offset += arr.length
  }
  return result
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  // Verify JWT
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return errorResponse('Missing authorization header', 401)
  }

  const supabaseAnon = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
  )

  const { data: { user }, error: authError } = await supabaseAnon.auth.getUser(
    authHeader.replace('Bearer ', '')
  )

  if (authError || !user) {
    return errorResponse('Unauthorized', 401)
  }

  // Validate request body
  let script: ScriptLine[]
  let topic: string
  let duration: number
  try {
    const body = await req.json()
    script = body.script
    topic = (body.topic ?? '').trim()
    duration = Number(body.duration)

    if (!Array.isArray(script) || script.length === 0) throw new Error('script must be a non-empty array')
    if (!script.every(l => typeof l.speaker === 'string' && typeof l.text === 'string')) {
      throw new Error('each script line must have speaker and text fields')
    }
    if (!topic) throw new Error('topic is required')
    if (![10, 15].includes(duration)) throw new Error('duration must be 10 or 15')
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : 'Invalid request body', 400)
  }

  const apiKey = Deno.env.get('ELEVENLABS_API_KEY')!
  const voiceAlex = Deno.env.get('ELEVENLABS_VOICE_ALEX')!
  const voiceJordan = Deno.env.get('ELEVENLABS_VOICE_JORDAN')!

  // Synthesize each speaker turn sequentially
  const audioChunks: Uint8Array[] = []
  try {
    for (const line of script) {
      const voiceId = line.speaker === 'Alex' ? voiceAlex : voiceJordan
      const chunk = await synthesizeTurn(line.text, voiceId, apiKey)
      audioChunks.push(chunk)
    }
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : 'Audio synthesis failed', 500)
  }

  const pcmData = concatUint8Arrays(audioChunks)
  const audioData = buildWavBuffer(pcmData)

  // Use service role key for Storage + DB writes (bypasses RLS)
  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  // Upload to Storage
  const storagePath = `${user.id}/${crypto.randomUUID()}.wav`
  const { error: uploadError } = await supabaseAdmin.storage
    .from('audio')
    .upload(storagePath, audioData, { contentType: 'audio/wav' })

  if (uploadError) {
    return errorResponse(`Storage upload failed: ${uploadError.message}`, 500)
  }

  // Insert episode row (retry once on transient connection errors)
  let episode = null
  let dbError = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await supabaseAdmin
      .from('episodes')
      .insert({
        user_id: user.id,
        topic,
        duration,
        script,
        audio_url: storagePath,
      })
      .select('id')
      .single()
    episode = result.data
    dbError = result.error
    if (!dbError) break
    if (attempt === 0) await new Promise(r => setTimeout(r, 2000))
  }

  if (dbError || !episode) {
    await supabaseAdmin.storage.from('audio').remove([storagePath])
    return errorResponse(`Database insert failed: ${dbError?.message}`, 500)
  }

  return new Response(JSON.stringify({ episodeId: episode.id }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
