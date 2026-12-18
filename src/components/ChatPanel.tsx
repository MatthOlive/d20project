import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dices, Send, Bot, Sparkles, Award } from "lucide-react";
import { rerollReaction } from "@/lib/move-resolution";
import { rollD6, rollDice, parseRollCommand } from "@/lib/pokerole";
import { drawReactionCard } from "@/lib/contest";
import { cn } from "@/lib/utils";
import { narratorTurn } from "@/lib/narrator.functions";
import { toast } from "sonner";
import {
  MoveCard,
  MoveRollResultCard,
  SuccessHover,
  type MoveReactionResponse,
  type MoveRollMessage,
} from "@/components/MoveCard";
import { FloatingWindow } from "@/components/FloatingWindow";
import type { EngineReactionResolution } from "@/lib/game-engine/action-events";
import { useSharedChatRealtime } from "@/hooks/use-shared-chat-realtime";
import { parseT20DamageExpression } from "@/lib/tormenta20";

type Msg = {
  id: string;
  game_id: string;
  user_id: string;
  kind: string;
  body: string;
  roll_data:
    | {
        dice: number[];
        successes: number;
        ones: number;
        label?: string;
        faces?: number;
        modifier?: number;
        mode?: "sum" | "success";
      }
    | MoveRollMessage
    | MoveReactionResponse
    | null;
  created_at: string;
};

