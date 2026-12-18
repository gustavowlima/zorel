CREATE TABLE `model_calls` (
	`id` text PRIMARY KEY,
	`turn_id` text NOT NULL,
	`seq` integer NOT NULL,
	`model` text NOT NULL,
	`account_id` text,
	`started_at` integer NOT NULL,
	`first_token_at` integer,
	`ended_at` integer NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cached_tokens` integer DEFAULT 0 NOT NULL,
	`cost` real,
	`estimated` integer DEFAULT false NOT NULL,
	CONSTRAINT `fk_model_calls_turn_id_turns_id_fk` FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `model_calls_by_turn` ON `model_calls` (`turn_id`,`seq`);