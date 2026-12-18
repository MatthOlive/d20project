import { type ReactNode } from "react";
import { TYPE_COLORS } from "@/lib/pokerole";
import { digiRoleFieldColor } from "@/lib/digirole-colors";
import { EffectIcons } from "@/components/EffectIcons";
import { cn } from "@/lib/utils";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";

export type MoveCardData = {
  name: string;
  type: string;
  power: number;
  accuracyText: string; // e.g. "Dexterity + Channel"
  damagePoolText: string; // e.g. "Special + 2" (PDF style)
  effect: string;
  category?: string;
  target?: string;
};

export type MoveRollTarget = {
  requestId?: string;
  tokenId?: string;
  name: string;
  def: number;
  defStat: "def" | "spdef";
  effLabel: string;
  effDelta: number;
  immune: boolean;
  finalDamage: number;
  dice?: number[];
  successes?: number;
  basePool?: number;
  pool?: number;
  effectivenessMode?: "dice" | "successes";
};

export type MoveReactionTarget = {
  requestId: string;
  tokenId: string;
  characterId: string;
  characterKind: "trainer" | "pokemon" | "digirole_tamer" | "digirole_digimon";
  name: string;
  controllerIds: string[];
  clashPool: number;
  evadePool: number;
  clashTimes?: number;
  evasionTimes?: number;
  painPenalty: number;
};

export type MoveReactionResponse = {
  v: "move-reaction-1";
  resolutionId: string;
  requestId: string;
  targetTokenId: string;
  targetCharacterId: string;
  targetCharacterKind: "trainer" | "pokemon" | "digirole_tamer" | "digirole_digimon";
  targetName: string;
  choice: "none" | "clash" | "evade";
  pool: number;
  dice: number[];
  successes: number;
  moveSuccesses: number;
  actionsBefore: number;
  required: number;
  succeeded: boolean;
  appliedDamage?: number;
  attackerDamage?: number;
};

export type MoveRollMessage = {
  v: "move-1";
  phase?: "accuracy" | "resolution";
  resolutionId?: string;
  attacker?: {
    characterId?: string;
    characterKind?: "trainer" | "pokemon" | "t20" | "digirole_tamer" | "digirole_digimon";
    tokenId?: string | null;
  };
  reactionTargets?: MoveReactionTarget[];
  reactions?: MoveReactionResponse[];
  card: MoveCardData;
  pokemonName: string;
  hasStab: boolean;
  imageUrl?: string | null;
  accuracy: {
    pool: number;
    dice: number[];
    chance?: number[];
    successes: number;
    penalty: number;
    isHit?: boolean;
    crit?: {
      margin: number;
      actions: number;
      required: number;
      critRequired: number;
      isCrit: boolean;
      failureRequired?: number;
      ones?: number;
      isCriticalFailure?: boolean;
    };
  };
  damage: {
    pool: number;
    dice: number[];
    successes: number;
    penalty: number;
    isStatus: boolean;
    targetDef?: number;
    critBonus?: number;
    targets?: MoveRollTarget[];
  } | null;
  reaction?: {
    choice: "none" | "clash" | "evade";
    pool: number;
    dice: number[];
    successes: number;
    required: number;
    actionNumber?: number;
    minimumPool?: number;
    succeeded: boolean;
    damageToAttacker: number;
    preventedMoveDamage: boolean;
  };
  chance?: { label: string; dice: number[]; successes: number }[];
  system?: "pokerole" | "digirole";
};

