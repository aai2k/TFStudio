use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

const LATEST_API: &str = "https://api.github.com/repos/aai2k/TFStudio/releases/latest";
const RELEASES: &str = "https://github.com/aai2k/TFStudio/releases/";
const MAX_BYTES: u64 = 1024 * 1024;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    body: Option<String>,
    html_url: Option<String>,
}

fn transport_error(error: &ureq::Error) -> &'static str {
    if matches!(error, ureq::Error::Timeout(_)) {
        "timeout"
    } else {
        "offline"
    }
}

fn decode(bytes: &[u8], current: &str) -> Result<Value, &'static str> {
    let release: Release = serde_json::from_slice(bytes).map_err(|_| "bad-response")?;
    let url = release
        .html_url
        .filter(|url| url.starts_with(RELEASES))
        .unwrap_or_else(|| format!("{RELEASES}latest"));
    Ok(
        json!({ "ok": true, "current": current, "tag": release.tag_name,
        "notes": release.body.unwrap_or_default(), "url": url }),
    )
}

fn fetch(current: &str) -> Result<Value, &'static str> {
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .http_status_as_error(false)
        .user_agent("TFStudio")
        .build();
    let agent: ureq::Agent = config.into();
    let mut response = agent
        .get(LATEST_API)
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|error| transport_error(&error))?;
    match response.status().as_u16() {
        200 => {}
        429 => return Err("rate-limited"),
        403 if response
            .headers()
            .get("x-ratelimit-remaining")
            .is_some_and(|value| value == "0") =>
        {
            return Err("rate-limited");
        }
        _ => return Err("http-error"),
    }
    let bytes = response
        .body_mut()
        .with_config()
        .limit(MAX_BYTES)
        .read_to_vec()
        .map_err(|error| match error {
            ureq::Error::Timeout(_) => "timeout",
            _ => "bad-response",
        })?;
    decode(&bytes, current)
}

pub fn check(current: &str) -> Value {
    fetch(current)
        .unwrap_or_else(|reason| json!({ "ok": false, "current": current, "reason": reason }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_public_release_and_preserves_the_running_version() {
        let body = br#"{"tag_name":"2.3.0","body":"Notes","html_url":"https://github.com/aai2k/TFStudio/releases/tag/2.3.0"}"#;
        assert_eq!(
            decode(body, "2.2.0"),
            Ok(json!({
                "ok": true, "current": "2.2.0", "tag": "2.3.0", "notes": "Notes",
                "url": "https://github.com/aai2k/TFStudio/releases/tag/2.3.0",
            }))
        );
    }

    #[test]
    fn falls_back_to_the_project_release_page_and_rejects_a_missing_tag() {
        let body = br#"{"tag_name":"v2.3.0","body":null,"html_url":"https://example.com/"}"#;
        let result = decode(body, "2.2.0").unwrap();
        assert_eq!(result["url"], format!("{RELEASES}latest"));
        assert_eq!(result["notes"], "");
        assert_eq!(decode(b"{}", "2.2.0"), Err("bad-response"));
    }
}
