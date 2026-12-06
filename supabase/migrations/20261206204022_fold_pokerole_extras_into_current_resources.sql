-- Convert the temporary separate PokéRole extra counters into the current resource values.
-- Example: 7 HP + 4 extra becomes 11 current HP against a maximum of 7.
UPDATE public.pokemon
SET current_hp = CASE WHEN hp_extra <> 0 THEN COALESCE(current_hp, hp) + hp_extra ELSE current_hp END,
    current_will = CASE WHEN will_extra <> 0 THEN COALESCE(current_will, will) + will_extra ELSE current_will END,
    hp_extra = 0,
    will_extra = 0
WHERE hp_extra <> 0 OR will_extra <> 0;

UPDATE public.trainers
SET current_hp = CASE WHEN hp_extra <> 0 THEN COALESCE(
      current_hp,
      4 + 1
        + COALESCE(NULLIF(attr_points ->> 'vitality', '')::integer, 0)
        + COALESCE(NULLIF(attr_bonus ->> 'vitality', '')::integer, 0)
    ) + hp_extra ELSE current_hp END,
    current_will = CASE WHEN will_extra <> 0 THEN COALESCE(
      current_will,
      2 + 1
        + COALESCE(NULLIF(attr_points ->> 'insight', '')::integer, 0)
        + COALESCE(NULLIF(attr_bonus ->> 'insight', '')::integer, 0)
    ) + will_extra ELSE current_will END,
    hp_extra = 0,
    will_extra = 0
WHERE hp_extra <> 0 OR will_extra <> 0;
