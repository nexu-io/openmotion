CREATE TABLE "workspace_gateway_credentials" (
	"workspace_id" uuid NOT NULL,
	"provider" varchar(32) NOT NULL,
	"gateway_origin" text NOT NULL,
	"external_user_id" integer NOT NULL,
	"external_username" varchar(64) NOT NULL,
	"external_token_id" integer NOT NULL,
	"token_prefix" varchar(16) NOT NULL,
	"key_ciphertext" text NOT NULL,
	"key_version" smallint DEFAULT 1 NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_workspace_gateway_credentials" PRIMARY KEY("workspace_id","provider"),
	CONSTRAINT "chk_workspace_gateway_credentials_status" CHECK ("status" IN ('active', 'revoked'))
);
--> statement-breakpoint
ALTER TABLE "workspace_gateway_credentials" ADD CONSTRAINT "workspace_gateway_credentials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_workspace_gateway_credentials_external_user" ON "workspace_gateway_credentials" USING btree ("provider","gateway_origin","external_user_id");
