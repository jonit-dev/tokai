//! Console API spend for the Claude card's API row (issue #26).
//!
//! Reads this month's cost from Anthropic's Usage and Cost Analytics API with
//! an Admin API key (or a Claude Enterprise `read:analytics` key) the user
//! pasted into Settings. The key is Tokai's own: it is kept in a file only the
//! user can read under Tokai's config folder, sent only to the cost endpoint,
//! and never logged or shown back in full. Without a key nothing here runs
//! and the API row stays informational.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::providers::{AccountPocket, ProviderBundle};

const COST_URL: &str = "https://api.anthropic.com/v1/organizations/analytics/cost";
const API_VERSION: &str = "2026-10-21";
const BETA: &str = "analytics-usage-cost-2026-08-24";
const TIMEOUT: Duration = Duration::from_secs(10);
/// Rows are one per group; with no grouping a month is one row, so a few pages is plenty.
const MAX_PAGES: usize = 5;
/// Cost data lands hours late, so reading it on every panel refresh adds nothing.
const REUSE_FOR: Duration = Duration::from_secs(15 * 60);

/// This month's Console spend.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Spend {
    /// Cost after discounts, before credits, in US cents.
    pub cents: f64,
    /// Where complete data ends ("2026-12-10T08:00:00Z"); None when nothing has landed yet.
    pub refreshed_at: Option<String>,
}

/// The last read, kept for `REUSE_FOR` so refreshes stay cheap. Cleared when the key changes.
static LAST: Mutex<Option<(Instant, Result<Spend, String>)>> = Mutex::new(None);

fn key_path() -> Option<PathBuf> {
    crate::providers::paths::config().map(|dir| dir.join("tokai").join("console-admin-key"))
}

fn read_key() -> Option<String> {
    let raw = std::fs::read_to_string(key_path()?).ok()?;
    let key = raw.trim();
    (!key.is_empty()).then(|| key.to_string())
}

/// "…a1b2": enough to tell keys apart, never the key.
fn hint(key: &str) -> String {
    let tail: String = key
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("…{tail}")
}

/// The saved key's hint, for Settings; None when there is no key.
pub(crate) fn key_hint() -> Option<String> {
    read_key().map(|key| hint(&key))
}

/// Saves the key (owner-only file) and returns its hint. Only Tokai's own key file is written.
pub(crate) fn save_key(raw: &str) -> Result<String, String> {
    let key = raw.trim();
    if key.len() < 20 || key.chars().any(char::is_whitespace) {
        return Err("That does not look like an API key.".into());
    }
    let path = key_path().ok_or("no folder for Tokai's files")?;
    crate::providers::paths::write_private(&path, key.as_bytes())?;
    *lock() = None;
    Ok(hint(key))
}

/// Deletes Tokai's key file. The API row goes back to informational.
pub(crate) fn remove_key() -> Result<(), String> {
    *lock() = None;
    let Some(path) = key_path() else {
        return Ok(());
    };
    match std::fs::remove_file(path) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err.to_string()),
        _ => Ok(()),
    }
}

fn lock() -> std::sync::MutexGuard<'static, Option<(Instant, Result<Spend, String>)>> {
    LAST.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// This month's spend, or why it could not be read. None when no key is saved.
fn read_spend(now_secs: i64) -> Option<Result<Spend, String>> {
    let key = read_key()?;
    if let Some((at, last)) = lock().as_ref() {
        if at.elapsed() < REUSE_FOR {
            return Some(last.clone());
        }
    }
    let result = fetch(COST_URL, &key, &month_start(now_secs));
    if let Err(err) = &result {
        log!("[tokai] console spend: {err}");
    }
    *lock() = Some((Instant::now(), result.clone()));
    Some(result)
}

fn fetch(url: &str, key: &str, starting_at: &str) -> Result<Spend, String> {
    let mut cents = 0.0;
    let mut refreshed_at = None;
    let mut page: Option<String> = None;
    for _ in 0..MAX_PAGES {
        let mut request = ureq::get(url)
            .timeout(TIMEOUT)
            .set("x-api-key", key)
            .set("anthropic-version", API_VERSION)
            .set("anthropic-beta", BETA)
            .query("starting_at", starting_at)
            .query("limit", "1000");
        if let Some(cursor) = &page {
            request = request.query("page", cursor);
        }
        let body: Value = match request.call() {
            Ok(response) => response
                .into_json()
                .map_err(|_| "Cost Analytics sent a reply Tokai cannot read.".to_string())?,
            Err(ureq::Error::Status(code, response)) => {
                let detail = response.into_json::<Value>().ok().and_then(|v| {
                    v.pointer("/error/message")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                });
                if let Some(detail) = detail {
                    log!("[tokai] console spend {code}: {detail}");
                }
                return Err(status_reason(code));
            }
            Err(_) => return Err("Could not reach Console Cost Analytics.".into()),
        };
        let parsed = parse_page(&body)?;
        cents += parsed.cents;
        refreshed_at = refreshed_at.or(parsed.refreshed_at);
        match parsed.next_page {
            Some(next) if parsed.has_more => page = Some(next),
            _ => {
                return Ok(Spend {
                    cents,
                    refreshed_at,
                })
            }
        }
    }
    Ok(Spend {
        cents,
        refreshed_at,
    })
}

