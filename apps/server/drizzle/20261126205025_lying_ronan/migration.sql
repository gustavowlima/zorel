ALTER TABLE `chats` ADD `chain_spent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chats` ADD `chain_stall` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chats` ADD `chain_since` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `turns` ADD `round_of` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `task_id` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `round_state` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `round_progress` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `turns_by_round` ON `turns` (`round_of`);