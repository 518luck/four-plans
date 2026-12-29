UPDATE settings
SET value = replace(value, '"builtin:four-plans-doc"', '"builtin:four-plans"')
WHERE key = 'perception_scopes' AND instr(value, '"builtin:four-plans-doc"') > 0;
