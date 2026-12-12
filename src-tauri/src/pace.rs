//! The weekly pace: how fast a tool's weekly limit can burn and how fast it
//! does, as the Live gauge in src/lib/burn.ts computes it. Shared by the
//! burn-spike alert (`alerts::spikes`) and the agent report (`mcp`).

use crate::providers::history::{HourBucket, BUCKET_SECS};
use crate::providers::{ProviderUsage, UsageLimit};

/// A weekly window is 6 to 8 days long, as in `weeklyOf` (src/lib/burn.ts).
const WEEK_MIN_SECS: i64 = 6 * 86_400;
const WEEK_MAX_SECS: i64 = 8 * 86_400;

/// How fast a provider's weekly limit can burn and how fast it does. The
/// week's own ratio (used % / tokens measured since the window began) turns
/// tokens into % of the limit, as the Live gauge does: an estimate.
pub(crate) struct Pace<'a> {
    pub limit: &'a UsageLimit,
    /// Window start, unix seconds.
    pub start: i64,
    /// Used % of the weekly limit, from the meter.
    pub used: f64,
    /// Tokens (input + output + cache write) measured since the window began.
    pub measured: u64,
    pub hours_left: f64,
    /// %/h that lasts exactly to the reset.
    pub ideal: f64,
}

impl Pace<'_> {
    /// `tokens` as % of the weekly limit.
    pub(crate) fn rate(&self, tokens: u64) -> f64 {
        self.used * tokens as f64 / self.measured as f64
    }

    /// Estimated %/h over the last `hours` hours, as `recentRate` in
    /// src/lib/burn.ts: whole 15-minute slots, never before the window began.
    pub(crate) fn recent(&self, buckets: &[HourBucket], source: &str, now: i64, hours: i64) -> f64 {
        let slot = |t: i64| t.div_euclid(BUCKET_SECS) * BUCKET_SECS;
        let from = slot(now - hours * 3_600).max(slot(self.start));
        let span = ((now - from) as f64 / 3_600.0).max(1.0 / 6.0);
        self.rate(tokens_between(buckets, source, from, now)) / span
    }
}

/// None with no weekly limit, an empty or full meter, no measured tokens, or a past reset.
pub(crate) fn pace<'a>(
    provider: &'a ProviderUsage,
    buckets: &[HourBucket],
    now: i64,
) -> Option<Pace<'a>> {
    let limit = weekly_of(provider)?;
    let (end, window) = (limit.resets_at?, limit.window_secs?);
    let used = f64::from(limit.used_percent);
    let measured = tokens_between(buckets, &provider.source, end - window, now);
    if used <= 0.0 || used >= 100.0 || measured == 0 || now >= end {
        return None;
    }
    let hours_left = ((end - now) as f64 / 3_600.0).max(1.0 / 6.0);
    Some(Pace {
        limit,
        start: end - window,
        used,
        measured,
        hours_left,
        ideal: (100.0 - used) / hours_left,
    })
}

/// Tokens a source used in buckets that overlap `[from, to)`.
fn tokens_between(buckets: &[HourBucket], source: &str, from: i64, to: i64) -> u64 {
    buckets
        .iter()
        .filter(|b| b.source == source && b.hour + BUCKET_SECS > from && b.hour < to)
        .map(|b| b.input + b.output + b.cache_write)
        .sum()
}

/// A provider's overall weekly limit, as `weeklyOf` in src/lib/burn.ts: a
/// 6-to-8-day window labelled "Weekly…", else the most-used weekly group
/// (Antigravity), unless the plan is monthly (Cursor).
pub(crate) fn weekly_of(provider: &ProviderUsage) -> Option<&UsageLimit> {
    let weekly = || {
        provider.limits.iter().filter(|l| {
            l.resets_at.is_some()
                && l.window_secs
                    .is_some_and(|w| (WEEK_MIN_SECS..=WEEK_MAX_SECS).contains(&w))
        })
    };
    let monthly = provider
        .limits
        .iter()
        .any(|l| l.window_secs.is_some_and(|w| w > WEEK_MAX_SECS));
    weekly()
        .find(|l| l.label.to_lowercase().starts_with("weekly"))
        .or_else(|| {
            if monthly {
                None
            } else {
                weekly().max_by_key(|l| l.used_percent)
            }
        })
}
