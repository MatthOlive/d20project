-- Track the actual HP delta in the same transaction as the original hit.
alter table public.pokerole_combat_operations
  add column hp_removed integer check (hp_removed between 0 and 1000),
  add column hp_kind text,
  add column hp_character uuid,
  add column will_message_id uuid;

create function public.record_pokerole_hit(p_op uuid,p_game_id uuid,p_kind text,p_character uuid,p_amount integer)
returns void language plpgsql security definer set search_path = '' as $$
declare before_hp integer; after_hp integer;
begin
  if p_kind='pokemon' then
    perform 1 from public.pokemon where id=p_character and game_id=p_game_id for update;
  else
    perform 1 from public.trainers where id=p_character and game_id=p_game_id for update;
  end if;
  before_hp := public.apply_pokerole_character_damage(p_game_id,p_kind,p_character,0);
  after_hp := public.apply_pokerole_character_damage(p_game_id,p_kind,p_character,p_amount);
  update public.pokerole_combat_operations
    set hp_kind=p_kind,hp_character=p_character,hp_removed=greatest(0,before_hp-after_hp)
    where id=p_op and game_id=p_game_id and hp_removed is null;
  if not found then raise exception 'Invalid damage operation'; end if;
end;
$$;
revoke all on function public.record_pokerole_hit(uuid,uuid,text,uuid,integer) from public,anon,authenticated;

-- Preserve the deployed validation, locks, grants and duplicate protection.
do $patch$
declare f regprocedure; original text; patched text;
begin
  foreach f in array array['public.submit_pokerole_move_reaction(uuid,uuid,jsonb)'::regprocedure,
    'public.finalize_pokerole_move(uuid,uuid)'::regprocedure] loop
    original := pg_get_functiondef(f);
    patched := replace(original,'perform public.apply_pokerole_character_damage(',
      'perform public.record_pokerole_hit(v_operation.id,');
    if original=patched or position('v_operation.id' in original)=0 then
      raise exception 'Unexpected move function %', f;
    end if;
    execute patched;
  end loop;
end;
$patch$;

create function public.reroll_pokerole_will(p_game_id uuid,p_message_id uuid)
returns public.chat_messages language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  src public.chat_messages;
  answer public.chat_messages;
  op public.pokerole_combat_operations;
  hit record;
  total integer := 0;
  pool integer;
  needed integer;
  critical integer;
  dice integer[];
  wins integer;
  ones integer;
  caption text;
  changes jsonb := '[]'::jsonb;
begin
  if actor is null or not public.is_game_member(p_game_id,actor) then
    raise exception 'Sem acesso à mesa.' using errcode='42501';
  end if;
  select * into op from public.pokerole_combat_operations
    where game_id=p_game_id and kind='resolution'
      and (source_message_id=p_message_id or chat_message_id=p_message_id)
    for update;
  if not found then raise exception 'Aguarde a conclusão das reações e do dano antes de usar Will.'; end if;
  select * into strict src from public.chat_messages where id=op.source_message_id and game_id=p_game_id
    and kind='move' and roll_data->>'phase'='accuracy' and roll_data->>'v'='move-1'
    and coalesce(roll_data->>'system','pokerole')='pokerole' for update;
  if src.user_id is distinct from actor and not public.is_game_narrator(p_game_id,actor) then
    raise exception 'Somente o autor e o narrador podem usar Will.' using errcode='42501';
  end if;
  if op.will_message_id is not null then
    select * into strict answer from public.chat_messages where id=op.will_message_id;
    return answer;
  end if;
  if exists (select 1 from public.pokerole_combat_operations r where r.source_message_id=src.id
    and r.game_id=p_game_id and r.kind='reaction' and r.hp_removed is null) then
    raise exception 'Golpe antigo sem registro confiável da perda de HP.';
  end if;
  pool := least(50,coalesce((src.roll_data#>>'{accuracy,pool}')::int,0));
  if pool<1 then raise exception 'Sem dados de Accuracy.'; end if;
  needed := coalesce((src.roll_data#>>'{accuracy,crit,required}')::int,1);
  critical := coalesce((src.roll_data#>>'{accuracy,crit,critRequired}')::int,needed+3);
  for hit in select hp_kind,hp_character,sum(hp_removed)::integer amount
    from public.pokerole_combat_operations where game_id=p_game_id and source_message_id=src.id
      and hp_removed>0 group by hp_kind,hp_character order by hp_kind,hp_character
  loop
    if hit.hp_kind='pokemon' then
      update public.pokemon set current_hp=coalesce(current_hp,hp)+hit.amount
        where game_id=p_game_id and id=hit.hp_character;
    else
      update public.trainers set current_hp=coalesce(current_hp,5+
        coalesce((attr_points->>'vitality')::int,0)+coalesce((attr_bonus->>'vitality')::int,0))+hit.amount
        where game_id=p_game_id and id=hit.hp_character;
    end if;
    if not found then raise exception 'Personagem não encontrado. Will cancelado.'; end if;
    total := total+hit.amount;
    changes := changes || jsonb_build_object('kind',hit.hp_kind,'id',hit.hp_character,'hp',hit.amount);
  end loop;
  select array_agg(d),count(*) filter(where d>=4),count(*) filter(where d=1)
    into dice,wins,ones from (select floor(random()*6)::int+1 d from generate_series(1,pool)) rolls;
  caption := concat('Will · ',src.roll_data->>'pokemonName',' · ',src.roll_data#>>'{card,name}',
    ' · Accuracy ',pool,'d6',case when wins>=greatest(needed,critical) then ' · CRÍTICO' else '' end,
    ' · HP devolvido: ',total);
  insert into public.chat_messages(game_id,user_id,kind,body,roll_data)
    values(p_game_id,actor,'roll',caption,jsonb_build_object(
      'willSourceId',src.id,'willResolutionId',op.chat_message_id,'restored',changes,
      'dice',dice,'successes',wins,'ones',ones,'faces',6,'mode','success',
      'required',needed,'critRequired',critical,'isHit',wins>=needed,
      'isCritical',wins>=greatest(needed,critical),'label',caption))
    returning * into answer;
  update public.pokerole_combat_operations set will_message_id=answer.id where id=op.id;
  return answer;
end;
$$;
revoke all on function public.reroll_pokerole_will(uuid,uuid) from public,anon;
grant execute on function public.reroll_pokerole_will(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
