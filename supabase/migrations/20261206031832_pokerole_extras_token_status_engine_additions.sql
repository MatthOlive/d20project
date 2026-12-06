ALTER TABLE public.trainers
  ADD COLUMN IF NOT EXISTS hp_extra integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS will_extra integer NOT NULL DEFAULT 0;

ALTER TABLE public.pokemon
  ADD COLUMN IF NOT EXISTS hp_extra integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS will_extra integer NOT NULL DEFAULT 0;

ALTER TABLE public.tokens
  ADD COLUMN IF NOT EXISTS status_conditions text[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.initialize_token_status_conditions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.character_kind = 'pokemon' THEN
    SELECT p.status INTO NEW.status_conditions
    FROM public.pokemon p
    WHERE p.id = NEW.character_id AND p.game_id = NEW.game_id;
  ELSIF NEW.character_kind = 'trainer' THEN
    SELECT t.status_conditions INTO NEW.status_conditions
    FROM public.trainers t
    WHERE t.id = NEW.character_id AND t.game_id = NEW.game_id;
  END IF;
  NEW.status_conditions := COALESCE(NEW.status_conditions, '{}'::text[]);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_character_status_to_tokens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kind text;
  v_status text[];
BEGIN
  IF TG_TABLE_NAME = 'pokemon' THEN
    v_kind := 'pokemon';
    v_status := COALESCE(NEW.status, '{}'::text[]);
  ELSE
    v_kind := 'trainer';
    v_status := COALESCE(NEW.status_conditions, '{}'::text[]);
  END IF;

  UPDATE public.tokens token
  SET status_conditions = v_status
  WHERE token.game_id = NEW.game_id
    AND token.character_kind = v_kind
    AND token.character_id = NEW.id
    AND token.status_conditions IS DISTINCT FROM v_status;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tokens_initialize_status_conditions ON public.tokens;
CREATE TRIGGER tokens_initialize_status_conditions
BEFORE INSERT ON public.tokens
FOR EACH ROW EXECUTE FUNCTION public.initialize_token_status_conditions();

DROP TRIGGER IF EXISTS pokemon_sync_status_to_tokens ON public.pokemon;
CREATE TRIGGER pokemon_sync_status_to_tokens
AFTER UPDATE OF status ON public.pokemon
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.sync_character_status_to_tokens();

DROP TRIGGER IF EXISTS trainers_sync_status_to_tokens ON public.trainers;
CREATE TRIGGER trainers_sync_status_to_tokens
AFTER UPDATE OF status_conditions ON public.trainers
FOR EACH ROW
WHEN (OLD.status_conditions IS DISTINCT FROM NEW.status_conditions)
EXECUTE FUNCTION public.sync_character_status_to_tokens();

UPDATE public.tokens token
SET status_conditions = pokemon.status
FROM public.pokemon
WHERE token.character_kind = 'pokemon'
  AND token.character_id = pokemon.id
  AND token.game_id = pokemon.game_id
  AND token.status_conditions IS DISTINCT FROM pokemon.status;

UPDATE public.tokens token
SET status_conditions = trainers.status_conditions
FROM public.trainers
WHERE token.character_kind = 'trainer'
  AND token.character_id = trainers.id
  AND token.game_id = trainers.game_id
  AND token.status_conditions IS DISTINCT FROM trainers.status_conditions;

REVOKE ALL ON FUNCTION public.initialize_token_status_conditions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_character_status_to_tokens() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.add_game_engine_participants(
  p_session_id uuid,
  p_expected_version bigint,
  p_participants jsonb,
  p_command_id text
)
RETURNS public.game_engine_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_session public.game_engine_sessions;
  v_state jsonb;
  v_current_index integer;
  v_participant jsonb;
  v_seen text[] := '{}';
  v_token_count integer := 0;
  v_merged jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '42501';
  END IF;
  IF p_command_id IS NULL OR length(p_command_id) > 100 THEN
    RAISE EXCEPTION 'Invalid command id' USING errcode = '22023';
  END IF;
  IF jsonb_typeof(p_participants) <> 'array'
     OR jsonb_array_length(p_participants) < 1
     OR jsonb_array_length(p_participants) > 50 THEN
    RAISE EXCEPTION 'Choose between 1 and 50 participants' USING errcode = '22023';
  END IF;

  SELECT * INTO v_session
  FROM public.game_engine_sessions
  WHERE id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Engine session not found' USING errcode = 'P0002';
  END IF;
  IF NOT public.is_game_narrator(v_session.game_id, v_user) THEN
    RAISE EXCEPTION 'Only the narrator may add participants' USING errcode = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.game_engine_events event
    WHERE event.session_id = v_session.id
      AND event.command = 'add_participants'
      AND event.payload ->> 'commandId' = p_command_id
  ) THEN
    RETURN v_session;
  END IF;

  IF p_expected_version IS NULL OR v_session.version <> p_expected_version THEN
    RAISE EXCEPTION 'Engine state changed; reload and try again' USING errcode = '40001';
  END IF;

  v_state := v_session.state;
  IF v_session.status <> 'running'
     OR v_state ->> 'phase' <> 'turns'
     OR v_session.page_id IS NULL
     OR jsonb_typeof(v_state -> 'participants') <> 'array' THEN
    RAISE EXCEPTION 'Participants can only be added during an active encounter on its map page'
      USING errcode = '55000';
  END IF;

  FOR v_participant IN SELECT value FROM jsonb_array_elements(p_participants)
  LOOP
    IF v_participant ->> 'id' IS NULL
       OR v_participant ->> 'id' <> v_participant ->> 'tokenId'
       OR v_participant ->> 'characterId' IS NULL
       OR v_participant ->> 'kind' IS NULL
       OR COALESCE(v_participant ->> 'initiative', '') !~ '^-?[0-9]+$'
       OR COALESCE(v_participant ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$' THEN
      RAISE EXCEPTION 'Invalid encounter participant' USING errcode = '22023';
    END IF;
    IF v_participant ->> 'id' = ANY(v_seen) THEN
      RAISE EXCEPTION 'Duplicate participant in request' USING errcode = '22023';
    END IF;
    v_seen := array_append(v_seen, v_participant ->> 'id');

    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_state -> 'participants') existing(value)
      WHERE existing.value ->> 'id' = v_participant ->> 'id'
    ) THEN
      RAISE EXCEPTION 'Participant is already in the encounter' USING errcode = '23505';
    END IF;

    SELECT count(*) INTO v_token_count
    FROM public.tokens token
    WHERE token.id = (v_participant ->> 'tokenId')::uuid
      AND token.game_id = v_session.game_id
      AND token.page_id = v_session.page_id
      AND token.character_id = (v_participant ->> 'characterId')::uuid
      AND token.character_kind = v_participant ->> 'kind'
      AND COALESCE(token.layer, 'tokens') = 'tokens';
    IF v_token_count <> 1 THEN
      RAISE EXCEPTION 'Participant token does not belong to this encounter page'
        USING errcode = '42501';
    END IF;
  END LOOP;

  v_current_index := GREATEST(
    0,
    LEAST(
      jsonb_array_length(v_state -> 'participants') - 1,
      COALESCE((v_state ->> 'turnIndex')::integer, 0)
    )
  );

  SELECT COALESCE(jsonb_agg(item.participant ORDER BY
    item.segment,
    item.prefix_order,
    item.group_order,
    item.initiative DESC,
    item.participant_name
  ), '[]'::jsonb)
  INTO v_merged
  FROM (
    SELECT
      old.participant,
      CASE WHEN old.ordinality - 1 <= v_current_index THEN 0 ELSE 1 END AS segment,
      CASE WHEN old.ordinality - 1 <= v_current_index THEN old.ordinality ELSE 0 END AS prefix_order,
      CASE
        WHEN v_state ->> 'systemId' = 'digirole' AND old.participant ->> 'kind' = 'digirole_digimon' THEN 0
        WHEN v_state ->> 'systemId' = 'digirole' AND old.participant ->> 'kind' = 'digirole_tamer' THEN 1
        WHEN old.participant ->> 'kind' = 'pokemon' THEN 0
        WHEN old.participant ->> 'kind' = 'trainer' THEN 1
        ELSE 0
      END AS group_order,
      CASE WHEN COALESCE(old.participant ->> 'initiative', '') ~ '^-?[0-9]+$'
        THEN (old.participant ->> 'initiative')::integer ELSE -9999 END AS initiative,
      lower(COALESCE(old.participant ->> 'name', '')) AS participant_name
    FROM jsonb_array_elements(v_state -> 'participants') WITH ORDINALITY old(participant, ordinality)
    UNION ALL
    SELECT
      incoming.participant,
      1,
      0,
      CASE
        WHEN v_state ->> 'systemId' = 'digirole' AND incoming.participant ->> 'kind' = 'digirole_digimon' THEN 0
        WHEN v_state ->> 'systemId' = 'digirole' AND incoming.participant ->> 'kind' = 'digirole_tamer' THEN 1
        WHEN incoming.participant ->> 'kind' = 'pokemon' THEN 0
        WHEN incoming.participant ->> 'kind' = 'trainer' THEN 1
        ELSE 0
      END,
      (incoming.participant ->> 'initiative')::integer,
      lower(COALESCE(incoming.participant ->> 'name', ''))
    FROM jsonb_array_elements(p_participants) AS incoming(participant)
  ) item;

  v_state := jsonb_set(v_state, '{participants}', v_merged, false);
  UPDATE public.game_engine_sessions
  SET state = v_state,
      version = version + 1,
      updated_at = now()
  WHERE id = v_session.id
  RETURNING * INTO v_session;

  INSERT INTO public.game_engine_events(session_id, game_id, version, actor_user_id, command, payload)
  VALUES (
    v_session.id,
    v_session.game_id,
    v_session.version,
    v_user,
    'add_participants',
    jsonb_build_object('commandId', p_command_id, 'participants', p_participants)
  );
  RETURN v_session;
END;
$$;

REVOKE ALL ON FUNCTION public.add_game_engine_participants(uuid, bigint, jsonb, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_game_engine_participants(uuid, bigint, jsonb, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
