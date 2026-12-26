//! Share the Windows proxy store with the track installer. Only the HTTP
//! back end can resolve credentials; WebView commands return redacted data.
use super::{Reply, gbt_bridge, platform, reply};
use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use std::{io::Write, process::Stdio};

fn operation_name(operation: &str) -> Result<&'static str> {
    match operation {
        "get" => Ok("network-get"),
        "save" => Ok("network-save"),
        "test" => Ok("network-test"),
        _ => bail!("未知代理操作"),
    }
}

fn settings(operation: &str, config: Option<Value>) -> Result<Value> {
    let action = operation_name(operation)?;
    let input = serde_json::to_vec(&config)?;
    ensure!(input.len() <= 8192, "代理地址过长");
    let mut child = platform::command(gbt_bridge::helper()?)
        .arg("--gbt")
        .arg(std::env::current_exe()?)
        .args([action, "", "", ""])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let written = child
        .stdin
        .take()
        .context("无法配置代理")?
        .write_all(&input);
    let out = child.wait_with_output()?;
    ensure!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    written?;
    Ok(serde_json::from_slice(&out.stdout)?)
}

#[tauri::command]
pub async fn gbt_network(operation: String, config: Option<Value>) -> Reply<Value> {
    tauri::async_runtime::spawn_blocking(move || reply(settings(&operation, config)))
        .await
        .map_err(|err| err.to_string())?
}

fn parse_proxy(data: &Value) -> Result<Option<reqwest::Proxy>> {
    match data["mode"].as_str() {
        Some("direct") => Ok(None),
        Some("custom") => {
            let url = data["url"].as_str().context("代理地址为空")?;
            ensure!(
                matches!(
                    url.split_once("://").map(|v| v.0),
                    Some("http" | "https" | "socks4" | "socks4a" | "socks5" | "socks5h")
                ),
                "不支持此代理类型"
            );
            Ok(Some(
                reqwest::Proxy::all(url).map_err(|_| anyhow::anyhow!("代理地址无效"))?,
            ))
        }
        _ => bail!("无法确定代理模式，请在线路页检查配置"),
    }
}

// Resolve Windows PAC and per-host exceptions for each download source.
// An invalid or unavailable configuration must never fall back to direct.
fn proxy(destination: &str) -> Result<Option<reqwest::Proxy>> {
    let data = gbt_bridge::call("network-resolve", destination, std::path::Path::new(""), "")?;
    parse_proxy(&data)
}

pub(crate) fn client(destination: &str) -> Result<reqwest::ClientBuilder> {
    let builder = reqwest::Client::builder().no_proxy();
    Ok(match proxy(destination)? {
        Some(proxy) => builder.proxy(proxy),
        None => builder,
    })
}

pub(crate) fn blocking(destination: &str) -> Result<reqwest::blocking::ClientBuilder> {
    let builder = reqwest::blocking::Client::builder().no_proxy();
    Ok(match proxy(destination)? {
        Some(proxy) => builder.proxy(proxy),
        None => builder,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn webview_cannot_resolve_credentials_or_invoke_arbitrary_operations() {
        for op in ["resolve", "network-resolve", "self-swap", "save "] {
            assert!(operation_name(op).is_err());
        }
    }

    #[test]
    fn proxy_schemes_match_installer_and_errors_do_not_echo_auth() {
        for scheme in ["http", "socks4", "socks4a", "socks5", "socks5h"] {
            let url = format!("{scheme}://127.0.0.1:1080");
            assert!(
                parse_proxy(&json!({"mode":"custom", "url":url}))
                    .unwrap()
                    .is_some()
            );
        }
        assert!(parse_proxy(&json!({"mode":"direct"})).unwrap().is_none());
        let invalid = json!({"mode":"custom","url":"http://user:secret@["});
        assert!(
            !parse_proxy(&invalid)
                .unwrap_err()
                .to_string()
                .contains("secret")
        );
        assert!(parse_proxy(&json!({"mode":"other"})).is_err());
    }
}
