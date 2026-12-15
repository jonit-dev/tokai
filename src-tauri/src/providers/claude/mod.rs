//! Claude Code adapters.
//!
//! Prefer the live OAuth usage endpoint (same as `/usage`), with Claude Code's
//! sign-in or, without one that works, the Claude desktop app's (`sign_in.rs`).
//! Fall back to the local `.claude.json` cache when the network/auth path fails.

mod account;
pub(crate) mod console_cost;
mod desktop;
mod local;
mod map;
mod oauth;
mod sign_in;

pub(super) use local::ClaudeLocalProvider;
pub(super) use oauth::ClaudeOauthProvider;

use crate::providers::{ProviderBundle, ProviderError, UsageProvider};

/// Collect Claude usage: OAuth first, local cache as redundancy. A machine that
/// only has a Console API login still gets an API account instead of an error.
pub(super) fn collect_claude() -> Result<ProviderBundle, ProviderError> {
    let mut bundle = collect_plan()?;
    console_cost::apply(
        &mut bundle,
        (crate::providers::timefmt::now_unix_ms() / 1000) as i64,
    );
    Ok(bundle)
}

fn collect_plan() -> Result<ProviderBundle, ProviderError> {
    let oauth_err = match ClaudeOauthProvider.collect() {
        Ok(bundle) => return Ok(bundle),
        Err(err) => err,
    };
    log!("[tokai] claude oauth failed ({oauth_err}); falling back to local cache");
    let local_err = match ClaudeLocalProvider.collect() {
        Ok(bundle) => return Ok(bundle),
        Err(err) => err,
    };
    let signals = account::load_account_signals();
    let has_plan_login = signals.organization_type.is_some() || signals.plan_display_name.is_some();
    if signals.has_api && !has_plan_login {
        return Ok(map::api_only_bundle("Claude Console API login"));
    }
    log!("[tokai] claude local cache failed ({local_err})");
    Err(match oauth_err {
        ProviderError::Missing(_) => ProviderError::Missing(sign_in::missing_note()),
        other => other,
    })
}
