import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useGameSpriteStyle } from "@/hooks/use-game-sprite-style";
import { PokemonSpriteImage } from "@/components/PokemonSpriteImage";
import { TrainerAppearanceImage } from "@/components/TrainerAppearance";
import { DigiRoleImage } from "@/components/digirole/DigiRoleImage";
import { GameAssetImage } from "@/components/GameAssetImage";

/**
 * Reads the live character image + status conditions for a token. Subscribes
 * are wired centrally in MapBoard's realtime channel, which invalidates
 * `token-pokemon`/`token-trainer` queries on any change to the source row.
 */
export type TokenCharacterVisual = {
  image_url: string | null;
  suppress_fallback?: boolean;
  status: string[];
  species_name: string | null;
  species_sprite_url: string | null;
  is_shiny: boolean;
};

type TokenCharacterKind = "trainer" | "pokemon" | "t20" | "digirole_tamer" | "digirole_digimon";

function useCharacter(kind: TokenCharacterKind, id: string, enabled: boolean) {
  return useQuery({
    queryKey: [`token-${kind}-status`, id],
    queryFn: async () => {
      if (kind === "digirole_tamer" || kind === "digirole_digimon") {
        const table = kind === "digirole_tamer" ? "digirole_tamers" : "digirole_digimons";
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase.from(table as never) as any)
          .select(
            kind === "digirole_digimon"
              ? "image_url,image_hidden,conditions,species:species_id(name,image_url)"
              : "image_url,conditions,hybrid_state",
          )
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        let hybridImage: string | null = null;
        let hybridName: string | null = null;
        const hybridSpeciesId =
          kind === "digirole_tamer" && data?.hybrid_state?.speciesId
            ? String(data.hybrid_state.speciesId)
            : null;
        if (hybridSpeciesId) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const hybrid = await (supabase.from("digirole_species" as never) as any)
            .select("name,image_url")
            .eq("id", hybridSpeciesId)
            .maybeSingle();
          if (hybrid.error) throw hybrid.error;
          hybridImage = hybrid.data?.image_url ?? null;
          hybridName = hybrid.data?.name ?? null;
        }
        const imageUrl = data?.image_hidden
          ? null
          : (hybridImage ?? data?.image_url ?? data?.species?.image_url ?? null);
        return {
          image_url: imageUrl,
          suppress_fallback: kind === "digirole_tamer" ? !imageUrl : !!data?.image_hidden,
          status: data?.conditions ?? [],
          species_name: hybridName ?? data?.species?.name ?? null,
          species_sprite_url: null,
          is_shiny: false,
        };
      }
      if (kind === "t20") {
        const { data, error } = await supabase
          .from("t20_characters")
          .select("image_url")
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        return {
          image_url: (data as { image_url?: string | null } | null)?.image_url ?? null,
          status: [] as string[],
          species_name: null,
          species_sprite_url: null,
          is_shiny: false,
        };
      }
      if (kind === "trainer") {
        const { data, error } = await supabase
          .from("trainers")
          .select("image_url,status_conditions")
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        return {
          image_url: (data as { image_url?: string | null } | null)?.image_url ?? null,
          status: ((data as { status_conditions?: string[] } | null)?.status_conditions ??
            []) as string[],
          species_name: null,
          species_sprite_url: null,
          is_shiny: false,
        };
      }
      const { data, error } = await supabase
        .from("pokemon")
        .select("image_url,status,is_shiny,species:species_id(name,sprite_url)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      const row = data as {
        image_url?: string | null;
        status?: string[] | null;
        is_shiny?: boolean | null;
        species?: { name?: string | null; sprite_url?: string | null } | null;
      } | null;
      return {
        image_url: row?.image_url ?? null,
        status: (row?.status ?? []) as string[],
        species_name: row?.species?.name ?? null,
        species_sprite_url: row?.species?.sprite_url ?? null,
        is_shiny: !!row?.is_shiny,
      };
    },
    enabled,
    staleTime: 0,
  });
}

