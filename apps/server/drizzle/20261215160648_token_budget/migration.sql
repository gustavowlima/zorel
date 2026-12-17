ALTER TABLE `agents` RENAME COLUMN `monthly_tokens` TO `token_budget`;--> statement-breakpoint
ALTER TABLE `agents` ADD `budget_period` text DEFAULT 'month' NOT NULL;