import { useTokenResize } from "@/hooks/use-token-resize";
import { useMapTouchNavigation } from "@/hooks/use-map-touch-navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { clearRealtimeStatus, reportRealtimeStatus } from "@/lib/client-health";
import { readLocalGameSnapshot, writeLocalGameSnapshot } from "@/lib/local-game-cache";
import { uploadGameAsset } from "@/lib/game-assets";
import { useGameAssetUrl } from "@/hooks/use-game-asset-url";
import { GameAssetImage } from "@/components/GameAssetImage";
import { toast } from "sonner";
import {
  X,
  MousePointer2,
  Ruler,
  Pencil,
  Square,
  Circle as CircleIcon,
  Minus,
  Type as TypeIcon,
  Eraser,
  Eye,
  EyeOff,
  CloudFog,
  Box,
  Lightbulb,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Plus,
  RotateCw,
  ArrowUp,
  ArrowDown,
  Palette,
  DoorOpen,
  DoorClosed,
  Lock,
  Unlock,
} from "lucide-react";
import { TokenActionBar } from "@/components/TokenActionBar";
import { TokenStatsBar } from "@/components/TokenStatsBar";
import {
  TokenAvatar,
  TokenStatusBadges,
  type TokenCharacterVisual,
} from "@/components/TokenAvatar";
import { TokenAppearanceDialog, type AppearanceToken } from "@/components/TokenAppearanceDialog";
import { TokenLightDialog, type TokenLightInit } from "@/components/TokenLightDialog";
import { PageSwitcher } from "@/components/PageSwitcher";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  ENGINE_ACTION_ROLLED_EVENT,
  type EngineActionRolledDetail,
} from "@/lib/game-engine/action-events";

export type DragCharacterPayload = {
  kind: "pokemon" | "trainer" | "t20" | "digirole_tamer" | "digirole_digimon";
  id: string;
  label: string;
  imageUrl?: string | null;
  ownerId: string;
};

export const DRAG_MIME = "application/x-pokerole-character";
export const CHARACTER_POINTER_DROP_EVENT = "d20-character-pointer-drop";

type Token = {
  id: string;
  game_id: string;
  page_id?: string;
  character_kind: "pokemon" | "trainer" | "t20" | "digirole_tamer" | "digirole_digimon";
  character_id: string;
  label: string;
  image_url: string | null;
  x: number;
  y: number;
  size: number;
  owner_id: string;
  layer?: "tokens" | "gm";
  status_conditions?: string[];
  vision_radius?: number;
  light_radius?: number;
  aura1_radius?: number;
  aura1_color?: string;
  aura2_radius?: number;
  aura2_color?: string;
  tint_color?: string | null;
  bar_label?: string | null;
  bar_value?: number | null;
  bar_max?: number | null;
  bar_color?: string;
  light_enabled?: boolean;
  light_radius_bright?: number;
  light_radius_dim?: number;
  light_color?: string;
  light_angle?: number;
  light_direction?: number;
  vision_enabled?: boolean;
  style?: "token" | "handout";
  explored_mask?: unknown;
};

type MapPing = { id: string; x: number; y: number };

type DrawKind = "freehand" | "rect" | "circle" | "line" | "text";

type Drawing = {
  id: string;
  game_id: string;
  layer: "drawing" | "gm";
  kind: DrawKind;
  geometry: {
    points?: [number, number][];
    x?: number;
    y?: number;
    w?: number;
    h?: number;
    cx?: number;
    cy?: number;
    r?: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
    fontSize?: number;
  };
  stroke: string;
  fill: string | null;
  stroke_width: number;
  text_content: string | null;
  author_id: string;
  created_at: string;
};

export type GridSettings = {
  enabled: boolean;
  snap: boolean;
  snapMode?: "center" | "line" | "free";
  size: number;
  color: string;
  opacity: number; // 0-100
  unitMeters: number;
  unitLabel: string;
};

type Mode = "select" | "ruler" | "draw" | "fog" | "walls" | "background";
type WallKind = "wall" | "door" | "window";
type WallTool = "select" | "single" | "poly" | "vision" | "door" | "window";

type FogRegion = {
  id: string;
  game_id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  revealed: boolean;
  author_id: string;
};
type Wall = {
  id: string;
  game_id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind?: WallKind;
  is_open?: boolean;
  locked?: boolean;
  blocks_sight?: boolean;
  blocks_light?: boolean;
};
type MapBg = {
  id: string;
  game_id: string;
  image_url: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  z_index: number;
  crop_x?: number;
  crop_y?: number;
  crop_w?: number;
  crop_h?: number;
  tile_group?: string | null;
  tile_col?: number | null;
  tile_row?: number | null;
};
type BackgroundAddOptions = { cols?: number; rows?: number };

export type Visibility = { fogEnabled: boolean; dynamicLighting: boolean };

const DEFAULT_GRID: GridSettings = {
  enabled: true,
  snap: true,
  snapMode: "center",
  size: 56,
  color: "#000000",
  opacity: 30,
  unitMeters: 1.5,
  unitLabel: "m",
};
const DEFAULT_VIS: Visibility = { fogEnabled: false, dynamicLighting: false };
const FOG_WORLD_MIN = -1000;
const FOG_WORLD_SIZE = 2000;
const FOG_SVG_MIN = FOG_WORLD_MIN * 1000;
const FOG_SVG_SIZE = FOG_WORLD_SIZE * 1000;
const WALL_SCHEMA_COLUMNS = ["kind", "is_open", "locked", "blocks_sight", "blocks_light"];

function isSchemaCacheColumnError(
  error: { message?: string } | null | undefined,
  columns: string[],
) {
  const message = error?.message ?? "";
  return message.includes("schema cache") && columns.some((column) => message.includes(column));
}

