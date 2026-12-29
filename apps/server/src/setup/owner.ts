// The wizard runs this command as the server's own user, with the terminal attached.
import { cancel, log, password, text } from "@clack/prompts"
import { setLocale, t } from "@zorel/i18n"
import { Effect } from "effect"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { AUTH_SECRET, hasOwner, makeAuth, normalizeEmail } from "#server/server-mode/auth"
import { dbPathIn } from "#server/storage/db-location"
import { MAX_PASSWORD, MIN_PASSWORD, passwordProblem } from "#server/server-mode/passwords"
import { fileVault } from "../secrets"
import { serverModeFrom } from "#server/server-mode/server-mode"
import { createFirstOwner } from "./owner-account"
import { serviceEnv } from "./system"

function answered(value: string | symbol): string {
  if (typeof value !== "string") {
    cancel(t("setup.ownerCancelled"))
    process.exit(1)
  }
  return value
}

const { env, language } = serviceEnv()
setLocale(language)

try {
  const mode = serverModeFrom(env)
  const home = env.ZOREL_HOME
  if (!mode?.webDir || !home || !existsSync(join(home, "vault.key"))) throw new Error("Server is not ready")
  const dbPath = env.ZOREL_DB ?? dbPathIn(home)
  const secret = fileVault(home).get(AUTH_SECRET)
  if (!secret || !existsSync(dbPath)) throw new Error("Server is not ready")
  const auth = makeAuth({ dbPath, mode, secret })
  try {
    if (hasOwner(auth)) {
      log.info(t("setup.ownerExists"))
    } else {
      const person = answered(await text({
        message: t("setup.ownerName"),
        validate: (value) => !value?.trim() || value.trim().length > 80 ? t("setup.ownerNameInvalid") : undefined
      })).trim()
      const email = normalizeEmail(answered(await text({
        message: t("auth.field.email"),
        validate: (value) => normalizeEmail(value) ? undefined : t("auth.error.bad_email")
      })))!
      const secret = answered(await password({
        message: t("auth.field.password"),
        validate: (value) => {
          const problem = passwordProblem(value, email)
          return problem ? t(`auth.error.${problem}`, { min: MIN_PASSWORD, max: MAX_PASSWORD }) : undefined
        }
      }))
      answered(await password({
        message: t("setup.ownerConfirmPassword"),
        validate: (value) => value === secret ? undefined : t("setup.ownerPasswordMismatch")
      }))
      const result = await Effect.runPromise(createFirstOwner(auth, person, { email, password: secret }))
      if (result === "email_unusable") {
        log.error(t("auth.error.email_unusable"))
        process.exitCode = 1
      } else {
        log.success(t(result === "created" ? "setup.ownerCreated" : "setup.ownerExists"))
      }
    }
  } finally {
    auth.db.close()
  }
} catch {
  log.error(t("setup.ownerCreateFailed"))
  process.exitCode = 1
}