/// What a refused read means, in words the API row can show.
fn status_reason(code: u16) -> String {
    match code {
        401 => "the key was rejected. Replace it in Settings.".into(),
        403 => {
            "this key cannot read spend. It needs an Admin key (or read:analytics on Enterprise)."
                .into()
        }
        404 => "Cost Analytics is not available to this organization.".into(),
        429 => "Cost Analytics is busy. Tokai tries again later.".into(),
        code => format!("Cost Analytics answered {code}."),
    }
}

#[derive(Debug, PartialEq)]
struct Page {
    cents: f64,
    has_more: bool,
    next_page: Option<String>,
    refreshed_at: Option<String>,
}

/// One page of `/analytics/cost`: the sum of every row's `cost.amount` (cents, a decimal string).
fn parse_page(body: &Value) -> Result<Page, String> {
    let rows = body
        .get("data")
        .and_then(Value::as_array)
        .ok_or("Cost Analytics sent a reply Tokai cannot read.")?;
    let mut cents = 0.0;
    for row in rows {
        let amount = row.pointer("/cost/amount");
        let value = amount
            .and_then(Value::as_str)
            .and_then(|s| s.parse::<f64>().ok())
            .or_else(|| amount.and_then(Value::as_f64))
            .ok_or("Cost Analytics sent an amount Tokai cannot read.")?;
        cents += value;
    }
    Ok(Page {
        cents,
        has_more: body
            .get("has_more")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        next_page: body
            .get("next_page")
            .and_then(Value::as_str)
            .map(str::to_owned),
        refreshed_at: body
            .get("data_refreshed_at")
            .and_then(Value::as_str)
            .map(str::to_owned),
    })
}

/// The Console API credit a plan includes each month, in US dollars.
pub(super) fn included_credit(plan_label: &str) -> Option<u32> {
    match plan_label {
        "Ultra" => Some(200),
        "Max" => Some(100),
        _ => None,
    }
}

/// "2026-12-01T00:00:00Z": the first of this month, UTC. Included credit runs by calendar month.
fn month_start(now_secs: i64) -> String {
    let (year, month, _) = civil_from_days(now_secs.div_euclid(86_400));
    format!("{year:04}-{month:02}-01T00:00:00Z")
}

/// Days since 1970-01-01 to (year, month, day), proleptic Gregorian.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// The API row's bar and words: a bar against the included credit, else the spend as a value.
fn fill(spend: &Spend, included_usd: Option<u32>) -> (Option<u32>, String) {
    let dollars = spend.cents / 100.0;
    match included_usd {
        Some(usd) => {
            let percent = (dollars / f64::from(usd) * 100.0).round().max(0.0) as u32;
            (Some(percent), format!("${dollars:.2} / ${usd} this month"))
        }
        None => (None, format!("${dollars:.2} spent this month")),
    }
}