export function MoveCard({
  data,
  hasStab,
  accuracySlot,
  damageSlot,
  damageDetailsSlot,
  chanceSlot,
  rightExtras,
  footer,
  className,
}: {
  data: MoveCardData;
  hasStab?: boolean;
  accuracySlot?: ReactNode;
  damageSlot?: ReactNode;
  damageDetailsSlot?: ReactNode;
  chanceSlot?: ReactNode;
  rightExtras?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const tcol = TYPE_COLORS[data.type as keyof typeof TYPE_COLORS] ?? { bg: "#888", fg: "#fff" };
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border-2 shadow-sm bg-card text-card-foreground",
        className,
      )}
      style={{ borderColor: tcol.bg }}
    >
      <div
        className="flex items-center justify-between gap-2 p-2 text-white"
        style={{ backgroundColor: tcol.bg }}
      >
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-bold tracking-wide uppercase truncate">{data.name}</span>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            <span className="inline-block rounded bg-black/25 px-1 py-px text-[9px] font-bold uppercase tracking-wider">
              {data.type}
            </span>
            {data.category && (
              <span className="inline-block rounded bg-white/25 px-1 py-px text-[9px] font-bold uppercase tracking-wider">
                {data.category}
              </span>
            )}
            {hasStab && (
              <span className="inline-block rounded bg-amber-400 px-1 py-px text-[9px] font-bold uppercase tracking-wider text-amber-950">
                STAB
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end shrink-0">
          <span className="text-[10px] font-medium opacity-80">Power</span>
          <span className="font-mono text-base font-bold leading-none">{data.power}</span>
        </div>
      </div>

      <div className="p-2.5 space-y-2 text-xs">
        <div
          className={cn(
            "grid gap-2 border-b pb-2",
            damageSlot !== null ? "grid-cols-2" : "grid-cols-1",
          )}
        >
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Accuracy
            </span>
            <div className="mt-0.5 font-medium flex items-center gap-1.5 flex-wrap min-h-5">
              {accuracySlot || data.accuracyText}
            </div>
          </div>
          {damageSlot !== null && (
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Damage Pool
              </span>
              <div className="mt-0.5 font-medium flex items-center gap-1.5 flex-wrap min-h-5">
                {damageSlot || data.damagePoolText}
              </div>
            </div>
          )}
        </div>

        {damageDetailsSlot && <div className="border-b pb-2">{damageDetailsSlot}</div>}

        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Effect
          </span>
          <EffectIcons
            effect={data.effect}
            category={data.category}
            target={data.target}
            className="mt-1"
          />
          <p className="mt-1 break-words text-muted-foreground leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
            {data.effect}
          </p>
        </div>

        {chanceSlot && <div className="border-t pt-2 space-y-1">{chanceSlot}</div>}

        {rightExtras && <div className="border-t pt-2 flex flex-wrap gap-1">{rightExtras}</div>}

        {footer && <div className="border-t pt-2">{footer}</div>}
      </div>
    </div>
  );
}