function ReactionButton({ msg, viewerId, build }: {
  msg: Msg;
  viewerId: string;
  build: () => ({ label: string } & Record<string, unknown>) | null;
}) {
  const [busy, setBusy] = useState(false);
  async function reroll() {
    if (busy) return;
    setBusy(true);
    try {
      const data = build();
      if (!data) throw new Error("Reação indisponível.");
      const { error } = await supabase.from("chat_messages").insert({
        game_id: msg.game_id, user_id: viewerId, kind: "roll", body: data.label,
        roll_data: { ...data, mode: "success", faces: 6, rerollSourceId: msg.id } as never,
      });
      if (error) throw new Error(error.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao rerrolar a reação.");
    } finally {
      setBusy(false);
    }
  }
  return <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={reroll}>
    <Dices className="size-4" /> {busy ? "Rolando…" : "Rerrolar reação"}
  </Button>;
}

const DICE_FACES = [2, 4, 6, 8, 10, 12, 20, 100] as const;
const CHAT_PAGE_SIZE = 200;
const CHAT_COLUMNS = "id,game_id,user_id,kind,body,roll_data,created_at";

export function ChatPanel({
  gameId,
  userId,
  aiNarrator = false,
  isGameOwner = false,
}: {
  gameId: string;
  userId: string;
  aiNarrator?: boolean;
  /** Only the game's owner triggers the AI to avoid duplicate replies. */
  isGameOwner?: boolean;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [applyingAttackId, setApplyingAttackId] = useState<string | null>(null);
  const [locallyResolvedAttackIds, setLocallyResolvedAttackIds] = useState<Set<string>>(() => new Set());
  const aiBusyRef = useRef(false);
  const lastTriggeredIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const callNarrator = useServerFn(narratorTurn);

  const { data: messages = [] } = useQuery({
    queryKey: ["chat", gameId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("chat_messages")
        .select(CHAT_COLUMNS)
        .eq("game_id", gameId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(CHAT_PAGE_SIZE);
      if (error) throw error;
      const rows = (data ?? []) as Msg[];
      setHasOlderMessages(rows.length === CHAT_PAGE_SIZE);
      return rows.reverse();
    },
    staleTime: Number.POSITIVE_INFINITY,
  });

  const t20AttackIds = useMemo(
    () => messages.flatMap((message) => {
      const data = message.roll_data as unknown as { attackTarget?: unknown } | null;
      return message.kind === "roll" && data?.attackTarget ? [message.id] : [];
    }),
    [messages],
  );
  const { data: t20AttackResolutions = [] } = useQuery({
    queryKey: ["t20-attack-resolutions", gameId, t20AttackIds.join(",")],
    enabled: t20AttackIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("t20_attack_resolutions")
        .select("source_message_id,damage,hp_before,hp_after,target_character_id")
        .eq("game_id", gameId)
        .in("source_message_id", t20AttackIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const t20ResolutionsByAttackId = useMemo(
    () => new Map(t20AttackResolutions.map((resolution) => [resolution.source_message_id, resolution])),
    [t20AttackResolutions],
  );

  async function applyT20Damage(message: Msg, expression: string, targetName: string) {
    if (!isGameOwner || applyingAttackId === message.id) return;
    const parsed = parseT20DamageExpression(expression);
    if (!parsed) {
      toast.error("A expressão de dano desta arma não é válida.");
      return;
    }
    if (t20ResolutionsByAttackId.has(message.id) || locallyResolvedAttackIds.has(message.id)) {
      toast.info("O dano deste ataque já foi aplicado.");
      return;
    }

    setApplyingAttackId(message.id);
    try {
      const dice = Array.from({ length: parsed.count }, () => Math.floor(Math.random() * parsed.faces) + 1);
      const diceTotal = dice.reduce((sum, value) => sum + value, 0);
      const damage = Math.max(0, diceTotal + parsed.modifier);
      const confirmed = window.confirm(
        `Confirmar dano em ${targetName}?\n\n${expression}: ${dice.join(" + ")}${parsed.modifier ? ` ${parsed.modifier > 0 ? "+" : "−"} ${Math.abs(parsed.modifier)}` : ""} = ${damage} de dano.\n\nA ficha será atualizada uma única vez.`,
      );
      if (!confirmed) return;

      const { data, error } = await supabase.rpc("apply_t20_attack_damage", {
        p_source_message_id: message.id,
        p_damage: damage,
      });
      if (error) throw error;
      const result = data as unknown as {
        target_name: string;
        target_character_id: string;
        hp_before: number;
        hp_after: number;
        damage: number;
      };
      setLocallyResolvedAttackIds((current) => new Set(current).add(message.id));
      void qc.invalidateQueries({ queryKey: ["t20-attack-resolutions", gameId] });
      void qc.invalidateQueries({ queryKey: ["t20-character", result.target_character_id] });
      void qc.invalidateQueries({ queryKey: ["token-t20-stats", result.target_character_id] });
      void qc.invalidateQueries({ queryKey: ["characters", gameId] });

      const { error: logError } = await supabase.from("chat_messages").insert({
        game_id: gameId,
        user_id: userId,
        kind: "roll",
        body: `${result.target_name} recebeu ${result.damage} de dano`,
        roll_data: {
          system: "t20",
          rollType: "damage",
          sourceAttackId: message.id,
          extraDice: [{
            label: result.target_name,
            expression,
            groups: [{ notation: `${parsed.count}d${parsed.faces}`, count: parsed.count, faces: parsed.faces, dice, total: diceTotal }],
            flatModifier: parsed.modifier,
            total: damage,
          }],
          hpBefore: result.hp_before,
          hpAfter: result.hp_after,
          applied: true,
        },
      });
      if (logError) {
        toast.error(`PV atualizados (${result.hp_before} → ${result.hp_after}), mas o resultado não entrou no chat: ${logError.message}`);
      } else {
        toast.success(`${result.target_name}: ${result.hp_before} → ${result.hp_after} PV.`);
      }
    } catch (error) {
      void qc.invalidateQueries({ queryKey: ["t20-attack-resolutions", gameId] });
      toast.error(error instanceof Error ? error.message : "Não foi possível aplicar o dano.");
    } finally {
      setApplyingAttackId(null);
    }
  }

  async function loadOlderMessages() {
    const oldest = messages[0];
    if (!oldest || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    const previousHeight = scrollRef.current?.scrollHeight ?? 0;
    try {
      const { data, error } = await supabase
        .from("chat_messages")
        .select(CHAT_COLUMNS)
        .eq("game_id", gameId)
        .lt("created_at", oldest.created_at)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(CHAT_PAGE_SIZE);
      if (error) throw error;
      const older = ((data ?? []) as Msg[]).reverse();
      setHasOlderMessages(older.length === CHAT_PAGE_SIZE);
      qc.setQueryData<Msg[]>(["chat", gameId], (current = []) => {
        const known = new Set(current.map((message) => message.id));
        return [...older.filter((message) => !known.has(message.id)), ...current];
      });
      window.requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight - previousHeight;
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar mensagens antigas");
    } finally {
      setLoadingOlderMessages(false);
    }
  }

  const profileIds = useMemo(
    () => Array.from(new Set(messages.map((message) => message.user_id))).sort(),
    [messages],
  );
  const { data: profiles = {} } = useQuery({
    queryKey: ["profiles-for-chat", gameId, profileIds.join(",")],
    queryFn: async () => {
      if (profileIds.length === 0) return {};
      const { data } = await supabase
        .from("profiles")
        .select("id,display_name")
        .in("id", profileIds);
      const map: Record<string, string> = {};
      (data ?? []).forEach((p) => (map[p.id] = p.display_name));
      return map;
    },
    enabled: profileIds.length > 0,
  });

  useSharedChatRealtime(gameId, (message) => {
    const row = message as Msg;
    if (row.roll_data && "rerollSourceId" in row.roll_data) return;
    if (row.roll_data && "willSourceId" in row.roll_data) {
      refreshWillHp(row.roll_data);
      return;
    }
    const rollData = row.roll_data as unknown as { sourceAttackId?: string } | null;
    if (rollData?.sourceAttackId) {
      void qc.invalidateQueries({ queryKey: ["t20-attack-resolutions", gameId] });
    }
    if (!aiNarrator || !isGameOwner) return;
    if (row.kind === "narrator" || row.kind === "move_reaction") return;
    if (
      row.kind === "move" &&
      row.roll_data &&
      "v" in row.roll_data &&
      row.roll_data.v === "move-1" &&
      row.roll_data.phase === "accuracy"
    )
      return;
    if (row.id === lastTriggeredIdRef.current || aiBusyRef.current) return;
    lastTriggeredIdRef.current = row.id;
    window.setTimeout(() => {
      void askNarrator(row.kind === "roll" ? undefined : row.body);
    }, 800);
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages.length]);

  async function send() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText("");
    const roll = parseRollCommand(trimmed);
    if (roll) {
      const result = rollDice(roll.n, roll.faces);
      const body = roll.label ?? `${roll.n}d${roll.faces}`;
      const { error } = await supabase.from("chat_messages").insert({
        game_id: gameId,
        user_id: userId,
        kind: "roll",
        body,
        roll_data: { ...result, label: body },
      });
      if (error) toast.error(`Não foi possível enviar a rolagem: ${error.message}`);
    } else {
      const { error } = await supabase.from("chat_messages").insert({
        game_id: gameId,
        user_id: userId,
        kind: "chat",
        body: trimmed,
      });
      if (error) toast.error(`Não foi possível enviar a mensagem: ${error.message}`);
    }
  }

  async function askNarrator(prompt?: string) {
    if (aiBusyRef.current) return;
    aiBusyRef.current = true;
    setAiBusy(true);
    try {
      await callNarrator({ data: { gameId, userPrompt: prompt } });
      qc.invalidateQueries({ queryKey: ["initiative", gameId] });
      qc.invalidateQueries({ queryKey: ["characters", gameId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Narrator failed");
    } finally {
      aiBusyRef.current = false;
      setAiBusy(false);
    }
  }

  async function rollFromPanel(
    faces: number,
    count: number,
    modifier: number,
    successMode: boolean,
  ) {
    const n = Math.max(1, Math.min(50, Math.floor(count)));
    const mod = Math.floor(modifier) || 0;
    const result = rollDice(n, faces);
    const mode: "sum" | "success" = faces === 6 && successMode ? "success" : "sum";
    const modStr = mod === 0 ? "" : mod > 0 ? ` +${mod}` : ` ${mod}`;
    const body = `${n}d${faces}${modStr}`;
    const { error } = await supabase.from("chat_messages").insert({
      game_id: gameId,
      user_id: userId,
      kind: "roll",
      body,
      roll_data: { ...result, label: body, modifier: mod, mode },
    });
    if (error) toast.error(`Não foi possível enviar a rolagem: ${error.message}`);
  }

  async function drawContest() {
    // Fetch game-level weight overrides (narrator can set in Settings)
    const { data: g } = await supabase
      .from("games")
      .select("contest_weights")
      .eq("id", gameId)
      .single<{ contest_weights: Record<string, number> | null }>();
    const card = drawReactionCard(g?.contest_weights ?? null);
    await supabase.from("chat_messages").insert({
      game_id: gameId,
      user_id: userId,
      kind: "contest",
      body: card.name,
      roll_data: {
        v: "contest-1",
        cardId: card.id,
        name: card.name,
        hearts: card.hearts,
        description: card.description,
      },
    });
  }

  const [diceOpen, setDiceOpen] = useState(false);
  const [successMode, setSuccessMode] = useState(false);
  const [diceRows, setDiceRows] = useState<Record<number, { count: number; mod: number }>>(
    () =>
      Object.fromEntries(DICE_FACES.map((f) => [f, { count: 1, mod: 0 }])) as Record<
        number,
        { count: number; mod: number }
      >,
  );
  const willLock = useRef(false);
  const [rollingWill, setRollingWill] = useState(false);
  const { moveAuthors, usedWill } = useMemo(() => {
    const moveAuthors = new Map<string, string>();
    const usedWill = new Set<string>();
    for (const msg of messages) {
      const data = msg.roll_data;
      if (msg.kind === "move" && data && "v" in data && data.v === "move-1" &&
          data.phase === "accuracy" && data.resolutionId)
        moveAuthors.set(data.resolutionId, msg.user_id);
      const info = data as { willSourceId?: string; willResolutionId?: string } | null;
      if (info?.willSourceId) usedWill.add(info.willSourceId);
      if (info?.willResolutionId) usedWill.add(info.willResolutionId);
    }
    return { moveAuthors, usedWill };
  }, [messages]);

  async function rerollAccuracy(msg: Msg) {
    if (willLock.current) return;
    willLock.current = true;
    setRollingWill(true);
    try {
      const { data, error } = await supabase.rpc("reroll_pokerole_will", {
        p_game_id: gameId,
        p_message_id: msg.id,
      });
      if (error) throw new Error(error.message);
      if (data) {
        qc.setQueryData<Msg[]>(["chat", gameId], old =>
          old && !old.some(row => row.id === data.id) ? [...old, data as Msg] : old);
        refreshWillHp(data.roll_data);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao usar Will.");
    } finally {
      willLock.current = false;
      setRollingWill(false);
    }
  }

  function refreshWillHp(payload: unknown) {
    const changes = (payload as { restored?: unknown } | null)?.restored;
    if (!Array.isArray(changes)) return;
    for (const change of changes.slice(0, 100)) {
      if (!["pokemon", "trainer"].includes(change?.kind) || typeof change.id !== "string") continue;
      for (const view of [change.kind, `token-${change.kind}`, `token-${change.kind}-stats`])
        void qc.invalidateQueries({ queryKey: [view, change.id] });
    }
    if (changes.length) void qc.invalidateQueries({ queryKey: ["mrd-target-info", gameId] });
  }

  function willControl(msg: Msg) {
    const move = msg.roll_data;
    if (msg.kind !== "move" || !move || !("v" in move) || move.v !== "move-1" ||
        move.system === "digirole" || !move.accuracy?.pool) return null;
    if (usedWill.has(msg.id)) return <span className="text-xs font-bold">Will usado</span>;
    const author = (move.resolutionId && moveAuthors.get(move.resolutionId)) || msg.user_id;
    if (author !== userId && !isGameOwner) return null;
    const waiting = move.phase === "accuracy" && !!move.reactionTargets?.length;
    return (
      <Button type="button" size="sm" variant="outline"
        className="h-8 gap-1.5 rounded-full border-primary/40 px-3 font-bold"
        title={waiting ? "Aguarde as reações" : "Devolver o HP perdido e rerrolar Accuracy sem nova ação. Desconte Will manualmente."}
        disabled={rollingWill || waiting} onClick={() => void rerollAccuracy(msg)}>
        <Dices className="h-4 w-4" /> Will
      </Button>
    );
  }

  const resolvedMoveIds = useMemo(
    () =>
      new Set(
        messages.flatMap((message) => {
          const data = message.roll_data;
          return data &&
            "v" in data &&
            data.v === "move-1" &&
            data.phase === "resolution" &&
            data.resolutionId
            ? [data.resolutionId]
            : [];
        }),
      ),
    [messages],
  );
  const displayedMessages = useMemo(() => {
    const preferredMove = new Map<string, Msg>();
    for (const message of messages) {
      const data = message.roll_data;
      if (!data || !("v" in data) || data.v !== "move-1" || !data.resolutionId) continue;
      const current = preferredMove.get(data.resolutionId);
      if (!current || data.phase === "resolution") preferredMove.set(data.resolutionId, message);
    }
    return messages.filter((message) => {
      const data = message.roll_data;
      if (!data || !("v" in data) || data.v !== "move-1" || !data.resolutionId) return true;
      return preferredMove.get(data.resolutionId)?.id === message.id;
    });
  }, [messages]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {hasOlderMessages && (
          <div className="flex justify-center pb-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              disabled={loadingOlderMessages}
              onClick={() => void loadOlderMessages()}
            >
              {loadingOlderMessages ? "Carregando…" : "Carregar mensagens antigas"}
            </Button>
          </div>
        )}
        {displayedMessages.map((m) => (
          <MessageBubble
            key={m.id}
            msg={m}
            authorName={profiles[m.user_id] ?? "…"}
            isMe={m.user_id === userId}
            viewerId={userId}
            willButton={willControl(m)}
            resolutionComplete={
              !!(
                m.roll_data &&
                "v" in m.roll_data &&
                m.roll_data.v === "move-1" &&
                m.roll_data.resolutionId &&
                resolvedMoveIds.has(m.roll_data.resolutionId)
              )
            }
            isGameOwner={isGameOwner}
            applyingT20Damage={applyingAttackId === m.id}
            t20DamageResolution={t20ResolutionsByAttackId.get(m.id) ?? null}
            onApplyT20Damage={(expression, targetName) => void applyT20Damage(m, expression, targetName)}
          />
        ))}
        {displayedMessages.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {aiNarrator ? (
              "Tap “Ask AI Narrator” to open the scene."
            ) : (
              <>
                No messages yet. Try <code className="rounded bg-muted px-1.5 py-0.5">/r 5d6</code>{" "}
                or <code className="rounded bg-muted px-1.5 py-0.5">/r 2d20</code>.
              </>
            )}
          </p>
        )}
        {aiBusy && (
          <p className="text-center text-xs italic text-muted-foreground">
            <Bot className="inline h-3 w-3" /> Narrator is thinking…
          </p>
        )}
      </div>
      <div className="shrink-0 border-t border-border bg-card p-3">
        {aiNarrator && (
          <div className="mb-2 flex flex-wrap gap-1">
            <Button
              variant="default"
              size="sm"
              className="h-7 text-xs"
              disabled={aiBusy}
              onClick={() =>
                askNarrator(
                  messages.length === 0 ? "Begin the adventure. Set the opening scene." : undefined,
                )
              }
            >
              <Sparkles className="mr-1 h-3 w-3" />
              {messages.length === 0 ? "Start adventure" : "Ask AI Narrator"}
            </Button>
          </div>
        )}
        <div className="mb-2 flex flex-wrap gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => setDiceOpen(true)}
          >
            <Dices className="mr-1 h-3 w-3" /> Dados
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => void drawContest()}
            title="Sortear carta de reação de Contest"
          >
            <Award className="mr-1 h-3 w-3" /> Contest
          </Button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex gap-2"
        >
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message or /r 3d6"
          />
          <Button type="submit" size="icon" aria-label="Send message">
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>
      {diceOpen && (
        <FloatingWindow
          title="Dados"
          onClose={() => setDiceOpen(false)}
          width={360}
          height={480}
          initialX={typeof window !== "undefined" ? Math.max(20, window.innerWidth - 400) : 100}
          initialY={120}
        >
          <div className="space-y-3 p-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={successMode}
                onChange={(e) => setSuccessMode(e.target.checked)}
                className="h-4 w-4 rounded-full accent-primary"
              />
              <span className="font-medium">Sucesso</span>
              <span className="text-xs text-muted-foreground">(d6: 4-6 = sucesso)</span>
            </label>
            <div className="space-y-2">
              {DICE_FACES.map((faces) => {
                const row = diceRows[faces];
                return (
                  <div key={faces} className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={row.count}
                      onChange={(e) =>
                        setDiceRows((prev) => ({
                          ...prev,
                          [faces]: { ...prev[faces], count: parseInt(e.target.value || "1", 10) },
                        }))
                      }
                      className="h-8 w-16"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 w-16 text-xs font-bold"
                      onClick={() => void rollFromPanel(faces, row.count, row.mod, successMode)}
                    >
                      d{faces}
                    </Button>
                    <span className="text-xs text-muted-foreground">+</span>
                    <Input
                      type="number"
                      value={row.mod}
                      onChange={(e) =>
                        setDiceRows((prev) => ({
                          ...prev,
                          [faces]: { ...prev[faces], mod: parseInt(e.target.value || "0", 10) },
                        }))
                      }
                      className="h-8 w-16"
                      placeholder="0"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </FloatingWindow>
      )}
    </div>
  );
}

function MessageBubble({
  viewerId,
  willButton,
  msg,
  authorName,
  isMe,
  resolutionComplete,
  isGameOwner,
  applyingT20Damage,
  t20DamageResolution,
  onApplyT20Damage,
}: {
  viewerId: string;
  willButton?: React.ReactNode;
  msg: Msg;
  authorName: string;
  isMe: boolean;
  resolutionComplete: boolean;
  isGameOwner: boolean;
  applyingT20Damage: boolean;
  t20DamageResolution: { source_message_id: string; target_character_id: string; damage: number; hp_before: number; hp_after: number } | null;
  onApplyT20Damage: (expression: string, targetName: string) => void;
}) {
  if (msg.kind === "move_reaction") return null;
  if (msg.kind === "narrator") {
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/10 p-3">
        <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-primary">
          <Bot className="h-3 w-3" /> Narrator
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.body}</p>
      </div>
    );
  }
  if (msg.kind === "contest" && msg.roll_data) {
    const c = msg.roll_data as unknown as { name: string; hearts: number; description: string };
    const tone =
      c.hearts > 0
        ? "border-success/40 bg-success/10 text-success"
        : c.hearts < 0
          ? "border-destructive/40 bg-destructive/10 text-destructive"
          : "border-border bg-muted/40 text-foreground";
    return (
      <div className={`rounded-lg border p-3 ${tone}`}>
        <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide">
          <span className="opacity-80">{authorName} drew</span>
          <span className="rounded bg-background/40 px-1.5 py-0.5">Contest · Reaction</span>
          <span className="ml-auto tabular-nums">{c.hearts > 0 ? `+${c.hearts}` : c.hearts} ♥</span>
        </div>
        <p className="text-sm font-bold">{c.name}</p>
        <p className="mt-0.5 text-xs opacity-90">{c.description}</p>
      </div>
    );
  }
  if (msg.kind === "move" && msg.roll_data && (msg.roll_data as MoveRollMessage).v === "move-1") {
    const m = msg.roll_data as MoveRollMessage;
    const crit = m.accuracy.crit;
    return (
      <div className="space-y-1">
        <div className="px-1 text-[11px] text-muted-foreground">
          <span className="font-semibold text-foreground">{authorName}</span> · {m.pokemonName} used{" "}
          <b>{m.card.name}</b>
          {crit?.isCrit && (
            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-600">
              CRÍTICO +2 dados
            </span>
          )}
        </div>
        <MoveRollResultCard message={m} resolutionComplete={resolutionComplete} willButton={willButton}
          reactionControl={(reaction) => {
            if (m.system === "digirole" || reaction.choice === "none") return null;
            const target = m.reactionTargets?.find(t => t.requestId === reaction.requestId);
            if (!isGameOwner && !target?.controllerIds.includes(viewerId)) return null;
            return <ReactionButton msg={msg} viewerId={viewerId} build={() => {
              const next = rerollReaction(m.reactions ?? [], reaction.requestId, rollD6);
              if (!next) return null;
              return {
                ...next.result,
                label: "Rerrolagem · " + reaction.choice + " · " + reaction.targetName,
                required: reaction.required, isHit: next.succeeded,
                reactionCopy: { ...m, reactionTargets: undefined, imageUrl: m.imageUrl?.startsWith("data:") ? null : m.imageUrl,
                  reactions: next.updated },
                originalClash: reaction.choice === "clash" && reaction.succeeded,
                requestId: reaction.requestId,
              };
            }} />;
          }} />
      </div>
    );
  }

  // Legacy simple roll message
  const rd = msg.roll_data as unknown as {
    dice?: number[];
    successes?: number;
    ones?: number;
    faces?: number;
    modifier?: number;
    mode?: "sum" | "success";
    system?: string;
    die?: number;
    total?: number;
    chance?: number[];
    chanceDice?: number;
    required?: number;
    isHit?: boolean;
    rawSuccesses?: number;
    rerollSourceId?: string;
    reactionCopy?: MoveRollMessage;
    requestId?: string;
    originalClash?: boolean;
    engineReaction?: EngineReactionResolution;
    rollType?: "damage";
    extraDice?: {
      label: string;
      expression: string;
      groups: { notation: string; count: number; faces: number; dice: number[]; total: number }[];
      flatModifier: number;
      total: number;
    }[];
    attackTarget?: { id: string; name: string; defense: number; damageExpression: string; hit: boolean };
  } | null;
  if (msg.kind === "roll" && rd) {
    if (rd.rerollSourceId && rd.reactionCopy?.v === "move-1" && rd.reactionCopy.accuracy && rd.reactionCopy.card) {
      return <div className="space-y-1">
        <div className="text-xs font-semibold">{authorName} · {msg.body}</div>
        <div className="text-xs text-muted-foreground">Dano do ataque original · nenhum PV alterado</div>
        <MoveRollResultCard message={rd.reactionCopy} originalClash={{ id: rd.requestId, applied: !!rd.originalClash }} />
      </div>;
    }
    if (rd.system === "t20" || typeof rd.die === "number") {
      if (rd.rollType === "damage") {
        return (
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="mb-2 flex items-baseline justify-between text-xs">
              <span className="font-semibold text-foreground">{authorName}</span>
              <span className="text-muted-foreground">rolled {msg.body}</span>
            </div>
            <div className="space-y-2">
              {(rd.extraDice ?? []).map((roll) => (
                <div key={`${roll.label}:${roll.expression}`} className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium">{roll.label} ({roll.expression})</span>
                  {roll.groups.flatMap((group, groupIndex) => group.dice.map((die, dieIndex) => (
                    <span key={`${groupIndex}:${dieIndex}`} className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-border bg-muted px-1.5 text-sm font-bold tabular-nums text-foreground">{die}</span>
                  )))}
                  <span className="ml-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
                    dano {roll.total}{roll.flatModifier !== 0 ? ` (${roll.groups.map((group) => group.total).join(" + ")}${roll.flatModifier > 0 ? ` +${roll.flatModifier}` : ` ${roll.flatModifier}`})` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      }
      const die = rd.die ?? 0;
      const mod = rd.modifier ?? 0;
      const total = rd.total ?? die + mod;
      return (
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="mb-1.5 flex items-baseline justify-between text-xs">
            <span className="font-semibold text-foreground">{authorName}</span>
            <span className="text-muted-foreground">rolled {msg.body}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-primary bg-primary/10 px-2 text-base font-bold tabular-nums text-primary">
              {die}
            </span>
            <span className="ml-2 rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
              total {total}
              {mod !== 0 ? ` (${die}${mod > 0 ? ` +${mod}` : ` ${mod}`})` : ""}
            </span>
          </div>
          {rd.attackTarget && (
            <div className={cn("mt-2 rounded-md border px-2.5 py-2 text-xs", rd.attackTarget.hit ? "border-emerald-500/40 bg-emerald-500/10" : "border-muted bg-muted/40")}>
              <span className="font-semibold">{rd.attackTarget.hit ? "Acerto" : "Errou"}</span>
              {" · "}{rd.attackTarget.name}: Defesa {rd.attackTarget.defense}
              {" · dano se acertou: "}<b>{rd.attackTarget.damageExpression || "não definido"}</b>
              {t20DamageResolution ? (
                <div className="mt-1 font-semibold text-emerald-700">
                  Dano aplicado pelo narrador: {t20DamageResolution.damage} · PV {t20DamageResolution.hp_before} → {t20DamageResolution.hp_after}
                </div>
              ) : rd.attackTarget.hit && isGameOwner && rd.attackTarget.damageExpression ? (
                <div className="mt-2">
                  <Button size="sm" variant="outline" disabled={applyingT20Damage} onClick={() => onApplyT20Damage(rd.attackTarget!.damageExpression, rd.attackTarget!.name)}>
                    {applyingT20Damage ? "Aplicando…" : "Confirmar e aplicar dano"}
                  </Button>
                </div>
              ) : (
                <div className="mt-1 text-muted-foreground">PV do alvo não alterados</div>
              )}
            </div>
          )}
        </div>
      );
    }
    const faces = rd.faces ?? 6;
    const isD6 = faces === 6;
    const mod = rd.modifier ?? 0;
    const mode = rd.mode ?? (isD6 ? "success" : "sum");
    const dice = rd.dice ?? [];
    const chance = rd.chance ?? [];
    const sum = dice.reduce((a, b) => a + b, 0);
    const total = sum + mod;

    return (
      <div className="rounded-lg border border-border bg-card p-3">
        <div className="mb-1.5 flex items-baseline justify-between text-xs">
          <span className="font-semibold text-foreground">{authorName}</span>
          <span className="text-muted-foreground">rolled {msg.body}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {dice.map((d, i) => (
            <span
              key={i}
              className={cn(
                "inline-flex h-7 min-w-7 items-center justify-center rounded-md border px-1.5 text-sm font-bold tabular-nums",
                isD6 && mode === "success" && d >= 4
                  ? "border-success bg-success text-success-foreground"
                  : isD6 && mode === "success" && d === 1
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-border bg-muted text-foreground",
              )}
            >
              {d}
            </span>
          ))}
          {chance.map((d, i) => (
            <span
              key={`chance-${i}`}
              title="Chance Die: somente 6 conta como sucesso"
              className={cn(
                "inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-dashed px-1.5 text-sm font-bold tabular-nums",
                d === 6
                  ? "border-success bg-success/15 text-success"
                  : "border-border bg-muted text-muted-foreground",
              )}
            >
              {d}
            </span>
          ))}
          {mode === "success" ? (
            <>
              <span className="ml-2 rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-bold text-success">
                {rd.successes ?? 0} success{rd.successes === 1 ? "" : "es"}
              </span>
              {(rd.ones ?? 0) > 0 && (
                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                  {rd.ones} × 1
                </span>
              )}
              {typeof rd.required === "number" && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-bold",
                    rd.isHit ? "bg-success/15 text-success" : "bg-destructive/10 text-destructive",
                  )}
                >
                  {rd.isHit ? "acertou" : "falhou"} · precisava {rd.required}
                </span>
              )}
              {typeof rd.rawSuccesses === "number" && rd.rawSuccesses !== rd.successes && (
                <span className="text-[10px] text-muted-foreground">
                  mínimo aplicado sobre {rd.rawSuccesses}
                </span>
              )}
            </>
          ) : (
            <span className="ml-2 rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
              total {total}
              {mod !== 0 ? ` (${sum}${mod > 0 ? ` +${mod}` : ` ${mod}`})` : ""}
            </span>
          )}
        </div>
        {rd.engineReaction ? (
          <div
            className={cn(
              "mt-2 rounded-md border px-2.5 py-2",
              rd.engineReaction.succeeded
                ? "border-success/35 bg-success/10"
                : "border-destructive/35 bg-destructive/10",
            )}
          >
            <p
              className={cn(
                "text-xs font-bold",
                rd.engineReaction.succeeded ? "text-success" : "text-destructive",
              )}
            >
              {rd.engineReaction.kind === "clash" ? "Clash" : "Evade"}{" "}
              {rd.engineReaction.succeeded ? "funcionou" : "falhou"}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Dificuldade: {rd.engineReaction.moveSuccesses} de {rd.engineReaction.moveName} +{" "}
              {rd.engineReaction.actionsBefore} ação(ões) = {rd.engineReaction.requiredSuccesses}.{" "}
              Resultado: {rd.engineReaction.rolledSuccesses}.
            </p>
            {!rd.rerollSourceId && rd.system !== "digirole" && (isMe || isGameOwner) && (
              <ReactionButton msg={msg} viewerId={viewerId} build={() => {
                const previous = rd.engineReaction!;
                const result = rollD6(rd.dice?.length ?? 0);
                const succeeded = result.successes >= previous.requiredSuccesses;
                return { ...result, label: "Rerrolagem · " + msg.body,
                  required: previous.requiredSuccesses, isHit: succeeded,
                  engineReaction: { ...previous, rolledSuccesses: result.successes, succeeded } };
              }} />
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col", isMe ? "items-end" : "items-start")}>
      <span className="px-1 text-xs text-muted-foreground">{authorName}</span>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3 py-1.5 text-sm",
          isMe ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        {msg.body}
      </div>
    </div>
  );
}
