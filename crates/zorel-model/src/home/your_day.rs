// Your day (the web app's src/features/your-day.tsx, spec 012): the person's time zone, when their day starts (learned from
// their activity, or set by hand) and quiet hours, saved as one profile. A change sends the whole profile with that one
// field changed, as the web does, so nothing else the engine holds is lost.
use serde::Serialize;
use zorel_wire::types::{QuietHours, TimeProfile};

/// The body of `PUT /api/preferences/time`: the three fields the engine takes.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeBody {
    pub time_zone: String,
    pub quiet_hours: Option<QuietHours>,
    /// Minutes after midnight the day starts when set by hand; None: learned.
    pub day_start_set: Option<u32>,
}

/// One field the person changed; the rest of the profile is sent as it is.
#[derive(Clone, Debug)]
pub enum Change<'a> {
    Zone(&'a str),
    /// Learn the day's start (None), or set it by hand (minutes after midnight).
    DayStart(Option<u32>),
    /// Quiet hours on (from, to), or off (None).
    Quiet(Option<QuietHours>),
}

/// The profile as it is, with one change.
pub fn save_body(profile: &TimeProfile, change: Change) -> TimeBody {
    let mut body = TimeBody {
        time_zone: profile.time_zone.clone(),
        quiet_hours: profile.quiet_hours.clone(),
        day_start_set: profile.day_start_set.map(|m| m as u32),
    };
    match change {
        Change::Zone(zone) => body.time_zone = zone.to_string(),
        Change::DayStart(start) => body.day_start_set = start,
        Change::Quiet(quiet) => body.quiet_hours = quiet,
    }
    body
}

/// Minutes after midnight from "HH:MM" (two digits each, 00:00 to 23:59), or None for anything else.
pub fn parse_hm(text: &str) -> Option<u32> {
    let b = text.as_bytes();
    if b.len() != 5 || b[2] != b':' || !b[..2].iter().chain(&b[3..]).all(u8::is_ascii_digit) {
        return None;
    }
    let (hours, minutes) = (
        u32::from(b[0] - b'0') * 10 + u32::from(b[1] - b'0'),
        u32::from(b[3] - b'0') * 10 + u32::from(b[4] - b'0'),
    );
    (hours < 24 && minutes < 60).then_some(hours * 60 + minutes)
}

/// The database's files that are not zones: `Factory`, the POSIX rules copy and the system's `localtime` (Linux).
const NOT_ZONES: [&str; 3] = ["Factory", "localtime", "posixrules"];

/// The IANA zones to offer, the person's own first when the list lacks it (as the web does). Byte order, as the list
/// always was.
pub fn zones(current: &str) -> Vec<String> {
    let mut zones: Vec<String> = jiff::tz::db()
        .available()
        .map(|zone| zone.as_str().to_string())
        .filter(|zone| !NOT_ZONES.contains(&zone.as_str()))
        .collect();
    zones.sort();
    if !zones.iter().any(|z| z == current) {
        zones.insert(0, current.to_string());
    }
    zones
}

/// What the zone picker shows and searches for one zone: its city ("Sao Paulo"), its region ("America") and its UTC
/// offset at `now` ("UTC-03:00"; "UTC" alone for a zone the database can't read).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ZoneFacts {
    pub city: String,
    pub region: String,
    pub offset: String,
}

pub fn zone_facts(zone: &str, now: jiff::Timestamp) -> ZoneFacts {
    let mut parts = zone.split('/');
    let first = parts.next().unwrap_or(zone);
    let city = zone.rsplit('/').next().unwrap_or(zone).replace('_', " ");
    let region = if zone.contains('/') {
        first.replace('_', " ")
    } else {
        String::new()
    };
    let offset = jiff::tz::TimeZone::get(zone).map_or_else(|_| "UTC".to_string(), |tz| utc_offset(tz.to_offset(now)));
    ZoneFacts { city, region, offset }
}

/// "UTC+05:30", "UTC-03:00", "UTC+00:00".
fn utc_offset(offset: jiff::tz::Offset) -> String {
    let seconds = offset.seconds();
    let (sign, abs) = (if seconds < 0 { '-' } else { '+' }, seconds.unsigned_abs());
    format!("UTC{sign}{:02}:{:02}", abs / 3600, abs % 3600 / 60)
}

#[cfg(test)]
mod tests {
    use zorel_wire::types::{QuietHours, TimeProfile};

    use super::{Change, NOT_ZONES, TimeBody, ZoneFacts, parse_hm, save_body, zone_facts, zones};