export function MoveRollResultCard({
  message,
  resolutionComplete = false,
  originalClash,
  reactionControl,
  willButton,
}: {
  message: MoveRollMessage;
  resolutionComplete?: boolean;
  originalClash?: { id?: string; applied: boolean };
  reactionControl?: (reaction: MoveReactionResponse) => ReactNode;
  willButton?: ReactNode;
}) {
  const targets = message.damage?.targets?.filter(Boolean) ?? [];
  const hasTargets = targets.length > 0;
  const crit = message.accuracy.crit;
  const chance = message.chance ?? [];
  const chanceSuccesses = chance.reduce((sum, item) => sum + item.successes, 0);
  const hasDamageBubble = !!message.damage && !message.damage.isStatus && !hasTargets;
  const tcol =
    message.system === "digirole"
      ? { bg: digiRoleFieldColor(message.card.type), fg: "#fff" }
      : (TYPE_COLORS[message.card.type as keyof typeof TYPE_COLORS] ?? { bg: "#888", fg: "#fff" });
  const requiredSuccesses = crit?.required ?? 1;
  const isHit = message.accuracy.isHit ?? message.accuracy.successes >= requiredSuccesses;
  // A resolved move remains a single, complete card: accuracy first, then resolution.
  const showAccuracy = true;
  const showResolution = message.phase !== "accuracy";

  return (
    <div
      className="w-full max-w-[410px] overflow-hidden rounded-xl border bg-card text-card-foreground shadow-lg"
      style={{ borderColor: tcol.bg }}
    >
      <div
        className="relative px-4 pb-3 pt-3 text-white"
        style={{ backgroundColor: tcol.bg, color: tcol.fg }}
      >
        <div className="pr-24">
          <h3 className="truncate text-2xl font-black uppercase leading-none tracking-wide">
            {message.card.name}
          </h3>
          <div className="mt-2 flex max-w-full flex-wrap gap-1">
            <span className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wider">
              {message.card.type}
            </span>
            {message.card.category && (
              <span className="rounded bg-white/25 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wider">
                {message.card.category}
              </span>
            )}
            {message.hasStab && (
              <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black uppercase leading-none text-amber-950">
                STAB
              </span>
            )}
          </div>
          {message.system !== "digirole" && (
            <EffectIcons
              effect={message.card.effect}
              category={message.card.category}
              target={message.card.target}
              className="mt-2"
            />
          )}
        </div>
        <div className="absolute right-3 top-3 flex flex-col items-center">
          <span className="text-[10px] font-black uppercase leading-none tracking-[0.24em] opacity-85">
            Power
          </span>
          <div className="mt-1 flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/80 bg-background text-3xl font-black leading-none text-foreground shadow-sm">
            {message.card.power}
          </div>
        </div>
      </div>

      {showAccuracy && (
        <section className="border-b border-border px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <SectionPill accent={tcol.bg}>Accuracy</SectionPill>
            {willButton}
          </div>
          <div className="mt-3 grid grid-cols-[104px_1fr] items-center gap-3">
            <ResultCircle
              label="Success"
              value={message.accuracy.successes}
              dice={message.accuracy.dice}
              chanceDice={message.accuracy.chance}
              accent={tcol.bg}
              foreground={tcol.fg}
            />
            <div className="space-y-2 text-right text-sm uppercase tracking-wide text-muted-foreground">
              <p className="flex items-center justify-end gap-3">
                <span>Needed</span>
                <span className="min-w-8 rounded-md bg-muted px-2 py-1 text-center text-xl font-black text-foreground">
                  {crit?.required ?? 1}
                </span>
              </p>
              <p className="flex items-center justify-end gap-3">
                <span>Critical</span>
                <span className="min-w-8 rounded-md bg-muted px-2 py-1 text-center text-xl font-black text-foreground">
                  {crit?.critRequired ?? 4}
                </span>
              </p>
            </div>
          </div>
          <p
            className={cn(
              "mt-2 rounded-md px-2 py-1 text-center text-sm font-black uppercase",
              isHit ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive",
            )}
          >
            {crit?.isCriticalFailure ? "Erro crítico" : isHit ? "Acerto" : "Erro"}
          </p>
          {crit?.isCriticalFailure && (
            <p className="mt-2 text-center text-xs text-destructive">
              {crit.ones} resultados 1 na Accuracy (necessários: {crit.failureRequired}). O mestre
              decide o efeito.
            </p>
          )}
          {crit?.isCrit && (
            <p className="mt-2 rounded-md bg-amber-400/15 px-2 py-1 text-center text-sm font-black uppercase text-amber-500">
              Critical Hit +2 dados de dano
            </p>
          )}
        </section>
      )}

      {message.phase === "accuracy" && (
        <section className="px-4 py-3">
          <p
            className={cn(
              "rounded-lg border px-3 py-2 text-center text-xs font-bold",
              resolutionComplete
                ? "border-success/30 bg-success/10 text-success"
                : isHit && (message.reactionTargets?.length ?? 0) > 0
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-border bg-muted/35 text-muted-foreground",
            )}
          >
            {resolutionComplete
              ? "Reações concluídas. Dano e efeitos foram resolvidos abaixo."
              : !isHit
                ? "O golpe errou. Finalizando a resolução."
                : (message.reactionTargets?.length ?? 0) > 0
                  ? `Aguardando reação de ${message.reactionTargets?.length ?? 0} alvo(s).`
                  : "Acurácia resolvida. Calculando dano e efeitos."}
          </p>
        </section>
      )}

      {showResolution &&
        (hasTargets ? (
          <section className="border-b border-border px-4 py-3">
            <div className="grid grid-cols-[1fr_52px_86px_44px] items-end gap-2">
              <SectionPill accent={tcol.bg} className="col-span-1">
                Per Target
              </SectionPill>
              <span className="text-center text-[10px] font-bold uppercase leading-tight text-muted-foreground">
                {message.system === "digirole" ? "DEF / RES" : "Def / SpDef"}
              </span>
              <span className="text-center text-[10px] font-bold uppercase leading-tight text-muted-foreground">
                Type
              </span>
              <span className="text-center text-[10px] font-bold uppercase leading-tight text-muted-foreground">
                Dmg
              </span>
            </div>
            <div className="mt-2 overflow-hidden rounded-lg border border-border">
              {targets.map((target, index) => (
                <div
                  key={`${target.name}-${index}`}
                  className={cn(
                    "grid grid-cols-[1fr_52px_86px_44px] items-center gap-2 px-2 py-2 text-xs",
                    index % 2 === 0 ? "bg-muted/30" : "bg-card",
                  )}
                >
                  <span className="truncate font-bold">{target.name}</span>
                  <span className="text-center font-mono text-sm font-bold tabular-nums">
                    {target.def}
                  </span>
                  <span className="text-center text-[10px] font-semibold uppercase leading-tight text-muted-foreground">
                    {target.immune ? "Immune" : target.effLabel}
                  </span>
                  <TargetDamageResult target={target} system={message.system} />
                </div>
              ))}
            </div>
          </section>
        ) : hasDamageBubble ? (
          <section className="border-b border-border px-4 py-3">
            <SectionPill accent={tcol.bg}>Damage</SectionPill>
            <div className="mt-3 rounded-xl border border-border bg-muted/35 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-black uppercase tracking-wide text-foreground">
                    Damage roll
                  </p>
                  <p className="truncate text-[11px] uppercase text-muted-foreground">
                    {message.card.damagePoolText}
                    {message.damage?.critBonus
                      ? ` + ${message.damage.critBonus} dados críticos`
                      : ""}
                  </p>
                </div>
                <ResultBadge
                  label="DMG"
                  value={message.damage?.successes ?? 0}
                  dice={message.damage?.dice ?? []}
                  accent={tcol.bg}
                  foreground={tcol.fg}
                />
              </div>
            </div>
          </section>
        ) : null)}

      {showResolution && (message.reactions?.length ?? 0) > 0 && (
        <section className="border-b border-border px-4 py-3">
          <SectionPill accent={tcol.bg}>Reações</SectionPill>
          <div className="mt-2 space-y-2">
            {message.reactions?.map((reaction) => (
              <div
                key={reaction.requestId}
                className="rounded-lg border border-border bg-muted/30 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black uppercase text-foreground">
                      {reaction.targetName}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {reaction.choice === "none"
                        ? "Não reagiu"
                        : `${reaction.choice === "clash" ? "Clash" : "Evade"}: ${reaction.moveSuccesses} do move + ${reaction.actionsBefore} ação(ões) = ${reaction.required}`}
                    </p>
                    {(reaction.dice ?? []).length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1" aria-label="Dados da reação">
                        {(reaction.dice ?? []).map((die, index) => (
                          <span
                            key={`${reaction.requestId}-die-${index}`}
                            className="flex h-6 min-w-6 items-center justify-center rounded border border-border bg-background px-1 text-[11px] font-bold tabular-nums"
                          >
                            {die}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px] font-black uppercase">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5",
                          (reaction.appliedDamage ??
                            targets.find((target) => target.requestId === reaction.requestId)
                              ?.finalDamage ??
                            0) === 0
                            ? "bg-success/15 text-success"
                            : "bg-destructive/15 text-destructive",
                        )}
                      >
                        {reaction.targetName}:{" "}
                        {Math.max(
                          0,
                          reaction.appliedDamage ??
                            targets.find((target) => target.requestId === reaction.requestId)
                              ?.finalDamage ??
                            0,
                        )}{" "}
                        dano
                      </span>
                      {reaction.choice === "clash" && (originalClash?.id === reaction.requestId ? originalClash?.applied : reaction.succeeded) && (
                        <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-destructive">
                          {message.pokemonName}: {Math.max(1, reaction.attackerDamage ?? 1)} dano
                        </span>
                      )}
                    </div>
                  </div>
                  {reaction.choice !== "none" && (
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-1 text-xs font-black",
                        reaction.succeeded
                          ? "bg-success/15 text-success"
                          : "bg-destructive/15 text-destructive",
                      )}
                    >
                      {reaction.successes} · {reaction.succeeded ? "Sucesso" : "Falhou"}
                    </span>
                  )}
                </div>
                {reactionControl?.(reaction)}
              </div>
            ))}
          </div>
        </section>
      )}

      {showResolution && message.reaction && message.reaction.choice !== "none" && (
        <section className="border-b border-border px-4 py-3">
          <SectionPill accent={tcol.bg}>Reação</SectionPill>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 px-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-black uppercase text-foreground">
                {message.reaction.choice === "clash" ? "Clash" : "Evasion"}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Ação {message.reaction.actionNumber ?? 1} · pool mínima{" "}
                {message.reaction.minimumPool ?? message.reaction.required} · precisava igualar{" "}
                {message.reaction.required} sucesso(s)
              </p>
              <p
                className={cn(
                  "mt-1 text-xs font-bold",
                  message.reaction.succeeded ? "text-success" : "text-destructive",
                )}
              >
                {message.reaction.succeeded
                  ? message.reaction.choice === "clash"
                    ? "Sucesso: ambos sofreram 1 de dano"
                    : "Sucesso: todo o dano foi evitado"
                  : "Falhou: o dano normal foi aplicado"}
              </p>
            </div>
            <ResultBadge
              label={`${message.reaction.pool}d6`}
              value={message.reaction.successes}
              dice={message.reaction.dice}
              accent={tcol.bg}
              foreground={tcol.fg}
            />
          </div>
        </section>
      )}

      {showResolution && !isHit && (
        <section className="border-b border-border px-4 py-3">
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-center text-xs font-bold text-destructive">
            O golpe errou. Dano e efeitos secundários não foram rolados.
          </p>
        </section>
      )}

      {showResolution && (
        <section className="px-4 py-3">
          <SectionPill accent={tcol.bg}>Effect</SectionPill>
          <div
            className={cn("mt-3 gap-3", chance.length > 0 ? "grid grid-cols-[104px_1fr]" : "block")}
          >
            {chance.length > 0 ? (
              <ResultCircle
                label="Success"
                value={chanceSuccesses}
                dice={chance.flatMap((item) => item.dice)}
                highlight={(die) => die === 6}
                accent={tcol.bg}
                foreground={tcol.fg}
              />
            ) : null}
            <div className="space-y-1 text-sm leading-relaxed text-muted-foreground">
              {message.card.effect ? (
                <p className="break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {message.card.effect}
                </p>
              ) : (
                <p>Sem efeito adicional.</p>
              )}
              {chance.map((item, index) => (
                <p
                  key={`${item.label}-${index}`}
                  className="text-xs font-semibold uppercase text-foreground"
                >
                  {item.label}: {item.successes} success
                </p>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function TargetDamageResult({
  target,
  system,
}: {
  target: MoveRollTarget;
  system?: MoveRollMessage["system"];
}) {
  const dice = target.dice ?? [];
  const pool = target.pool ?? dice.length;
  const basePool = target.basePool;
  const rawSuccesses = target.successes ?? dice.filter((die) => die >= 4).length;
  const modeLabel = target.effectivenessMode === "successes" ? "sucessos" : "dados";

  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <span
          className={cn(
            "cursor-help rounded px-1.5 py-1 text-center font-mono text-sm font-black tabular-nums",
            target.immune ? "bg-muted text-muted-foreground" : "bg-destructive/15 text-destructive",
          )}
        >
          {target.finalDamage}
        </span>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="end" className="w-72 space-y-2 p-3 text-xs">
        <div className="flex items-center justify-between border-b pb-2">
          <span className="font-bold">Cálculo de dano</span>
          <span className="text-lg font-black tabular-nums">{target.finalDamage}</span>
        </div>
        {target.immune ? (
          <p className="font-semibold text-muted-foreground">
            O alvo é imune a este tipo de golpe.
          </p>
        ) : (
          <>
            {typeof basePool === "number" && (
              <p>
                Pool base: <b>{basePool}d6</b> −{" "}
                {target.defStat === "spdef" ? (system === "digirole" ? "RES" : "Sp.Def") : "Def"}{" "}
                {target.def}
                {target.effectivenessMode === "dice" && target.effDelta !== 0
                  ? ` ${target.effDelta > 0 ? "+" : "−"} ${Math.abs(target.effDelta)} dado(s)`
                  : ""}
                {` = ${pool}d6`}
              </p>
            )}
            <DiceList dice={dice} />
            <p>
              Sucessos nos dados: <b>{rawSuccesses}</b>
              {target.effectivenessMode === "successes" && target.effDelta !== 0
                ? ` ${target.effDelta > 0 ? "+" : "−"} ${Math.abs(target.effDelta)} ${modeLabel}`
                : ""}
            </p>
            <p className="text-muted-foreground">Efetividade: {target.effLabel}</p>
          </>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}

function DiceList({ dice }: { dice: number[] }) {
  if (dice.length === 0) return <p className="italic text-muted-foreground">Nenhum dado rolado.</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {dice.map((die, index) => (
        <span
          key={index}
          className={cn(
            "inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 font-bold",
            die >= 4
              ? "border-success bg-success text-success-foreground"
              : die === 1
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-border bg-muted text-foreground",
          )}
        >
          {die}
        </span>
      ))}
    </div>
  );
}

function SectionPill({
  children,
  className,
  accent,
}: {
  children: ReactNode;
  className?: string;
  accent?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-md border px-2 py-1 text-[11px] font-black uppercase leading-none tracking-wider",
        className,
      )}
      style={accent ? { borderColor: accent, color: accent } : undefined}
    >
      {children}
    </span>
  );
}

function ResultCircle({
  label,
  value,
  dice,
  chanceDice,
  highlight,
  accent,
  foreground,
}: {
  label: string;
  value: number;
  dice: number[];
  chanceDice?: number[];
  highlight?: (die: number) => boolean;
  accent?: string;
  foreground?: string;
}) {
  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <span className="inline-flex cursor-help flex-col items-center">
          <span className="text-[11px] font-black uppercase leading-none tracking-[0.18em] text-muted-foreground">
            {label}
          </span>
          <span
            className="mt-1 flex h-20 w-20 items-center justify-center rounded-full border-2 bg-background text-5xl font-black leading-none shadow-sm"
            style={accent ? { borderColor: accent, color: accent } : undefined}
          >
            {value}
          </span>
        </span>
      </HoverCardTrigger>
      <DiceHoverContent dice={dice} chanceDice={chanceDice} highlight={highlight} />
    </HoverCard>
  );
}

function ResultBadge({
  label,
  value,
  dice,
  accent,
  foreground,
}: {
  label: string;
  value: number;
  dice: number[];
  accent?: string;
  foreground?: string;
}) {
  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <span
          className="inline-flex cursor-help items-center gap-2 rounded-full px-4 py-1.5 text-sm font-black uppercase shadow-sm"
          style={accent ? { backgroundColor: accent, color: foreground ?? "#fff" } : undefined}
        >
          {label} <span className="text-2xl leading-none">{value}</span>
        </span>
      </HoverCardTrigger>
      <DiceHoverContent dice={dice} />
    </HoverCard>
  );
}

function DiceHoverContent({
  dice,
  chanceDice = [],
  highlight,
}: {
  dice: number[];
  chanceDice?: number[];
  highlight?: (die: number) => boolean;
}) {
  const isHit = highlight ?? ((die: number) => die >= 4);
  return (
    <HoverCardContent side="top" align="center" className="w-auto max-w-[280px] p-2">
      <DiceGroup
        label={chanceDice.length > 0 ? "Dados normais" : "Dados rolados"}
        dice={dice}
        highlight={isHit}
      />
      {chanceDice.length > 0 && (
        <div className="mt-2 border-t pt-2">
          <DiceGroup
            label="Chance Dice (somente 6)"
            dice={chanceDice}
            highlight={(die) => die === 6}
          />
        </div>
      )}
    </HoverCardContent>
  );
}

function DiceGroup({
  label,
  dice,
  highlight,
}: {
  label: string;
  dice: number[];
  highlight: (die: number) => boolean;
}) {
  return (
    <>
      <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">{label}:</span>
      {dice.length === 0 ? (
        <span className="text-[11px] italic text-muted-foreground">Nenhum dado.</span>
      ) : (
        <span className="flex flex-wrap gap-1">
          {dice.map((die, index) => (
            <span
              key={index}
              className={cn(
                "inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[10px] font-bold",
                highlight(die)
                  ? "border-success bg-success text-success-foreground"
                  : die === 1
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-border bg-muted text-foreground",
              )}
            >
              {die}
            </span>
          ))}
        </span>
      )}
    </>
  );
}

export function SuccessHover({
  label,
  successes,
  dice,
  highlight,
  tone = "success",
  emptyText,
  critInfo,
}: {
  label: string;
  successes: number;
  dice: number[];
  highlight?: (d: number) => boolean;
  tone?: "success" | "danger" | "amber";
  emptyText?: string;
  critInfo?: { required: number; critRequired: number };
}) {
  const isD6 = true;
  const isHit = highlight ?? ((d: number) => d >= 4);

  // Lógica de cor condicional baseada no 'need' apenas se critInfo (required) for passado
  let badgeBg = "bg-success text-success-foreground border-success";
  if (tone === "danger") badgeBg = "bg-destructive text-destructive-foreground border-destructive";
  if (tone === "amber") badgeBg = "bg-amber-500 text-amber-900 border-amber-500";

  if (critInfo) {
    if (successes >= critInfo.required) {
      badgeBg = "bg-success text-success-foreground border-success";
    } else {
      badgeBg = "bg-destructive text-destructive-foreground border-destructive";
    }
  }

  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <span className="inline-flex items-center gap-1 cursor-help">
          <span
            className={cn(
              "inline-flex h-5 items-center justify-center rounded border px-2 text-[11px] font-bold shadow-sm transition-colors",
              badgeBg,
            )}
          >
            {successes} {label === "Hit" ? "Sucessos" : label}
          </span>
        </span>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="center" className="w-auto max-w-[280px] p-2">
        <span className="font-semibold text-muted-foreground block border-b pb-0.5 mb-1 text-[11px]">
          Dados Rolados:
        </span>
        {dice.length === 0 ? (
          <span className="text-muted-foreground italic text-[11px]">
            {emptyText || "Nenhum dado."}
          </span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {dice.map((d, i) => (
              <span
                key={i}
                className={cn(
                  "inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[10px] font-bold",
                  isHit(d)
                    ? "border-success bg-success text-success-foreground"
                    : d === 1
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-border bg-muted text-foreground",
                )}
              >
                {d}
              </span>
            ))}
          </span>
        )}
        {critInfo && (
          <div className="mt-1.5 pt-1 border-t border-border/60 text-center font-semibold text-[10.5px] text-muted-foreground">
            need <span className="text-foreground font-bold">{critInfo.required}</span> crit{" "}
            <span className="text-foreground font-bold">{critInfo.critRequired}</span>
          </div>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
