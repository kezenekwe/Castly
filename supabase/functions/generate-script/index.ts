import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'npm:@supabase/supabase-js'
import { corsHeaders } from '../_shared/cors.ts'

const DURATION_CONFIG: Record<number, { exchanges: number; words: number; maxTokens: number }> = {
  10: { exchanges: 18, words: 1400, maxTokens: 4000 },
  15: { exchanges: 26, words: 2100, maxTokens: 6000 },
}

function errorResponse(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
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

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
  )

  const { data: { user }, error: authError } = await supabase.auth.getUser(
    authHeader.replace('Bearer ', '')
  )

  if (authError || !user) {
    return errorResponse('Unauthorized', 401)
  }

  // Enforce episode limit server-side
  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )
  const { count } = await supabaseAdmin
    .from('episodes')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
  if ((count ?? 0) >= 5) {
    return errorResponse('Free episode limit reached', 429)
  }

  // Validate request body
  let topic: string
  let duration: number
  try {
    const body = await req.json()
    topic = (body.topic ?? '').trim()
    duration = Number(body.duration)
    if (!topic) throw new Error('topic is required')
    if (topic.length > 500) throw new Error('topic must be under 500 characters')
    if (!DURATION_CONFIG[duration]) throw new Error('duration must be 10 or 15')
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : 'Invalid request body', 400)
  }

  const { exchanges, words, maxTokens } = DURATION_CONFIG[duration]

  const systemPrompt = `You are a podcast script writer. Generate a realistic, engaging podcast conversation between two hosts:
- Alex: analytical, evidence-driven, asks probing questions
- Jordan: empathetic, connects ideas to real life, plays devil's advocate

Requirements:
- Feel like a REAL conversation — natural agreements, "right", "exactly", "wait—", "hm"
- Cover the topic thoroughly: background, key concepts, multiple perspectives, counterarguments, implications
- Start immediately with the topic — no show name, no "welcome to", no "I'm your host" preamble
- End with a brief natural wrap-up and takeaways
- Approximately ${exchanges} exchanges totaling ~${words} words

CRITICAL: Respond ONLY with a valid JSON array. No markdown. No backticks. No explanation before or after.
Exact format:
[{"speaker":"Alex","text":"..."},{"speaker":"Jordan","text":"..."}]`

  const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! })

  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: maxTokens,
    system: systemPrompt,
    messages: [
      {
        role: 'user',
        content: `Create a ${duration}-minute podcast episode about: "${topic}"`,
      },
    ],
  })

  const readable = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        for await (const event of stream) {
          if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'text_delta'
          ) {
            const chunk = `data: ${JSON.stringify({ text: event.delta.text })}\n\n`
            controller.enqueue(encoder.encode(chunk))
          }
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Stream error'
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: msg })}\n\n`))
        controller.close()
      }
    },
  })

  return new Response(readable, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  })
})