    /// The quiet hours of a body, as the strings the view shows.
    fn quiet_of(body: &TimeBody) -> Option<(String, String)> {
        body.quiet_hours.as_ref().map(|q| (q.from.clone(), q.to.clone()))
    }

    fn profile() -> TimeProfile {
        serde_json::from_value(serde_json::json!({
            "timeZone": "Europe/Lisbon", "quietHours": { "from": "21:00", "to": "07:00" },
            "dayStartMinutes": 540.0, "dayStartSet": null, "learned": 3.0
        }))
        .expect("a time profile as the engine sends it")
    }

    #[test]
    fn a_change_sends_the_whole_profile_with_that_field_changed() {
        let before = profile();
        let zone = save_body(&before, Change::Zone("America/Sao_Paulo"));
        assert_eq!(zone.time_zone, "America/Sao_Paulo");
        assert_eq!(
            quiet_of(&zone),
            Some(("21:00".into(), "07:00".into())),
            "the quiet hours are kept"
        );
        assert_eq!(zone.day_start_set, None, "the day start is still learned");

        let by_hand = save_body(&before, Change::DayStart(Some(8 * 60 + 30)));
        assert_eq!(by_hand.day_start_set, Some(510));
        assert_eq!(by_hand.time_zone, "Europe/Lisbon");

        let off = save_body(&before, Change::Quiet(None));
        assert_eq!(quiet_of(&off), None);
        assert_eq!(off.day_start_set, None);
    }

    #[test]
    fn the_body_has_the_engine_s_field_names() {
        let body = save_body(
            &profile(),
            Change::Quiet(Some(QuietHours {
                from: "22:00".into(),
                to: "06:30".into(),
            })),
        );
        assert_eq!(
            serde_json::to_value(&body).expect("a body"),
            serde_json::json!({
                "timeZone": "Europe/Lisbon",
                "quietHours": { "from": "22:00", "to": "06:30" },
                "dayStartSet": null
            })
        );
    }

    #[test]
    fn a_time_of_day_is_two_digits_each_way_and_in_range() {
        assert_eq!(parse_hm("00:00"), Some(0));
        assert_eq!(parse_hm("07:30"), Some(450));
        assert_eq!(parse_hm("23:59"), Some(1439));
        assert_eq!(parse_hm("24:00"), None);
        assert_eq!(parse_hm("12:60"), None);
        assert_eq!(parse_hm("7:30"), None);
        assert_eq!(parse_hm("+1:30"), None);
        assert_eq!(parse_hm("12-30"), None);
    }

    #[test]
    fn the_person_s_zone_is_offered_even_when_the_list_lacks_it() {
        let list = zones("Europe/Lisbon");
        assert!(list.iter().any(|z| z == "Europe/Lisbon"));
        assert!(list.iter().any(|z| z == "America/New_York"));
        let own = zones("Mars/Olympus");
        assert_eq!(own.first().map(String::as_str), Some("Mars/Olympus"));
    }

    #[test]
    fn the_zones_come_from_the_database_in_byte_order_and_include_the_computers() {
        let list = zones("Europe/Lisbon");
        assert!(!list.is_empty(), "the time zone database lists zones");
        assert!(
            list.windows(2).all(|pair| pair[0] < pair[1]),
            "in byte order, without repeats"
        );
        assert!(
            NOT_ZONES.iter().all(|name| !list.iter().any(|z| z == name)),
            "the files that are not zones are left out"
        );
        if let Some(system) = jiff::tz::TimeZone::system().iana_name() {
            assert!(
                list.iter().any(|z| z == system),
                "the computer's zone {system} is offered"
            );
        }
    }

    #[test]
    fn a_zone_reads_as_its_city_region_and_offset() {
        let july = "2026-07-01T12:00:00Z".parse().expect("a time");
        assert_eq!(
            zone_facts("America/Sao_Paulo", july),
            ZoneFacts {
                city: "Sao Paulo".into(),
                region: "America".into(),
                offset: "UTC-03:00".into()
            }
        );
        assert_eq!(zone_facts("Asia/Kolkata", july).offset, "UTC+05:30");
        assert_eq!(zone_facts("America/Argentina/Buenos_Aires", july).city, "Buenos Aires");
        // Summer time moves the offset: London is UTC+01:00 in July and UTC+00:00 in January.
        assert_eq!(zone_facts("Europe/London", july).offset, "UTC+01:00");
        let january = "2026-01-15T12:00:00Z".parse().expect("a time");
        assert_eq!(zone_facts("Europe/London", january).offset, "UTC+00:00");
        assert_eq!(zone_facts("UTC", july).region, "");
    }
}
