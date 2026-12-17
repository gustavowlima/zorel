CREATE TABLE `artifact_comments` (
	`id` text PRIMARY KEY,
	`thread_id` text NOT NULL,
	`artifact_id` text NOT NULL,
	`author_type` text NOT NULL,
	`author_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	CONSTRAINT `fk_artifact_comments_thread_id_artifact_threads_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `artifact_threads`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_artifact_comments_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `artifact_threads` (
	`id` text PRIMARY KEY,
	`artifact_id` text NOT NULL,
	`anchor` text NOT NULL,
	`anchor_key` text NOT NULL,
	`author_type` text NOT NULL,
	`author_id` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`resolved_by_type` text,
	`resolved_by_id` text,
	`resolved_at` integer,
	`orphaned_at` integer,
	`rev` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`last_at` integer NOT NULL,
	CONSTRAINT `fk_artifact_threads_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `comment_mentions` (
	`comment_id` text NOT NULL,
	`subject` text NOT NULL,
	`subject_id` text NOT NULL,
	`kind` text NOT NULL,
	`artifact_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer,
	CONSTRAINT `comment_mentions_pk` PRIMARY KEY(`comment_id`, `subject`, `subject_id`),
	CONSTRAINT `fk_comment_mentions_comment_id_artifact_comments_id_fk` FOREIGN KEY (`comment_id`) REFERENCES `artifact_comments`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_comment_mentions_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `artifact_comments_by_thread` ON `artifact_comments` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `artifact_threads_by_artifact` ON `artifact_threads` (`artifact_id`,`status`);--> statement-breakpoint
CREATE INDEX `artifact_threads_by_anchor` ON `artifact_threads` (`artifact_id`,`anchor_key`);--> statement-breakpoint
CREATE INDEX `comment_mentions_by_subject` ON `comment_mentions` (`subject`,`subject_id`,`created_at`);