//! Use the launcher repository only. An upstream ZIP cannot supply the
//! download URL, the expected SHA-256, or any executable for this cache.
use super::{Context, MAX_ZIP, Result, ensure, is_hash, sha};
use std::{io::Read, time::Duration};

const REPO: &str = "nodesire7/gta6-launcher";

pub(super) fn stable(version: &str) -> bool {
    version.split('.').count() == 3
        && version
            .split('.')
            .all(|x| x.parse::<u32>().is_ok_and(|n| n.to_string() == x))
}

fn get(url: &str, limit: u64) -> Result<Vec<u8>> {
    let client = crate::gbt_network::blocking(url)?
        .user_agent("GBTGame-Continued-zh")
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(if limit == MAX_ZIP { 180 } else { 20 }))
        .redirect(reqwest::redirect::Policy::custom(|p| {
            let url = p.url();
            if p.previous().len() < 6
                && url.scheme() == "https"
                && matches!(
                    url.host_str(),
                    Some(
                        "github.com"
                            | "api.github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                p.follow()
            } else {
                p.stop()
            }
        }))
        .build()?;
    let res = client
        .get(url)
        .send()
        .map_err(|_| anyhow::anyhow!("Native 中文包连接失败，请检查线路统一代理"))?;
    ensure!(
        res.status() == reqwest::StatusCode::OK,
        "Native 中文包请求失败（HTTP {}）",
        res.status().as_u16()
    );
    let mut body = Vec::new();
    res.take(limit + 1)
        .read_to_end(&mut body)
        .map_err(|_| anyhow::anyhow!("Native 中文包下载中断"))?;
    ensure!(body.len() as u64 <= limit, "Native 中文包超过大小限制");
    Ok(body)
}
fn api_hash(data: &[u8], tag: &str, name: &str, url: &str) -> Result<String> {
    let release: serde_json::Value = serde_json::from_slice(data)?;
    ensure!(
        release["tag_name"] == tag && release["draft"] == false,
        "中文包标签不匹配"
    );
    let mut rows = release["assets"]
        .as_array()
        .context("缺少中文包清单")?
        .iter()
        .filter(|a| a["name"] == name);
    let a = rows.next().context("缺少同版 Native 中文组件")?;
    ensure!(
        rows.next().is_none()
            && a["browser_download_url"] == url
            && a["state"] == "uploaded"
            && a["size"]
                .as_u64()
                .is_some_and(|v| (1..=MAX_ZIP).contains(&v)),
        "Native 中文组件来源不匹配"
    );
    let value = a["digest"]
        .as_str()
        .and_then(|v| v.strip_prefix("sha256:"))
        .filter(|s| is_hash(s))
        .context("校验值无效")?;
    Ok(value.into())
}
fn html_hash(data: &[u8], path: &str) -> Result<String> {
    let html = std::str::from_utf8(data)?;
    let needle = format!("href=\"{path}\"");
    let mut rows = regex::Regex::new(r"(?s)<li\b[^>]*>.*?</li>")?
        .find_iter(html)
        .filter(|m| m.as_str().contains(&needle))
        .map(|m| m.as_str().to_owned())
        .collect::<Vec<_>>();
    ensure!(rows.len() == 1, "找不到匹配的 Native 中文包");
    let row = rows.pop().unwrap();
    let digest = regex::Regex::new(r"\bsha256:([0-9a-f]{64})\b")?;
    let mut all = digest.captures_iter(&row).map(|c| c[1].to_owned());
    let hash = all.next().context("Native 中文包缺少 SHA-256")?;
    ensure!(all.all(|s| s == hash), "Native 中文包校验值不唯一");
    Ok(hash)
}
pub(super) fn fetch(version: &str, core: &str) -> Result<Vec<u8>> {
    ensure!(
        stable(version) && is_hash(core),
        "只有正式版支持 Native 中文包"
    );
    let tag = format!("vodka-continued-native-zh-{version}");
    let name = format!("{tag}-{core}.zip");
    // The revision changes the release tag only. The asset name is bound
    // to the official executable, so rollback clients keep their first tag.
    let tag = if version == "1.1.5" {
        format!("{tag}-r2")
    } else {
        tag
    };
    let path = format!("/{REPO}/releases/download/{tag}/{name}");
    let url = format!("https://github.com{path}");
    let hash = match get(
        &format!("https://api.github.com/repos/{REPO}/releases/tags/{tag}"),
        2 << 20,
    ) {
        Ok(data) => api_hash(&data, &tag, &name, &url)?,
        Err(_) => html_hash(
            &get(
                &format!("https://github.com/{REPO}/releases/expanded_assets/{tag}"),
                2 << 20,
            )?,
            &path,
        )?,
    };
    let data = get(&url, MAX_ZIP)?;
    ensure!(sha(&data) == hash, "Native 中文包下载校验失败");
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_accept_the_matching_binary_row() {
        let hash = "e".repeat(64);
        let path = "/owner/repo/file.zip";
        let page = format!(
            r#"<li><a href="/owner/repo/file-source.zip"></a>sha256:{}</li><li><a href="{path}"></a>sha256:{hash}</li>"#,
            "1".repeat(64)
        );
        assert_eq!(html_hash(page.as_bytes(), path).unwrap(), hash);
        assert!(html_hash(page.as_bytes(), "/file.zip").is_err());
        let row = serde_json::json!({"draft":false,"tag_name":"v","assets":[{"name":"z","browser_download_url":"u","digest":format!("sha256:{hash}"),"size":45,"state":"uploaded"}]});
        let bytes = serde_json::to_vec(&row).unwrap();
        assert_eq!(api_hash(&bytes, "v", "z", "u").unwrap(), hash);
        assert!(api_hash(&bytes, "v", "z", "other").is_err());
        assert!(api_hash(&bytes, "v2", "z", "u").is_err());
        for v in ["1.1.5-beta.1", "1.1.5/../", "v1.1.5", "01.1.5"] {
            assert!(!stable(v));
        }
    }
}
