ALTER TABLE `tasks` ADD `tree` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `checks` text DEFAULT '[]' NOT NULL;