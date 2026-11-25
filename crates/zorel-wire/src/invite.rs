// What a person pastes to connect to a team server: the invite link `zorel://pair?url=<origin>&code=<code>&fp=<fp>`
// (the server makes it, pairing.ts `pairingOffer`), or, by hand, an address and a code. The rules are the phone's
// (apps/mobile/src/pairing.ts `serverOrigin`, `pairingCode`, `parseInviteLink`), so a link one accepts the other does.
// Pure: no request is made here (link.rs claims the code and checks the server's key against `fp`).
use std::collections::HashMap;

const LOOPBACK: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

/// The server's origin a pasted address points at: HTTPS, or HTTP on this machine only; no user or password in it.
/// None otherwise.
pub fn server_from(text: &str) -> Option<String> {
    let u = reqwest::Url::parse(text.trim()).ok()?;
    let host = u.host_str()?;
    let ok = u.scheme() == "https" || (u.scheme() == "http" && LOOPBACK.contains(&host));
    (ok && u.username().is_empty() && u.password().is_none()).then(|| u.origin().ascii_serialization())
}

/// An invite's address as the phone reads it: HTTPS assumed when no scheme is given, then `server_from`'s rule.
pub fn server_origin(text: &str) -> Option<String> {
    let typed = text.trim();
    let has_scheme = typed.split_once("://").is_some_and(|(s, _)| {
        s.starts_with(|c: char| c.is_ascii_alphabetic())
            && s.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    });
    if has_scheme {
        server_from(typed)
    } else {
        server_from(&format!("https://{typed}"))
    }
}

/// A code as the server compares it (pairing.ts codeKey): case, spaces and dashes don't matter, i/l read as 1, o as 0.
pub fn code_key(typed: &str) -> String {
    typed
        .to_ascii_uppercase()
        .chars()
        .map(|c| match c {
            'I' | 'L' => '1',
            'O' => '0',
            c => c,
        })
        .filter(char::is_ascii_alphanumeric)
        .collect()
}

/// Twelve characters of Crockford base32 (no I, L, O or U), shown as XXXX-XXXX-XXXX; anything else is a typo.
pub fn pairing_code(typed: &str) -> Option<String> {
    let key = code_key(typed);
    let crockford = |c: char| c.is_ascii_digit() || (c.is_ascii_uppercase() && !"ILOU".contains(c));
    (key.len() == 12 && key.chars().all(crockford)).then(|| format!("{}-{}-{}", &key[..4], &key[4..8], &key[8..]))
}

/// A parsed invite: the server's origin, the code (XXXX-XXXX-XXXX) and, when the link carries it, the fingerprint of
/// the server's identity key (SHA-256 of its SPKI, base64url) that the claim's answer must be signed with.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Invite {
    pub url: String,
    pub code: String,
    pub fp: Option<String>,
}

