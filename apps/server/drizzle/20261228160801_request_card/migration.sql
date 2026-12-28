ALTER TABLE `tasks` ADD `request_id` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `request_id` text;--> statement-breakpoint
CREATE INDEX `tasks_by_request` ON `tasks` (`request_id`);