ALTER TABLE `artifacts` ADD `parent_id` text;--> statement-breakpoint
CREATE INDEX `artifacts_by_parent` ON `artifacts` (`parent_id`);