/// A fingerprint as the server writes it: 43 characters of base64url.
fn is_fingerprint(fp: &str) -> bool {
    fp.len() == 43 && fp.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// `zorel://pair?url=…&code=…[&fp=…]` (or `zorel://pair/?…`), checked as the phone checks it. None for anything else.
pub fn parse_invite(link: &str) -> Option<Invite> {
    let link = link.trim();
    let head = link.get(..12)?;
    if !head.eq_ignore_ascii_case("zorel://pair") {
        return None;
    }
    let rest = &link[12..];
    let query = rest.strip_prefix("/?").or_else(|| rest.strip_prefix('?'))?;
    let mut params = HashMap::new();
    for part in query.split('&') {
        // As the phone splits it: the key, and the value up to the next '='.
        let mut kv = part.split('=');
        let (key, value) = (kv.next().unwrap_or_default(), kv.next().unwrap_or_default());
        let key = percent_decode(key)?;
        let value = percent_decode(&value.replace('+', " "))?;
        if !key.is_empty() {
            params.insert(key, value);
        }
    }
    let url = server_origin(params.get("url").map_or("", String::as_str))?;
    let code = pairing_code(params.get("code").map_or("", String::as_str))?;
    let fp = params.remove("fp");
    if fp.as_deref().is_some_and(|fp| !is_fingerprint(fp)) {
        return None;
    }
    Some(Invite { url, code, fp })
}

/// decodeURIComponent: a broken %-escape or bytes that aren't UTF-8 are None.
fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const FP: &str = "R4ELcVLBUcuyZhe0axjRdImTY2qWzdEQoD7tf1EtSvY";

    fn invite(url: &str, code: &str, fp: Option<&str>) -> Option<Invite> {
        Some(Invite {
            url: url.into(),
            code: code.into(),
            fp: fp.map(String::from),
        })
    }

    #[test]
    fn a_server_made_link_reads_back() {
        // URLSearchParams' encoding, as pairingOffer writes it.
        let link = format!("zorel://pair?url=https%3A%2F%2Fteam.example.com&code=ABCD-EFGH-JKMN&fp={FP}");
        assert_eq!(
            parse_invite(&link),
            invite("https://team.example.com", "ABCD-EFGH-JKMN", Some(FP))
        );
        assert_eq!(
            parse_invite(&format!(
                "  ZOREL://PAIR/?code=abcd efgh jkmn&url=team.example.com:8443/x&fp={FP}\n"
            )),
            invite("https://team.example.com:8443", "ABCD-EFGH-JKMN", Some(FP))
        );
    }

    #[test]
    fn the_fingerprint_is_optional_but_never_malformed() {
        let base = "zorel://pair?url=https://a.example&code=ABCDEFGHJKMN";
        assert_eq!(parse_invite(base), invite("https://a.example", "ABCD-EFGH-JKMN", None));
        assert_eq!(parse_invite(&format!("{base}&fp=short")), None);
        assert_eq!(parse_invite(&format!("{base}&fp=+{}", &FP[1..])), None, "not base64url");
    }

    #[test]
    fn anything_else_is_not_an_invite() {
        let fp = format!("&fp={FP}");
        for bad in [
            "".to_string(),
            "ABCD-EFGH-JKMN".into(),
            format!("https://pair?url=https://a.example&code=ABCDEFGHJKMN{fp}"),
            format!("zorel://open?url=https://a.example&code=ABCDEFGHJKMN{fp}"),
            format!("zorel://pair?url=http://a.example&code=ABCDEFGHJKMN{fp}"), // plain http off this machine
            format!("zorel://pair?url=https://me@a.example&code=ABCDEFGHJKMN{fp}"),
            format!("zorel://pair?url=https://a.example&code=ABCD{fp}"),
            format!("zorel://pair?url=https://a.example&code=ABCD-EFGH-JKMU{fp}"), // U is not Crockford
            format!("zorel://pair?url=https%3A%2F%2Fa.example&code=%E0%A4%A{fp}"), // a broken %-escape
            "zorel://pair".into(),
        ] {
            assert_eq!(parse_invite(&bad), None, "{bad}");
        }
    }

    #[test]
    fn http_is_only_for_this_machine() {
        let link = |url: &str| format!("zorel://pair?url={url}&code=ABCDEFGHJKMN");
        assert!(parse_invite(&link("http://localhost:4317")).is_some());
        assert!(parse_invite(&link("http://127.0.0.1:4317")).is_some());
        assert!(parse_invite(&link("http://[::1]:4317")).is_some());
        assert!(parse_invite(&link("http://192.168.0.2:4317")).is_none());
    }

    #[test]
    fn a_code_reads_as_the_server_compares_it() {
        assert_eq!(pairing_code("abcd-efgh-jkmn").as_deref(), Some("ABCD-EFGH-JKMN"));
        assert_eq!(pairing_code("o1il oooo 2345").as_deref(), Some("0111-0000-2345"));
        assert_eq!(pairing_code("ABCD-EFGH-JKM"), None);
        assert_eq!(pairing_code("ABCD-EFGH-JKMNP"), None);
    }

    #[test]
    fn an_address_without_a_scheme_is_https() {
        assert_eq!(
            server_origin("team.example.com").as_deref(),
            Some("https://team.example.com")
        );
        assert_eq!(
            server_origin("http://localhost:4317").as_deref(),
            Some("http://localhost:4317")
        );
        assert_eq!(server_origin("ftp://team.example.com"), None);
        assert_eq!(server_origin(""), None);
    }
}
