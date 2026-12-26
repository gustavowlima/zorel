ALTER TABLE `chats` ADD `task_turn` text;--> statement-breakpoint
ALTER TABLE `chats` ADD `task_report` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `follow_up` integer DEFAULT false NOT NULL;