export function MapBoard({
  gameId,
  systemId,
  narratorId,
  backgroundUrl,
  userId,
  isNarrator,
  activePageId,
  topLeftSlot,
  toolbarSlot,
  collapsedToolbarSlot,
  onRoll,
  onOpenSheet,
  gridSettings = DEFAULT_GRID,
  visibility = DEFAULT_VIS,
}: {
  gameId: string;
  systemId?: string;
  narratorId?: string;
  backgroundUrl: string | null;
  userId: string;
  isNarrator: boolean;
  activePageId: string | null;
  topLeftSlot?: React.ReactNode;
  toolbarSlot?: React.ReactNode;
  collapsedToolbarSlot?: React.ReactNode;
  onRoll?: (
    label: string,
    n: number,
    penalty?: number,
    meta?: {
      characterKind: Token["character_kind"];
      characterId: string;
      imageUrl?: string | null;
      tokenId?: string | null;
    },
  ) => void;
  onOpenSheet?: (kind: Token["character_kind"], id: string, label: string) => void;
  gridSettings?: GridSettings;
  visibility?: Visibility;
}) {
  const resolvedBackgroundUrl = useGameAssetUrl(backgroundUrl);
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const boardRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  // A phone shows a window into the desktop canvas; it must not squeeze
  // normalized token/background positions into a narrow portrait surface.
  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 720 });
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const observer = new ResizeObserver(([entry]) => {
      setViewportSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(board);
    return () => observer.disconnect();
  }, []);
  const sceneWidth = isMobile ? 1280 : viewportSize.width;
  const sceneHeight = isMobile ? 720 : viewportSize.height;

  const [dragId, setDragId] = useState<string | null>(null);
  const [resizeTokenId, setResizeTokenId] = useState<string | null>(null);
  const [localSize, setLocalSize] = useState<Record<string, number>>({});
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [hoverTokenId, setHoverTokenId] = useState<string | null>(null);
  const [appearanceToken, setAppearanceToken] = useState<AppearanceToken | null>(null);
  const [lightToken, setLightToken] = useState<TokenLightInit | null>(null);
  // (background image now rendered full-screen; no aspect-ratio coupling)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  function clearResizePreview(id: string) {
    setResizeTokenId(null);
    setLocalSize((current) => { const next = { ...current }; delete next[id]; return next; });
  }
  const beginTokenResize = useTokenResize({
    zoom,
    preview: (id, size) => { setResizeTokenId(id); setLocalSize((current) => ({ ...current, [id]: size })); },
    cancel: clearResizePreview,
    finish: (id, size) => {
      void (async () => {
        const { error } = await supabase.from("tokens").update({ size }).eq("id", id);
        if (error) toast.error(error.message);
        else qc.setQueryData<Token[]>(["tokens", gameId, pageId], (current) => (current ?? []).map((token) => token.id === id ? { ...token, size } : token));
        clearResizePreview(id);
      })();
    },
  });
  const panOrigin = useRef<{ mx: number; my: number; ox: number; oy: number } | null>(null);
  const [mapPings, setMapPings] = useState<MapPing[]>([]);
  const pingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const visiblePokemonIdsRef = useRef(new Set<string>());
  const visibleTrainerIdsRef = useRef(new Set<string>());

  // Map tool state
  const [mode, setMode] = useState<Mode>("select");
  const touchNavigation = useMapTouchNavigation({ pan, zoom, setPan, setZoom, enabled: mode === "select" });
  const [drawTool, setDrawTool] = useState<DrawKind>("freehand");
  const [drawColor, setDrawColor] = useState("#ef4444");
  const [drawWidth, setDrawWidth] = useState(3);
  const [drawLayer, setDrawLayer] = useState<"drawing" | "gm">("drawing");
  const [showGMLayer, setShowGMLayer] = useState(true);
  const [showBackgrounds, setShowBackgrounds] = useState(true);
  const [showTokens, setShowTokens] = useState(true);

  // For players: a per-user override (game_members.viewing_page_id) lets the
  // narrator route specific players to a different scenario. If no override,
  // the player follows the game's active_page_id.
  const { data: memberOverride = null } = useQuery<string | null>({
    queryKey: ["my-viewing-page", gameId, userId],
    enabled: !isNarrator,
    queryFn: async () => {
      const { data } = await supabase
        .from("game_members")
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .select("viewing_page_id" as any)
        .eq("game_id", gameId)
        .eq("user_id", userId)
        .maybeSingle();
      return (data as { viewing_page_id?: string | null } | null)?.viewing_page_id ?? null;
    },
  });
  useEffect(() => {
    if (isNarrator) return;
    const ch = supabase
      .channel(`my-member:${gameId}:${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "game_members", filter: `game_id=eq.${gameId}` },
        () => qc.invalidateQueries({ queryKey: ["my-viewing-page", gameId, userId] }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [gameId, userId, isNarrator, qc]);

  const playerEffectivePage = memberOverride ?? activePageId;

  // viewingPageId: which page this client renders.
  // Narrator: starts at activePageId; can change locally without affecting players.
  // Player: always follows playerEffectivePage (override or activePageId).
  const [viewingPageId, setViewingPageId] = useState<string | null>(activePageId);
  useEffect(() => {
    if (!isNarrator) {
      setViewingPageId(playerEffectivePage);
    } else if (!viewingPageId && activePageId) {
      setViewingPageId(activePageId);
    }
  }, [activePageId, isNarrator, playerEffectivePage, viewingPageId]);
  const pageId = viewingPageId;

  useEffect(() => {
    function restoreTokenDimensions(event: Event) {
      const detail = (event as CustomEvent<EngineActionRolledDetail>).detail;
      if (!detail || detail.gameId !== gameId || !detail.tokenId) return;
      const tokenId = detail.tokenId;
      setLocalSize((current) => {
        if (!(tokenId in current)) return current;
        const next = { ...current };
        delete next[tokenId];
        return next;
      });
      setResizeTokenId((current) => (current === tokenId ? null : current));
      void qc.invalidateQueries({ queryKey: ["tokens", gameId, pageId] });
    }
    window.addEventListener(ENGINE_ACTION_ROLLED_EVENT, restoreTokenDimensions);
    return () => window.removeEventListener(ENGINE_ACTION_ROLLED_EVENT, restoreTokenDimensions);
  }, [gameId, pageId, qc]);

  useEffect(() => {
    qc.setQueryData(["current-map-page", gameId, userId], pageId);
  }, [gameId, pageId, qc, userId]);

  const addMapPing = useCallback((x: number, y: number) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setMapPings((items) => [...items, { id, x, y }].slice(-8));
    window.setTimeout(() => {
      setMapPings((items) => items.filter((item) => item.id !== id));
    }, 1300);
  }, []);

  useEffect(() => {
    if (!pageId) return;
    const channel = supabase
      .channel(`map-pings:${gameId}:${pageId}`)
      .on("broadcast", { event: "ping" }, ({ payload }) => {
        const ping = payload as { x?: number; y?: number; sender?: string } | null;
        if (!ping || ping.sender === userId) return;
        if (typeof ping.x === "number" && typeof ping.y === "number") addMapPing(ping.x, ping.y);
      })
      .subscribe();
    pingChannelRef.current = channel;
    return () => {
      if (pingChannelRef.current === channel) pingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [gameId, pageId, userId, addMapPing]);

  // Ruler state (local only)
  const [ruler, setRuler] = useState<{ ax: number; ay: number; bx: number; by: number } | null>(
    null,
  );

  // Draw-in-progress state (local until mouseup)
  const [drawingShape, setDrawingShape] = useState<Drawing | null>(null);

  useEffect(() => {
    function onClickAway(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-map-token], [data-token-action-bar], [data-map-toolbar]")) return;
      if (mode === "select") setSelectedTokenId(null);
    }
    function onMove(e: MouseEvent) {
      if (panOrigin.current) {
        setPan({
          x: panOrigin.current.ox + e.clientX - panOrigin.current.mx,
          y: panOrigin.current.oy + e.clientY - panOrigin.current.my,
        });
      }
      // Background interactions
      const drag = bgDragRef.current;
      const rect = innerRef.current?.getBoundingClientRect();
      if (drag && rect) {
        if (drag.kind === "move") {
          const dx = (e.clientX - drag.sx) / rect.width;
          const dy = (e.clientY - drag.sy) / rect.height;
          setBgLocal((s) => ({
            ...s,
            [drag.id]: { ...(s[drag.id] ?? {}), x: drag.ox + dx, y: drag.oy + dy },
          }));
        } else if (drag.kind === "resize") {
          const dx = (e.clientX - drag.sx) / rect.width;
          const dy = (e.clientY - drag.sy) / rect.height;
          setBgLocal((s) => ({
            ...s,
            [drag.id]: {
              ...(s[drag.id] ?? {}),
              width: Math.max(0.03, drag.ow + dx),
              height: Math.max(0.03, drag.oh + dy),
            },
          }));
        } else if (drag.kind === "rotate") {
          const angle = (Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180) / Math.PI;
          const delta = angle - drag.startAngle;
          setBgLocal((s) => ({
            ...s,
            [drag.id]: { ...(s[drag.id] ?? {}), rotation: drag.baseRotation + delta },
          }));
        }
      }
    }
    async function onUp() {
      panOrigin.current = null;

      // Persist bg edit
      const drag = bgDragRef.current;
      if (drag) {
        const local = bgLocalRef.current[drag.id];
        bgDragRef.current = null;
        if (local) {
          const { error } = await (supabase
            .from("map_backgrounds" as never)
            .update(local as never)
            .eq("id", drag.id) as unknown as Promise<{ error: { message: string } | null }>);
          if (error) toast.error(error.message);
          setBgLocal((s) => {
            const n = { ...s };
            delete n[drag.id];
            return n;
          });
        }
      }
    }
    window.addEventListener("click", onClickAway);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    function onZoom(e: Event) {
      const detail = (e as CustomEvent).detail as { delta?: number; reset?: boolean };
      if (detail?.reset) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      if (typeof detail?.delta === "number") {
        setZoom((z) => Math.max(0.3, Math.min(4, z * (1 + detail.delta!))));
      }
    }
    window.addEventListener("map-zoom", onZoom as EventListener);
    return () => {
      window.removeEventListener("click", onClickAway);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("map-zoom", onZoom as EventListener);
    };
  }, [resizeTokenId, localSize, mode, zoom]);

  const tokenCacheKey = `tokens:${userId}:${gameId}:${pageId ?? "none"}`;
  const tokenLocalQueryKey = ["local-tokens", userId, gameId, pageId] as const;
  const { data: cachedTokenSnapshot } = useQuery({
    queryKey: tokenLocalQueryKey,
    enabled: !!pageId,
    queryFn: () => readLocalGameSnapshot<Token[]>(tokenCacheKey),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
  const tokensQuery = useQuery({
    queryKey: ["tokens", gameId, pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tokens")
        .select(
          "id,game_id,page_id,character_kind,character_id,label,image_url,x,y,size,owner_id,layer,status_conditions,vision_radius,light_radius,aura1_radius,aura1_color,aura2_radius,aura2_color,tint_color,bar_label,bar_value,bar_max,bar_color,light_enabled,light_radius_bright,light_radius_dim,light_color,light_angle,vision_enabled,vision_range",
        )
        .eq("game_id", gameId)
        .eq("page_id", pageId!);
      if (error) throw error;
      const snapshot = (data ?? []) as Token[];
      const savedAt = Date.now();
      qc.setQueryData(tokenLocalQueryKey, { key: tokenCacheKey, savedAt, data: snapshot });
      void writeLocalGameSnapshot(tokenCacheKey, snapshot);
      return snapshot;
    },
  });
  const tokensRaw = useMemo(
    () => tokensQuery.data ?? cachedTokenSnapshot?.data ?? [],
    [cachedTokenSnapshot?.data, tokensQuery.data],
  );
  useEffect(() => {
    if (!pageId) return;
    const timer = window.setTimeout(() => {
      void writeLocalGameSnapshot(tokenCacheKey, tokensRaw);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [pageId, tokenCacheKey, tokensRaw]);
  const tokens = useMemo(
    () =>
      tokensRaw
        .filter((t) => isNarrator || (t.layer ?? "tokens") !== "gm")
        .map((token) => {
          if (systemId !== "digirole") return token;
          if (token.character_kind === "pokemon") {
            return { ...token, character_kind: "digirole_digimon" as const };
          }
          if (token.character_kind === "trainer") {
            return { ...token, character_kind: "digirole_tamer" as const };
          }
          return token;
        }),
    [tokensRaw, isNarrator, systemId],
  );
  const visiblePokemonIds = useMemo(
    () =>
      [
        ...new Set(
          tokens
            .filter((token) => token.character_kind === "pokemon")
            .map((token) => token.character_id),
        ),
      ].sort(),
    [tokens],
  );
  const visibleTrainerIds = useMemo(
    () =>
      [
        ...new Set(
          tokens
            .filter((token) => token.character_kind === "trainer")
            .map((token) => token.character_id),
        ),
      ].sort(),
    [tokens],
  );
  const visibleDigiTamerIds = useMemo(
    () =>
      [
        ...new Set(
          tokens
            .filter((token) => token.character_kind === "digirole_tamer")
            .map((token) => token.character_id),
        ),
      ].sort(),
    [tokens],
  );
  const visibleDigimonIds = useMemo(
    () =>
      [
        ...new Set(
          tokens
            .filter((token) => token.character_kind === "digirole_digimon")
            .map((token) => token.character_id),
        ),
      ].sort(),
    [tokens],
  );
  const tokenVisualQueryKey = useMemo(
    () =>
      [
        "map-token-visuals",
        gameId,
        pageId,
        visiblePokemonIds.join(","),
        visibleTrainerIds.join(","),
      ] as const,
    [gameId, pageId, visiblePokemonIds, visibleTrainerIds],
  );
  const tokenVisualQueryKeyRef = useRef(tokenVisualQueryKey);
  useEffect(() => {
    tokenVisualQueryKeyRef.current = tokenVisualQueryKey;
  }, [tokenVisualQueryKey]);
  const { data: tokenVisuals = new Map<string, TokenCharacterVisual>() } = useQuery({
    queryKey: tokenVisualQueryKey,
    enabled: !!pageId && (visiblePokemonIds.length > 0 || visibleTrainerIds.length > 0),
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const [pokemonResult, trainerResult] = await Promise.all([
        visiblePokemonIds.length
          ? supabase
              .from("pokemon")
              .select("id,image_url,status,is_shiny,species:species_id(name,sprite_url)")
              .in("id", visiblePokemonIds)
          : Promise.resolve({ data: [], error: null }),
        visibleTrainerIds.length
          ? supabase
              .from("trainers")
              .select("id,image_url,status_conditions")
              .in("id", visibleTrainerIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (pokemonResult.error) throw pokemonResult.error;
      if (trainerResult.error) throw trainerResult.error;

      const visuals = new Map<string, TokenCharacterVisual>();
      for (const row of (pokemonResult.data ?? []) as Array<{
        id: string;
        image_url: string | null;
        status: string[] | null;
        is_shiny: boolean | null;
        species: { name: string | null; sprite_url: string | null } | null;
      }>) {
        visuals.set(`pokemon:${row.id}`, {
          image_url: row.image_url,
          status: row.status ?? [],
          species_name: row.species?.name ?? null,
          species_sprite_url: row.species?.sprite_url ?? null,
          is_shiny: !!row.is_shiny,
        });
      }
      for (const row of (trainerResult.data ?? []) as Array<{
        id: string;
        image_url: string | null;
        status_conditions: string[] | null;
      }>) {
        visuals.set(`trainer:${row.id}`, {
          image_url: row.image_url,
          status: row.status_conditions ?? [],
          species_name: null,
          species_sprite_url: null,
          is_shiny: false,
        });
      }
      return visuals;
    },
  });
  useEffect(() => {
    visiblePokemonIdsRef.current = new Set(
      tokens
        .filter((token) => token.character_kind === "pokemon")
        .map((token) => token.character_id),
    );
    visibleTrainerIdsRef.current = new Set(
      tokens
        .filter((token) => token.character_kind === "trainer")
        .map((token) => token.character_id),
    );
  }, [tokens]);

  // Character ids owned by the current user or explicitly shared with them.
  const { data: editableCharIds } = useQuery({
    queryKey: [
      "editable-char-ids",
      gameId,
      userId,
      visiblePokemonIds.join(","),
      visibleTrainerIds.join(","),
      visibleDigiTamerIds.join(","),
      visibleDigimonIds.join(","),
    ],
    enabled: tokens.length > 0,
    queryFn: async () => {
      const [pkm, trs, digiTamers, digimons] = await Promise.all([
        visiblePokemonIds.length
          ? supabase
              .from("pokemon")
              .select("id,owner_id,allowed_editors")
              .in("id", visiblePokemonIds)
          : Promise.resolve({ data: [], error: null }),
        visibleTrainerIds.length
          ? supabase
              .from("trainers")
              .select("id,owner_id,allowed_editors")
              .in("id", visibleTrainerIds)
          : Promise.resolve({ data: [], error: null }),
        visibleDigiTamerIds.length
          ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (supabase.from("digirole_tamers" as never) as any)
              .select("id,owner_id,allowed_editors")
              .in("id", visibleDigiTamerIds)
          : Promise.resolve({ data: [], error: null }),
        visibleDigimonIds.length
          ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (supabase.from("digirole_digimons" as never) as any)
              .select("id,owner_id,allowed_editors")
              .in("id", visibleDigimonIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const set = new Set<string>();
      for (const r of [
        ...(pkm.data ?? []),
        ...(trs.data ?? []),
        ...(digiTamers.data ?? []),
        ...(digimons.data ?? []),
      ] as {
        id: string;
        owner_id: string;
        allowed_editors?: string[] | null;
      }[]) {
        if (r.owner_id === userId || r.allowed_editors?.includes(userId)) set.add(r.id);
      }
      return set;
    },
  });
  const canActAsOwner = useCallback(
    (t: Token) => editableCharIds?.has(t.character_id) ?? false,
    [editableCharIds],
  );

  useEffect(() => {
    if (!pageId) return;
    let active = true;
    let wasSubscribed = false;
    const ch = supabase
      .channel(`tokens:${gameId}:${pageId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tokens", filter: `page_id=eq.${pageId}` },
        (payload) => {
          const eventType = payload.eventType;
          if (eventType === "DELETE") {
            const oldId = (payload.old as Partial<Token> | null)?.id;
            if (!oldId) return;
            qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) =>
              (old ?? []).filter((token) => token.id !== oldId),
            );
            return;
          }

          const incoming = payload.new as Token | null;
          if (!incoming) {
            void qc.invalidateQueries({ queryKey: ["tokens", gameId, pageId] });
            return;
          }

          qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) => {
            const next = (old ?? []).filter((token) => token.id !== incoming.id);
            return [...next, incoming];
          });
        },
      )
      .subscribe((status) => {
        if (!active) return;
        reportRealtimeStatus(`tokens:${gameId}:${pageId}`, status);
        if (status === "SUBSCRIBED" && wasSubscribed) {
          void qc.invalidateQueries({ queryKey: ["tokens", gameId, pageId] });
        }
        if (status === "SUBSCRIBED") wasSubscribed = true;
      });
    return () => {
      active = false;
      clearRealtimeStatus(`tokens:${gameId}:${pageId}`);
      void supabase.removeChannel(ch);
    };
  }, [gameId, pageId, qc]);

  // Real-time updates from character sheets so token images, stats,
  // status conditions and attribute bonuses propagate live to every player.
  useEffect(() => {
    const pendingPokemonIds = new Set<string>();
    const pendingTrainerIds = new Set<string>();
    const pendingPokemonRows = new Map<string, Record<string, unknown>>();
    const pendingTrainerRows = new Map<string, Record<string, unknown>>();
    let flushTimer: number | null = null;

    const flushCharacterUpdates = () => {
      flushTimer = null;
      const needsVisualRefetch =
        [...pendingPokemonIds].some((id) => !pendingPokemonRows.has(id)) ||
        [...pendingTrainerIds].some((id) => !pendingTrainerRows.has(id));
      for (const id of pendingPokemonIds) {
        const row = pendingPokemonRows.get(id);
        if (row) {
          qc.setQueriesData<Record<string, unknown>>({ queryKey: ["token-pokemon", id] }, (old) =>
            old ? { ...old, ...row } : old,
          );
          qc.setQueryData(
            ["token-pokemon-stats", id],
            (old: Record<string, unknown> | undefined) => (old ? { ...old, ...row } : old),
          );
          qc.setQueryData(
            ["token-pokemon-status", id],
            (old: Record<string, unknown> | undefined) => (old ? { ...old, ...row } : old),
          );
          qc.setQueryData(["pokemon", id], (old: Record<string, unknown> | undefined) =>
            old ? { ...old, ...row } : old,
          );
        } else {
          void qc.invalidateQueries({ queryKey: ["token-pokemon", id] });
          void qc.invalidateQueries({ queryKey: ["token-pokemon-stats", id] });
          void qc.invalidateQueries({ queryKey: ["token-pokemon-status", id] });
        }
      }
      for (const id of pendingTrainerIds) {
        const row = pendingTrainerRows.get(id);
        if (row) {
          qc.setQueriesData<Record<string, unknown>>({ queryKey: ["token-trainer", id] }, (old) =>
            old ? { ...old, ...row } : old,
          );
          qc.setQueryData(
            ["token-trainer-stats", id],
            (old: Record<string, unknown> | undefined) => (old ? { ...old, ...row } : old),
          );
          qc.setQueryData(
            ["token-trainer-status", id],
            (old: Record<string, unknown> | undefined) => (old ? { ...old, ...row } : old),
          );
          qc.setQueryData(["trainer", id], (old: Record<string, unknown> | undefined) =>
            old ? { ...old, ...row } : old,
          );
        } else {
          void qc.invalidateQueries({ queryKey: ["token-trainer", id] });
          void qc.invalidateQueries({ queryKey: ["token-trainer-stats", id] });
          void qc.invalidateQueries({ queryKey: ["token-trainer-status", id] });
        }
      }
      qc.setQueryData<Map<string, TokenCharacterVisual>>(
        tokenVisualQueryKeyRef.current,
        (current) => {
          if (!current) return current;
          const next = new Map(current);
          for (const [id, row] of pendingPokemonRows) {
            const key = `pokemon:${id}`;
            const previous = next.get(key);
            if (!previous) continue;
            next.set(key, {
              ...previous,
              image_url: "image_url" in row ? (row.image_url as string | null) : previous.image_url,
              status: Array.isArray(row.status) ? (row.status as string[]) : previous.status,
              is_shiny: "is_shiny" in row ? Boolean(row.is_shiny) : previous.is_shiny,
            });
          }
          for (const [id, row] of pendingTrainerRows) {
            const key = `trainer:${id}`;
            const previous = next.get(key);
            if (!previous) continue;
            next.set(key, {
              ...previous,
              image_url: "image_url" in row ? (row.image_url as string | null) : previous.image_url,
              status: Array.isArray(row.status_conditions)
                ? (row.status_conditions as string[])
                : previous.status,
            });
          }
          return next;
        },
      );
      if (needsVisualRefetch) {
        void qc.invalidateQueries({ queryKey: ["map-token-visuals", gameId, pageId] });
      }
      pendingPokemonIds.clear();
      pendingTrainerIds.clear();
      pendingPokemonRows.clear();
      pendingTrainerRows.clear();
    };

    const scheduleCharacterUpdate = (
      kind: "pokemon" | "trainer",
      id?: string,
      row?: Record<string, unknown>,
    ) => {
      if (!id) return;
      const visibleIds =
        kind === "pokemon" ? visiblePokemonIdsRef.current : visibleTrainerIdsRef.current;
      if (!visibleIds.has(id)) return;
      (kind === "pokemon" ? pendingPokemonIds : pendingTrainerIds).add(id);
      if (row) (kind === "pokemon" ? pendingPokemonRows : pendingTrainerRows).set(id, row);
      if (flushTimer === null) flushTimer = window.setTimeout(flushCharacterUpdates, 50);
    };

    let digiRoleRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshDigiRoleRoster = false;
    const applyDigiRoleUpdate = (
      kind: "digirole_tamer" | "digirole_digimon",
      payload: { new: unknown; old: unknown },
    ) => {
      const row = payload.new as Record<string, unknown> | null;
      const previous = payload.old as { id?: string } | null;
      const id = (row?.id as string | undefined) ?? previous?.id;
      if (!id) return;
      if (row) {
        const normalizedRow =
          kind === "digirole_digimon" && "image_hidden" in row
            ? {
                ...row,
                image_url: row.image_hidden ? null : row.image_url,
                suppress_fallback: Boolean(row.image_hidden),
              }
            : kind === "digirole_tamer" && "image_url" in row
              ? { ...row, suppress_fallback: !row.image_url }
              : row;
        const merge = (current: Record<string, unknown> | undefined) =>
          current ? { ...current, ...normalizedRow } : current;
        qc.setQueriesData({ queryKey: ["token-digirole", kind, id] }, merge);
        qc.setQueryData(["token-digirole-stats", kind, id], merge);
        qc.setQueryData([`token-${kind}-status`, id], merge);
        qc.setQueryData(
          [kind === "digirole_tamer" ? "digirole-tamer" : "digirole-digimon", id],
          merge,
        );
        if (kind === "digirole_tamer" && "hybrid_state" in row) {
          void qc.invalidateQueries({ queryKey: [`token-${kind}-status`, id] });
        }
      } else {
        void qc.invalidateQueries({ queryKey: ["token-digirole", kind, id] });
        void qc.invalidateQueries({ queryKey: ["token-digirole-stats", kind, id] });
        void qc.invalidateQueries({ queryKey: [`token-${kind}-status`, id] });
      }
      refreshDigiRoleRoster ||= kind === "digirole_digimon";
      if (digiRoleRefreshTimer === undefined) {
        digiRoleRefreshTimer = setTimeout(() => {
          digiRoleRefreshTimer = undefined;
          void qc.invalidateQueries(
            { queryKey: ["digirole-target-info", gameId] },
            { cancelRefetch: false },
          );
          if (refreshDigiRoleRoster) {
            void qc.invalidateQueries({ queryKey: ["digirole-roster"] }, { cancelRefetch: false });
          }
          refreshDigiRoleRoster = false;
        }, 400);
      }
    };

    let wasSubscribed = false;
    let active = true;
    const ch = supabase
      .channel(`token-chars:${gameId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pokemon", filter: `game_id=eq.${gameId}` },
        (payload) => {
          const id =
            (payload.new as { id?: string } | null)?.id ??
            (payload.old as { id?: string } | null)?.id;
          scheduleCharacterUpdate(
            "pokemon",
            id,
            payload.new as Record<string, unknown> | undefined,
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trainers", filter: `game_id=eq.${gameId}` },
        (payload) => {
          const id =
            (payload.new as { id?: string } | null)?.id ??
            (payload.old as { id?: string } | null)?.id;
          scheduleCharacterUpdate(
            "trainer",
            id,
            payload.new as Record<string, unknown> | undefined,
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "digirole_tamers", filter: `game_id=eq.${gameId}` },
        (payload) => applyDigiRoleUpdate("digirole_tamer", payload),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "digirole_digimons",
          filter: `game_id=eq.${gameId}`,
        },
        (payload) => applyDigiRoleUpdate("digirole_digimon", payload),
      )
      .subscribe((status) => {
        if (!active) return;
        reportRealtimeStatus(`characters:${gameId}`, status);
        if (status !== "SUBSCRIBED") return;
        if (wasSubscribed) {
          for (const id of visiblePokemonIdsRef.current) scheduleCharacterUpdate("pokemon", id);
          for (const id of visibleTrainerIdsRef.current) scheduleCharacterUpdate("trainer", id);
          void qc.invalidateQueries({ queryKey: ["token-digirole"] });
          void qc.invalidateQueries({ queryKey: ["digirole-target-info", gameId] });
        }
        wasSubscribed = true;
      });
    return () => {
      active = false;
      if (digiRoleRefreshTimer !== undefined) clearTimeout(digiRoleRefreshTimer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      clearRealtimeStatus(`characters:${gameId}`);
      void supabase.removeChannel(ch);
    };
  }, [gameId, pageId, qc]);

  // Drawings query + realtime
  const { data: drawings = [] } = useQuery({
    queryKey: ["map_drawings", gameId, pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data, error } = await (supabase
        .from("map_drawings" as never)
        .select("*")
        .eq("game_id", gameId)
        .eq("page_id", pageId!) as unknown as Promise<{
        data: Drawing[] | null;
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
      return (data ?? []) as Drawing[];
    },
  });
  useEffect(() => {
    if (!pageId) return;
    const ch = supabase
      .channel(`drawings:${gameId}:${pageId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "map_drawings", filter: `page_id=eq.${pageId}` },
        (payload) => {
          const incoming = payload.new as Drawing | null;
          const removedId = (payload.old as Partial<Drawing> | null)?.id;
          qc.setQueryData<Drawing[]>(["map_drawings", gameId, pageId], (current = []) => {
            if (payload.eventType === "DELETE") {
              return removedId ? current.filter((drawing) => drawing.id !== removedId) : current;
            }
            if (!incoming) return current;
            return [...current.filter((drawing) => drawing.id !== incoming.id), incoming];
          });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [gameId, pageId, qc]);

  const visibleDrawings = useMemo(
    () => drawings.filter((d) => d.layer !== "gm" || (isNarrator && showGMLayer)),
    [drawings, isNarrator, showGMLayer],
  );

  // ───────────── Map Backgrounds (multi-image layer) ─────────────
  const [selectedBgId, setSelectedBgId] = useState<string | null>(null);
  const bgDragRef = useRef<
    | { id: string; kind: "move"; sx: number; sy: number; ox: number; oy: number }
    | { id: string; kind: "resize"; sx: number; sy: number; ow: number; oh: number }
    | {
        id: string;
        kind: "rotate";
        cx: number;
        cy: number;
        startAngle: number;
        baseRotation: number;
      }
    | null
  >(null);
  const [bgLocal, setBgLocal] = useState<Record<string, Partial<MapBg>>>({});
  const bgLocalRef = useRef(bgLocal);
  useEffect(() => {
    bgLocalRef.current = bgLocal;
  }, [bgLocal]);

  const { data: mapBgsRaw = [] } = useQuery({
    queryKey: ["map_backgrounds", gameId, pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data, error } = await (supabase
        .from("map_backgrounds" as never)
        .select(
          "id,game_id,page_id,image_url,x,y,width,height,rotation,z_index,crop_x,crop_y,crop_w,crop_h,tile_group,tile_col,tile_row",
        )
        .eq("game_id", gameId)
        .eq("page_id", pageId!)
        .order("z_index", { ascending: true }) as unknown as Promise<{
        data: MapBg[] | null;
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
      return (data ?? []) as MapBg[];
    },
  });
  useEffect(() => {
    if (!pageId) return;
    const ch = supabase
      .channel(`map_backgrounds:${gameId}:${pageId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "map_backgrounds", filter: `page_id=eq.${pageId}` },
        (payload) => {
          const incoming = payload.new as MapBg | null;
          const removedId = (payload.old as Partial<MapBg> | null)?.id;
          qc.setQueryData<MapBg[]>(["map_backgrounds", gameId, pageId], (current = []) => {
            if (payload.eventType === "DELETE") {
              return removedId
                ? current.filter((background) => background.id !== removedId)
                : current;
            }
            if (!incoming) return current;
            return [
              ...current.filter((background) => background.id !== incoming.id),
              incoming,
            ].sort((left, right) => left.z_index - right.z_index);
          });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [gameId, pageId, qc]);

  const mapBgs = useMemo<MapBg[]>(
    () => mapBgsRaw.map((b) => ({ ...b, ...(bgLocal[b.id] ?? {}) })),
    [mapBgsRaw, bgLocal],
  );

  async function addBackground(url: string, options: BackgroundAddOptions = {}) {
    if (!isNarrator) {
      toast.error("Apenas o narrador pode adicionar imagens ao cenário.");
      return;
    }
    if (!pageId) {
      toast.error("Nenhuma página ativa.");
      return;
    }
    if (!url) {
      toast.error("Informe uma imagem.");
      return;
    }
    if (/^data:image\//i.test(url)) {
      toast.error(
        "Imagem em Base64 não pode ser usada como fundo. Envie o arquivo para o armazenamento primeiro.",
      );
      return;
    }
    const maxZ = mapBgsRaw.reduce((m, b) => Math.max(m, b.z_index), 0);
    const cols = Math.max(1, Math.min(12, Math.floor(options.cols ?? 1)));
    const rows = Math.max(1, Math.min(12, Math.floor(options.rows ?? 1)));
    const group = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const totalWidth = 0.6;
    const totalHeight = 0.6;
    const startX = 0.2;
    const startY = 0.2;
    const records = Array.from({ length: rows * cols }, (_, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      return {
        game_id: gameId,
        page_id: pageId,
        image_url: url,
        x: startX + (col * totalWidth) / cols,
        y: startY + (row * totalHeight) / rows,
        width: totalWidth / cols,
        height: totalHeight / rows,
        rotation: 0,
        z_index: maxZ + 1 + i,
        created_by: userId,
        crop_x: col / cols,
        crop_y: row / rows,
        crop_w: 1 / cols,
        crop_h: 1 / rows,
        tile_group: rows * cols > 1 ? group : null,
        tile_col: rows * cols > 1 ? col : null,
        tile_row: rows * cols > 1 ? row : null,
      };
    });
    const { error } = await (supabase
      .from("map_backgrounds" as never)
      .insert(records as never) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function deleteBackground(id: string) {
    const { error } = await (supabase
      .from("map_backgrounds" as never)
      .delete()
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
    if (selectedBgId === id) setSelectedBgId(null);
  }
  async function persistBg(id: string, patch: Partial<MapBg>) {
    const { error } = await (supabase
      .from("map_backgrounds" as never)
      .update(patch as never)
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
    setBgLocal((s) => {
      const n = { ...s };
      delete n[id];
      return n;
    });
  }
  async function reorderBg(id: string, dir: "front" | "back") {
    const bg = mapBgsRaw.find((b) => b.id === id);
    if (!bg) return;
    const maxZ = mapBgsRaw.reduce((m, b) => Math.max(m, b.z_index), 0);
    const minZ = mapBgsRaw.reduce((m, b) => Math.min(m, b.z_index), 0);
    await persistBg(id, { z_index: dir === "front" ? maxZ + 1 : minZ - 1 });
  }

  // ───────────── Fog of War + Walls (Phase 2) ─────────────
  const [fogTool, setFogTool] = useState<"reveal" | "hide">("reveal");
  const [fogRect, setFogRect] = useState<{ ax: number; ay: number; bx: number; by: number } | null>(
    null,
  );
  const [wallTool, setWallTool] = useState<WallTool>("single");
  const [wallStart, setWallStart] = useState<{ x: number; y: number } | null>(null);
  const [wallPolyFirst, setWallPolyFirst] = useState<{ x: number; y: number } | null>(null);
  const [wallCursor, setWallCursor] = useState<{ x: number; y: number } | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [visEnabled, setVisEnabled] = useState(true);
  // fogActive declared after pageMeta below.

  const insertWallRef = useRef(insertWall);
  insertWallRef.current = insertWall;

  useEffect(() => {
    if (mode !== "walls") return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setWallStart(null);
        setWallPolyFirst(null);
        setWallCursor(null);
        setSelectedWallId(null);
      }
      if (e.key === "Enter" && wallTool === "poly" && wallStart && wallPolyFirst) {
        void insertWallRef.current(wallStart.x, wallStart.y, wallPolyFirst.x, wallPolyFirst.y);
        setWallStart(null);
        setWallPolyFirst(null);
        setWallCursor(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, wallTool, wallStart, wallPolyFirst]);

  const { data: fogRegions = [] } = useQuery({
    queryKey: ["fog_regions", gameId, pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data, error } = await (supabase
        .from("fog_regions" as never)
        .select("*")
        .eq("game_id", gameId)
        .eq("page_id", pageId!) as unknown as Promise<{
        data: FogRegion[] | null;
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
      return (data ?? []) as FogRegion[];
    },
  });
  const { data: walls = [] } = useQuery({
    queryKey: ["walls", gameId, pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data, error } = await (supabase
        .from("walls" as never)
        .select("*")
        .eq("game_id", gameId)
        .eq("page_id", pageId!) as unknown as Promise<{
        data: Wall[] | null;
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
      return (data ?? []) as Wall[];
    },
  });

  // Darkness ambient level for the viewing page (0..1).
  const { data: pageMeta } = useQuery({
    queryKey: ["scenario-meta", pageId],
    enabled: !!pageId,
    queryFn: async () => {
      const { data } = await supabase
        .from("scenarios")
        .select("darkness_level")
        .eq("id", pageId!)
        .maybeSingle();
      return (data as { darkness_level: number } | null) ?? { darkness_level: 0 };
    },
  });
  const darknessLevel = Math.max(0, Math.min(1, pageMeta?.darkness_level ?? 0));
  const fogActive = visibility.fogEnabled || visibility.dynamicLighting || darknessLevel > 0;
  useEffect(() => {
    if (!pageId) return;
    const ch = supabase
      .channel(`scenario-meta:${pageId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "scenarios", filter: `id=eq.${pageId}` },
        (payload) => {
          const darknessLevel = (payload.new as { darkness_level?: number } | null)?.darkness_level;
          if (typeof darknessLevel === "number") {
            qc.setQueryData(["scenario-meta", pageId], { darkness_level: darknessLevel });
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [pageId, qc]);
  useEffect(() => {
    if (!pageId) return;
    const ch1 = supabase
      .channel(`fog:${gameId}:${pageId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "fog_regions", filter: `page_id=eq.${pageId}` },
        (payload) => {
          const incoming = payload.new as FogRegion | null;
          const removedId = (payload.old as Partial<FogRegion> | null)?.id;
          qc.setQueryData<FogRegion[]>(["fog_regions", gameId, pageId], (current = []) => {
            if (payload.eventType === "DELETE") {
              return removedId ? current.filter((region) => region.id !== removedId) : current;
            }
            if (!incoming) return current;
            return [...current.filter((region) => region.id !== incoming.id), incoming];
          });
        },
      )
      .subscribe();
    const ch2 = supabase
      .channel(`walls:${gameId}:${pageId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "walls", filter: `page_id=eq.${pageId}` },
        (payload) => {
          const incoming = payload.new as Wall | null;
          const removedId = (payload.old as Partial<Wall> | null)?.id;
          qc.setQueryData<Wall[]>(["walls", gameId, pageId], (current = []) => {
            if (payload.eventType === "DELETE") {
              return removedId ? current.filter((wall) => wall.id !== removedId) : current;
            }
            if (!incoming) return current;
            return [...current.filter((wall) => wall.id !== incoming.id), incoming];
          });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch1);
      supabase.removeChannel(ch2);
    };
  }, [gameId, pageId, qc]);

  async function insertFogRegion(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    revealed: boolean,
  ) {
    if (!pageId) return;
    const x = Math.min(ax, bx),
      y = Math.min(ay, by);
    const w = Math.abs(bx - ax),
      h = Math.abs(by - ay);
    if (w < 0.005 || h < 0.005) return;
    const { error } = await (supabase.from("fog_regions" as never).insert({
      game_id: gameId,
      page_id: pageId,
      x,
      y,
      w,
      h,
      revealed,
      author_id: userId,
    } as never) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function clearFog() {
    if (!pageId) return;
    if (!confirm("Apagar toda a fog desta página?")) return;
    const { error } = await (supabase
      .from("fog_regions" as never)
      .delete()
      .eq("page_id", pageId) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function revealAll() {
    if (!pageId) return;
    const { error } = await (supabase.from("fog_regions" as never).insert({
      game_id: gameId,
      page_id: pageId,
      x: FOG_WORLD_MIN,
      y: FOG_WORLD_MIN,
      w: FOG_WORLD_SIZE,
      h: FOG_WORLD_SIZE,
      revealed: true,
      author_id: userId,
    } as never) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function insertWall(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    opts: { kind?: WallKind; blocks_sight?: boolean; blocks_light?: boolean } = {},
  ) {
    if (!pageId) return;
    if (Math.hypot(x2 - x1, y2 - y1) < 0.01) return;
    const basePayload = {
      game_id: gameId,
      page_id: pageId,
      x1,
      y1,
      x2,
      y2,
      author_id: userId,
    };
    const fullPayload = {
      ...basePayload,
      kind: opts.kind ?? "wall",
      blocks_sight: opts.blocks_sight ?? true,
      blocks_light: opts.blocks_light ?? true,
      is_open: false,
      locked: false,
    };
    const { error } = await (supabase
      .from("walls" as never)
      .insert(fullPayload as never) as unknown as Promise<{ error: { message: string } | null }>);
    if (isSchemaCacheColumnError(error, WALL_SCHEMA_COLUMNS)) {
      const retry = await (supabase
        .from("walls" as never)
        .insert(basePayload as never) as unknown as Promise<{ error: { message: string } | null }>);
      if (retry.error) toast.error(retry.error.message);
      else
        toast.warning(
          "Parede salva como basica. Aplique a migracao no Supabase para ativar portas, janelas e bloqueios avancados.",
        );
      return;
    }
    if (error) toast.error(error.message);
  }
  async function updateWall(id: string, patch: Partial<Wall>) {
    const { error } = await (supabase
      .from("walls" as never)
      .update(patch as never)
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (isSchemaCacheColumnError(error, WALL_SCHEMA_COLUMNS)) {
      const fallback = Object.fromEntries(
        Object.entries(patch).filter(([key]) => !WALL_SCHEMA_COLUMNS.includes(key)),
      );
      if (Object.keys(fallback).length === 0) {
        toast.warning("Esse ajuste precisa da migracao de paredes aplicada no Supabase.");
        return;
      }
      const retry = await (supabase
        .from("walls" as never)
        .update(fallback as never)
        .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
      if (retry.error) toast.error(retry.error.message);
      return;
    }
    if (error) toast.error(error.message);
  }
  async function toggleDoor(w: Wall) {
    if (!isNarrator || w.locked || (w.kind ?? "wall") === "wall") return;
    await updateWall(w.id, { is_open: !w.is_open });
  }
  async function deleteWall(id: string) {
    const { error } = await (supabase
      .from("walls" as never)
      .delete()
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function clearWalls() {
    if (!pageId) return;
    if (!confirm("Apagar todas as paredes desta página?")) return;
    const { error } = await (supabase
      .from("walls" as never)
      .delete()
      .eq("page_id", pageId) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function toggleGameFlag(field: "fog_enabled" | "dynamic_lighting", value: boolean) {
    const { error } = await (supabase
      .from("games")
      .update({ [field]: value } as never)
      .eq("id", gameId) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
    else qc.invalidateQueries({ queryKey: ["game", gameId] });
  }
  async function setTokenVision(t: Token) {
    const cur = t.vision_radius ?? 0;
    const raw = window.prompt(
      `Raio de visão de "${t.label}" (em células, 0 = sem visão):`,
      String(cur),
    );
    if (raw === null) return;
    const n = Math.max(0, Math.min(60, Number(raw) || 0));
    const { error } = await (supabase
      .from("tokens")
      .update({ vision_radius: n } as never)
      .eq("id", t.id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }

  // Raycasting helper — returns visibility polygon in pixel coords.
  function castPolygon(
    ox: number,
    oy: number,
    radius: number,
    wallsPx: { ax: number; ay: number; bx: number; by: number }[],
    cone?: { angle: number; direction: number },
  ): [number, number][] {
    const fullCircle = !cone || cone.angle >= Math.PI * 2 - 0.001;
    const N = fullCircle ? 96 : Math.max(12, Math.ceil(96 * (cone.angle / (Math.PI * 2))));
    const pts: [number, number][] = [];
    if (!fullCircle) pts.push([ox, oy]);
    for (let i = 0; i < N; i++) {
      const ang = fullCircle
        ? (i / N) * Math.PI * 2
        : cone.direction - cone.angle / 2 + (i / Math.max(1, N - 1)) * cone.angle;
      const dx = Math.cos(ang),
        dy = Math.sin(ang);
      let bestT = radius;
      for (const w of wallsPx) {
        const sx = w.ax - ox,
          sy = w.ay - oy;
        const rx = w.bx - w.ax,
          ry = w.by - w.ay;
        const denom = dx * ry - dy * rx;
        if (Math.abs(denom) < 1e-6) continue;
        const tt = (sx * ry - sy * rx) / denom;
        const uu = (sx * dy - sy * dx) / denom;
        if (tt >= 0 && tt < bestT && uu >= 0 && uu <= 1) bestT = tt;
      }
      pts.push([ox + dx * bestT, oy + dy * bestT]);
    }
    return pts;
  }
  function ptsToPath(pts: [number, number][], W: number, H: number): string {
    return (
      pts
        .map(([px, py], i) => `${i === 0 ? "M" : "L"}${(px / W) * 1000},${(py / H) * 1000}`)
        .join(" ") + " Z"
    );
  }

  // Visibility polygons (vision) — used as fog mask reveals.
  const visibilityPolygons = useMemo(() => {
    if (!visibility.dynamicLighting && darknessLevel === 0) return [] as string[];
    const rect = (innerRef.current ?? boardRef.current)?.getBoundingClientRect();
    if (!rect) return [];
    const sources = isNarrator
      ? tokens.filter((t) => (t.vision_radius ?? 0) > 0)
      : tokens.filter((t) => canActAsOwner(t) && (t.vision_radius ?? 0) > 0);
    if (sources.length === 0) return [];
    const W = rect.width,
      H = rect.height;
    const wallsPx = walls
      .filter((w) => !w.is_open && w.blocks_sight !== false)
      .map((w) => ({ ax: w.x1 * W, ay: w.y1 * H, bx: w.x2 * W, by: w.y2 * H }));
    return sources.map((t) =>
      ptsToPath(
        castPolygon(t.x * W, t.y * H, (t.vision_radius ?? 0) * gridSettings.size, wallsPx),
        W,
        H,
      ),
    );
  }, [
    tokens,
    walls,
    visibility.dynamicLighting,
    darknessLevel,
    isNarrator,
    gridSettings.size,
    canActAsOwner,
  ]);

  // Light polygons — colored tint, blocks_light only.
  const lightPolygons = useMemo(() => {
    if (!visibility.dynamicLighting && darknessLevel === 0)
      return [] as {
        path: string;
        color: string;
        cx: number;
        cy: number;
        r: number;
        bright: number;
      }[];
    const rect = (innerRef.current ?? boardRef.current)?.getBoundingClientRect();
    if (!rect) return [];
    const lights = tokens.filter(
      (t) => t.light_enabled && (t.light_radius_bright ?? 0) + (t.light_radius_dim ?? 0) > 0,
    );
    if (lights.length === 0) return [];
    const W = rect.width,
      H = rect.height;
    const wallsPx = walls
      .filter((w) => !w.is_open && w.blocks_light !== false)
      .map((w) => ({ ax: w.x1 * W, ay: w.y1 * H, bx: w.x2 * W, by: w.y2 * H }));
    return lights.map((t) => {
      const bright = (t.light_radius_bright ?? 0) * gridSettings.size;
      const dim = (t.light_radius_dim ?? 0) * gridSettings.size;
      const total = bright + dim;
      const ox = t.x * W,
        oy = t.y * H;
      const coneAngle = ((t.light_angle ?? 360) * Math.PI) / 180;
      const pts = castPolygon(ox, oy, total, wallsPx, {
        angle: coneAngle,
        direction: t.light_direction ?? 0,
      });
      return {
        path: ptsToPath(pts, W, H),
        color: t.light_color ?? "#ffd27a",
        cx: (ox / W) * 1000,
        cy: (oy / H) * 1000,
        r: (total / W) * 1000,
        bright: total > 0 ? bright / total : 1,
      };
    });
  }, [tokens, walls, visibility.dynamicLighting, darknessLevel, gridSettings.size]);

  // ─────────────────────────────────────────────────────────

  const [exploredPaths, setExploredPaths] = useState<string[]>([]);
  const exploredStorageKey = useMemo(
    () => `fog-memory:${gameId}:${pageId ?? "none"}:${userId}`,
    [gameId, pageId, userId],
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(exploredStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setExploredPaths(
        Array.isArray(parsed)
          ? parsed.filter((v): v is string => typeof v === "string").slice(-160)
          : [],
      );
    } catch {
      setExploredPaths([]);
    }
  }, [exploredStorageKey]);

  useEffect(() => {
    if (isNarrator || visibilityPolygons.length === 0) return;
    setExploredPaths((prev) => {
      const unique = Array.from(new Set([...prev, ...visibilityPolygons].filter(Boolean))).slice(
        -160,
      );
      if (unique.length === prev.length && unique.every((path, index) => path === prev[index])) {
        return prev;
      }
      try {
        window.localStorage.setItem(exploredStorageKey, JSON.stringify(unique));
      } catch {
        // Fog memory is best-effort when browser storage is unavailable.
      }
      return unique;
    });
  }, [isNarrator, visibilityPolygons, exploredStorageKey]);

  useEffect(() => {
    if (isNarrator || exploredPaths.length === 0) return;
    const ownerToken = tokens.find((t) => canActAsOwner(t) && (t.vision_radius ?? 0) > 0);
    if (!ownerToken) return;
    const nextMask = exploredPaths.slice(-160);
    if (JSON.stringify(ownerToken.explored_mask ?? []) === JSON.stringify(nextMask)) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        const { error } = await (supabase
          .from("tokens" as never)
          .update({ explored_mask: nextMask } as never)
          .eq("id", ownerToken.id) as unknown as Promise<{ error: { message: string } | null }>);
        if (error && !isSchemaCacheColumnError(error, ["explored_mask"]))
          toast.error(error.message);
      })();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [isNarrator, exploredPaths, tokens, canActAsOwner]);

  const savedExploredPaths = useMemo(() => {
    const paths = tokens.flatMap((t) => {
      if (!canActAsOwner(t) || !Array.isArray(t.explored_mask)) return [];
      return t.explored_mask.filter((v): v is string => typeof v === "string");
    });
    return Array.from(new Set([...paths, ...exploredPaths])).slice(-200);
  }, [tokens, exploredPaths, canActAsOwner]);

  function snap(v: number, dim: number) {
    if (!gridSettings.enabled) return v;
    const mode = gridSettings.snapMode ?? (gridSettings.snap ? "line" : "free");
    if (mode === "free" || !gridSettings.snap) return v;
    const px = v * dim;
    const size = gridSettings.size;
    let cellPx: number;
    if (mode === "center") {
      cellPx = Math.floor(px / size) * size + size / 2;
    } else {
      // "line": snap to nearest gridline intersection
      cellPx = Math.round(px / size) * size;
    }
    return cellPx / dim;
  }

  function pointToRelRaw(clientX: number, clientY: number) {
    const target = innerRef.current ?? boardRef.current!;
    const rect = target.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
      rectW: rect.width,
      rectH: rect.height,
    };
  }
  function pointToRel(clientX: number, clientY: number) {
    const target = innerRef.current ?? boardRef.current!;
    const rect = target.getBoundingClientRect();
    return {
      x: snap((clientX - rect.left) / rect.width, rect.width),
      y: snap((clientY - rect.top) / rect.height, rect.height),
    };
  }

  function onWheel(e: React.WheelEvent) {
    e.preventDefault();
    const delta = -e.deltaY * 0.0015;
    setZoom((z) => Math.max(0.3, Math.min(4, z * (1 + delta))));
  }
  function onContextMenu(e: React.MouseEvent) {
    e.preventDefault();
  }
  function scheduleLongClickPing(e: React.MouseEvent) {
    const sx = e.clientX;
    const sy = e.clientY;
    const timer = window.setTimeout(() => {
      const p = pointToRelRaw(sx, sy);
      addMapPing(p.x, p.y);
      void pingChannelRef.current?.send({
        type: "broadcast",
        event: "ping",
        payload: { x: p.x, y: p.y, sender: userId },
      });
      cleanup();
    }, 520);
    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
      window.removeEventListener("mouseleave", cleanup);
    }
    function onMove(ev: MouseEvent) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) cleanup();
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
    window.addEventListener("mouseleave", cleanup);
  }
  function onMouseDown(e: React.MouseEvent) {
    if (touchNavigation.suppressMouse()) return;
    // Right click pans
    if (e.button === 2) {
      e.preventDefault();
      panOrigin.current = { mx: e.clientX, my: e.clientY, ox: pan.x, oy: pan.y };
      return;
    }
    if (e.button !== 0) return;
    // Ignore clicks on tokens / action bar / toolbar
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-map-token], [data-token-action-bar], [data-map-toolbar]")) return;

    if (mode === "select") {
      scheduleLongClickPing(e);
      return;
    }

    if (mode === "ruler") {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setRuler({ ax: p.x, ay: p.y, bx: p.x, by: p.y });
      return;
    }
    if (mode === "draw") {
      const p = pointToRelRaw(e.clientX, e.clientY);
      const base: Drawing = {
        id: "tmp",
        game_id: gameId,
        layer: drawLayer,
        kind: drawTool,
        geometry: {},
        stroke: drawColor,
        fill: null,
        stroke_width: drawWidth,
        text_content: null,
        author_id: userId,
        created_at: new Date().toISOString(),
      };
      if (drawTool === "freehand") base.geometry = { points: [[p.x, p.y]] };
      else if (drawTool === "rect") base.geometry = { x: p.x, y: p.y, w: 0, h: 0 };
      else if (drawTool === "circle") base.geometry = { cx: p.x, cy: p.y, r: 0 };
      else if (drawTool === "line") base.geometry = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      else if (drawTool === "text") {
        const text = window.prompt("Texto:");
        if (!text) return;
        base.geometry = { x: p.x, y: p.y, fontSize: 16 };
        base.text_content = text;
        void persistDrawing(base);
        return;
      }
      setDrawingShape(base);
    }
    if (mode === "fog" && isNarrator) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setFogRect({ ax: p.x, ay: p.y, bx: p.x, by: p.y });
      return;
    }
    if (mode === "walls" && isNarrator) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      if (wallTool === "select") return;
      const wallOpts =
        wallTool === "vision"
          ? { kind: "wall" as WallKind, blocks_sight: true, blocks_light: false }
          : wallTool === "door"
            ? { kind: "door" as WallKind, blocks_sight: true, blocks_light: true }
            : wallTool === "window"
              ? { kind: "window" as WallKind, blocks_sight: true, blocks_light: false }
              : { kind: "wall" as WallKind, blocks_sight: true, blocks_light: true };
      if (!wallStart) {
        setWallStart({ x: p.x, y: p.y });
        if (wallTool === "poly") setWallPolyFirst({ x: p.x, y: p.y });
        setWallCursor({ x: p.x, y: p.y });
      } else {
        void insertWall(wallStart.x, wallStart.y, p.x, p.y, wallOpts);
        if (wallTool === "poly") {
          setWallStart({ x: p.x, y: p.y });
          setWallCursor({ x: p.x, y: p.y });
        } else {
          setWallStart(null);
          setWallPolyFirst(null);
          setWallCursor(null);
        }
      }
      return;
    }
  }
  function onMouseMoveBoard(e: React.MouseEvent) {
    if (mode === "ruler" && ruler) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setRuler({ ...ruler, bx: p.x, by: p.y });
      return;
    }
    if (mode === "fog" && fogRect) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setFogRect({ ...fogRect, bx: p.x, by: p.y });
      return;
    }
    if (mode === "walls" && wallStart) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setWallCursor({ x: p.x, y: p.y });
      return;
    }
    if (mode === "draw" && drawingShape) {
      const p = pointToRelRaw(e.clientX, e.clientY);
      setDrawingShape((cur) => {
        if (!cur) return cur;
        if (cur.kind === "freehand") {
          const points = [...(cur.geometry.points ?? []), [p.x, p.y] as [number, number]];
          return { ...cur, geometry: { points } };
        }
        if (cur.kind === "rect") {
          const x0 = cur.geometry.x!,
            y0 = cur.geometry.y!;
          return {
            ...cur,
            geometry: {
              x: Math.min(x0, p.x),
              y: Math.min(y0, p.y),
              w: Math.abs(p.x - x0),
              h: Math.abs(p.y - y0),
            },
          };
        }
        if (cur.kind === "circle") {
          const cx = cur.geometry.cx!,
            cy = cur.geometry.cy!;
          const r = Math.hypot(p.x - cx, p.y - cy);
          return { ...cur, geometry: { cx, cy, r } };
        }
        if (cur.kind === "line") {
          return {
            ...cur,
            geometry: { x1: cur.geometry.x1!, y1: cur.geometry.y1!, x2: p.x, y2: p.y },
          };
        }
        return cur;
      });
    }
  }
  async function onMouseUpBoard() {
    if (mode === "ruler") {
      return;
    }
    if (mode === "fog" && fogRect) {
      await insertFogRegion(fogRect.ax, fogRect.ay, fogRect.bx, fogRect.by, fogTool === "reveal");
      setFogRect(null);
      return;
    }
    if (mode === "draw" && drawingShape) {
      const d = drawingShape;
      setDrawingShape(null);
      if (d.kind === "rect" && ((d.geometry.w ?? 0) < 0.005 || (d.geometry.h ?? 0) < 0.005)) return;
      if (d.kind === "circle" && (d.geometry.r ?? 0) < 0.005) return;
      if (d.kind === "line") {
        const dx = d.geometry.x2! - d.geometry.x1!,
          dy = d.geometry.y2! - d.geometry.y1!;
        if (Math.hypot(dx, dy) < 0.005) return;
      }
      if (d.kind === "freehand" && (d.geometry.points?.length ?? 0) < 2) return;
      await persistDrawing(d);
    }
  }
  async function persistDrawing(d: Drawing) {
    if (!pageId) return;
    const payload = {
      game_id: d.game_id,
      page_id: pageId,
      layer: d.layer,
      kind: d.kind,
      geometry: d.geometry,
      stroke: d.stroke,
      fill: d.fill,
      stroke_width: d.stroke_width,
      text_content: d.text_content,
      author_id: d.author_id,
    };
    const { error } = await (supabase
      .from("map_drawings" as never)
      .insert(payload as never) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function deleteDrawing(id: string) {
    const { error } = await (supabase
      .from("map_drawings" as never)
      .delete()
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }
  async function clearMyDrawings() {
    if (!pageId) return;
    if (!confirm("Apagar todos os seus desenhos nesta página?")) return;
    const q = supabase
      .from("map_drawings" as never)
      .delete()
      .eq("page_id", pageId)
      .eq("author_id", userId);
    const { error } = await (q as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }

  async function placeCharacterToken(p: DragCharacterPayload, x: number, y: number) {
    if (!pageId) {
      toast.error("Nenhuma página ativa");
      return;
    }
    const tokenImageUrl = /^data:image\//i.test(p.imageUrl ?? "") ? null : (p.imageUrl ?? null);
    const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const optimisticToken: Token = {
      id: optimisticId,
      game_id: gameId,
      page_id: pageId,
      character_kind: p.kind,
      character_id: p.id,
      label: p.label,
      image_url: tokenImageUrl,
      owner_id: p.ownerId || userId,
      x,
      y,
      size: gridSettings.size,
      layer: "tokens",
      status_conditions: [],
    };
    // Shared token data must contain only persisted IDs: consumers send them to RPCs.
    const removeOptimistic = () => {
      qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) =>
        (old ?? []).filter((t) => t.id !== optimisticId),
      );
    };

    qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) => [
      ...(old ?? []).filter((token) => token.id !== optimisticId),
      optimisticToken,
    ]);

    const { data: createdTokenId, error } = await supabase.rpc("create_token_from_character", {
      p_game_id: gameId,
      p_page_id: pageId,
      p_character_kind: p.kind,
      p_character_id: p.id,
      p_label: p.label,
      p_image_url: tokenImageUrl,
      p_x: x,
      p_y: y,
    });
    if (!error) {
      if (createdTokenId) {
        qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) => {
          const current = old ?? [];
          const serverToken = current.find((token) => token.id === createdTokenId);
          const withoutPending = current.filter(
            (token) => token.id !== optimisticId && token.id !== createdTokenId,
          );
          return [...withoutPending, serverToken ?? { ...optimisticToken, id: createdTokenId }];
        });
      }
      window.setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ["tokens", gameId, pageId] });
      }, 1500);
      return;
    }
    if (error) {
      // A timeout may have committed the RPC already; do not create a second token.
      if (error.code !== "PGRST202" && error.code !== "42883") {
        removeOptimistic();
        toast.error(
          "Não foi possível confirmar a criação do token. Confira o mapa antes de tentar novamente.",
          {
            description: error.message,
          },
        );
        void qc.invalidateQueries({ queryKey: ["tokens", gameId, pageId] });
        return;
      }
      const fallback = await supabase
        .from("tokens")
        .insert({
          game_id: gameId,
          page_id: pageId,
          character_kind: p.kind,
          character_id: p.id,
          label: p.label,
          image_url: tokenImageUrl,
          owner_id: p.ownerId || userId,
          size: gridSettings.size,
          layer: "tokens",
          x,
          y,
        })
        .select("*")
        .single();
      if (fallback.error) {
        removeOptimistic();
        toast.error("Não foi possível criar o token", {
          description: `${error.message}. ${fallback.error.message}`,
          action: {
            label: "Tentar novamente",
            onClick: () => {
              void placeCharacterToken(p, x, y);
            },
          },
        });
        return;
      }
      const confirmedToken = fallback.data as Token;
      qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) => {
        const current = old ?? [];
        const withoutConfirmed = current.filter(
          (token) => token.id !== optimisticId && token.id !== confirmedToken.id,
        );
        return [...withoutConfirmed, confirmedToken];
      });
    }
  }

  const pointToRelRef = useRef(pointToRel);
  pointToRelRef.current = pointToRel;
  const placeCharacterTokenRef = useRef(placeCharacterToken);
  placeCharacterTokenRef.current = placeCharacterToken;

  useEffect(() => {
    function onPointerDrop(e: Event) {
      const detail = (e as CustomEvent).detail as
        | { payload?: DragCharacterPayload; clientX?: number; clientY?: number }
        | undefined;
      if (e.defaultPrevented) return;
      if (
        !detail?.payload ||
        typeof detail.clientX !== "number" ||
        typeof detail.clientY !== "number"
      )
        return;
      const handledBySheet = document
        .elementsFromPoint(detail.clientX, detail.clientY)
        .some(
          (el) =>
            el instanceof HTMLElement &&
            (!!el.closest('[data-trainer-sheet-drop-target="true"]') ||
              !!el.closest('[data-pokemon-pc-drop-target="true"]') ||
              !!el.closest('[data-digirole-roster-drop-target="true"]')),
        );
      if (handledBySheet) return;
      const rect = (innerRef.current ?? boardRef.current)?.getBoundingClientRect();
      if (!rect) return;
      const inside =
        detail.clientX >= rect.left &&
        detail.clientX <= rect.right &&
        detail.clientY >= rect.top &&
        detail.clientY <= rect.bottom;
      if (!inside) return;
      const { x, y } = pointToRelRef.current(detail.clientX, detail.clientY);
      void placeCharacterTokenRef.current(detail.payload, x, y);
    }
    window.addEventListener(CHARACTER_POINTER_DROP_EVENT, onPointerDrop);
    return () => window.removeEventListener(CHARACTER_POINTER_DROP_EVENT, onPointerDrop);
  }, []);

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    if (!pageId) {
      toast.error("Nenhuma página ativa");
      return;
    }
    const imageFile = Array.from(e.dataTransfer.files ?? []).find((file) =>
      file.type.startsWith("image/"),
    );
    if (imageFile) {
      if (!isNarrator || mode !== "background") {
        toast.error("Para soltar uma imagem no mapa, use o modo Backgrounds como narrador.");
        return;
      }
      if (imageFile.size > 5_000_000) {
        toast.error("Imagem muito grande (>5MB)");
        return;
      }
      try {
        const assetRef = await uploadGameAsset(imageFile, "map-backgrounds", {
          maxDimension: 3072,
          quality: 0.86,
        });
        await addBackground(assetRef);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Não foi possível enviar a imagem.");
      }
      return;
    }
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (uri && /^https?:\/\//i.test(uri.trim()) && mode === "background") {
      await addBackground(uri.trim());
      return;
    }
    const raw = e.dataTransfer.getData(DRAG_MIME);
    const { x, y } = pointToRel(e.clientX, e.clientY);
    if (raw) {
      const p = JSON.parse(raw) as DragCharacterPayload;
      await placeCharacterToken(p, x, y);
      return;
    }
    if (dragId) {
      const t = tokens.find((tk) => tk.id === dragId);
      if (!t) return;
      qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) =>
        (old ?? []).map((tk) => (tk.id === dragId ? { ...tk, x, y } : tk)),
      );
      const { error } = await supabase.from("tokens").update({ x, y }).eq("id", dragId);
      if (error) toast.error(error.message);
      setDragId(null);
    }
  }

  async function removeToken(id: string) {
    const { error } = await supabase.from("tokens").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    qc.setQueryData<Token[]>(["tokens", gameId, pageId], (current) => (current ?? []).filter((token) => token.id !== id));
    setSelectedTokenId((current) => current === id ? null : current);
  }

  function onTokenPointerDown(e: React.PointerEvent, t: Token, canMove: boolean) {
    if (!canMove || mode !== "select") return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedTokenId(t.id);
    const startX = e.clientX;
    const startY = e.clientY;
    let didDrag = false;
    const move = (ev: PointerEvent) => {
      if (!didDrag && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      if (!didDrag) {
        didDrag = true;
        setDragId(t.id);
      }
      const { x, y } = pointToRel(ev.clientX, ev.clientY);
      qc.setQueryData<Token[]>(["tokens", gameId, pageId], (old) =>
        (old ?? []).map((tk) => (tk.id === t.id ? { ...tk, x, y } : tk)),
      );
    };
    const up = async (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDragId(null);
      if (!didDrag) return;
      const { x, y } = pointToRel(ev.clientX, ev.clientY);
      const { error } = await supabase.from("tokens").update({ x, y }).eq("id", t.id);
      if (error) toast.error(error.message);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  async function toggleTokenLayer(id: string, current: "tokens" | "gm") {
    const next = current === "gm" ? "tokens" : "gm";
    const { error } = await (supabase
      .from("tokens")
      .update({ layer: next } as never)
      .eq("id", id) as unknown as Promise<{ error: { message: string } | null }>);
    if (error) toast.error(error.message);
  }

  // Ruler computed distance
  const rulerInfo = useMemo(() => {
    if (!ruler) return null;
    const rect = (innerRef.current ?? boardRef.current)?.getBoundingClientRect();
    if (!rect) return null;
    const dx = (ruler.bx - ruler.ax) * rect.width;
    const dy = (ruler.by - ruler.ay) * rect.height;
    const distPx = Math.hypot(dx, dy);
    const cells = distPx / Math.max(1, gridSettings.size);
    const meters = cells * gridSettings.unitMeters;
    return { distPx, cells, meters };
  }, [ruler, gridSettings.size, gridSettings.unitMeters]);
  const selectedWall = walls.find((w) => w.id === selectedWallId) ?? null;
  const viewportGridSize = Math.max(4, gridSettings.size * zoom);
  const viewportGridOffsetX = (((pan.x + (viewportSize.width - sceneWidth * zoom) / 2) % viewportGridSize) + viewportGridSize) % viewportGridSize;
  const viewportGridOffsetY = (((pan.y + (viewportSize.height - sceneHeight * zoom) / 2) % viewportGridSize) + viewportGridSize) % viewportGridSize;

  return (
    <>
      <div className="flex h-full w-full items-center justify-center">
        <div
          ref={boardRef}
          onTouchStart={touchNavigation.onTouchStart}
          onTouchMove={touchNavigation.onTouchMove}
          onTouchEnd={touchNavigation.onTouchEnd}
          onTouchCancel={touchNavigation.onTouchCancel}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }}
          onDrop={onDrop}
          onWheel={onWheel}
          onContextMenu={onContextMenu}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMoveBoard}
          onMouseUp={onMouseUpBoard}
          className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-muted"
          style={{
            touchAction: "none",
            cursor: touchNavigation.panning ? "grabbing" :
              mode === "ruler" || mode === "draw" || mode === "fog" || mode === "walls"
                ? "crosshair"
                : undefined,
          }}
        >
          {topLeftSlot && (
            <div className="absolute right-3 top-3 z-30 flex items-center gap-2">{topLeftSlot}</div>
          )}

          {gridSettings.enabled && (
            <div
              className="pointer-events-none absolute inset-0 z-[1]"
              style={{
                opacity: Math.max(0, Math.min(1, gridSettings.opacity / 100)),
                backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${Math.max(0, viewportGridSize - 1)}px, ${gridSettings.color} ${Math.max(0, viewportGridSize - 1)}px, ${gridSettings.color} ${viewportGridSize}px), repeating-linear-gradient(to bottom, transparent 0, transparent ${Math.max(0, viewportGridSize - 1)}px, ${gridSettings.color} ${Math.max(0, viewportGridSize - 1)}px, ${gridSettings.color} ${viewportGridSize}px)`,
                backgroundPosition: `${viewportGridOffsetX}px ${viewportGridOffsetY}px`,
              }}
            />
          )}

          <MapToolbar
            mode={mode}
            setMode={setMode}
            drawTool={drawTool}
            setDrawTool={setDrawTool}
            drawColor={drawColor}
            setDrawColor={setDrawColor}
            drawWidth={drawWidth}
            setDrawWidth={setDrawWidth}
            drawLayer={drawLayer}
            setDrawLayer={setDrawLayer}
            isNarrator={isNarrator}
            showGMLayer={showGMLayer}
            setShowGMLayer={setShowGMLayer}
            showBackgrounds={showBackgrounds}
            setShowBackgrounds={setShowBackgrounds}
            showTokens={showTokens}
            setShowTokens={setShowTokens}
            onClearMine={clearMyDrawings}
            isMobile={isMobile}
            visibility={visibility}
            fogTool={fogTool}
            setFogTool={setFogTool}
            wallTool={wallTool}
            setWallTool={setWallTool}
            selectedWall={selectedWall}
            onUpdateWall={updateWall}
            onDeleteWall={deleteWall}
            onClearFog={clearFog}
            onRevealAll={revealAll}
            onClearWalls={clearWalls}
            onToggleFog={(v) => toggleGameFlag("fog_enabled", v)}
            onToggleLighting={(v) => toggleGameFlag("dynamic_lighting", v)}
            visEnabled={visEnabled}
            setVisEnabled={setVisEnabled}
            onAddBackground={addBackground}
            onDeleteSelectedBg={
              selectedBgId ? () => void deleteBackground(selectedBgId) : undefined
            }
            onSendBgBack={selectedBgId ? () => void reorderBg(selectedBgId, "back") : undefined}
            onBringBgFront={selectedBgId ? () => void reorderBg(selectedBgId, "front") : undefined}
            selectedBgId={selectedBgId}
            pageSwitcherSlot={
              <PageSwitcher
                gameId={gameId}
                userId={userId}
                viewingPageId={viewingPageId}
                activePageId={activePageId}
                isNarrator={isNarrator}
                onView={(id) => setViewingPageId(id)}
                embedded
              />
            }
            toolbarSlot={toolbarSlot}
            collapsedToolbarSlot={collapsedToolbarSlot}
          />

          <div
            ref={innerRef}
            className="absolute origin-center"
            style={{
              width: isMobile ? sceneWidth : "100%",
              height: isMobile ? sceneHeight : "100%",
              left: isMobile ? "calc(50% - 640px)" : 0,
              top: isMobile ? "calc(50% - 360px)" : 0,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              ...(resolvedBackgroundUrl
                ? {
                    backgroundImage: `url(${resolvedBackgroundUrl})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : {}),
            }}
          >
            {mapPings.map((ping) => (
              <div
                key={ping.id}
                className="pointer-events-none absolute z-[35] -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${ping.x * 100}%`, top: `${ping.y * 100}%` }}
              >
                <span className="map-ping-wave absolute -left-12 -top-12 h-24 w-24 rounded-full border-2 border-primary bg-primary/10 shadow-[0_0_30px_rgba(239,68,68,0.45)]" />
                <span className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full bg-primary shadow-[0_0_18px_rgba(239,68,68,0.9)]" />
              </div>
            ))}

            {/* Multi-image background layer */}
            {showBackgrounds &&
              mapBgs.map((bg) => {
                const isSel = selectedBgId === bg.id;
                const editable = isNarrator && mode === "background";
                const cropX = bg.crop_x ?? 0;
                const cropY = bg.crop_y ?? 0;
                const cropW = bg.crop_w ?? 1;
                const cropH = bg.crop_h ?? 1;
                return (
                  <div
                    key={bg.id}
                    className={`absolute ${editable ? "cursor-move" : "pointer-events-none"} ${isSel ? "outline-2 outline-amber-400 outline-dashed" : ""}`}
                    style={{
                      left: `${bg.x * 100}%`,
                      top: `${bg.y * 100}%`,
                      width: `${bg.width * 100}%`,
                      height: `${bg.height * 100}%`,
                      transform: `rotate(${bg.rotation}deg)`,
                      transformOrigin: "center center",
                      zIndex: 0,
                    }}
                    onMouseDown={(e) => {
                      if (!editable) return;
                      e.stopPropagation();
                      setSelectedBgId(bg.id);
                      bgDragRef.current = {
                        id: bg.id,
                        kind: "move",
                        sx: e.clientX,
                        sy: e.clientY,
                        ox: bg.x,
                        oy: bg.y,
                      };
                    }}
                  >
                    <div className="pointer-events-none relative h-full w-full overflow-hidden">
                      <GameAssetImage
                        src={bg.image_url}
                        alt=""
                        draggable={false}
                        className="absolute select-none"
                        style={{
                          left: `${-(cropX / cropW) * 100}%`,
                          top: `${-(cropY / cropH) * 100}%`,
                          width: `${100 / cropW}%`,
                          height: `${100 / cropH}%`,
                          objectFit: "fill",
                        }}
                      />
                    </div>
                    {editable && isSel && (
                      <>
                        {/* resize handle (bottom-right) */}
                        <div
                          className="absolute -bottom-2 -right-2 h-4 w-4 cursor-se-resize rounded-sm border-2 border-amber-400 bg-background shadow"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            bgDragRef.current = {
                              id: bg.id,
                              kind: "resize",
                              sx: e.clientX,
                              sy: e.clientY,
                              ow: bg.width,
                              oh: bg.height,
                            };
                          }}
                        />
                        {/* rotate handle (top) */}
                        <div
                          className="absolute -top-8 left-1/2 -translate-x-1/2 cursor-grab rounded-full border-2 border-amber-400 bg-background p-1 shadow"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            const target = (
                              e.currentTarget as HTMLElement
                            ).parentElement!.getBoundingClientRect();
                            const cx = target.left + target.width / 2;
                            const cy = target.top + target.height / 2;
                            const startAngle =
                              (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
                            bgDragRef.current = {
                              id: bg.id,
                              kind: "rotate",
                              cx,
                              cy,
                              startAngle,
                              baseRotation: bg.rotation,
                            };
                          }}
                        >
                          <RotateCw className="h-3 w-3" />
                        </div>
                      </>
                    )}
                  </div>
                );
              })}

            {/* Drawings SVG layer */}
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
            >
              {visibleDrawings.map((d) =>
                renderDrawing(d, false, isNarrator, userId, deleteDrawing),
              )}
              {drawingShape && renderDrawing(drawingShape, true, isNarrator, userId, deleteDrawing)}
            </svg>

            {/* Walls layer — visible to narrator only */}
            {isNarrator && (walls.length > 0 || (wallStart && wallCursor)) && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
              >
                {walls.map((w) => {
                  const kind = w.kind ?? "wall";
                  const selected = selectedWallId === w.id;
                  const mx = ((w.x1 + w.x2) / 2) * 1000;
                  const my = ((w.y1 + w.y2) / 2) * 1000;
                  const color =
                    kind === "door"
                      ? "#f59e0b"
                      : kind === "window"
                        ? "#38bdf8"
                        : w.blocks_light === false
                          ? "#a78bfa"
                          : "#ef4444";
                  return (
                    <g key={w.id}>
                      <line
                        x1={w.x1 * 1000}
                        y1={w.y1 * 1000}
                        x2={w.x2 * 1000}
                        y2={w.y2 * 1000}
                        stroke={color}
                        strokeWidth={selected ? 5 : 3}
                        strokeDasharray={w.is_open ? "2 8" : kind === "wall" ? "4 3" : "8 4"}
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        opacity={w.is_open ? 0.45 : 0.9}
                      />
                      {mode === "walls" && (
                        <g
                          style={{ cursor: "pointer", pointerEvents: "auto" }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedWallId(w.id);
                            if (kind !== "wall" && wallTool !== "select") void toggleDoor(w);
                          }}
                        >
                          <circle
                            cx={mx}
                            cy={my}
                            r={kind === "wall" ? 8 : 12}
                            fill={selected ? "#fbbf24" : color}
                          />
                          {kind === "wall" ? (
                            <text
                              x={mx}
                              y={my + 4}
                              fontSize={11}
                              textAnchor="middle"
                              fill="white"
                              fontWeight="bold"
                            >
                              {selected ? "✓" : "•"}
                            </text>
                          ) : (
                            <foreignObject x={mx - 8} y={my - 8} width={16} height={16}>
                              <div className="flex h-4 w-4 items-center justify-center text-white">
                                {w.is_open ? (
                                  <DoorOpen className="h-3.5 w-3.5" />
                                ) : (
                                  <DoorClosed className="h-3.5 w-3.5" />
                                )}
                              </div>
                            </foreignObject>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}
                {wallStart && wallCursor && (
                  <line
                    x1={wallStart.x * 1000}
                    y1={wallStart.y * 1000}
                    x2={wallCursor.x * 1000}
                    y2={wallCursor.y * 1000}
                    stroke="#fbbf24"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
            )}

            {/* Fog of War + Dynamic Lighting */}
            {fogActive && visEnabled && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
              >
                <defs>
                  <mask
                    id={`fog-mask-${gameId}`}
                    maskUnits="userSpaceOnUse"
                    x={FOG_SVG_MIN}
                    y={FOG_SVG_MIN}
                    width={FOG_SVG_SIZE}
                    height={FOG_SVG_SIZE}
                  >
                    {/* Start fully covered */}
                    <rect
                      x={FOG_SVG_MIN}
                      y={FOG_SVG_MIN}
                      width={FOG_SVG_SIZE}
                      height={FOG_SVG_SIZE}
                      fill="white"
                    />
                    {/* Subtract revealed regions (manual fog) */}
                    {visibility.fogEnabled &&
                      fogRegions
                        .filter((r) => r.revealed)
                        .map((r) => (
                          <rect
                            key={r.id}
                            x={r.x * 1000}
                            y={r.y * 1000}
                            width={r.w * 1000}
                            height={r.h * 1000}
                            fill="black"
                          />
                        ))}
                    {/* Subtract vision polygons */}
                    {visibilityPolygons.map((d, i) => (
                      <path key={`vis-${i}`} d={d} fill="black" />
                    ))}
                    {/* Subtract light polygons (light reveals what is lit) */}
                    {lightPolygons.map((l, i) => (
                      <path key={`lit-${i}`} d={l.path} fill="black" />
                    ))}
                    {savedExploredPaths.map((d, i) => (
                      <path key={`memory-${i}`} d={d} fill="black" />
                    ))}
                    {/* Re-cover hidden regions on top */}
                    {visibility.fogEnabled &&
                      fogRegions
                        .filter((r) => !r.revealed)
                        .map((r) => (
                          <rect
                            key={r.id}
                            x={r.x * 1000}
                            y={r.y * 1000}
                            width={r.w * 1000}
                            height={r.h * 1000}
                            fill="white"
                          />
                        ))}
                  </mask>
                  <mask
                    id={`fog-memory-mask-${gameId}`}
                    maskUnits="userSpaceOnUse"
                    x={FOG_SVG_MIN}
                    y={FOG_SVG_MIN}
                    width={FOG_SVG_SIZE}
                    height={FOG_SVG_SIZE}
                  >
                    <rect
                      x={FOG_SVG_MIN}
                      y={FOG_SVG_MIN}
                      width={FOG_SVG_SIZE}
                      height={FOG_SVG_SIZE}
                      fill="black"
                    />
                    {savedExploredPaths.map((d, i) => (
                      <path key={`memory-soft-${i}`} d={d} fill="white" />
                    ))}
                  </mask>
                </defs>
                {savedExploredPaths.length > 0 && !isNarrator && (
                  <rect
                    x={FOG_SVG_MIN}
                    y={FOG_SVG_MIN}
                    width={FOG_SVG_SIZE}
                    height={FOG_SVG_SIZE}
                    fill="#000000"
                    opacity={0.28}
                    mask={`url(#fog-memory-mask-${gameId})`}
                  />
                )}
                {(() => {
                  const playerDark = visibility.fogEnabled
                    ? 1
                    : Math.max(darknessLevel, visibility.dynamicLighting ? 0.85 : 0);
                  const op = isNarrator ? Math.min(0.5, playerDark) : playerDark;
                  return (
                    <rect
                      x={FOG_SVG_MIN}
                      y={FOG_SVG_MIN}
                      width={FOG_SVG_SIZE}
                      height={FOG_SVG_SIZE}
                      fill="#000000"
                      opacity={op}
                      mask={`url(#fog-mask-${gameId})`}
                    />
                  );
                })()}
                {/* Colored light tint inside light polygons */}
                {lightPolygons.length > 0 && (
                  <g style={{ mixBlendMode: "screen" }}>
                    <defs>
                      {lightPolygons.map((l, i) => (
                        <radialGradient
                          key={`lg-${i}`}
                          id={`light-grad-${gameId}-${i}`}
                          cx={l.cx}
                          cy={l.cy}
                          r={l.r}
                          gradientUnits="userSpaceOnUse"
                        >
                          <stop offset="0%" stopColor={l.color} stopOpacity={0.55} />
                          <stop
                            offset={`${Math.round(l.bright * 100)}%`}
                            stopColor={l.color}
                            stopOpacity={0.4}
                          />
                          <stop offset="100%" stopColor={l.color} stopOpacity={0} />
                        </radialGradient>
                      ))}
                    </defs>
                    {lightPolygons.map((l, i) => (
                      <path key={`lf-${i}`} d={l.path} fill={`url(#light-grad-${gameId}-${i})`} />
                    ))}
                  </g>
                )}
                {/* Live fog rectangle preview */}
                {isNarrator &&
                  mode === "fog" &&
                  fogRect &&
                  (() => {
                    const x = Math.min(fogRect.ax, fogRect.bx) * 1000;
                    const y = Math.min(fogRect.ay, fogRect.by) * 1000;
                    const w = Math.abs(fogRect.bx - fogRect.ax) * 1000;
                    const h = Math.abs(fogRect.by - fogRect.ay) * 1000;
                    return (
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill={
                          fogTool === "reveal" ? "rgba(34,197,94,0.25)" : "rgba(239,68,68,0.25)"
                        }
                        stroke={fogTool === "reveal" ? "#22c55e" : "#ef4444"}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })()}
              </svg>
            )}

            {/* Ruler overlay */}
            {ruler && rulerInfo && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
              >
                <line
                  x1={ruler.ax * 1000}
                  y1={ruler.ay * 1000}
                  x2={ruler.bx * 1000}
                  y2={ruler.by * 1000}
                  stroke="#fbbf24"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={ruler.ax * 1000}
                  cy={ruler.ay * 1000}
                  r={5}
                  fill="#fbbf24"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={ruler.bx * 1000}
                  cy={ruler.by * 1000}
                  r={5}
                  fill="#fbbf24"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {ruler && rulerInfo && (
              <div
                className="pointer-events-none absolute z-20 rounded bg-black/80 px-2 py-1 text-[11px] font-bold text-amber-300 shadow"
                style={{
                  left: `${((ruler.ax + ruler.bx) / 2) * 100}%`,
                  top: `${((ruler.ay + ruler.by) / 2) * 100}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                {rulerInfo.cells.toFixed(1)} células · {rulerInfo.meters.toFixed(1)}{" "}
                {gridSettings.unitLabel}
              </div>
            )}

            {(!isNarrator || showTokens) &&
              tokens.map((t) => {
                const storedSize = Number(t.size);
                const stableSize = Number.isFinite(storedSize)
                  ? Math.max(24, Math.min(240, storedSize))
                  : gridSettings.size;
                const renderedSize = localSize[t.id] ?? stableSize;
                const canMove = isNarrator || canActAsOwner(t);
                const isSelected = selectedTokenId === t.id;
                const isHover = hoverTokenId === t.id;
                const showStats = isSelected || isHover;
                const onGmLayer = (t.layer ?? "tokens") === "gm";
                const isHandout = t.style === "handout";
                const isPokemonSprite =
                  (t.character_kind === "pokemon" || t.character_kind === "digirole_digimon") &&
                  !isHandout;
                return (
                  <div
                    key={t.id}
                    data-map-token
                    onPointerDown={(e) => onTokenPointerDown(e, t, canMove)}
                    onMouseEnter={() => setHoverTokenId(t.id)}
                    onMouseLeave={() => setHoverTokenId((cur) => (cur === t.id ? null : cur))}
                    onClick={(e) => {
                      if (mode !== "select") return;
                      e.stopPropagation();
                      setSelectedTokenId(t.id);
                    }}
                    className="group absolute -translate-x-1/2 -translate-y-1/2 select-none"
                    style={{
                      left: `${t.x * 100}%`,
                      top: `${t.y * 100}%`,
                      width: renderedSize,
                      height: renderedSize,
                      cursor: mode !== "select" ? "inherit" : canMove ? "grab" : "pointer",
                      zIndex: isSelected || isHover ? 20 : 1,
                      opacity: onGmLayer ? 0.7 : 1,
                      touchAction: canMove && mode === "select" ? "none" : undefined,
                      transition:
                        dragId === t.id || resizeTokenId === t.id
                          ? "none"
                          : "left 200ms ease, top 200ms ease",
                    }}
                    title={t.label}
                  >
                    {/* Auras (rendered behind the avatar, sized in grid cells) */}
                    {!isHandout &&
                      [
                        { r: t.aura1_radius ?? 0, c: t.aura1_color ?? "#22c55e" },
                        { r: t.aura2_radius ?? 0, c: t.aura2_color ?? "#3b82f6" },
                      ].map((a, i) =>
                        a.r > 0 ? (
                          <div
                            key={`aura-${i}`}
                            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                            style={{
                              width: a.r * gridSettings.size * 2,
                              height: a.r * gridSettings.size * 2,
                              backgroundColor: a.c,
                              opacity: 0.18,
                              border: `2px solid ${a.c}`,
                              zIndex: -1,
                            }}
                          />
                        ) : null,
                      )}
                    {!isHandout && showStats && canMove && (
                      <div
                        className="absolute left-1/2 -top-2 -translate-x-1/2 -translate-y-full"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <TokenStatsBar
                          kind={t.character_kind}
                          id={t.character_id}
                          gameId={gameId}
                          editable={canMove}
                          expanded={isSelected}
                        />
                      </div>
                    )}
                    {/* Custom bar (always visible above token when configured) */}
                    {t.bar_label && t.bar_max && t.bar_max > 0 && (
                      <div className="pointer-events-none absolute left-1/2 -top-3 -translate-x-1/2 -translate-y-full flex flex-col items-center gap-0.5">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted/70 ring-1 ring-background/80">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(0, Math.min(100, ((t.bar_value ?? 0) / t.bar_max) * 100))}%`,
                              backgroundColor: t.bar_color ?? "#f59e0b",
                            }}
                          />
                        </div>
                        <span className="rounded bg-background/80 px-1 text-[8px] font-bold uppercase tracking-wider text-foreground/80">
                          {t.bar_label}
                        </span>
                      </div>
                    )}
                    <div
                      className={`relative flex h-full w-full items-center justify-center ${
                        isHandout
                          ? ""
                          : isPokemonSprite
                            ? isSelected
                              ? "drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]"
                              : onGmLayer
                                ? "drop-shadow-[0_0_5px_rgba(168,85,247,0.9)]"
                                : ""
                            : `rounded-full border-2 ${isSelected ? "border-amber-400 ring-2 ring-amber-400/50" : onGmLayer ? "border-purple-500 ring-2 ring-purple-500/40 border-dashed" : "border-primary ring-2 ring-background"} bg-card shadow-md`
                      }`}
                    >
                      <TokenAvatar
                        kind={t.character_kind}
                        id={t.character_id}
                        fallbackImage={t.image_url ?? null}
                        label={t.label}
                        variant={isHandout ? "handout" : "token"}
                        gameId={gameId}
                        character={tokenVisuals.get(`${t.character_kind}:${t.character_id}`)}
                      />
                      {!isHandout && (
                        <TokenStatusBadges
                          kind={t.character_kind}
                          id={t.character_id}
                          character={tokenVisuals.get(`${t.character_kind}:${t.character_id}`)}
                          status={t.status_conditions}
                        />
                      )}
                      {t.tint_color && !isPokemonSprite && (
                        <div
                          className="pointer-events-none absolute inset-0 rounded-full"
                          style={{
                            backgroundColor: t.tint_color,
                            opacity: 0.45,
                            mixBlendMode: "multiply",
                          }}
                        />
                      )}
                      {onGmLayer && isNarrator && (
                        <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded bg-purple-600 px-1.5 py-0.5 text-[8px] font-bold uppercase text-white shadow">
                          GM
                        </span>
                      )}
                      {canMove && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            removeToken(t.id);
                          }}
                          className="absolute -right-1 -top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow group-hover:flex"
                          onPointerDown={(event) => event.stopPropagation()}
                          aria-label="Remove token"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                      {canMove && isSelected && (
                        <button type="button"
                          onPointerDown={(event) => beginTokenResize(event, t.id, renderedSize)}
                          onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}
                          className={`absolute -bottom-2 -right-2 flex items-center justify-center rounded-full touch-none ${isMobile ? "h-8 w-8" : "h-6 w-6 cursor-se-resize"}`}
                          aria-label="Redimensionar token"
                          title={isMobile ? "Segure: para cima aumenta, para baixo diminui" : "Clique e arraste para redimensionar"}>
                          <span className="h-4 w-4 rounded-full border-2 border-amber-400 bg-background shadow" />
                        </button>
                      )}
                    </div>
                    <div className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-semibold shadow">
                      {t.label}
                    </div>
                    {isSelected && canMove && onRoll && mode === "select" && (
                      <div
                        data-token-action-bar
                        className="absolute left-1/2 top-full mt-6 -translate-x-1/2"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <TokenActionBar
                          isNarrator={isNarrator}
                          kind={t.character_kind}
                          id={t.character_id}
                          tokenId={t.id}
                          label={t.label}
                          gameId={gameId}
                          userId={userId}
                          onRoll={onRoll}
                          onClose={() => setSelectedTokenId(null)}
                          onOpenSheet={() =>
                            onOpenSheet?.(t.character_kind, t.character_id, t.label)
                          }
                          showInitiative={!!narratorId && t.owner_id !== narratorId}
                          extra={
                            <>
                              {isMobile && <button type="button" onClick={() => void removeToken(t.id)}
                                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-destructive/40 bg-background px-2 text-xs font-semibold text-destructive">
                                <X className="h-3 w-3" />Excluir token
                              </button>}
                            {isNarrator ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleTokenLayer(t.id, (t.layer ?? "tokens") as "tokens" | "gm")
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:bg-accent"
                                  title="Mover entre camada visível e GM"
                                >
                                  {onGmLayer ? (
                                    <Eye className="h-3 w-3" />
                                  ) : (
                                    <EyeOff className="h-3 w-3" />
                                  )}
                                  {onGmLayer ? "Tornar visível" : "Mover para GM"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightToken({
                                      id: t.id,
                                      label: t.label,
                                      light_enabled: !!t.light_enabled,
                                      light_radius_bright: t.light_radius_bright ?? 0,
                                      light_radius_dim: t.light_radius_dim ?? 0,
                                      light_color: t.light_color ?? "#ffd27a",
                                      light_angle: t.light_angle ?? 360,
                                      light_direction: t.light_direction ?? 0,
                                      vision_radius: t.vision_radius ?? 0,
                                    })
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:bg-accent"
                                  title="Visão e luz emitida"
                                >
                                  <Lightbulb className="h-3 w-3" />
                                  Visão/Luz
                                  {(t.vision_radius ?? 0) > 0 && (
                                    <span className="opacity-60">·{t.vision_radius}</span>
                                  )}
                                  {t.light_enabled && <span className="opacity-60">·☼</span>}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAppearanceToken({
                                      id: t.id,
                                      label: t.label,
                                      aura1_radius: t.aura1_radius,
                                      aura1_color: t.aura1_color,
                                      aura2_radius: t.aura2_radius,
                                      aura2_color: t.aura2_color,
                                      tint_color: t.tint_color,
                                      bar_label: t.bar_label,
                                      bar_value: t.bar_value,
                                      bar_max: t.bar_max,
                                      bar_color: t.bar_color,
                                    })
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:bg-accent"
                                  title="Auras, tinting e barra customizada"
                                >
                                  <Palette className="h-3 w-3" />
                                  Aparência
                                </button>
                              </>
                            ) : null}
                            </>
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      </div>
      <TokenAppearanceDialog
        token={appearanceToken}
        open={!!appearanceToken}
        onOpenChange={(v) => {
          if (!v) setAppearanceToken(null);
        }}
      />
      <TokenLightDialog
        init={lightToken}
        open={!!lightToken}
        onOpenChange={(v) => {
          if (!v) setLightToken(null);
        }}
      />
    </>
  );
}

function renderDrawing(
  d: Drawing,
  isPreview: boolean,
  isNarrator: boolean,
  userId: string,
  onDelete: (id: string) => void,
) {
  const sw = d.stroke_width;
  const stroke = d.stroke;
  const fill = d.fill ?? "none";
  const onGm = d.layer === "gm";
  const opacity = onGm ? 0.7 : 1;
  const dash = onGm ? "8 4" : undefined;
  const canDelete = !isPreview && (isNarrator || d.author_id === userId);
  const wrap = (children: React.ReactNode, cx: number, cy: number) => (
    <g key={d.id} opacity={opacity}>
      {children}
      {canDelete && (
        <g style={{ cursor: "pointer", pointerEvents: "auto" }} onClick={() => onDelete(d.id)}>
          <circle cx={cx} cy={cy} r={10} fill="hsl(0 84% 60%)" />
          <text x={cx} y={cy + 4} fontSize={12} textAnchor="middle" fill="white" fontWeight="bold">
            ×
          </text>
        </g>
      )}
    </g>
  );

  if (d.kind === "freehand") {
    const pts = d.geometry.points ?? [];
    if (pts.length === 0) return null;
    const path = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x * 1000} ${y * 1000}`).join(" ");
    const last = pts[pts.length - 1];
    return wrap(
      <path
        d={path}
        stroke={stroke}
        strokeWidth={sw}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
      />,
      last[0] * 1000,
      last[1] * 1000,
    );
  }
  if (d.kind === "rect") {
    const x = (d.geometry.x ?? 0) * 1000;
    const y = (d.geometry.y ?? 0) * 1000;
    const w = (d.geometry.w ?? 0) * 1000;
    const h = (d.geometry.h ?? 0) * 1000;
    return wrap(
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        stroke={stroke}
        strokeWidth={sw}
        fill={fill}
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
      />,
      x + w,
      y,
    );
  }
  if (d.kind === "circle") {
    const cx = (d.geometry.cx ?? 0) * 1000;
    const cy = (d.geometry.cy ?? 0) * 1000;
    const r = (d.geometry.r ?? 0) * 1000;
    return wrap(
      <circle
        cx={cx}
        cy={cy}
        r={r}
        stroke={stroke}
        strokeWidth={sw}
        fill={fill}
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
      />,
      cx + r,
      cy,
    );
  }
  if (d.kind === "line") {
    const x1 = (d.geometry.x1 ?? 0) * 1000;
    const y1 = (d.geometry.y1 ?? 0) * 1000;
    const x2 = (d.geometry.x2 ?? 0) * 1000;
    const y2 = (d.geometry.y2 ?? 0) * 1000;
    return wrap(
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={stroke}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
      />,
      x2,
      y2,
    );
  }
  if (d.kind === "text") {
    const x = (d.geometry.x ?? 0) * 1000;
    const y = (d.geometry.y ?? 0) * 1000;
    const fs = d.geometry.fontSize ?? 16;
    return wrap(
      <text x={x} y={y} fontSize={fs * 2} fill={stroke} fontWeight="bold" strokeDasharray={dash}>
        {d.text_content}
      </text>,
      x + 40,
      y - 12,
    );
  }
  return null;
}

function MapToolbar({
  mode,
  setMode,
  drawTool,
  setDrawTool,
  drawColor,
  setDrawColor,
  drawWidth,
  setDrawWidth,
  drawLayer,
  setDrawLayer,
  isNarrator,
  showGMLayer,
  setShowGMLayer,
  showBackgrounds,
  setShowBackgrounds,
  showTokens,
  setShowTokens,
  onClearMine,
  isMobile,
  visibility,
  fogTool,
  setFogTool,
  wallTool,
  setWallTool,
  selectedWall,
  onUpdateWall,
  onDeleteWall,
  onClearFog,
  onRevealAll,
  onClearWalls,
  onToggleFog,
  onToggleLighting,
  visEnabled,
  setVisEnabled,
  onAddBackground,
  onDeleteSelectedBg,
  onSendBgBack,
  onBringBgFront,
  selectedBgId,
  pageSwitcherSlot,
  toolbarSlot,
  collapsedToolbarSlot,
}: {
  mode: Mode;
  setMode: (m: Mode) => void;
  drawTool: DrawKind;
  setDrawTool: (k: DrawKind) => void;
  drawColor: string;
  setDrawColor: (c: string) => void;
  drawWidth: number;
  setDrawWidth: (n: number) => void;
  drawLayer: "drawing" | "gm";
  setDrawLayer: (l: "drawing" | "gm") => void;
  isNarrator: boolean;
  showGMLayer: boolean;
  setShowGMLayer: (b: boolean) => void;
  showBackgrounds: boolean;
  setShowBackgrounds: (b: boolean) => void;
  showTokens: boolean;
  setShowTokens: (b: boolean) => void;
  onClearMine: () => void;
  isMobile?: boolean;
  visibility: Visibility;
  fogTool: "reveal" | "hide";
  setFogTool: (t: "reveal" | "hide") => void;
  wallTool: WallTool;
  setWallTool: (t: WallTool) => void;
  selectedWall: Wall | null;
  onUpdateWall: (id: string, patch: Partial<Wall>) => void | Promise<void>;
  onDeleteWall: (id: string) => void | Promise<void>;
  onClearFog: () => void;
  onRevealAll: () => void;
  onClearWalls: () => void;
  onToggleFog: (v: boolean) => void;
  onToggleLighting: (v: boolean) => void;
  visEnabled: boolean;
  setVisEnabled: (b: boolean) => void;
  onAddBackground: (url: string, options?: BackgroundAddOptions) => void | Promise<void>;
  onDeleteSelectedBg?: () => void;
  onSendBgBack?: () => void;
  onBringBgFront?: () => void;
  selectedBgId: string | null;
  pageSwitcherSlot?: React.ReactNode;
  toolbarSlot?: React.ReactNode;
  collapsedToolbarSlot?: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(true);

  const modeIcon = (m: Mode) => {
    switch (m) {
      case "select":
        return <MousePointer2 className="h-3.5 w-3.5" />;
      case "ruler":
        return <Ruler className="h-3.5 w-3.5" />;
      case "draw":
        return <Pencil className="h-3.5 w-3.5" />;
      case "fog":
        return <CloudFog className="h-3.5 w-3.5" />;
      case "walls":
        return <Box className="h-3.5 w-3.5" />;
      case "background":
        return <ImageIcon className="h-3.5 w-3.5" />;
    }
  };

  return (
    <div
      data-map-toolbar
      className={`pointer-events-auto absolute left-3 top-3 z-30 flex max-w-[calc(100vw-1.5rem)] flex-col gap-1.5 rounded-lg border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur transition-all ${collapsed ? "w-10 items-center" : "w-72"}`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header / toggle */}
      <div
        className={`flex items-center ${collapsed ? "justify-center" : "justify-between"} gap-1 border-b border-border pb-1`}
      >
        {!collapsed && (
          <span className="px-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Ferramentas
          </span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? "Expandir ferramentas" : "Recolher ferramentas"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-accent"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {collapsed ? (
        <div className="flex flex-col items-center gap-1">
          {(
            [
              "select",
              "ruler",
              "draw",
              ...(isNarrator ? ["fog", "walls", "background"] : []),
            ] as Mode[]
          ).map((m) => (
            <ToolBtn key={m} active={mode === m} onClick={() => setMode(m)} title={modeTitle(m)}>
              {modeIcon(m)}
            </ToolBtn>
          ))}
          {collapsedToolbarSlot && (
            <div className="mt-0.5 flex w-full flex-col items-center gap-1 border-t border-border pt-1.5">
              {collapsedToolbarSlot}
            </div>
          )}
        </div>
      ) : (
        <>
          {(pageSwitcherSlot || toolbarSlot) && (
            <div className="flex flex-col gap-1.5 border-b border-border pb-1.5">
              {pageSwitcherSlot}
              {toolbarSlot}
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            <ToolBtn
              active={mode === "select"}
              onClick={() => setMode("select")}
              title="Selecionar (clique e arraste tokens)"
            >
              <MousePointer2 className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={mode === "ruler"}
              onClick={() => setMode("ruler")}
              title="Régua (medir distância)"
            >
              <Ruler className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn active={mode === "draw"} onClick={() => setMode("draw")} title="Desenhar">
              <Pencil className="h-3.5 w-3.5" />
            </ToolBtn>
            {isNarrator && (
              <>
                <ToolBtn
                  active={mode === "fog"}
                  onClick={() => setMode("fog")}
                  title="Fog of War (manual)"
                >
                  <CloudFog className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={mode === "walls"}
                  onClick={() => setMode("walls")}
                  title="Paredes (bloqueiam visão)"
                >
                  <Box className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={mode === "background"}
                  onClick={() => setMode("background")}
                  title="Backgrounds (mover/redimensionar/rotacionar imagens)"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                </ToolBtn>
              </>
            )}
          </div>
          {mode === "draw" && (
            <>
              <div className="flex flex-wrap gap-1 border-t border-border pt-1">
                <ToolBtn
                  active={drawTool === "freehand"}
                  onClick={() => setDrawTool("freehand")}
                  title="Caneta livre"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={drawTool === "rect"}
                  onClick={() => setDrawTool("rect")}
                  title="Retângulo"
                >
                  <Square className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={drawTool === "circle"}
                  onClick={() => setDrawTool("circle")}
                  title="Círculo"
                >
                  <CircleIcon className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={drawTool === "line"}
                  onClick={() => setDrawTool("line")}
                  title="Linha"
                >
                  <Minus className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={drawTool === "text"}
                  onClick={() => setDrawTool("text")}
                  title="Texto"
                >
                  <TypeIcon className="h-3.5 w-3.5" />
                </ToolBtn>
              </div>
              <div className="flex items-center gap-1 border-t border-border pt-1">
                <input
                  type="color"
                  value={drawColor}
                  onChange={(e) => setDrawColor(e.target.value)}
                  className="h-6 w-7 cursor-pointer rounded border border-border bg-transparent"
                  title="Cor"
                />
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={drawWidth}
                  onChange={(e) => setDrawWidth(Number(e.target.value))}
                  className="h-6 w-16"
                  title={`Espessura: ${drawWidth}`}
                />
              </div>
              {isNarrator && (
                <div className="flex flex-wrap gap-1 border-t border-border pt-1">
                  <ToolBtn
                    active={drawLayer === "drawing"}
                    onClick={() => setDrawLayer("drawing")}
                    title="Desenhar na camada visível"
                  >
                    Visível
                  </ToolBtn>
                  <ToolBtn
                    active={drawLayer === "gm"}
                    onClick={() => setDrawLayer("gm")}
                    title="Desenhar só para o narrador"
                  >
                    GM
                  </ToolBtn>
                </div>
              )}
            </>
          )}
          {mode === "fog" && isNarrator && (
            <div className="flex flex-col gap-1 border-t border-border pt-1">
              <div className="flex flex-wrap gap-1">
                <ToolBtn
                  active={fogTool === "reveal"}
                  onClick={() => setFogTool("reveal")}
                  title="Pincel: revelar área"
                >
                  Revelar
                </ToolBtn>
                <ToolBtn
                  active={fogTool === "hide"}
                  onClick={() => setFogTool("hide")}
                  title="Pincel: ocultar área"
                >
                  Ocultar
                </ToolBtn>
              </div>
              <div className="flex flex-wrap gap-1">
                <ToolBtn onClick={onRevealAll} title="Revelar mapa inteiro">
                  Tudo
                </ToolBtn>
                <ToolBtn onClick={onClearFog} title="Apagar toda a fog">
                  <Trash2 className="h-3.5 w-3.5" />
                </ToolBtn>
              </div>
            </div>
          )}
          {mode === "walls" && isNarrator && (
            <div className="flex flex-col gap-1 border-t border-border pt-1">
              <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Paredes & Fog
              </div>
              <div className="grid grid-cols-3 gap-1">
                <ToolBtn
                  active={wallTool === "select"}
                  onClick={() => setWallTool("select")}
                  title="Selecionar parede"
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={wallTool === "single"}
                  onClick={() => setWallTool("single")}
                  title="Parede unica: 2 cliques"
                >
                  Parede
                </ToolBtn>
                <ToolBtn
                  active={wallTool === "poly"}
                  onClick={() => setWallTool("poly")}
                  title="Linha continua. Enter fecha, Esc cancela"
                >
                  Poly
                </ToolBtn>
                <ToolBtn
                  active={wallTool === "vision"}
                  onClick={() => setWallTool("vision")}
                  title="Bloqueia visao, mas nao luz"
                >
                  Visao
                </ToolBtn>
                <ToolBtn
                  active={wallTool === "door"}
                  onClick={() => setWallTool("door")}
                  title="Porta abre/fecha ao clicar"
                >
                  <DoorClosed className="h-3.5 w-3.5" />
                </ToolBtn>
                <ToolBtn
                  active={wallTool === "window"}
                  onClick={() => setWallTool("window")}
                  title="Janela bloqueia visao, nao luz"
                >
                  <DoorOpen className="h-3.5 w-3.5" />
                </ToolBtn>
              </div>
              {selectedWall && (
                <div className="space-y-1 rounded border border-border bg-background/70 p-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase text-muted-foreground">
                    <span>{selectedWall.kind ?? "wall"}</span>
                    <button
                      type="button"
                      className="rounded p-1 hover:bg-accent"
                      onClick={() => onDeleteWall(selectedWall.id)}
                      title="Excluir parede"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <label className="flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={selectedWall.blocks_sight !== false}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, { blocks_sight: e.target.checked })
                      }
                    />
                    Bloqueia visao
                  </label>
                  <label className="flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={selectedWall.blocks_light !== false}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, { blocks_light: e.target.checked })
                      }
                    />
                    Bloqueia luz
                  </label>
                  {(selectedWall.kind === "door" || selectedWall.kind === "window") && (
                    <div className="flex flex-wrap gap-1">
                      <ToolBtn
                        active={!!selectedWall.is_open}
                        onClick={() =>
                          onUpdateWall(selectedWall.id, { is_open: !selectedWall.is_open })
                        }
                        title={selectedWall.is_open ? "Fechar" : "Abrir"}
                      >
                        {selectedWall.is_open ? (
                          <DoorOpen className="h-3.5 w-3.5" />
                        ) : (
                          <DoorClosed className="h-3.5 w-3.5" />
                        )}
                      </ToolBtn>
                      <ToolBtn
                        active={!!selectedWall.locked}
                        onClick={() =>
                          onUpdateWall(selectedWall.id, { locked: !selectedWall.locked })
                        }
                        title={selectedWall.locked ? "Destrancar" : "Trancar"}
                      >
                        {selectedWall.locked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5" />
                        )}
                      </ToolBtn>
                    </div>
                  )}
                </div>
              )}
              <ToolBtn onClick={onClearWalls} title="Apagar todas as paredes">
                <Trash2 className="h-3.5 w-3.5" />
              </ToolBtn>
            </div>
          )}
          {mode === "background" && isNarrator && (
            <div className="flex flex-col gap-1 border-t border-border pt-1">
              <p className="px-1 text-[10px] text-muted-foreground">
                Clique numa imagem para mover/redimensionar/rotacionar
              </p>
              <BgUrlAdd onAdd={onAddBackground} />
              {selectedBgId && (
                <div className="flex flex-wrap gap-1">
                  {onBringBgFront && (
                    <ToolBtn onClick={onBringBgFront} title="Trazer para frente">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </ToolBtn>
                  )}
                  {onSendBgBack && (
                    <ToolBtn onClick={onSendBgBack} title="Enviar para trás">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </ToolBtn>
                  )}
                  {onDeleteSelectedBg && (
                    <ToolBtn onClick={onDeleteSelectedBg} title="Excluir background selecionado">
                      <Trash2 className="h-3.5 w-3.5" />
                    </ToolBtn>
                  )}
                </div>
              )}
            </div>
          )}
          {isNarrator && (
            <div className="flex flex-wrap gap-1 border-t border-border pt-1">
              <ToolBtn
                active={visibility.fogEnabled}
                onClick={() => onToggleFog(!visibility.fogEnabled)}
                title={visibility.fogEnabled ? "Desativar Fog of War" : "Ativar Fog of War"}
              >
                <CloudFog className="h-3.5 w-3.5" />
              </ToolBtn>
              <ToolBtn
                active={visibility.dynamicLighting}
                onClick={() => onToggleLighting(!visibility.dynamicLighting)}
                title={
                  visibility.dynamicLighting ? "Desativar visão dinâmica" : "Ativar visão dinâmica"
                }
              >
                <Lightbulb className="h-3.5 w-3.5" />
              </ToolBtn>
              {(visibility.fogEnabled || visibility.dynamicLighting) && (
                <ToolBtn
                  active={!visEnabled}
                  onClick={() => setVisEnabled(!visEnabled)}
                  title={visEnabled ? "Esconder fog localmente (narrador)" : "Mostrar fog"}
                >
                  {visEnabled ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                </ToolBtn>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1 border-t border-border pt-1">
            {isNarrator && (
              <>
                <ToolBtn
                  active={!showGMLayer}
                  onClick={() => setShowGMLayer(!showGMLayer)}
                  title={showGMLayer ? "Esconder camada GM" : "Mostrar camada GM"}
                >
                  GM {showGMLayer ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </ToolBtn>
                <ToolBtn
                  active={!showBackgrounds}
                  onClick={() => setShowBackgrounds(!showBackgrounds)}
                  title={showBackgrounds ? "Esconder backgrounds" : "Mostrar backgrounds"}
                >
                  Bg{" "}
                  {showBackgrounds ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </ToolBtn>
                <ToolBtn
                  active={!showTokens}
                  onClick={() => setShowTokens(!showTokens)}
                  title={showTokens ? "Esconder tokens" : "Mostrar tokens"}
                >
                  Tk {showTokens ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </ToolBtn>
              </>
            )}
            <ToolBtn onClick={onClearMine} title="Apagar meus desenhos">
              <Eraser className="h-3.5 w-3.5" />
            </ToolBtn>
          </div>
        </>
      )}
    </div>
  );
}

function modeTitle(m: Mode) {
  switch (m) {
    case "select":
      return "Selecionar";
    case "ruler":
      return "Régua";
    case "draw":
      return "Desenhar";
    case "fog":
      return "Fog of War";
    case "walls":
      return "Paredes";
    case "background":
      return "Backgrounds";
  }
}

function ToolBtn({
  active,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`inline-flex h-7 min-w-[28px] items-center justify-center gap-1 rounded px-1.5 text-[11px] font-semibold transition ${active ? "bg-primary text-primary-foreground" : "bg-background hover:bg-accent"}`}
    >
      {children}
    </button>
  );
}

function BgUrlAdd({
  onAdd,
}: {
  onAdd: (url: string, options?: BackgroundAddOptions) => void | Promise<void>;
}) {
  const [url, setUrl] = useState("");
  const [cols, setCols] = useState(1);
  const [rows, setRows] = useState(1);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tileOptions = { cols, rows };
  async function submitUrl() {
    const u = url.trim();
    if (!u) return;
    await onAdd(u, tileOptions);
    setUrl("");
  }
  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem");
      return;
    }
    if (file.size > 5_000_000) {
      toast.error("Imagem muito grande (>5MB)");
      return;
    }
    try {
      const assetRef = await uploadGameAsset(file, "map-backgrounds", {
        maxDimension: 3072,
        quality: 0.86,
      });
      await onAdd(assetRef, tileOptions);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a imagem.");
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-1">
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="URL da imagem"
          className="h-7 flex-1 rounded border border-input bg-background px-2 text-[11px]"
        />
        <button
          type="button"
          onClick={() => void submitUrl()}
          className="inline-flex h-7 items-center justify-center rounded bg-primary px-2 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
          title="Adicionar"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
          Colunas
          <input
            type="number"
            min={1}
            max={12}
            value={cols}
            onChange={(e) => setCols(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
            className="h-7 w-full rounded border border-input bg-background px-2 text-[11px] text-foreground"
          />
        </label>
        <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
          Linhas
          <input
            type="number"
            min={1}
            max={12}
            value={rows}
            onChange={(e) => setRows(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
            className="h-7 w-full rounded border border-input bg-background px-2 text-[11px] text-foreground"
          />
        </label>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.currentTarget.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex h-7 items-center justify-center gap-1 rounded border border-border bg-background px-2 text-[11px] font-semibold hover:bg-accent"
      >
        <ImageIcon className="h-3.5 w-3.5" /> Enviar arquivo
      </button>
    </div>
  );
}
