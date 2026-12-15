//! Which Claude sign-in Tokai uses. Claude Code's (the CLI and its VS Code and
//! JetBrains extensions share it) comes first while it works; the Claude
//! desktop app keeps its own (`desktop.rs`), used when Claude Code has none
//! that works. With neither working, the one that is there is still returned
//! so the last figures show with their age.
//!
//! Claude Code's folder: `CLAUDE_CONFIG_DIR`, else `~/.claude`, else the
//! XDG-style `~/.config/claude`; its sign-in is `.credentials.json` there, or
//! the Keychain item `Claude Code-credentials` on macOS (the item for the
//! default folder: Tokai does not guess the name Claude Code gives a moved one).

use std::path::PathBuf;

use serde_json::Value;

use super::desktop::{self, App};
use crate::providers::checks::{self, check};
use crate::providers::timefmt::now_unix_ms;
use crate::providers::{paths, CheckState, ProviderError};

pub(super) const CODE: &str = "Claude Code";
pub(super) const APP: &str = "Claude app";
pub(super) const CODE_EXPIRED: &str =
    "Claude Code's sign-in has expired. Open Claude Code once to refresh it.";
const APP_EXPIRED: &str =
    "The Claude app's sign-in has expired. Open the Claude app once to refresh it.";

/// Where the sign-in in use came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Source {
    Code,
    App,
}

impl Source {
    /// What an expired sign-in from here says.
    pub(super) fn expired_note(self) -> &'static str {
        match self {
            Self::Code => CODE_EXPIRED,
            Self::App => APP_EXPIRED,
        }
    }
}

/// Claude Code's folders, in the order it uses them.
pub(super) fn config_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
        .into_iter()
        .collect();
    if let Ok(home) = paths::home() {
        dirs.push(home.join(".claude"));
    }
    dirs.extend(paths::config().map(|config| config.join("claude")));
    dirs.dedup();
    dirs
}

/// `.claude.json`: in `CLAUDE_CONFIG_DIR` when Claude Code keeps it there,
/// else `~/.claude.json`.
pub(super) fn claude_json() -> Result<PathBuf, ProviderError> {
    let moved = std::env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|dir| !dir.is_empty())
        .map(|dir| PathBuf::from(dir).join(".claude.json"))
        .filter(|path| path.is_file());
    match moved {
        Some(path) => Ok(path),
        None => Ok(paths::home()?.join(".claude.json")),
    }
}

/// Claude Code leaves its folder or `.claude.json` behind once it has run.
fn code_installed() -> bool {
    config_dirs().iter().any(|dir| dir.exists()) || claude_json().is_ok_and(|p| p.exists())
}

/// The sign-in to read with: `(credentials, where they came from)`.
pub(super) fn load() -> Result<(Value, Source), ProviderError> {
    let now = now_unix_ms();
    let code = code_credentials();
    let code_state = match &code {
        Ok(Some(root)) if root.get("claudeAiOauth").is_none() => CheckState::SignedOut,
        Ok(Some(root)) if token_expired(root) => CheckState::Expired,
        Ok(Some(_)) => CheckState::Ready,
        Ok(None) if code_installed() => CheckState::SignedOut,
        Ok(None) => CheckState::NotFound,
        Err(_) => CheckState::Unreadable,
    };
    if code_state == CheckState::Ready {
        let app = if desktop::installed() {
            CheckState::Skipped
        } else {
            CheckState::NotFound
        };
        checks::record(
            "claude",
            vec![check(CODE, CheckState::Used), check(APP, app)],
        );
        return code.map(|root| (root.unwrap_or_default(), Source::Code));
    }
    let app = desktop::read(now);
    let app_state = match &app {
        App::Absent => CheckState::NotFound,
        App::SignedOut => CheckState::SignedOut,
        App::Token { expired: true, .. } => CheckState::Expired,
        App::Token { .. } => CheckState::Used,
        App::Unreadable(_) => CheckState::Unreadable,
    };
    checks::record(
        "claude",
        vec![check(CODE, code_state), check(APP, app_state)],
    );
    match (code, app) {
        (
            _,
            App::Token {
                root,
                expired: false,
            },
        ) => Ok((root, Source::App)),
        // Claude Code's, expired or without a plan login: as before.
        (Ok(Some(root)), _) => Ok((root, Source::Code)),
        (_, App::Token { root, .. }) => Ok((root, Source::App)),
        (Err(err), _) | (_, App::Unreadable(err)) => Err(err),
        _ => Err(ProviderError::Missing(missing_note())),
    }
}

/// What to do when no sign-in was found, by what is installed.
pub(super) fn missing_note() -> String {
    match (code_installed(), desktop::installed()) {
        (true, false) => "Claude Code is installed but not signed in. Run claude /login.",
        (false, true) => "The Claude app is installed but not signed in. Open it and sign in.",
        (true, true) => "Claude is installed but not signed in. Run claude /login, or sign in to the Claude app.",
        (false, false) => "Install Claude Code (then run claude /login) or the Claude app, and sign in.",
    }
    .into()
}

/// Claude Code's sign-in: a file on Linux and Windows, a Keychain item on
/// macOS (where the first read asks the user to let Tokai use it). Ok(None)
/// when there is none.
pub(super) fn code_credentials() -> Result<Option<Value>, ProviderError> {
    if let Some(path) = config_dirs()
        .into_iter()
        .map(|dir| dir.join(".credentials.json"))
        .find(|path| path.is_file())
    {
        return read_json(&path).map(Some);
    }
    match keychain_credentials()? {
        Some(raw) => serde_json::from_str(&raw)
            .map(Some)
            .map_err(|e| ProviderError::Parse(format!("parse Claude Code Keychain item: {e}"))),
        None => Ok(None),
    }
}

/// Claude Code stores the same JSON as the credentials file under the
/// `Claude Code-credentials` service, with the login name as the account.
/// macOS only; compiled everywhere so Linux builds type-check it.
fn keychain_credentials() -> Result<Option<String>, ProviderError> {
    if !cfg!(target_os = "macos") {
        return Ok(None);
    }
    let Some(user) = std::env::var("USER").ok().filter(|u| !u.is_empty()) else {
        return Ok(None);
    };
    crate::providers::secrets::read("Claude Code-credentials", &user).map_err(|e| {
        ProviderError::Auth(format!(
            "Could not read Claude Code's sign-in from the Keychain ({e}). Allow Tokai to use it."
        ))
    })
}

pub(super) fn token_expired(root: &Value) -> bool {
    let expires_at = root
        .pointer("/claudeAiOauth/expiresAt")
        .and_then(|v| v.as_u64())
        .unwrap_or(u64::MAX);
    // Claude Code writes milliseconds; accept seconds too.
    let expires_ms = if expires_at < 100_000_000_000 {
        expires_at.saturating_mul(1000)
    } else {
        expires_at
    };
    expires_ms <= now_unix_ms()
}

pub(super) fn read_json(path: &PathBuf) -> Result<Value, ProviderError> {
    let raw = std::fs::read_to_string(path)
        .map_err(|e| ProviderError::Io(format!("read {}: {e}", path.display())))?;
    serde_json::from_str(&raw)
        .map_err(|e| ProviderError::Parse(format!("parse {}: {e}", path.display())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_config_dir_comes_first() {
        // Only the order matters; the env var is read once per call.
        let dirs = config_dirs();
        if let Some(env) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|v| !v.is_empty()) {
            assert_eq!(dirs[0], PathBuf::from(env));
        }
        assert!(dirs.iter().any(|d| d.ends_with(".claude")), "{dirs:?}");
    }
}
