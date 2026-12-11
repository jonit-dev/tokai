//! Release notes for the What's new screen and the update card.
//!
//! The hand-written "What's new in X.Y.Z" goes on the GitHub release right
//! after it publishes, so the notes are read from the public releases API when
//! they are wanted, never baked into the build. The last answer is kept in
//! `release-notes.json` in Tokai's cache folder, so What's new still has its
//! notes offline. No sign-in: the API is public and nothing is sent but the
//! request.

use std::time::Duration;

use serde::{Deserialize, Serialize};

const RELEASES_URL: &str = "https://api.github.com/repos/rsaz/tokai/releases?per_page=30";
const TIMEOUT: Duration = Duration::from_secs(15);
const CACHE_FILE: &str = "release-notes.json";

/// One published release, as the panel needs it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReleaseNote {
    /// The version without the `v` (`1.9.0`).
    pub(crate) version: String,
    /// The release body, markdown. The panel picks out "What's new in …".
    pub(crate) body: String,
    pub(crate) published_at: Option<String>,
    /// The release page on GitHub.
    pub(crate) url: String,
}

/// The fields of GitHub's release object that matter here.
#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    body: Option<String>,
    draft: bool,
    prerelease: bool,
    published_at: Option<String>,
    html_url: String,
}

/// Published releases, newest first: from GitHub, or the last list read when
/// GitHub cannot be reached. Runs off the main thread (async command).
pub(crate) fn release_notes() -> Result<Vec<ReleaseNote>, String> {
    match fetch() {
        Ok(notes) => {
            save(&notes);
            Ok(notes)
        }
        Err(err) => {
            log!("[tokai] release notes: {err}");
            cached().ok_or(err)
        }
    }
}

fn fetch() -> Result<Vec<ReleaseNote>, String> {
    let releases: Vec<GithubRelease> = ureq::get(RELEASES_URL)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "tokai")
        .timeout(TIMEOUT)
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(code, _) => format!("GitHub answered HTTP {code}."),
            ureq::Error::Transport(_) => "GitHub could not be reached.".to_string(),
        })?
        .into_json()
        .map_err(|e| format!("GitHub's answer could not be read: {e}"))?;
    Ok(published(releases))
}

/// Stable, published releases only: drafts and release candidates never reach What's new.
fn published(releases: Vec<GithubRelease>) -> Vec<ReleaseNote> {
    releases
        .into_iter()
        .filter(|r| !r.draft && !r.prerelease)
        .map(|r| ReleaseNote {
            version: r.tag_name.trim_start_matches('v').to_string(),
            body: r.body.unwrap_or_default(),
            published_at: r.published_at,
            url: r.html_url,
        })
        .collect()
}

fn cache_path() -> Option<std::path::PathBuf> {
    crate::providers::paths::tokai_cache().map(|dir| dir.join(CACHE_FILE))
}

fn save(notes: &[ReleaseNote]) {
    let (Some(path), Ok(bytes)) = (cache_path(), serde_json::to_vec(notes)) else {
        return;
    };
    if let Err(err) = crate::providers::paths::write_private(&path, &bytes) {
        log!("[tokai] release notes cache: {err}");
    }
}

fn cached() -> Option<Vec<ReleaseNote>> {
    let bytes = std::fs::read(cache_path()?).ok()?;
    serde_json::from_slice(&bytes).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, draft: bool, prerelease: bool) -> GithubRelease {
        GithubRelease {
            tag_name: tag.into(),
            body: Some(format!("## What's new in {tag}")),
            draft,
            prerelease,
            published_at: Some("2026-12-10T12:00:00Z".into()),
            html_url: format!("https://github.com/rsaz/tokai/releases/tag/{tag}"),
        }
    }

    #[test]
    fn keeps_only_published_stable_releases_without_the_v() {
        let notes = published(vec![
            release("v1.10.0-rc.1", false, true),
            release("v1.9.0", false, false),
            release("v1.9.1", true, false),
            release("v1.8.0", false, false),
        ]);
        let versions: Vec<_> = notes.iter().map(|n| n.version.as_str()).collect();
        assert_eq!(versions, ["1.9.0", "1.8.0"]);
        assert_eq!(notes[0].body, "## What's new in v1.9.0");
    }

    #[test]
    fn a_release_without_a_body_has_empty_notes() {
        let mut r = release("v1.9.0", false, false);
        r.body = None;
        assert_eq!(published(vec![r])[0].body, "");
    }
}
