ALTER TABLE `approvals` ADD `review` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `kind` text DEFAULT 'work' NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `verdict` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `round` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `subject_hash` text;