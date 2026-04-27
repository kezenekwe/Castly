import { useState, useRef, useEffect, useCallback } from "react";

const DURATIONS = [
  { label: "10 min", value: 10, words: 1400, exchanges: 18 },
  { label: "15 min", value: 15, words: 2100, exchanges: 26 },
  { label: "30 min", value: 30, words: 4200, exchanges: 50 },
  { label: "1 hour", value: 60, words: 8400, exchanges: 95 },
];

const HOST_A = { name: "Alex", color: "#f97316", role: "host" };
const HOST_B = { name: "Jordan", color: "#06b6d4", role: "co-host" };

function WaveBar({ active, color, delay }) {
  return (
    <div
      style={{
        width: 3,
        height: active ? `${Math.random() * 24 + 8}px` : "4px",
        backgroundColor: color,
        borderRadius: 2,
        transition: "height 0.15s ease",
        animationDelay: `${delay}ms`,
        animation: active ? "wave 0.6s ease-in-out infinite alternate" : "none",
      }}
    />
  );
}

function AudioWave({ active, color }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, height: 32 }}>
      {[...Array(8)].map((_, i) => (
        <WaveBar key={i} active={active} color={color} delay={i * 80} />
      ))}
    </div>
  );
}

export default function PodcastGenerator() {
  const [topic, setTopic] = useState("");
  const [duration, setDuration] = useState(DURATIONS[0]);
  const [phase, setPhase] = useState("input"); // input | generating | playing | done | error
  const [script, setScript] = useState([]);
  const [currentLine, setCurrentLine] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [genProgress, setGenProgress] = useState("");
  const synthRef = useRef(null);
  const playingRef = useRef(false);
  const scriptRef = useRef([]);
  const lineIndexRef = useRef(0);
  const voicesRef = useRef([]);
  const stopRef = useRef(false);

  useEffect(() => {
    synthRef.current = window.speechSynthesis;
    const loadVoices = () => {
      const v = synthRef.current.getVoices();
      voicesRef.current = v;
    };
    loadVoices();
    synthRef.current.addEventListener?.("voiceschanged", loadVoices);
    window.addEventListener("voiceschanged", loadVoices);

    return () => {
      if (synthRef.current) synthRef.current.cancel();
    };
  }, []);

  const pickVoice = (isAlex) => {
    const voices = voicesRef.current;
    if (!voices.length) return null;
    const en = voices.filter((v) => v.lang.startsWith("en"));
    if (isAlex) {
      return en.find((v) => /male|david|mark|james|daniel|guy|fred|ralph|reed/i.test(v.name)) || en[0] || voices[0];
    } else {
      return en.find((v) => /female|samantha|karen|victoria|fiona|kate|susan|zira|hazel|moira/i.test(v.name)) || en[1] || voices[1] || voices[0];
    }
  };

  const generateScript = async () => {
    if (!topic.trim()) return;
    setPhase("generating");
    setGenProgress("Briefing your hosts...");
    setError("");

    const { exchanges, words } = duration;

    const systemPrompt = `You are a podcast script writer. Generate a realistic, engaging podcast conversation between two hosts:
- Alex: curious, analytical, loves diving deep into evidence and data, asks probing questions
- Jordan: insightful, empathetic, good at connecting ideas to real life, plays devil's advocate

The podcast should:
1. Feel like a REAL conversation - interruptions, agreements, "hmm", "right", "exactly", "wait—", natural fillers
2. Cover the topic thoroughly: history/background, key concepts, multiple perspectives, counterarguments, implications
3. Be educational yet entertaining
4. Have a proper intro and outro
5. Include approximately ${exchanges} exchanges totaling ~${words} words

CRITICAL: Respond ONLY with valid JSON array, no markdown, no backticks. Format:
[
  {"speaker": "Alex", "text": "..."},
  {"speaker": "Jordan", "text": "..."}
]`;

    try {
      setGenProgress("Researching your topic...");
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: duration.value <= 15 ? 4000 : duration.value <= 30 ? 7000 : 10000,
          system: systemPrompt,
          messages: [
            {
              role: "user",
              content: `Create a ${duration.label} podcast episode about: "${topic}". Make it feel completely authentic, like listening to two knowledgeable friends having a real conversation. Cover all angles—pros, cons, history, science, controversy, future implications—whatever is most relevant to this topic.`,
            },
          ],
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error?.message || "API error");
      }

      setGenProgress("Writing the script...");
      const data = await response.json();
      const raw = data.content.map((c) => c.text || "").join("");

      let parsed;
      try {
        const cleaned = raw.replace(/```json|```/g, "").trim();
        parsed = JSON.parse(cleaned);
      } catch {
        // Try to extract JSON array
        const match = raw.match(/\[[\s\S]*\]/);
        if (match) parsed = JSON.parse(match[0]);
        else throw new Error("Could not parse script JSON");
      }

      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("Invalid script format");

      setScript(parsed);
      scriptRef.current = parsed;
      setGenProgress("Cueing up your hosts...");
      setTimeout(() => startPlayback(parsed), 800);
    } catch (e) {
      setError(e.message);
      setPhase("error");
    }
  };

  const startPlayback = useCallback((lines) => {
    setPhase("playing");
    setCurrentLine(-1);
    lineIndexRef.current = 0;
    stopRef.current = false;
    playNext(lines, 0);
  }, []);

  const playNext = (lines, idx) => {
    if (stopRef.current || idx >= lines.length) {
      setPhase("done");
      setCurrentLine(-1);
      return;
    }

    const line = lines[idx];
    const isAlex = line.speaker === "Alex";
    const utterance = new SpeechSynthesisUtterance(line.text);

    const voice = pickVoice(isAlex);
    if (voice) utterance.voice = voice;

    utterance.rate = isAlex ? 0.95 : 1.0;
    utterance.pitch = isAlex ? 0.9 : 1.15;
    utterance.volume = 1;

    setCurrentLine(idx);
    setProgress(Math.round((idx / lines.length) * 100));

    utterance.onend = () => {
      if (!stopRef.current) {
        const pause = 120 + Math.random() * 200;
        setTimeout(() => playNext(lines, idx + 1), pause);
      }
    };

    utterance.onerror = (e) => {
      if (e.error !== "interrupted") {
        setTimeout(() => playNext(lines, idx + 1), 300);
      }
    };

    synthRef.current.speak(utterance);
  };

  const stopPlayback = () => {
    stopRef.current = true;
    synthRef.current?.cancel();
    setPhase("done");
    setCurrentLine(-1);
  };

  const restart = () => {
    stopRef.current = true;
    synthRef.current?.cancel();
    setScript([]);
    setCurrentLine(-1);
    setProgress(0);
    setPhase("input");
    setTopic("");
  };

  const resumeFrom = (idx) => {
    stopRef.current = true;
    synthRef.current?.cancel();
    setTimeout(() => {
      stopRef.current = false;
      setPhase("playing");
      playNext(scriptRef.current, idx);
    }, 200);
  };

  const hostSpeaking = currentLine >= 0 && script[currentLine] ? script[currentLine].speaker : null;

  return (
    <div style={{ minHeight: "100vh", background: "#080c12", color: "#e8eaf0", fontFamily: "'Georgia', serif", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", padding: "40px 20px" }}>
      <style>{`
        @keyframes wave {
          from { height: 4px; }
          to { height: 28px; }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .line-card { animation: fadeIn 0.3s ease forwards; }
        textarea:focus { outline: none; border-color: #f97316 !important; }
        textarea { resize: none; }
        .dur-btn:hover { border-color: #f97316 !important; color: #f97316 !important; }
        .script-line:hover { background: rgba(255,255,255,0.04) !important; cursor: pointer; }
      `}</style>

      {/* Header */}
      <div style={{ textAlign: "center", marginBottom: 48 }}>
        <div style={{ fontSize: 13, letterSpacing: "0.25em", color: "#f97316", textTransform: "uppercase", marginBottom: 12 }}>AI Podcast Studio</div>
        <h1 style={{ fontSize: "clamp(28px, 5vw, 52px)", fontWeight: 700, margin: 0, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
          Your Personal
          <span style={{ color: "#f97316" }}> Podcast</span>
          <br />On Any Topic
        </h1>
        <p style={{ color: "#6b7280", fontSize: 16, marginTop: 14, maxWidth: 480, lineHeight: 1.6 }}>
          Two AI hosts. One topic. Real conversation. Hit play and learn.
        </p>
      </div>

      {/* Main Card */}
      <div style={{ width: "100%", maxWidth: 680, background: "#0f1520", borderRadius: 20, border: "1px solid #1e2535", overflow: "hidden" }}>

        {/* INPUT PHASE */}
        {phase === "input" && (
          <div style={{ padding: "36px 40px" }}>
            <div style={{ marginBottom: 28 }}>
              <label style={{ fontSize: 12, letterSpacing: "0.15em", textTransform: "uppercase", color: "#9ca3af", display: "block", marginBottom: 10 }}>What do you want to explore?</label>
              <textarea
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. The history of the internet, quantum computing, climate change solutions, why do we dream..."
                rows={3}
                style={{ width: "100%", background: "#080c12", border: "1px solid #1e2535", borderRadius: 10, padding: "14px 16px", color: "#e8eaf0", fontSize: 16, fontFamily: "inherit", boxSizing: "border-box", lineHeight: 1.5, transition: "border-color 0.2s" }}
                onKeyDown={(e) => { if (e.key === "Enter" && e.metaKey) generateScript(); }}
              />
            </div>

            <div style={{ marginBottom: 32 }}>
              <label style={{ fontSize: 12, letterSpacing: "0.15em", textTransform: "uppercase", color: "#9ca3af", display: "block", marginBottom: 12 }}>Episode Length</label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
                {DURATIONS.map((d) => (
                  <button
                    key={d.value}
                    className="dur-btn"
                    onClick={() => setDuration(d)}
                    style={{ padding: "12px 8px", borderRadius: 10, border: `1.5px solid ${duration.value === d.value ? "#f97316" : "#1e2535"}`, background: duration.value === d.value ? "rgba(249,115,22,0.1)" : "transparent", color: duration.value === d.value ? "#f97316" : "#9ca3af", fontSize: 14, fontFamily: "inherit", cursor: "pointer", transition: "all 0.2s", fontWeight: duration.value === d.value ? 600 : 400 }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hosts Preview */}
            <div style={{ display: "flex", gap: 12, marginBottom: 32 }}>
              {[HOST_A, HOST_B].map((h) => (
                <div key={h.name} style={{ flex: 1, background: "#080c12", borderRadius: 12, padding: "14px 16px", border: "1px solid #1e2535", display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 36, height: 36, borderRadius: "50%", background: h.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>{h.name[0]}</div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{h.name}</div>
                    <div style={{ color: "#6b7280", fontSize: 12 }}>{h.role}</div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={generateScript}
              disabled={!topic.trim()}
              style={{ width: "100%", padding: "16px", background: topic.trim() ? "#f97316" : "#1e2535", color: topic.trim() ? "white" : "#4b5563", border: "none", borderRadius: 12, fontSize: 16, fontWeight: 600, fontFamily: "inherit", cursor: topic.trim() ? "pointer" : "not-allowed", letterSpacing: "0.02em", transition: "all 0.2s" }}
            >
              Generate Podcast →
            </button>
          </div>
        )}

        {/* GENERATING PHASE */}
        {phase === "generating" && (
          <div style={{ padding: "60px 40px", textAlign: "center" }}>
            <div style={{ width: 52, height: 52, border: "3px solid #1e2535", borderTopColor: "#f97316", borderRadius: "50%", margin: "0 auto 24px", animation: "spin 0.8s linear infinite" }} />
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 10 }}>Crafting your episode...</div>
            <div style={{ color: "#6b7280", fontSize: 15, animation: "pulse 2s ease infinite" }}>{genProgress}</div>
            <div style={{ marginTop: 20, color: "#374151", fontSize: 13 }}>Generating a {duration.label} episode on "{topic}"</div>
          </div>
        )}

        {/* PLAYING PHASE */}
        {(phase === "playing" || phase === "done") && script.length > 0 && (
          <div>
            {/* Player Bar */}
            <div style={{ padding: "20px 24px", borderBottom: "1px solid #1e2535", display: "flex", alignItems: "center", gap: 16, background: "#080c12" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{topic}</div>
                <div style={{ fontSize: 11, color: "#6b7280" }}>{duration.label} episode · {script.length} exchanges</div>
              </div>

              {/* Host indicators */}
              <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                {[HOST_A, HOST_B].map((h) => (
                  <div key={h.name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div style={{ width: 8, height: 8, borderRadius: "50%", background: hostSpeaking === h.name ? h.color : "#374151", transition: "background 0.3s", boxShadow: hostSpeaking === h.name ? `0 0 8px ${h.color}` : "none" }} />
                    <span style={{ fontSize: 12, color: hostSpeaking === h.name ? h.color : "#6b7280", transition: "color 0.3s" }}>{h.name}</span>
                  </div>
                ))}
              </div>

              {phase === "playing" ? (
                <button onClick={stopPlayback} style={{ padding: "8px 16px", background: "#1e2535", border: "none", borderRadius: 8, color: "#e8eaf0", cursor: "pointer", fontSize: 13, fontFamily: "inherit" }}>Stop</button>
              ) : (
                <button onClick={restart} style={{ padding: "8px 16px", background: "#f97316", border: "none", borderRadius: 8, color: "white", cursor: "pointer", fontSize: 13, fontFamily: "inherit", fontWeight: 600 }}>New Episode</button>
              )}
            </div>

            {/* Progress Bar */}
            {phase === "playing" && (
              <div style={{ height: 3, background: "#1e2535" }}>
                <div style={{ height: "100%", width: `${progress}%`, background: "#f97316", transition: "width 0.5s ease" }} />
              </div>
            )}
            {phase === "done" && (
              <div style={{ padding: "12px 24px", background: "rgba(249,115,22,0.08)", borderBottom: "1px solid #1e2535", textAlign: "center", fontSize: 13, color: "#f97316" }}>
                ✓ Episode complete — click any line to replay from there
              </div>
            )}

            {/* Script */}
            <div style={{ maxHeight: 480, overflowY: "auto", padding: "16px 0" }}>
              {script.map((line, i) => {
                const isAlex = line.speaker === "Alex";
                const host = isAlex ? HOST_A : HOST_B;
                const isActive = i === currentLine;
                return (
                  <div
                    key={i}
                    className="script-line"
                    onClick={() => phase === "done" && resumeFrom(i)}
                    style={{ padding: "10px 24px", display: "flex", gap: 14, background: isActive ? `rgba(${isAlex ? "249,115,22" : "6,182,212"},0.08)` : "transparent", borderLeft: isActive ? `3px solid ${host.color}` : "3px solid transparent", transition: "all 0.2s" }}
                  >
                    <div style={{ flexShrink: 0, width: 28, height: 28, borderRadius: "50%", background: host.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, marginTop: 2, opacity: isActive ? 1 : 0.5 }}>
                      {host.name[0]}
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: host.color, marginBottom: 3, letterSpacing: "0.05em", textTransform: "uppercase" }}>{line.speaker}</div>
                      <div style={{ fontSize: 14, lineHeight: 1.6, color: isActive ? "#e8eaf0" : "#9ca3af", transition: "color 0.3s" }}>{line.text}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ERROR PHASE */}
        {phase === "error" && (
          <div style={{ padding: "40px", textAlign: "center" }}>
            <div style={{ fontSize: 32, marginBottom: 16 }}>⚠️</div>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Something went wrong</div>
            <div style={{ color: "#6b7280", fontSize: 14, marginBottom: 24, fontFamily: "monospace", background: "#080c12", padding: "12px", borderRadius: 8 }}>{error}</div>
            <button onClick={restart} style={{ padding: "12px 24px", background: "#f97316", border: "none", borderRadius: 10, color: "white", cursor: "pointer", fontSize: 15, fontFamily: "inherit", fontWeight: 600 }}>Try Again</button>
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ marginTop: 32, textAlign: "center", color: "#374151", fontSize: 12 }}>
        Powered by Claude AI · Browser Text-to-Speech · {phase === "playing" ? "🎙️ Live" : "Ready"}
      </div>
    </div>
  );
}
