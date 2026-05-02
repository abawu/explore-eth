import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Coffee,
  Loader2,
  MapPin,
  Moon,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type StreamEvent = {
  content?: string;
  done?: boolean;
};

type GuideMode = "api" | "free";

const SUGGESTIONS = [
  {
    title: "Five hours near Bole",
    prompt: "What should I do near Bole Airport if I have 5 hours?",
  },
  {
    title: "Coffee ceremony",
    prompt: "Explain the Ethiopian coffee ceremony and how to experience it respectfully.",
  },
  {
    title: "Addis food trail",
    prompt: "Create a one-day Addis Ababa food itinerary with local dishes to try.",
  },
  {
    title: "Lalibela context",
    prompt: "Give me the history of the Lalibela churches in a travel-friendly way.",
  },
];

const TRUST_POINTS = ["Local-first guidance", "Culture-aware answers", "Practical trip planning"];
const FREE_MVP_MODEL_URL = "https://text.pollinations.ai";

export default function ChatPage() {
  const { theme, setTheme } = useTheme();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isBooting, setIsBooting] = useState(true);
  const [convId, setConvId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [guideMode, setGuideMode] = useState<GuideMode>("api");

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  useEffect(() => {
    const initConversation = async () => {
      setIsBooting(true);
      const storedId = localStorage.getItem("ethexplore_web_conv_id");

      if (storedId) {
        try {
          const res = await fetch(`/api/openai/conversations/${storedId}`);
          if (res.ok) {
            const data = await res.json();
            setConvId(parseInt(storedId, 10));
            setGuideMode("api");
            if (data.messages) {
              setMessages(
                data.messages.map((m: any) => ({
                  id: String(m.id),
                  role: m.role === "user" ? "user" : "assistant",
                  content: m.content,
                })),
              );
            }
            setIsBooting(false);
            return;
          }
        } catch (e) {
          console.error("Failed to load existing conversation", e);
        }
      }

      await createConversation();
      setIsBooting(false);
    };

    initConversation();

    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const createConversation = async () => {
    try {
      const res = await fetch(`/api/openai/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Eth Explore Session" }),
      });

      if (!res.ok) {
        throw new Error("Could not create a conversation.");
      }

      const data = await res.json();
      setConvId(data.id);
      localStorage.setItem("ethexplore_web_conv_id", String(data.id));
      setGuideMode("api");
      setError(null);
    } catch (e) {
      console.error("Failed to create conversation", e);
      createLocalConversation();
    }
  };

  const createLocalConversation = () => {
    const localId = Date.now();
    setConvId(localId);
    setGuideMode("free");
    setError(null);
    localStorage.setItem("ethexplore_web_conv_id", String(localId));
  };

  const clearChat = async () => {
    if (!confirmClear && messages.length > 0) {
      setConfirmClear(true);
      return;
    }

    abortRef.current?.abort();
    setIsStreaming(false);
    setConfirmClear(false);

    if (convId) {
      try {
        await fetch(`/api/openai/conversations/${convId}`, {
          method: "DELETE",
        });
      } catch (e) {
        console.error("Failed to delete conversation", e);
      }
    }

    setMessages([]);
    setConvId(null);
    localStorage.removeItem("ethexplore_web_conv_id");
    await createConversation();
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !convId || isStreaming || isBooting) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsStreaming(true);
    setError(null);
    setConfirmClear(false);

    const assistantMsgId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: assistantMsgId, role: "assistant", content: "" },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (guideMode === "free") {
        const fallbackText = await generateFreeMvpAnswer(trimmed, messages, controller.signal);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: fallbackText } : m,
          ),
        );
        return;
      }

      const res = await fetch(`/api/openai/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: trimmed }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error("The guide could not answer right now.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let assistantText = "";
      let buffer = "";
      let streamDone = false;

      while (!streamDone) {
        const { value, done } = await reader.read();
        streamDone = done;
        buffer += decoder.decode(value, { stream: !done });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const event = parseStreamLine(line);
          if (!event) continue;

          if (event.done) {
            streamDone = true;
            break;
          }

          if (event.content) {
            assistantText += event.content;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: assistantText } : m,
              ),
            );
          }
        }
      }
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
      console.warn("Primary guide API failed, switching to free MVP mode", e);
      setGuideMode("free");

      try {
        const fallbackText = await generateFreeMvpAnswer(trimmed, messages, controller.signal);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: fallbackText } : m,
          ),
        );
      } catch (fallbackError) {
        if ((fallbackError as DOMException).name === "AbortError") return;
        console.error("Free MVP guide failed", fallbackError);
        setError("The free MVP guide is busy right now. Please try again in a moment.");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.content
              ? {
                  ...m,
                  content:
                    "I could not reach the guide service right now. Please try again in a moment.",
                }
              : m,
          ),
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const parseStreamLine = (line: string): StreamEvent | null => {
    if (!line.startsWith("data: ")) return null;
    const dataStr = line.replace("data: ", "").trim();
    if (!dataStr) return null;

    try {
      return JSON.parse(dataStr);
    } catch (err) {
      console.error("Failed to parse stream chunk", line, err);
      return null;
    }
  };

  const canSend = Boolean(inputValue.trim() && convId && !isStreaming && !isBooting);

  return (
    <div className="min-h-screen w-full bg-background text-foreground selection:bg-primary selection:text-primary-foreground">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-serif text-2xl font-bold leading-none">Eth Explore</h1>
              <p className="text-xs text-muted-foreground">Ethiopia travel and culture guide</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </Button>
            <Button
              variant={confirmClear ? "default" : "ghost"}
              size="icon"
              onClick={clearChat}
              disabled={isBooting}
              aria-label={confirmClear ? "Confirm new chat" : "Start a new chat"}
              title={confirmClear ? "Click again to clear chat" : "New chat"}
            >
              {confirmClear ? (
                <Check className="h-5 w-5" />
              ) : (
                <RefreshCw className={cn("h-5 w-5", isStreaming && "animate-spin")} />
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl flex-col px-4 py-6 md:px-6">
        {messages.length === 0 ? (
          <section className="grid flex-1 items-stretch gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
            <div className="relative min-h-[420px] overflow-hidden rounded-lg bg-sidebar text-sidebar-foreground shadow-xl md:min-h-[560px]">
              <img
                src="/coffee-ceremony.jpg"
                alt="Ethiopian coffee ceremony with jebena and small cups"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(20,10,4,0.86),rgba(20,10,4,0.54)_42%,rgba(20,10,4,0.2))]" />
              <div className="relative z-10 flex h-full max-w-2xl flex-col justify-end p-7 md:p-10">
                <div className="mb-5 flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm backdrop-blur-md">
                  <MapPin className="h-4 w-4" />
                  Built for Ethiopia
                </div>
                <h2 className="font-serif text-5xl font-bold leading-[0.95] md:text-7xl">
                  Plan Ethiopia with cultural confidence.
                </h2>
                <p className="mt-5 max-w-xl text-base leading-7 text-white/82 md:text-lg">
                  Ask about coffee ceremonies, historic routes, city layovers, food,
                  festivals, and respectful ways to experience local life.
                </p>
                <div className="mt-7 flex flex-wrap gap-2">
                  {TRUST_POINTS.map((point) => (
                    <span
                      key={point}
                  className="rounded-md border border-white/18 bg-white/10 px-3 py-1.5 text-sm text-white/90 backdrop-blur-md"
                    >
                      {point}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <section className="flex min-h-[560px] flex-col justify-between rounded-lg border border-border bg-card p-5 shadow-lg md:p-7">
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">
                      Start Here
                    </p>
                    <h3 className="mt-2 font-serif text-4xl font-bold">What do you want to explore?</h3>
                  </div>
                  {isBooting && (
                    <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Connecting
                    </div>
                  )}
                  {!isBooting && guideMode === "free" && (
                    <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
                      <Sparkles className="h-4 w-4" />
                      Free MVP mode
                    </div>
                  )}
                </div>

                {error && <ErrorNotice message={error} />}

                <div className="mt-7 grid gap-3">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion.title}
                      onClick={() => sendMessage(suggestion.prompt)}
                      disabled={isStreaming || isBooting || !convId}
                      className="group rounded-lg border border-card-border bg-background/70 p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:bg-accent hover:text-accent-foreground hover:shadow-md disabled:pointer-events-none disabled:opacity-55"
                    >
                      <span className="flex items-center gap-2 font-semibold">
                        <Sparkles className="h-4 w-4 text-primary transition group-hover:text-accent-foreground" />
                        {suggestion.title}
                      </span>
                      <span className="mt-1 block text-sm leading-6 text-muted-foreground transition group-hover:text-accent-foreground/85">
                        {suggestion.prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <Composer
                value={inputValue}
                onChange={setInputValue}
                onSubmit={() => sendMessage(inputValue)}
                onStop={stopStreaming}
                disabled={isBooting || !convId}
                isStreaming={isStreaming}
                canSend={canSend}
              />
            </section>
          </section>
        ) : (
          <section className="flex flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            <div className="border-b border-border bg-card/95 px-5 py-4 md:px-7">
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">Live Guide</p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-serif text-3xl font-bold">Your Ethiopia conversation</h2>
                {guideMode === "free" && (
                  <span className="rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
                    Free MVP mode
                  </span>
                )}
              </div>
              {error && <ErrorNotice message={error} compact />}
            </div>

            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto bg-background/50 px-4 py-6 md:px-7"
            >
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {messages.map((m, index) => {
                  const isLastAssistant =
                    isStreaming && m.role === "assistant" && index === messages.length - 1;

                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex gap-3 animate-in fade-in slide-in-from-bottom-2",
                        m.role === "user" ? "justify-end" : "justify-start",
                      )}
                    >
                      {m.role === "assistant" && (
                        <div className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
                          <Coffee className="h-5 w-5" />
                        </div>
                      )}
                      <div
                        className={cn(
                          "max-w-[86%] rounded-lg px-5 py-4 text-[0.96rem] leading-7 shadow-sm md:max-w-[78%]",
                          m.role === "user"
                            ? "bg-primary text-primary-foreground"
                            : "border border-card-border bg-card text-card-foreground",
                        )}
                      >
                        {m.content ? (
                          <span className="whitespace-pre-wrap">{m.content}</span>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Preparing your answer
                          </span>
                        )}
                        {isLastAssistant && m.content.length > 0 && (
                          <span className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-full bg-current align-middle" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-border bg-card px-4 py-4 md:px-7">
              <Composer
                value={inputValue}
                onChange={setInputValue}
                onSubmit={() => sendMessage(inputValue)}
                onStop={stopStreaming}
                disabled={isBooting || !convId}
                isStreaming={isStreaming}
                canSend={canSend}
              />
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

async function generateFreeMvpAnswer(
  userPrompt: string,
  previousMessages: Message[],
  signal: AbortSignal,
) {
  const recentContext = previousMessages
    .slice(-6)
    .map((message) => `${message.role === "user" ? "Traveler" : "Guide"}: ${message.content}`)
    .join("\n");

  const prompt = [
    "You are Eth Explore, a warm, practical Ethiopia travel and culture guide.",
    "Answer with specific, useful guidance for travelers. Be respectful of Ethiopian culture.",
    "If the question depends on current prices, opening hours, safety, or dates, tell the user to verify before going.",
    "Keep answers concise but helpful.",
    recentContext ? `Recent conversation:\n${recentContext}` : "",
    `Traveler question: ${userPrompt}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await fetch(`${FREE_MVP_MODEL_URL}/${encodeURIComponent(prompt)}`, {
    signal,
  });

  if (!res.ok) {
    throw new Error("Free MVP guide request failed.");
  }

  const text = (await res.text()).trim();
  if (!text) {
    throw new Error("Free MVP guide returned an empty answer.");
  }

  return text;
}

function ErrorNotice({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive",
        compact ? "mt-3 px-3 py-2 text-sm" : "mt-5 px-4 py-3 text-sm",
      )}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  disabled,
  isStreaming,
  canSend,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  disabled: boolean;
  isStreaming: boolean;
  canSend: boolean;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="mt-6"
    >
      <div className="flex items-center gap-2 rounded-lg border border-border bg-input/70 p-2 shadow-inner focus-within:ring-2 focus-within:ring-ring">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || isStreaming}
          placeholder={disabled ? "Connecting to guide..." : "Ask about Ethiopia..."}
          className="min-w-0 flex-1 bg-transparent px-4 py-3 text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {isStreaming ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            onClick={onStop}
            aria-label="Stop answer"
            title="Stop answer"
            className="h-11 w-11 rounded-md"
          >
            <Square className="h-4 w-4 fill-current" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message"
            className="h-11 w-11 rounded-md"
          >
            <Send className="h-4 w-4" />
          </Button>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        Travel guidance can miss details. Verify opening hours, prices, and safety conditions.
      </p>
    </form>
  );
}
