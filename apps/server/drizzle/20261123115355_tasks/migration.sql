CREATE TABLE `tasks` (
	`id` text PRIMARY KEY,
	`chat_id` text NOT NULL,
	`task_chat_id` text,
	`agent_id` text NOT NULL,
	`by_agent_id` text,
	`title` text NOT NULL,
	`closed` text,
	`outcome` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`closed_at` integer,
	CONSTRAINT `fk_tasks_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_tasks_task_chat_id_chats_id_fk` FOREIGN KEY (`task_chat_id`) REFERENCES `chats`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_tasks_agent_id_agents_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_tasks_by_agent_id_agents_id_fk` FOREIGN KEY (`by_agent_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `tasks_by_chat` ON `tasks` (`chat_id`,`closed`,`created_at`);--> statement-breakpoint
CREATE INDEX `tasks_by_task_chat` ON `tasks` (`task_chat_id`);