const STATUS_ICONS: Record<string, { emoji: string; color: string; title: string }> = {
  Burn: { emoji: "🔥", color: "#f97316", title: "Burn" },
  Poison: { emoji: "☠️", color: "#a855f7", title: "Poison" },
  Paralyzed: { emoji: "⚡", color: "#eab308", title: "Paralyzed" },
  "Frozen Solid": { emoji: "❄️", color: "#38bdf8", title: "Frozen Solid" },
  Sleep: { emoji: "💤", color: "#94a3b8", title: "Sleep" },
  Confused: { emoji: "💫", color: "#f59e0b", title: "Confused" },
  Disabled: { emoji: "🚫", color: "#ef4444", title: "Disabled" },
  Flinched: { emoji: "😵", color: "#64748b", title: "Flinched" },
  "In Love": { emoji: "💗", color: "#ec4899", title: "In Love" },
};

export function TokenAvatar({
  kind,
  id,
  fallbackImage,
  label,
  variant = "token",
  gameId,
  character,
}: {
  kind: TokenCharacterKind;
  id: string;
  fallbackImage: string | null;
  label: string;
  variant?: "token" | "handout";
  gameId?: string;
  character?: TokenCharacterVisual;
}) {
  const query = useCharacter(kind, id, !character);
  const data = character ?? query.data;
  const spriteStyle = useGameSpriteStyle(gameId);
  if (kind === "pokemon") {
    return (
      <PokemonSpriteImage
        speciesName={data?.species_name ?? label}
        spriteUrl={data?.species_sprite_url ?? fallbackImage}
        customUrl={data?.image_url}
        shiny={data?.is_shiny}
        spriteStyle={spriteStyle}
        alt={label}
        className="h-full w-full rounded-none object-contain"
        draggable={false}
        emptyFallback={<span className="text-xs font-bold">{label.slice(0, 2).toUpperCase()}</span>}
      />
    );
  }
  const sourceImage = data?.suppress_fallback ? null : (data?.image_url ?? fallbackImage);
  const isDigiRoleCreature = kind === "digirole_digimon" || !!data?.species_name;
  const img = sourceImage;
  if (kind === "trainer" && img) {
    return (
      <TrainerAppearanceImage
        value={img}
        alt={label}
        className={`h-full w-full object-cover ${variant === "handout" ? "rounded-none" : "rounded-full"}`}
      />
    );
  }
  return img ? (
    isDigiRoleCreature ? (
      <DigiRoleImage
        src={img}
        speciesName={data?.species_name}
        alt={label}
        className="h-full w-full rounded-none object-contain"
        draggable={false}
      />
    ) : (
    <GameAssetImage
      src={img}
      alt={label}
      className={`h-full w-full ${isDigiRoleCreature ? "rounded-none object-contain" : `object-cover ${variant === "handout" ? "rounded-none" : "rounded-full"}`}`}
      draggable={false}
    />)
  ) : (
    <span className="text-xs font-bold">{label.slice(0, 2).toUpperCase()}</span>
  );
}

export function TokenStatusBadges({
  kind,
  id,
  character,
  status,
}: {
  kind: TokenCharacterKind;
  id: string;
  character?: TokenCharacterVisual;
  status?: string[];
}) {
  const query = useCharacter(kind, id, !character);
  const data = character ?? query.data;
  const list: string[] = status ?? data?.status ?? [];
  if (list.length === 0) return null;
  return (
    <div className="pointer-events-none absolute -right-2 -top-2 flex flex-wrap items-center justify-end gap-0.5">
      {list.map((s) => {
        const icon = STATUS_ICONS[s] ?? { emoji: "❗", color: "#ef4444", title: s };
        return (
          <span
            key={s}
            title={icon.title}
            className="flex h-4 w-4 items-center justify-center rounded-full border border-background text-[10px] leading-none shadow"
            style={{ backgroundColor: icon.color }}
          >
            <span style={{ filter: "drop-shadow(0 0 1px rgba(0,0,0,0.5))" }}>{icon.emoji}</span>
          </span>
        );
      })}
    </div>
  );
}
