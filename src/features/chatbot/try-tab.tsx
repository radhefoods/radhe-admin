"use client";

import { RotateCcw, Send } from "lucide-react";
import { Fragment, useId, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { Segmented } from "@/features/legal/segmented";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  CHATBOT_RULES as R,
  type ChatbotTestResult,
  type ChatbotTestTurn,
  type ChatProductCard,
  type Locale,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatMoney } from "@/lib/format/money";
import {
  NOT_CONNECTED,
  chatLanguage,
  failureText,
  formatMs,
  formatUsdExact,
} from "./chatbot";
import { useTestChatbot } from "./queries";
import { Bubble, SmallPrint, SupportCard, toolNames } from "./transcript";

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "German" },
] as const;

/** One question of this tab with what came back for it. */
interface Turn {
  id: number;
  question: string;
  result?: ChatbotTestResult;
  error?: unknown;
}

/** What was said before, as the API wants it: answered questions only, the last 20 entries. */
function historyOf(turns: readonly Turn[]): ChatbotTestTurn[] {
  const history: ChatbotTestTurn[] = [];
  for (const turn of turns) {
    if (!turn.result || !turn.result.reply.text) continue;
    history.push({ role: "customer", text: turn.question });
    history.push({ role: "assistant", text: turn.result.reply.text });
  }
  return history.slice(-R.testHistoryMax);
}

/** A product under an answer, as a customer sees it: the name and the price. */
function ProductCard({ product }: { product: ChatProductCard }) {
  return (
    <li className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-line bg-surface px-3 py-2 shadow-card">
      <span className="text-13 font-medium text-ink">
        {product.displayName}
      </span>
      <span className="text-13 text-ink-muted tabular">
        {formatMoney(product.pricing.price)}
      </span>
    </li>
  );
}

/** Why a question was not answered: the reason in words, and what AWS said. */
function TestFailure({ error }: { error: unknown }) {
  if (hasErrorCode(error, "CHATBOT_NOT_CONFIGURED")) {
    return (
      <Alert tone="warning" title="Not connected">
        {NOT_CONNECTED}
      </Alert>
    );
  }
  if (hasErrorCode(error, "CHATBOT_TEST_FAILED")) {
    return (
      <Alert tone="danger" title="The model did not answer">
        <p>{failureText(error.details?.reason)}.</p>
        {error.details?.message ? (
          <p className="mt-1 text-xs break-words opacity-80">
            {error.details.message}
          </p>
        ) : null}
      </Alert>
    );
  }
  return (
    <Alert tone="danger" title="The question was not answered">
      {errorMessage(error)}
    </Alert>
  );
}

function Answer({ result }: { result: ChatbotTestResult }) {
  const { reply, debug } = result;
  return (
    <Bubble
      role="assistant"
      who="Assistant"
      lang={debug.language}
      below={
        <>
          {reply.kind !== "answer" ? (
            <Badge tone="attention">
              {reply.kind === "fallback" ? "Fallback" : reply.kind}
            </Badge>
          ) : null}
          {reply.products.length > 0 ? (
            <ul
              aria-label="Products of the answer"
              className="grid w-full gap-2 sm:grid-cols-2"
            >
              {reply.products.map((product) => (
                <ProductCard key={product.variantId} product={product} />
              ))}
            </ul>
          ) : null}
          {reply.support ? <SupportCard support={reply.support} /> : null}
          <SmallPrint
            label="What the answer took"
            rows={[
              { label: "Tools", value: toolNames(debug.tools) },
              {
                label: "Calls of the model",
                value: debug.requests.toLocaleString("en"),
              },
              {
                label: "Tokens read",
                value: debug.inputTokens.toLocaleString("en"),
              },
              {
                label: "Tokens written",
                value: debug.outputTokens.toLocaleString("en"),
              },
              { label: "Cost", value: formatUsdExact(debug.costUsd) },
              { label: "Time", value: formatMs(debug.latencyMs) },
              { label: "Language", value: chatLanguage(debug.language) },
            ]}
          />
        </>
      }
    >
      {reply.text}
    </Bubble>
  );
}

/**
 * The tab "Try it": a chat with the assistant from the panel. It works
 * while the assistant is switched off. The API keeps nothing of it but the
 * cost: what was said lives in this tab until "Start again" or a reload.
 */
export function TryTab() {
  const manage = useCan()("chatbot.manage");
  const test = useTestChatbot();
  const [locale, setLocale] = useState<Locale>("en");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [message, setMessage] = useState("");
  const nextId = useRef(1);
  const inputId = useId();

  if (!manage) {
    return (
      <Alert tone="info" title="Trying the assistant needs another role">
        Your role can read the assistant. Asking it a test question needs the
        permission to manage the AI chatbot, because every question costs a
        little.
      </Alert>
    );
  }

  const text = message.trim();

  function send(): void {
    if (!text || test.isPending) return;
    const id = nextId.current++;
    const history = historyOf(turns);
    setTurns((before) => [...before, { id, question: text }]);
    setMessage("");
    const settle = (patch: Partial<Turn>) =>
      setTurns((before) =>
        before.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)),
      );
    test.mutate(
      { message: text, locale, ...(history.length > 0 ? { history } : {}) },
      {
        onSuccess: (result) => settle({ result }),
        onError: (error) => settle({ error }),
      },
    );
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    send();
  }

  function startAgain(): void {
    setTurns([]);
    setMessage("");
    test.reset();
  }

  return (
    <Card aria-label="Try the assistant" className="max-w-4xl">
      <CardHeader
        title="Try the assistant"
        description="Test questions are answered as for a visitor who is not signed in, and their cost counts towards the budget."
        actions={
          <>
            <Segmented
              label="Language of the questions"
              value={locale}
              options={LANGUAGES}
              onChange={setLocale}
            />
            <Button
              size="sm"
              icon={<RotateCcw />}
              disabled={turns.length === 0 || test.isPending}
              onClick={startAgain}
            >
              Start again
            </Button>
          </>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {turns.length === 0 ? (
          <p className="text-13 text-ink-muted">
            Ask what a customer would ask: about a product, the delivery, the
            ways of paying. It works while the assistant is switched off, and
            nothing of it is stored.
          </p>
        ) : (
          <ol
            aria-label="Test conversation"
            aria-live="polite"
            className="flex flex-col gap-4"
          >
            {turns.map((turn) => (
              <Fragment key={turn.id}>
                <Bubble role="customer" who="You">
                  {turn.question}
                </Bubble>
                {turn.result ? (
                  <Answer result={turn.result} />
                ) : turn.error ? (
                  <li className="w-full max-w-[40rem] self-start">
                    <TestFailure error={turn.error} />
                  </li>
                ) : (
                  <li className="self-start text-13 text-ink-muted">
                    The assistant is answering…
                  </li>
                )}
              </Fragment>
            ))}
          </ol>
        )}

        <form
          onSubmit={submit}
          className="flex flex-col gap-2 border-t border-line pt-4"
        >
          <label htmlFor={inputId} className="text-13 font-medium text-ink">
            Your question
          </label>
          <Textarea
            id={inputId}
            rows={2}
            lang={locale}
            value={message}
            maxLength={R.testMessageMax}
            placeholder={
              locale === "de"
                ? "Haben Sie Basmatireis?"
                : "Do you have basmati rice?"
            }
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, as in a chat; Shift and Enter makes a new line.
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                send();
              }
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-13 text-ink-subtle">
              Enter sends, Shift and Enter makes a new line.
            </p>
            <Button
              type="submit"
              variant="primary"
              icon={<Send />}
              loading={test.isPending}
              disabled={!text}
            >
              Send
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
