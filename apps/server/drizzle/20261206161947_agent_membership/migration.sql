-- Spec 041: agents have no scope. An agent that belonged to a project becomes a member of its crew, then the column is cleared.
UPDATE `projects` SET `agent_ids` = (SELECT json_group_array(`id`) FROM (SELECT `value` AS `id` FROM json_each(`projects`.`agent_ids`) UNION SELECT `id` FROM `agents` WHERE `agents`.`project_id` = `projects`.`id` AND `agents`.`builtin` IS NULL)) WHERE EXISTS (SELECT 1 FROM `agents` WHERE `agents`.`project_id` = `projects`.`id` AND `agents`.`builtin` IS NULL);--> statement-breakpoint
UPDATE `agents` SET `project_id` = NULL;
