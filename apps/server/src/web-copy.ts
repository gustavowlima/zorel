// The words on the engine's own sign-in pages, in the two languages the product ships (en, pt-BR). The pages load before
// and apart from the app, so they carry their own small table instead of the app's i18n bundle. English is the default;
// a browser that asks for Portuguese first gets pt-BR. `{name}` marks a value filled in by `t` (server) or by the page's
// script (`{field}`, `{n}`), which is why `t` leaves unknown names alone.

export type Locale = "en" | "pt-BR"
export const localeOf = (acceptLanguage: string | undefined): Locale => (/^\s*pt/i.test(acceptLanguage ?? "") ? "pt-BR" : "en")

export const MESSAGE_KEYS = ["bad_login", "locked", "code_invalid", "code_used", "code_expired", "wrong_address", "bad_email", "email_unusable", "name_needed", "too_short", "too_long", "too_common", "too_simple", "has_email"] as const
export type MessageKey = (typeof MESSAGE_KEYS)[number]

const EN = {
  "login.title": "Sign in to Zorel",
  "login.lead": "Your team of AI agents is waiting.",
  "login.button": "Sign in",
  "login.join": "I have an invitation",
  "login.reset": "I have a reset code",
  "join.title": "Join Zorel",
  "join.lead": "Create your account with your invite code.",
  "join.button": "Create my account",
  "join.login": "Already have an account? Sign in",
  "reset.title": "Set a new password",
  "reset.lead": "Use the reset code an admin made for you.",
  "reset.button": "Set password",
  "reset.login": "Back to sign in",
  "f.email": "E-mail",
  "f.password": "Password",
  "f.invite": "Invitation code",
  "f.name": "Your name",
  "f.resetCode": "Reset code",
  "h.invite": "From your admin. On a new server, run `zorel-server pair`.",
  "h.resetCode": "An admin makes it for you",
  "h.emailOptional": "Only if you have none yet",
  "h.password": "At least {min} characters",
  "ui.show": "Show",
  "ui.hide": "Hide",
  "ui.empty": "{field} is required.",
  "ui.short": "{n} of {min} characters",
  "ui.ok": "Long enough",
  "m.bad_login": "Wrong e-mail or password.",
  "m.locked": "Too many attempts. Try again in a few minutes.",
  "m.code_invalid": "That code didn't work. It may have been used or expired: ask for a new one.",
  "m.code_used": "That code was already used. Ask for a new one.",
  "m.code_expired": "That code has expired. Ask for a new one.",
  "m.wrong_address": "This invitation is for another address.",
  "m.bad_email": "Type a valid e-mail address.",
  "m.email_unusable": "That e-mail can't be used.",
  "m.name_needed": "Type your name.",
  "m.too_short": "The password needs at least {min} characters.",
  "m.too_long": "The password can have at most {max} characters.",
  "m.too_common": "That password is too common. Pick another.",
  "m.too_simple": "That password is too simple. Pick another.",
  "m.has_email": "The password can't contain your e-mail's name."
} as const

export type CopyKey = keyof typeof EN

const PT: Record<CopyKey, string> = {
  "login.title": "Entrar no Zorel",
  "login.lead": "Sua equipe de agentes de IA está esperando.",
  "login.button": "Entrar",
  "login.join": "Tenho um convite",
  "login.reset": "Tenho um código de redefinição",
  "join.title": "Participar do Zorel",
  "join.lead": "Crie sua conta com o código do convite.",
  "join.button": "Criar minha conta",
  "join.login": "Já tenho uma conta. Entrar",
  "reset.title": "Definir uma nova senha",
  "reset.lead": "Use o código de redefinição que um administrador gerou para você.",
  "reset.button": "Definir senha",
  "reset.login": "Voltar para entrar",
  "f.email": "E-mail",
  "f.password": "Senha",
  "f.invite": "Código do convite",
  "f.name": "Seu nome",
  "f.resetCode": "Código de redefinição",
  "h.invite": "Peça ao administrador. Em um servidor novo, rode `zorel-server pair`.",
  "h.resetCode": "Um administrador gera para você",
  "h.emailOptional": "Só se você ainda não tem um",
  "h.password": "Pelo menos {min} caracteres",
  "ui.show": "Mostrar",
  "ui.hide": "Ocultar",
  "ui.empty": "Preencha o campo {field}.",
  "ui.short": "{n} de {min} caracteres",
  "ui.ok": "Tamanho suficiente",
  "m.bad_login": "E-mail ou senha incorretos.",
  "m.locked": "Muitas tentativas. Tente de novo em alguns minutos.",
  "m.code_invalid": "Esse código não funcionou. Pode já ter sido usado ou ter expirado: peça um novo.",
  "m.code_used": "Esse código já foi usado. Peça um novo.",
  "m.code_expired": "Esse código expirou. Peça um novo.",
  "m.wrong_address": "Este convite é para outro e-mail.",
  "m.bad_email": "Digite um e-mail válido.",
  "m.email_unusable": "Esse e-mail não pode ser usado.",
  "m.name_needed": "Digite seu nome.",
  "m.too_short": "A senha precisa ter pelo menos {min} caracteres.",
  "m.too_long": "A senha pode ter no máximo {max} caracteres.",
  "m.too_common": "Essa senha é comum demais. Escolha outra.",
  "m.too_simple": "Essa senha é simples demais. Escolha outra.",
  "m.has_email": "A senha não pode conter o nome do seu e-mail."
}

const COPY: Record<Locale, Record<CopyKey, string>> = { en: EN, "pt-BR": PT }

export const t = (locale: Locale, key: CopyKey, vars: Record<string, string | number> = {}) =>
  COPY[locale][key].replace(/\{(\w+)\}/g, (whole, name: string) => String(vars[name] ?? whole))
