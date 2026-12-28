CREATE TABLE `waits` (
	`id` text PRIMARY KEY,
	`chat_id` text NOT NULL,
	`agent_id` text,
	`turn_id` text NOT NULL,
	`command` text NOT NULL,
	`cwd` text NOT NULL,
	`why` text NOT NULL,
	`limit_ms` integer NOT NULL,
	`state` text NOT NULL,
	`exit_code` integer,
	`called` integer DEFAULT false NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	CONSTRAINT `fk_waits_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `turns` ADD `wait_id` text;--> statement-breakpoint
CREATE INDEX `waits_by_chat` ON `waits` (`chat_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `waits_open` ON `waits` (`called`);