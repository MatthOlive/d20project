-- Extend the validated command with a narrator-only adjacent turn reorder.
-- Keep the current actor selected if either swapped entry is the active turn.
do $$
declare
  v_definition text;
  v_old_allowlist text := '''set_initiative'', ''start_turns'', ''record_action'', ''advance_turn'',';
  v_new_allowlist text := '''set_initiative'', ''reorder_turns'', ''start_turns'', ''record_action'', ''advance_turn'',';
  v_old_lookup text := 'if p_command in (''set_initiative'', ''record_action'') then';
  v_new_lookup text := 'if p_command in (''set_initiative'', ''reorder_turns'', ''record_action'') then';
  v_insert_before text := '  if p_command = ''set_initiative'' then';
  v_reorder_branch text := $branch$
  if p_command = 'reorder_turns' then
    if not v_is_narrator then
      raise exception 'Only the narrator may reorder turns' using errcode = '42501';
    end if;
    if v_state ->> 'status' <> 'running' or v_state ->> 'phase' <> 'turns' then
      raise exception 'Turns can only be reordered during an active encounter' using errcode = '55000';
    end if;
    if jsonb_typeof(p_payload -> 'targetIndex') <> 'number' then
      raise exception 'Target turn position must be numeric' using errcode = '22023';
    end if;
    v_next_index := (p_payload ->> 'targetIndex')::integer;
    if v_next_index < 0 or v_next_index >= v_count then
      raise exception 'Target turn position is outside the order' using errcode = '22023';
    end if;
    v_current_index := greatest(0, least(v_count - 1, coalesce((v_state ->> 'turnIndex')::integer, 0)));
    v_label := v_participants -> v_current_index ->> 'id';
    while v_target_index < v_next_index loop
      v_current := v_participants -> (v_target_index + 1);
      v_next := v_participants -> v_target_index;
      v_participants := jsonb_set(v_participants, array[v_target_index::text], v_current, false);
      v_participants := jsonb_set(v_participants, array[(v_target_index + 1)::text], v_next, false);
      v_target_index := v_target_index + 1;
    end loop;
    while v_target_index > v_next_index loop
      v_current := v_participants -> (v_target_index - 1);
      v_next := v_participants -> v_target_index;
      v_participants := jsonb_set(v_participants, array[v_target_index::text], v_current, false);
      v_participants := jsonb_set(v_participants, array[(v_target_index - 1)::text], v_next, false);
      v_target_index := v_target_index - 1;
    end loop;
    v_state := jsonb_set(v_state, '{participants}', v_participants, false);
    select (ordinality - 1)::integer into v_current_index
    from jsonb_array_elements(v_participants) with ordinality as entries(participant, ordinality)
    where participant ->> 'id' = v_label;
    v_state := jsonb_set(v_state, '{turnIndex}', to_jsonb(v_current_index), false);

  elsif p_command = 'set_initiative' then
$branch$;
begin
  select pg_get_functiondef('public.commit_game_engine_command(uuid,bigint,text,jsonb)'::regprocedure)
  into v_definition;

  if position(v_old_allowlist in v_definition) = 0
     or position(v_old_lookup in v_definition) = 0
     or position(v_insert_before in v_definition) = 0 then
    raise exception 'Could not locate the expected command blocks in commit_game_engine_command';
  end if;

  v_definition := replace(v_definition, v_old_allowlist, v_new_allowlist);
  v_definition := replace(v_definition, v_old_lookup, v_new_lookup);
  v_definition := replace(v_definition, v_insert_before, v_reorder_branch);
  execute v_definition;
end;
$$;
