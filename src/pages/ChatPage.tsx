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

type GuideMode = "huggingface" | "free";

const SUGGESTIONS = [
  {
    title: "Five hours near Bole",
    prompt:
      "I have 5 hours near Bole Airport. Build a realistic mini-itinerary with transport tips, food, and what to avoid.",
  },
  {
    title: "Coffee ceremony",
    prompt:
      "Explain the Ethiopian coffee ceremony, what each step means, and how a visitor can take part respectfully.",
  },
  {
    title: "Addis food trail",
    prompt:
      "Create a one-day Addis Ababa food itinerary with dishes to try, neighborhoods to consider, and etiquette tips.",
  },
  {
    title: "Lalibela context",
    prompt:
      "Give me the history of the Lalibela churches, then suggest how to plan a meaningful first visit.",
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
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [guideMode, setGuideMode] = useState<GuideMode>("huggingface");

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const storedMessages = localStorage.getItem("ethexplore_web_messages");
    const storedMode = localStorage.getItem("ethexplore_web_guide_mode");

    if (storedMode === "free" || storedMode === "huggingface") {
      setGuideMode(storedMode);
    }

    if (storedMessages) {
      try {
        const parsed = JSON.parse(storedMessages) as Message[];
        setMessages(
          parsed.filter(
            (m) =>
              typeof m.id === "string" &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string",
          ),
        );
      } catch (e) {
        console.error("Failed to load saved conversation", e);
        localStorage.removeItem("ethexplore_web_messages");
      }
    }

    setIsBooting(false);

    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  useEffect(() => {
    localStorage.setItem("ethexplore_web_messages", JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    localStorage.setItem("ethexplore_web_guide_mode", guideMode);
  }, [guideMode]);

  const clearChat = () => {
    if (!confirmClear && messages.length > 0) {
      setConfirmClear(true);
      return;
    }

    abortRef.current?.abort();
    setIsStreaming(false);
    setConfirmClear(false);
    setMessages([]);
    setError(null);
    localStorage.removeItem("ethexplore_web_messages");
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming || isBooting) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };
    const nextMessages = [...messages, userMsg];

    setMessages(nextMessages);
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
      const answer =
        guideMode === "free"
          ? await generateFreeMvpAnswer(trimmed, nextMessages, controller.signal)
          : await generateHuggingFaceAnswer(nextMessages, controller.signal);

      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? { ...m, content: answer } : m)),
      );
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
      console.warn("Hugging Face guide failed, switching to free MVP mode", e);
      setGuideMode("free");

      try {
        const fallbackText = await generateFreeMvpAnswer(trimmed, nextMessages, controller.signal);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: fallbackText } : m,
          ),
        );
      } catch (fallbackError) {
        if ((fallbackError as DOMException).name === "AbortError") return;
        console.error("Free MVP guide failed", fallbackError);
        setError("The guide is busy right now. Please try again in a moment.");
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

  const canSend = Boolean(inputValue.trim() && !isStreaming && !isBooting);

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
                  <ModeBadge isBooting={isBooting} guideMode={guideMode} />
                </div>

                {error && <ErrorNotice message={error} />}

                <div className="mt-7 grid gap-3">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion.title}
                      onClick={() => sendMessage(suggestion.prompt)}
                      disabled={isStreaming || isBooting}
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
                disabled={isBooting}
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
                <ModeBadge isBooting={false} guideMode={guideMode} />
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
                disabled={isBooting}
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

async function generateHuggingFaceAnswer(messages: Message[], signal: AbortSignal) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: messages.map(({ role, content }) => ({ role, content })),
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error("Hugging Face guide request failed.");
  }

  const data = await res.json();
  const text = String(data.content || "").trim();
  if (!text) {
    throw new Error("Hugging Face guide returned an empty answer.");
  }

  return text;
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
    "You are Eth Explore, a hospitable Ethiopia travel and culture guide.",
    "Write like a thoughtful local guide speaking to a guest. Be warm, clear, calm, and professional.",
    "Use natural short paragraphs. Avoid robotic templates, decorative symbols, emoji, excessive bullets, and heavy markdown.",
    "It is okay to begin warmly with simple phrases like Good question or Oh, that is a lovely plan when it feels natural.",
    "Use a small numbered list only when the user asks for a plan or itinerary.",
    "Do not use symbols such as stars, arrows, checkmarks, or sparkle-style formatting.",
    "If the question depends on current prices, opening hours, safety, or dates, gently tell the user to verify before going.",
    "Keep answers concise, human, and useful.",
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

function ModeBadge({
  isBooting,
  guideMode,
}: {
  isBooting: boolean;
  guideMode: GuideMode;
}) {
  if (isBooting) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Connecting
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
      <Sparkles className="h-4 w-4" />
      {guideMode === "huggingface" ? "Hugging Face" : "Free MVP mode"}
    </div>
  );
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
        Please verify opening hours, prices, road conditions, and event dates before you go.
      </p>
    </form>
  );
}
