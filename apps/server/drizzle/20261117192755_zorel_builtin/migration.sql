-- The Builder became Zorel, the built-in teammate (2026-11-17): same row, new kind and name.
UPDATE `agents` SET `builtin` = 'zorel', `name` = 'Zorel' WHERE `builtin` = 'builder';
