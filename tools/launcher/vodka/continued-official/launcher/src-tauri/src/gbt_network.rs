//! Share the Windows proxy store with the track installer. Only the HTTP
//! back end can resolve credentials; WebView commands return redacted data.
use super::{Reply, gbt_bridge, platform, reply};
use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    process::{Child, ChildStdout, Stdio},
    sync::Mutex,
};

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

// Keep one configuration snapshot for the HTTP client. The helper owns PAC
// evaluation and the authenticated FastGithub tunnel. Redirects can switch
// between GitHub assets and independent hosts, so cache routes per origin.
struct Routes {
    child: Child,
    replies: BufReader<ChildStdout>,
    cache: HashMap<String, Option<reqwest::Url>>,
}

impl Drop for Routes {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Routes {
    fn read(&mut self) -> Result<Value> {
        let mut reply = String::new();
        (&mut self.replies).take(16384).read_line(&mut reply)?;
        serde_json::from_str(&reply).context("无法读取代理配置，请在线路页重新保存")
    }

    fn resolve(&mut self, target: &reqwest::Url) -> Result<Option<reqwest::Url>> {
        ensure!(matches!(target.scheme(), "https" | "http"), "下载地址无效");
        let origin = target.origin().ascii_serialization();
        if let Some(route) = self.cache.get(&origin) {
            return Ok(route.clone());
        }
        // Do not send signed download paths or query strings to the helper.
        writeln!(
            self.child.stdin.as_mut().context("代理服务已关闭")?,
            "{origin}"
        )?;
        let data = self.read()?;
        let address = data["url"].as_str().context("代理服务返回无效")?;
        let route = if address.is_empty() {
            None
        } else {
            let url = reqwest::Url::parse(address).map_err(|_| anyhow::anyhow!("代理地址无效"))?;
            ensure!(
                matches!(
                    url.scheme(),
                    "http" | "https" | "socks4" | "socks4a" | "socks5" | "socks5h"
                ),
                "不支持此代理类型"
            );
            Some(url)
        };
        self.cache.insert(origin, route.clone());
        Ok(route)
    }
}

fn proxy(destination: &str) -> Result<Option<reqwest::Proxy>> {
    let mut child = platform::command(gbt_bridge::helper()?)
        .arg("--gbt")
        .arg(std::env::current_exe()?)
        .arg("network-client")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut routes = Routes {
        replies: BufReader::new(child.stdout.take().context("无法连接代理服务")?),
        child,
        cache: HashMap::new(),
    };
    let data = routes.read()?;
    match data["mode"].as_str() {
        Some("system" | "fastgithub" | "auto") => {
            routes.resolve(&reqwest::Url::parse(destination)?)?;
            let routes = Mutex::new(routes);
            Ok(Some(reqwest::Proxy::custom(move |url| {
                let route = routes
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .resolve(url);
                // reqwest treats None as direct. Fail closed on a broken helper
                // during a redirect by selecting an unreachable loopback port.
                route.unwrap_or_else(|_| Some(reqwest::Url::parse("http://127.0.0.1:0").unwrap()))
            })))
        }
        _ => parse_proxy(&data),
    }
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
        for op in [
            "resolve",
            "network-resolve",
            "network-client",
            "client",
            "self-swap",
            "save ",
        ] {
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

    #[test]
    #[ignore = "requires a temporary profile with FastGithub selected and live GitHub access"]
    fn fastgithub_https_connection() -> Result<()> {
        ensure!(
            settings("get", None)?["mode"] == "fastgithub",
            "请选择 FastGithub"
        );
        let target = "https://github.com/nodesire7/gta6-launcher/releases/latest";
        let response = blocking(target)?
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(30))
            .build()?
            .head(target)
            .send()?;
        assert!(response.status().is_redirection());
        Ok(())
    }
}