/// Fills the API row from Console spend when a key is saved. A key means a
/// Console organization, so the API chip shows even if Claude Code never
/// recorded one. A failed read shows its reason and no bar, never 0%.
pub(super) fn apply(bundle: &mut ProviderBundle, now_secs: i64) {
    let Some(result) = read_spend(now_secs) else {
        return;
    };
    if !bundle
        .account
        .pockets
        .iter()
        .any(|p| matches!(p, AccountPocket::Api))
    {
        bundle.account.pockets.push(AccountPocket::Api);
    }
    let (percent, detail) = match result {
        Ok(spend) => fill(&spend, included_credit(&bundle.account.plan_label)),
        Err(reason) => (None, format!("Console spend unavailable: {reason}")),
    };
    bundle.api_used_percent = percent;
    bundle.api_detail = Some(detail);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Recorded from the Usage and Cost Analytics docs: one row per group, amounts in cents.
    fn sample_page() -> Value {
        json!({
            "data": [
                {
                    "starting_at": "2026-12-01T00:00:00Z",
                    "ending_at": "2026-12-10T16:00:00Z",
                    "group": { "model": null, "workspace_id": null, "api_key_id": null },
                    "cost": { "currency": "USD", "amount": "3720.000000", "list_amount": "4100.000000", "requests": 812 }
                }
            ],
            "has_more": false,
            "next_page": null,
            "data_refreshed_at": "2026-12-10T12:00:00Z"
        })
    }

    #[test]
    fn a_cost_page_sums_its_rows_in_cents() {
        let mut body = sample_page();
        body["data"].as_array_mut().unwrap().push(json!({
            "cost": { "currency": "USD", "amount": "41280.000000", "list_amount": "51600.000000", "requests": null }
        }));
        body["has_more"] = json!(true);
        body["next_page"] = json!("page_V2mQ4dkt9HcbX3pLr");
        let page = parse_page(&body).unwrap();
        assert!((page.cents - 45_000.0).abs() < 1e-6);
        assert!(page.has_more);
        assert_eq!(page.next_page.as_deref(), Some("page_V2mQ4dkt9HcbX3pLr"));
        assert_eq!(page.refreshed_at.as_deref(), Some("2026-12-10T12:00:00Z"));
    }

    #[test]
    fn nothing_landed_yet_is_zero_spend_with_no_refresh_time() {
        let page = parse_page(
            &json!({ "data": [], "has_more": false, "next_page": null, "data_refreshed_at": null }),
        )
        .unwrap();
        assert_eq!(page.cents, 0.0);
        assert!(page.refreshed_at.is_none());
    }

    #[test]
    fn an_unreadable_reply_is_an_error_not_zero() {
        assert!(parse_page(&json!({ "type": "error" })).is_err());
        assert!(parse_page(&json!({ "data": [{ "cost": { "amount": "lots" } }] })).is_err());
    }

    #[test]
    fn spend_fills_a_bar_only_against_an_included_credit() {
        let spend = Spend {
            cents: 3720.0,
            refreshed_at: None,
        };
        assert_eq!(
            fill(&spend, Some(200)),
            (Some(19), "$37.20 / $200 this month".into())
        );
        let over = Spend {
            cents: 25_000.0,
            refreshed_at: None,
        };
        assert_eq!(
            fill(&over, Some(200)),
            (Some(125), "$250.00 / $200 this month".into())
        );
        assert_eq!(fill(&spend, None), (None, "$37.20 spent this month".into()));
    }

    #[test]
    fn refused_reads_say_why() {
        assert!(status_reason(401).contains("rejected"));
        assert!(status_reason(403).contains("Admin key"));
        assert!(status_reason(404).contains("not available"));
        assert_eq!(status_reason(500), "Cost Analytics answered 500.");
    }

    #[test]
    fn the_month_starts_on_the_first_in_utc() {
        // 2026-12-10T15:00:00Z
        assert_eq!(month_start(1_796_914_800), "2026-12-01T00:00:00Z");
        // 2024-02-29T23:59:59Z, a leap day
        assert_eq!(month_start(1_709_251_199), "2024-02-01T00:00:00Z");
        // 2027-01-01T00:00:00Z
        assert_eq!(month_start(1_798_761_600), "2027-01-01T00:00:00Z");
    }

    /// Serves `replies` in order on a local port and returns its URL and the requests it saw.
    fn replay(replies: Vec<(u16, Value)>) -> (String, std::thread::JoinHandle<Vec<String>>) {
        use std::io::{BufRead, BufReader, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://{}/v1/organizations/analytics/cost",
            listener.local_addr().unwrap()
        );
        let server = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for (status, body) in replies {
                let (mut stream, _) = listener.accept().unwrap();
                let mut head = String::new();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                        break;
                    }
                    head.push_str(&line.to_ascii_lowercase());
                }
                seen.push(head);
                let body = body.to_string();
                let reply = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(reply.as_bytes()).unwrap();
            }
            seen
        });
        (url, server)
    }

    #[test]
    fn a_read_sends_the_key_headers_and_follows_pages() {
        let mut first = sample_page();
        first["has_more"] = json!(true);
        first["next_page"] = json!("page_2");
        let (url, server) = replay(vec![(200, first), (200, sample_page())]);
        let spend = fetch(&url, "sk-ant-admin01-test-key-0000", "2026-12-01T00:00:00Z").unwrap();
        assert!((spend.cents - 7440.0).abs() < 1e-6, "two pages of $37.20");
        assert_eq!(spend.refreshed_at.as_deref(), Some("2026-12-10T12:00:00Z"));
        let seen = server.join().unwrap();
        assert_eq!(seen.len(), 2);
        for head in &seen {
            assert!(head.contains("x-api-key: sk-ant-admin01-test-key-0000"));
            assert!(head.contains("anthropic-version: 2026-10-21"));
            assert!(head.contains("anthropic-beta: analytics-usage-cost-2026-08-24"));
            assert!(head.contains("starting_at=2026-12-01t00%3a00%3a00z"));
        }
        assert!(
            seen[1].contains("page=page_2"),
            "second request follows next_page"
        );
    }

    #[test]
    fn a_rejected_key_is_an_error_with_its_reason() {
        let body = json!({ "type": "error", "error": { "type": "authentication_error", "message": "invalid x-api-key" } });
        let (url, server) = replay(vec![(401, body)]);
        let err = fetch(&url, "sk-ant-admin01-bad-key-00000", "2026-12-01T00:00:00Z").unwrap_err();
        assert!(err.contains("rejected"), "{err}");
        server.join().unwrap();
    }

    #[test]
    fn the_hint_never_shows_the_key() {
        assert_eq!(
            hint("sk-ant-admin01-abcdefghijklmnopqrstuvwxyz-a1b2"),
            "…a1b2"
        );
    }
}
